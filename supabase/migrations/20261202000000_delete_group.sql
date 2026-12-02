-- Eliminazione di un gruppo da parte di un amministratore.
-- Le tabelle collegate (membri, auto, viaggi, spese, rimborsi) hanno
-- "on delete cascade": con il gruppo se ne va tutto il suo storico.
-- La rinomina non richiede modifiche: groups_update consente già agli admin di aggiornare il gruppo.

grant delete on public.groups to authenticated;

create policy groups_delete on public.groups for delete to authenticated
  using (public.is_group_admin(id));
