import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Share } from 'react-native';
import { Body, Button, Card, Field, Loading, Row, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { removeCache } from '@/lib/cache';
import { useGroup } from '@/lib/group-data';
import { clearGroup, updateRow } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

export default function Settings() {
  const g = useGroup();
  const me = useAuth().session?.user.id;
  // null finché l'utente non modifica il campo: si mostra il nome attuale
  const [name, setName] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!g.group) return <Loading />;
  const group = g.group;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';
  const newName = (name ?? group.name).trim();

  const rename = async () => {
    setSaving(true);
    const { data, error, status } = await supabase.from('groups').update({ name: newName }).eq('id', group.id).select('id');
    setSaving(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per rinominare il gruppo serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    if (!data?.length) return Alert.alert('Non consentito', 'Solo un amministratore può rinominare il gruppo.');
    setName(null);
    await g.refresh();
  };

  const remove = () =>
    Alert.alert(
      `Eliminare "${group.name}"?`,
      'Verranno cancellati per tutti i partecipanti auto, viaggi, spese e rimborsi del gruppo. Non si può annullare.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            const { data, error, status } = await supabase.from('groups').delete().eq('id', group.id).select('id');
            if (status === 0) return Alert.alert('Sei offline', 'Per eliminare il gruppo serve la connessione.');
            if (error) return Alert.alert('Errore', error.message);
            if (!data?.length) return Alert.alert('Non consentito', 'Solo un amministratore può eliminare il gruppo.');
            clearGroup(group.id);
            if (me) removeCache(me, `group:${group.id}`);
            router.dismissTo('/');
          },
        },
      ],
    );

  const invite = () =>
    Share.share({
      message: `Entra nel gruppo "${group.name}" su Auto di Famiglia con il codice invito: ${group.invite_code}`,
    });

  const setArchived = async (carId: string, archived: boolean) => {
    try {
      await updateRow(group.id, 'cars', carId, { archived });
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    }
  };

  const leave = () =>
    Alert.alert('Uscire dal gruppo?', 'I tuoi viaggi e le tue spese restano nello storico del gruppo.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Esci',
        style: 'destructive',
        onPress: async () => {
          const { error, status } = await supabase.from('group_members').delete().eq('group_id', group.id).eq('user_id', me!);
          if (status === 0) Alert.alert('Sei offline', 'Per uscire dal gruppo serve la connessione.');
          else if (error) Alert.alert('Errore', error.message);
          else router.dismissTo('/');
        },
      },
    ]);

  return (
    <Screen>
      {isAdmin && (
        <Card>
          <Title>Nome del gruppo</Title>
          <Field label="Nome" value={name ?? group.name} onChangeText={setName} maxLength={60} />
          <Button
            title="Salva nome"
            variant="secondary"
            onPress={rename}
            loading={saving}
            disabled={!newName || newName === group.name}
          />
        </Card>
      )}

      <Card>
        <Title>Invita</Title>
        <Body>
          Codice invito: <Body style={{ fontWeight: '700', letterSpacing: 2 }}>{group.invite_code}</Body>
        </Body>
        <Button title="Condividi codice" variant="secondary" onPress={invite} />
      </Card>

      <Card>
        <Title>Auto</Title>
        {g.cars.length === 0 && <Body muted>Nessuna auto.</Body>}
        {g.cars.map((c) => (
          <Row key={c.id}>
            <Body muted={c.archived}>
              {c.name}
              {c.plate ? ` · ${c.plate}` : ''}
              {c.archived ? ' (archiviata)' : ''}
            </Body>
            {isAdmin && (
              <Button
                title={c.archived ? 'Ripristina' : 'Archivia'}
                variant="secondary"
                onPress={() => setArchived(c.id, !c.archived)}
              />
            )}
          </Row>
        ))}
        {isAdmin ? (
          <Button title="+ Aggiungi auto" onPress={() => router.push({ pathname: '/group/[id]/car', params: { id: group.id } })} />
        ) : (
          <Body muted>Solo gli amministratori possono aggiungere auto.</Body>
        )}
      </Card>

      <Card>
        <Title>Partecipanti</Title>
        {g.members.map((m) => (
          <Row key={m.user_id}>
            <Body>
              {m.display_name}
              {m.user_id === me ? ' (tu)' : ''}
            </Body>
            <Body muted>{m.role === 'admin' ? 'Amministratore' : 'Membro'}</Body>
          </Row>
        ))}
      </Card>

      <Button title="Esci dal gruppo" variant="danger" onPress={leave} />
      {isAdmin && <Button title="Elimina gruppo" variant="danger" onPress={remove} />}
    </Screen>
  );
}
