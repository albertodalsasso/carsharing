-- Chi rifiuta una prenotazione deve indicarne il motivo.
-- Il motivo si salva sulla prenotazione e arriva nella notifica di rifiuto.

alter table public.bookings add column rejection_reason text;

-- Le prenotazioni rifiutate da ora in poi hanno sempre un motivo
alter table public.bookings add constraint bookings_rejection_reason_required
  check (status <> 'rejected' or length(trim(rejection_reason)) > 0) not valid;

-- Nuova firma con il motivo: la vecchia non serve più
drop function if exists public.respond_booking(uuid, boolean);

create or replace function public.respond_booking(p_booking uuid, p_approve boolean, p_reason text default null)
returns public.bookings
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.bookings;
  approvers uuid[];
  reason text := nullif(trim(p_reason), '');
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
    if reason is null then
      raise exception 'Indica il motivo del rifiuto';
    end if;
    update public.bookings
      set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = left(reason, 500)
      where id = b.id
      returning * into b;
  end if;
  return b;
end;
$$;

revoke execute on function public.respond_booking(uuid, boolean, text) from public, anon;
grant execute on function public.respond_booking(uuid, boolean, text) to authenticated;

-- Notifiche: come prima, con il motivo nel rifiuto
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
        || public.booking_when(new.starts_at, new.ends_at) || '. Motivo: ' || coalesce(new.rejection_reason, 'non indicato'),
      data);
  end if;
  return new;
end;
$$;
