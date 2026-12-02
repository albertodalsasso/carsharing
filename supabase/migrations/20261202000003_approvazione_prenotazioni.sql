-- Approvazione delle prenotazioni e notifiche push.
--
-- Una prenotazione deve essere approvata dagli altri partecipanti dell'auto
-- (tutti tranne chi l'ha fatta e la persona per cui è fatta). Vale il tacito
-- assenso: se nessuno la rifiuta entro le ore impostate sull'auto
-- (cars.approval_hours), è approvata. La scadenza non va mai oltre l'inizio
-- della prenotazione. Basta un rifiuto per respingerla; se tutti approvano
-- esplicitamente è approvata subito. Con approval_hours = 0 non serve approvazione.
--
-- Lo stato "pending" con scadenza passata vale come "approved": nessun job
-- periodico, il confronto con l'ora lo fanno l'app e la funzione respond_booking.
--
-- Ogni nuova prenotazione manda una notifica push agli altri partecipanti, e un
-- rifiuto la manda a chi l'ha fatta e a chi era destinata, tramite il servizio
-- push di Expo (https://exp.host) chiamato con pg_net.

create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- 1. Ore per rifiutare, impostabili sull'auto
-- ---------------------------------------------------------------------------
alter table public.cars
  add column approval_hours integer not null default 24
  constraint cars_approval_hours_range check (approval_hours between 0 and 168);

-- ---------------------------------------------------------------------------
-- 2. Stato della prenotazione
-- ---------------------------------------------------------------------------
alter table public.bookings
  add column status text not null default 'pending'
    constraint bookings_status_check check (status in ('pending', 'approved', 'rejected')),
  add column approval_deadline timestamptz not null default now(),
  add column approved_by uuid[] not null default '{}',
  add column rejected_by uuid references public.profiles (id) on delete set null,
  add column rejected_at timestamptz;

-- Le prenotazioni già esistenti restano valide
update public.bookings set status = 'approved';

-- Una prenotazione rifiutata non occupa più l'auto
alter table public.bookings drop constraint bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (car_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'rejected');

-- Stato, scadenza e approvazioni li scrive solo il database: dall'app si
-- inseriscono i dati della prenotazione e si modifica solo la nota.
revoke insert, update on public.bookings from authenticated;
grant insert (id, car_id, user_id, starts_at, ends_at, note) on public.bookings to authenticated;
grant update (note) on public.bookings to authenticated;

-- Chi deve approvare: i partecipanti dell'auto tranne chi ha prenotato e il destinatario
create or replace function public.booking_approvers(b public.bookings)
returns uuid[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(m.user_id), '{}')
  from public.group_members m
  where m.group_id = b.group_id and m.user_id <> b.created_by and m.user_id <> b.user_id;
$$;

revoke execute on function public.booking_approvers(public.bookings) from public, anon;

create or replace function public.bookings_set_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  hours integer;
begin
  select approval_hours into hours from public.cars where id = new.car_id;
  new.approved_by := '{}';
  new.rejected_by := null;
  new.rejected_at := null;
  if coalesce(hours, 0) = 0 or cardinality(public.booking_approvers(new)) = 0 then
    new.status := 'approved';
    new.approval_deadline := now();
  else
    new.status := 'pending';
    new.approval_deadline := least(now() + make_interval(hours => hours), new.starts_at);
  end if;
  return new;
end;
$$;

-- Dopo bookings_set_group (i trigger partono in ordine alfabetico): group_id è già impostato
create trigger bookings_set_status before insert on public.bookings
  for each row execute function public.bookings_set_approval();

-- ---------------------------------------------------------------------------
-- 3. Approvare o rifiutare
-- ---------------------------------------------------------------------------
create or replace function public.respond_booking(p_booking uuid, p_approve boolean)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings;
  approvers uuid[];
begin
  select * into b from public.bookings where id = p_booking for update;
  if b.id is null or not public.is_group_member(b.group_id) then
    raise exception 'Prenotazione inesistente';
  end if;
  approvers := public.booking_approvers(b);
  if not auth.uid() = any (approvers) then
    raise exception 'Non sei tra chi deve approvare questa prenotazione';
  end if;
  if b.status = 'rejected' then
    raise exception 'La prenotazione è già stata rifiutata';
  end if;
  if b.status = 'approved' or now() >= b.approval_deadline then
    raise exception 'Il tempo per rispondere è scaduto: la prenotazione è approvata';
  end if;

  if p_approve then
    update public.bookings
      set approved_by = array_append(array_remove(approved_by, auth.uid()), auth.uid())
      where id = b.id
      returning * into b;
    -- Hanno approvato tutti: approvata subito
    if approvers <@ b.approved_by then
      update public.bookings set status = 'approved' where id = b.id returning * into b;
    end if;
  else
    update public.bookings
      set status = 'rejected', rejected_by = auth.uid(), rejected_at = now()
      where id = b.id
      returning * into b;
  end if;
  return b;
end;
$$;

revoke execute on function public.respond_booking(uuid, boolean) from public, anon;
grant execute on function public.respond_booking(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Token per le notifiche push
-- ---------------------------------------------------------------------------
create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  updated_at timestamptz not null default now()
);

create index push_tokens_user_idx on public.push_tokens (user_id);

-- Nessun accesso diretto: si passa dalle funzioni qui sotto
alter table public.push_tokens enable row level security;

-- Il token identifica il telefono: se un altro utente accede dallo stesso
-- telefono, il token passa a lui.
create or replace function public.register_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Non autenticato';
  end if;
  insert into public.push_tokens (token, user_id) values (p_token, auth.uid())
    on conflict (token) do update set user_id = excluded.user_id, updated_at = now();
end;
$$;

create or replace function public.unregister_push_token(p_token text)
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.push_tokens where token = p_token and user_id = auth.uid();
$$;

revoke execute on function public.register_push_token(text) from public, anon;
revoke execute on function public.unregister_push_token(text) from public, anon;
grant execute on function public.register_push_token(text) to authenticated;
grant execute on function public.unregister_push_token(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Invio delle notifiche
-- ---------------------------------------------------------------------------

-- Manda la stessa notifica a tutti i telefoni delle persone indicate.
-- pg_net invia la richiesta dopo il commit, senza rallentare la transazione.
create or replace function public.send_push(p_users uuid[], p_title text, p_body text, p_data jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  messages jsonb;
begin
  select jsonb_agg(jsonb_build_object(
      'to', t.token,
      'title', p_title,
      'body', p_body,
      'data', p_data,
      'sound', 'default',
      'channelId', 'prenotazioni',
      'priority', 'high'))
    into messages
    from public.push_tokens t
    where t.user_id = any (p_users);
  if messages is null then
    return;
  end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := messages,
    headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb
  );
end;
$$;

revoke execute on function public.send_push(uuid[], text, text, jsonb) from public, anon, authenticated;

-- Data e ora come le legge una persona in Italia
create or replace function public.booking_when(p_start timestamptz, p_end timestamptz)
returns text
language sql
stable
as $$
  select case
    when (p_start at time zone 'Europe/Rome')::date = (p_end at time zone 'Europe/Rome')::date
      then to_char(p_start at time zone 'Europe/Rome', 'DD/MM HH24:MI') || '–' || to_char(p_end at time zone 'Europe/Rome', 'HH24:MI')
    else to_char(p_start at time zone 'Europe/Rome', 'DD/MM HH24:MI') || ' → ' || to_char(p_end at time zone 'Europe/Rome', 'DD/MM HH24:MI')
  end;
$$;

create or replace function public.notify_booking()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  car_name text;
  creator text;
  person text;
  rejecter text;
  approvers uuid[];
  others uuid[];
  data jsonb;
  intro text;
begin
  select name into car_name from public.cars where id = new.car_id;
  select display_name into creator from public.profiles where id = new.created_by;
  select display_name into person from public.profiles where id = new.user_id;
  data := jsonb_build_object('url', '/group/' || new.group_id || '/bookings', 'bookingId', new.id);

  if tg_op = 'INSERT' then
    intro := creator || case when new.user_id = new.created_by then ' ha prenotato' else ' ha prenotato per ' || person end;
    approvers := public.booking_approvers(new);
    -- Chi deve approvare
    if new.status = 'pending' then
      perform public.send_push(
        approvers,
        'Prenotazione da approvare · ' || car_name,
        intro || ' ' || public.booking_when(new.starts_at, new.ends_at)
          || '. Se non la rifiuti entro le ' || to_char(new.approval_deadline at time zone 'Europe/Rome', 'HH24:MI "del" DD/MM')
          || ', vale come approvata.',
        data);
    else
      perform public.send_push(
        approvers,
        'Nuova prenotazione · ' || car_name,
        intro || ' ' || public.booking_when(new.starts_at, new.ends_at) || '.',
        data);
    end if;
    -- La persona per cui è stata fatta, se non l'ha fatta lei
    if new.user_id <> new.created_by then
      perform public.send_push(
        array[new.user_id],
        'Prenotazione per te · ' || car_name,
        creator || ' ha prenotato per te ' || public.booking_when(new.starts_at, new.ends_at)
          || case when new.status = 'pending' then '. Gli altri partecipanti possono ancora rifiutarla.' else '.' end,
        data);
    end if;
  elsif new.status = 'rejected' and old.status <> 'rejected' then
    select display_name into rejecter from public.profiles where id = new.rejected_by;
    -- Chi rifiuta non è mai chi ha prenotato né il destinatario (vedi respond_booking)
    others := case when new.user_id = new.created_by then array[new.created_by] else array[new.created_by, new.user_id] end;
    perform public.send_push(
      others,
      'Prenotazione rifiutata · ' || car_name,
      coalesce(rejecter, 'Un partecipante') || ' ha rifiutato la prenotazione di ' || person || ' '
        || public.booking_when(new.starts_at, new.ends_at) || '.',
      data);
  end if;
  return new;
end;
$$;

create trigger bookings_notify after insert or update of status on public.bookings
  for each row execute function public.notify_booking();
