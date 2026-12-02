-- Niente più gruppi: ogni auto si condivide per conto suo.
--
-- La tabella groups resta come "condivisione" interna dell'auto (codice invito e
-- partecipanti), ma ora contiene esattamente un'auto. Regole di accesso,
-- conguaglio e coda offline restano invariati: il conguaglio di un gruppo è
-- ora il conguaglio di quell'auto.

-- ---------------------------------------------------------------------------
-- 1. Dati esistenti
-- ---------------------------------------------------------------------------

-- I trigger di controllo rifiuterebbero i viaggi di chi nel frattempo è uscito:
-- durante lo spostamento li sospendiamo (solo in questa transazione).
alter table public.trips disable trigger trips_set_group;
alter table public.expenses disable trigger expenses_set_group;

-- Gruppi con più auto: l'auto più vecchia resta dov'è (con i rimborsi già
-- registrati), ogni altra auto diventa una condivisione a sé con gli stessi
-- partecipanti, i suoi viaggi e le sue spese.
do $$
declare
  c record;
  g_new uuid;
begin
  for c in
    select car.id, car.group_id, car.name, g.created_by
    from public.cars car
    join public.groups g on g.id = car.group_id
    where car.id <> (
      select first.id from public.cars first
      where first.group_id = car.group_id
      order by first.created_at, first.id
      limit 1
    )
  loop
    insert into public.groups (name, created_by) values (c.name, c.created_by) returning id into g_new;
    insert into public.group_members (group_id, user_id, role, joined_at)
      select g_new, user_id, role, joined_at from public.group_members where group_id = c.group_id;
    update public.cars set group_id = g_new where id = c.id;
    update public.trips set group_id = g_new where car_id = c.id;
    update public.expenses set group_id = g_new where car_id = c.id;
  end loop;
end;
$$;

alter table public.trips enable trigger trips_set_group;
alter table public.expenses enable trigger expenses_set_group;

-- Gruppi senza auto: senza auto non ci sono né viaggi né spese da dividere.
delete from public.groups g where not exists (select 1 from public.cars c where c.group_id = g.id);

-- Il nome della condivisione è quello dell'auto
update public.groups g set name = c.name from public.cars c where c.group_id = g.id and g.name <> c.name;

-- ---------------------------------------------------------------------------
-- 2. Una sola auto per condivisione
-- ---------------------------------------------------------------------------
create unique index cars_one_per_group on public.cars (group_id);

-- Le auto nascono solo insieme alla loro condivisione (create_car)
drop policy cars_insert on public.cars;
revoke insert on public.cars from authenticated;

-- Crea l'auto, la sua condivisione e rende admin chi la crea (atomico)
create or replace function public.create_car(p_name text, p_plate text, p_initial_km integer)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.groups;
begin
  if auth.uid() is null then
    raise exception 'Non autenticato';
  end if;
  insert into public.groups (name, created_by) values (trim(p_name), auth.uid()) returning * into g;
  insert into public.group_members (group_id, user_id, role) values (g.id, auth.uid(), 'admin');
  insert into public.cars (group_id, name, plate, initial_km)
    values (g.id, trim(p_name), nullif(upper(trim(p_plate)), ''), coalesce(p_initial_km, 0));
  return g;
end;
$$;

revoke execute on function public.create_car(text, text, integer) from public, anon;
grant execute on function public.create_car(text, text, integer) to authenticated;

-- Non si creano più gruppi senza auto
drop function public.create_group(text);

-- Rinominando l'auto si rinomina anche la sua condivisione
create or replace function public.sync_group_name()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.groups set name = new.name where id = new.group_id and name <> new.name;
  return new;
end;
$$;

create trigger cars_sync_group_name after update of name on public.cars
  for each row execute function public.sync_group_name();

-- ---------------------------------------------------------------------------
-- 3. Messaggi d'errore senza la parola "gruppo"
-- ---------------------------------------------------------------------------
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
  if tg_table_name = 'trips' then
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

create or replace function public.check_settlement_members()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_member_of(new.group_id, new.from_user) and public.is_member_of(new.group_id, new.to_user)) then
    raise exception 'Le persone indicate devono condividere questa auto';
  end if;
  return new;
end;
$$;
