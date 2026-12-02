-- Funzione minima chiamata da GitHub Actions due volte a settimana
-- (.github/workflows/supabase-keepalive.yml) per evitare che il progetto
-- gratuito venga messo in pausa per inattività. Non legge né scrive dati.

create or replace function public.keepalive()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

revoke execute on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;
