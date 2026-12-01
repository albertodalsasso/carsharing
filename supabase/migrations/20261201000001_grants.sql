-- Permessi espliciti sulle tabelle.
-- Alcuni progetti Supabase non concedono più in automatico l'accesso alle nuove
-- tabelle tramite la Data API. Diamo accesso solo agli utenti autenticati:
-- le policy RLS limitano comunque ciascuno ai dati dei propri gruppi.
-- Agli utenti anonimi (anon) non viene concesso nulla.

grant usage on schema public to authenticated;

grant select, update on public.profiles to authenticated;
grant select, update on public.groups to authenticated;
grant select, update, delete on public.group_members to authenticated;
grant select, insert, update, delete on public.cars to authenticated;
grant select, insert, update, delete on public.trips to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, delete on public.settlements to authenticated;

-- Funzioni RPC: solo utenti autenticati
revoke execute on function public.create_group(text) from public, anon;
revoke execute on function public.join_group(text) from public, anon;
grant execute on function public.create_group(text) to authenticated;
grant execute on function public.join_group(text) to authenticated;
