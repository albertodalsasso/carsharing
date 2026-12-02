import { Alert, View } from 'react-native';
import { Body, Button, Card, Notice, Row, Title } from '@/components/ui';
import { useGroup } from '@/lib/group-data';
import type { PendingOp } from '@/lib/offline';
import { discard, flush, retry } from '@/lib/outbox';

const TABLE_LABEL: Record<PendingOp['table'], string> = {
  trips: 'Viaggio',
  expenses: 'Spesa',
  settlements: 'Rimborso',
  cars: 'Auto',
  bookings: 'Prenotazione',
};
const KIND_LABEL: Record<PendingOp['kind'], string> = {
  insert: 'nuovo',
  update: 'modifica',
  delete: 'eliminazione',
};

const time = (iso: string) =>
  new Date(iso).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Stato della sincronizzazione: offline, movimenti in attesa, movimenti rifiutati. */
export function SyncStatus() {
  const g = useGroup();
  const pending = g.pendingOps.length;

  return (
    <>
      {!g.online && (
        <Notice>
          Sei offline{g.fetchedAt ? ` · dati aggiornati al ${time(g.fetchedAt)}` : ''}. Puoi continuare a registrare
          viaggi e spese: verranno inviati appena torna la connessione.
        </Notice>
      )}
      {pending > 0 && (
        <Card>
          <Row>
            <Body>
              ⏳ {pending === 1 ? '1 movimento in attesa' : `${pending} movimenti in attesa`} di invio
            </Body>
          </Row>
          <Button title="Invia ora" variant="secondary" onPress={() => void flush()} />
        </Card>
      )}
      {g.failedOps.map((op) => (
        <Card key={op.id}>
          <Title>⚠️ Non inviato</Title>
          <Body>
            {TABLE_LABEL[op.table]} ({KIND_LABEL[op.kind]}) del {time(op.createdAt)}
          </Body>
          <Body muted>{op.error}</Body>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button title="Riprova" variant="secondary" onPress={() => retry(op.id)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Scarta"
                variant="danger"
                onPress={() =>
                  Alert.alert('Scartare il movimento?', 'Verrà eliminato dal telefono e non sarà inviato.', [
                    { text: 'Annulla', style: 'cancel' },
                    { text: 'Scarta', style: 'destructive', onPress: () => discard(op.id) },
                  ])
                }
              />
            </View>
          </View>
        </Card>
      ))}
    </>
  );
}
