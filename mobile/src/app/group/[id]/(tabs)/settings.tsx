import { router } from 'expo-router';
import { Alert, Share } from 'react-native';
import { Body, Button, Card, Loading, Row, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { updateRow } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

export default function Settings() {
  const g = useGroup();
  const me = useAuth().session?.user.id;
  if (!g.group) return <Loading />;
  const group = g.group;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';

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
    </Screen>
  );
}
