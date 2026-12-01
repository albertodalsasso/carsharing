-- Car sharing familiare: schema iniziale
-- Gruppi (famiglie) -> membri, auto, viaggi (km), spese, rimborsi tra membri.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Profili
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(trim(display_name)) > 0),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Gruppi e membri
-- ---------------------------------------------------------------------------
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  invite_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create index group_members_user_idx on public.group_members (user_id);

-- Funzioni di supporto per le policy (security definer per evitare ricorsione RLS)
create or replace function public.is_group_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid()
  );
$$;

create or replace function public.is_group_admin(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.is_member_of(gid uuid, uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members where group_id = gid and user_id = uid
  );
$$;

-- Crea un gruppo e rende admin chi lo crea (atomico)
create or replace function public.create_group(p_name text)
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
  return g;
end;
$$;

-- Entra in un gruppo tramite codice invito
create or replace function public.join_group(p_code text)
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
  select * into g from public.groups where invite_code = upper(trim(p_code));
  if not found then
    raise exception 'Codice invito non valido';
  end if;
  insert into public.group_members (group_id, user_id) values (g.id, auth.uid())
  on conflict do nothing;
  return g;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auto
-- ---------------------------------------------------------------------------
create table public.cars (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  plate text,
  initial_km integer not null default 0 check (initial_km >= 0),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create index cars_group_idx on public.cars (group_id);

-- ---------------------------------------------------------------------------
-- Viaggi (letture contachilometri)
-- ---------------------------------------------------------------------------
create table public.trips (
  id uuid primary key default gen_random_uuid(),
  car_id uuid not null references public.cars (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade, -- impostato dal trigger
  user_id uuid not null references public.profiles (id),                 -- chi ha guidato
  start_km integer not null check (start_km >= 0),
  end_km integer,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  note text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint trips_end_after_start check (end_km is null or end_km >= start_km),
  constraint trips_closed_consistent check ((end_km is null) = (ended_at is null))
);

create index trips_group_idx on public.trips (group_id);
create index trips_car_idx on public.trips (car_id, start_km);
-- Al massimo un viaggio aperto per auto
create unique index trips_one_open_per_car on public.trips (car_id) where end_km is null;

-- ---------------------------------------------------------------------------
-- Spese
-- ---------------------------------------------------------------------------
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  car_id uuid not null references public.cars (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade, -- impostato dal trigger
  paid_by uuid not null references public.profiles (id),
  amount numeric(10, 2) not null check (amount > 0),
  category text not null default 'carburante'
    check (category in ('carburante', 'manutenzione', 'assicurazione', 'bollo', 'pedaggio', 'parcheggio', 'lavaggio', 'altro')),
  description text,
  spent_on date not null default current_date,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now()
);

create index expenses_group_idx on public.expenses (group_id);

-- ---------------------------------------------------------------------------
-- Rimborsi tra membri (pagamenti che chiudono il conguaglio)
-- ---------------------------------------------------------------------------
create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  from_user uuid not null references public.profiles (id),
  to_user uuid not null references public.profiles (id),
  amount numeric(10, 2) not null check (amount > 0),
  paid_on date not null default current_date,
  note text,
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint settlements_distinct_users check (from_user <> to_user)
);

create index settlements_group_idx on public.settlements (group_id);

-- ---------------------------------------------------------------------------
-- Trigger: group_id derivato dall'auto + controllo che le persone siano membri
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
    raise exception 'La persona indicata non fa parte del gruppo';
  end if;
  return new;
end;
$$;

create trigger trips_set_group before insert or update on public.trips
  for each row execute function public.set_group_from_car();
create trigger expenses_set_group before insert or update on public.expenses
  for each row execute function public.set_group_from_car();

create or replace function public.check_settlement_members()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_member_of(new.group_id, new.from_user) and public.is_member_of(new.group_id, new.to_user)) then
    raise exception 'Le persone indicate devono far parte del gruppo';
  end if;
  return new;
end;
$$;

create trigger settlements_check_members before insert or update on public.settlements
  for each row execute function public.check_settlement_members();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.cars enable row level security;
alter table public.trips enable row level security;
alter table public.expenses enable row level security;
alter table public.settlements enable row level security;

-- Profili: vedo il mio e quelli di chi condivide un gruppo con me
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.group_members me
      join public.group_members other on other.group_id = me.group_id
      where me.user_id = auth.uid() and other.user_id = profiles.id
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Gruppi: creazione/ingresso via RPC
create policy groups_select on public.groups for select to authenticated
  using (public.is_group_member(id));
create policy groups_update on public.groups for update to authenticated
  using (public.is_group_admin(id)) with check (public.is_group_admin(id));

create policy members_select on public.group_members for select to authenticated
  using (public.is_group_member(group_id));
-- Si può uscire da un gruppo; un admin può rimuovere membri
create policy members_delete on public.group_members for delete to authenticated
  using (user_id = auth.uid() or public.is_group_admin(group_id));
create policy members_update on public.group_members for update to authenticated
  using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));

-- Auto: tutti i membri vedono, gli admin gestiscono
create policy cars_select on public.cars for select to authenticated
  using (public.is_group_member(group_id));
create policy cars_insert on public.cars for insert to authenticated
  with check (public.is_group_admin(group_id));
create policy cars_update on public.cars for update to authenticated
  using (public.is_group_admin(group_id)) with check (public.is_group_admin(group_id));
create policy cars_delete on public.cars for delete to authenticated
  using (public.is_group_admin(group_id));

-- Viaggi / spese / rimborsi: ogni membro può registrare (anche per conto di altri);
-- modifica e cancellazione a chi ha creato il record o agli admin.
create policy trips_select on public.trips for select to authenticated
  using (public.is_group_member(group_id));
create policy trips_insert on public.trips for insert to authenticated
  with check (created_by = auth.uid()
    and exists (select 1 from public.cars c where c.id = car_id and public.is_group_member(c.group_id)));
create policy trips_update on public.trips for update to authenticated
  using (public.is_group_member(group_id) and (created_by = auth.uid() or user_id = auth.uid() or public.is_group_admin(group_id)))
  with check (public.is_group_member(group_id));
create policy trips_delete on public.trips for delete to authenticated
  using (created_by = auth.uid() or public.is_group_admin(group_id));

create policy expenses_select on public.expenses for select to authenticated
  using (public.is_group_member(group_id));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (created_by = auth.uid()
    and exists (select 1 from public.cars c where c.id = car_id and public.is_group_member(c.group_id)));
create policy expenses_update on public.expenses for update to authenticated
  using (created_by = auth.uid() or public.is_group_admin(group_id))
  with check (public.is_group_member(group_id));
create policy expenses_delete on public.expenses for delete to authenticated
  using (created_by = auth.uid() or public.is_group_admin(group_id));

create policy settlements_select on public.settlements for select to authenticated
  using (public.is_group_member(group_id));
create policy settlements_insert on public.settlements for insert to authenticated
  with check (created_by = auth.uid() and public.is_group_member(group_id));
create policy settlements_delete on public.settlements for delete to authenticated
  using (created_by = auth.uid() or public.is_group_admin(group_id));

grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: le modifiche arrivano subito a tutti i membri (nel rispetto della RLS)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.trips, public.expenses, public.settlements, public.cars, public.group_members;
