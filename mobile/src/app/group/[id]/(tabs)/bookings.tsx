import { router } from 'expo-router';
import { Alert, RefreshControl, ScrollView } from 'react-native';
import { SyncStatus } from '@/components/sync-status';
import { Body, Button, Card, Loading, Row, Title, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { formatRange } from '@/lib/booking';
import { useGroup } from '@/lib/group-data';
import { deleteRow } from '@/lib/outbox';
import type { Booking } from '@/lib/types';

export default function Bookings() {
  const t = useTheme();
  const g = useGroup();
  const me = useAuth().session?.user.id;
  if (g.loading && !g.group) return <Loading />;
  const groupId = g.group?.id;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';
  const now = new Date();

  const cancel = (b: Booking) =>
    Alert.alert('Annullare la prenotazione?', `${g.memberName(b.user_id)} · ${formatRange(b.starts_at, b.ends_at, now)}`, [
      { text: 'No', style: 'cancel' },
      {
        text: 'Annulla prenotazione',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteRow(groupId!, 'bookings', b.id);
          } catch (e) {
            Alert.alert('Errore', (e as Error).message);
          }
        },
      },
    ]);

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={g.refresh} />}
    >
      <SyncStatus />
      <Button
        title="+ Prenota"
        onPress={() => router.push({ pathname: '/group/[id]/booking', params: { id: groupId! } })}
        disabled={!g.car}
      />
      {g.bookings.length === 0 && <Body muted>Nessuna prenotazione in programma.</Body>}
      {g.bookings.map((b) => {
        const running = new Date(b.starts_at) <= now;
        const canCancel = b.created_by === me || b.user_id === me || isAdmin;
        return (
          <Card key={b.id}>
            <Row>
              <Title>
                {g.memberName(b.user_id)}
                {b.user_id === me ? ' (tu)' : ''}
              </Title>
              {running && <Body style={{ color: t.positive, fontWeight: '600' }}>In corso</Body>}
            </Row>
            <Body>{formatRange(b.starts_at, b.ends_at, now)}</Body>
            {b.note ? <Body muted>{b.note}</Body> : null}
            {b.pending ? <Body muted>⏳ in attesa di invio</Body> : null}
            {canCancel && <Button title="Annulla prenotazione" variant="secondary" onPress={() => cancel(b)} />}
          </Card>
        );
      })}
    </ScrollView>
  );
}
