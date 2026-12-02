-- Prenotazioni delle auto.
-- Chi condivide un'auto può prenotarla per sé o per un altro partecipante.
-- Il database impedisce due prenotazioni sovrapposte della stessa auto,
-- anche quando arrivano più tardi dalla coda offline di un telefono.

create extension if not exists btree_gist with schema extensions;

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  car_id uuid not null references public.cars (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade, -- impostato dal trigger
  user_id uuid not null references public.profiles (id),                 -- per chi è la prenotazione
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  note text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint bookings_end_after_start check (ends_at > starts_at),
  constraint bookings_no_overlap exclude using gist (car_id with =, tstzrange(starts_at, ends_at) with &&)
);

create index bookings_group_idx on public.bookings (group_id, ends_at);

-- group_id derivato dall'auto e controllo che la persona condivida l'auto:
-- per le prenotazioni la persona è user_id, come per i viaggi.
create or replace function public.set_group_from_car()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  person uuid;
begin
  select group_id into new.group_id from public.cars where id = new.car_id;
  if new.group_id is null then
    raise exception 'Auto inesistente';
  end if;
  -- PL/pgSQL valuta i campi del record a runtime: serve un IF, non un CASE
  if tg_table_name in ('trips', 'bookings') then
    person := new.user_id;
  else
    person := new.paid_by;
  end if;
  if not public.is_member_of(new.group_id, person) then
    raise exception 'La persona indicata non condivide questa auto';
  end if;
  return new;
end;
$$;

create trigger bookings_set_group before insert or update on public.bookings
  for each row execute function public.set_group_from_car();

-- Regole di accesso: come per i viaggi
alter table public.bookings enable row level security;

create policy bookings_select on public.bookings for select to authenticated
  using (public.is_group_member(group_id));
create policy bookings_insert on public.bookings for insert to authenticated
  with check (created_by = auth.uid()
    and exists (select 1 from public.cars c where c.id = car_id and public.is_group_member(c.group_id)));
create policy bookings_update on public.bookings for update to authenticated
  using (public.is_group_member(group_id) and (created_by = auth.uid() or user_id = auth.uid() or public.is_group_admin(group_id)))
  with check (public.is_group_member(group_id));
create policy bookings_delete on public.bookings for delete to authenticated
  using (public.is_group_member(group_id) and (created_by = auth.uid() or user_id = auth.uid() or public.is_group_admin(group_id)));

grant select, insert, update, delete on public.bookings to authenticated;

-- Le prenotazioni arrivano subito a tutti i telefoni
alter publication supabase_realtime add table public.bookings;
