import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { SyncStatus } from '@/components/sync-status';
import { Body, Button, Card, Field, Loading, Row, Title, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { canRespond, effectiveStatus, formatRange, hhmm, dayLabel, timeLeft, waitingFor } from '@/lib/booking';
import { useGroup } from '@/lib/group-data';
import { friendlyError } from '@/lib/offline';
import { deleteRow } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';
import type { Booking } from '@/lib/types';

export default function Bookings() {
  const t = useTheme();
  const g = useGroup();
  const me = useAuth().session?.user.id;
  const [busy, setBusy] = useState<string | null>(null);
  // Prenotazione che si sta rifiutando e motivo scritto finora
  const [rejecting, setRejecting] = useState<{ id: string; reason: string } | null>(null);
  if (g.loading && !g.group) return <Loading />;
  const groupId = g.group?.id;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';
  const memberIds = g.members.map((m) => m.user_id);
  const now = new Date();
  const name = (id: string) => (id === me ? 'te' : g.memberName(id));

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

  // Approvare o rifiutare serve la connessione: decide il server, che controlla la scadenza
  const respond = async (b: Booking, approve: boolean, reason?: string) => {
    setBusy(b.id);
    try {
      const { error, status } = await supabase.rpc('respond_booking', {
        p_booking: b.id,
        p_approve: approve,
        p_reason: reason ?? null,
      });
      if (status === 0) Alert.alert('Sei offline', 'Per rispondere a una prenotazione serve la connessione.');
      else if (error) Alert.alert('Non è stato possibile', friendlyError(error.message));
      else if (!approve) setRejecting(null);
      await g.refresh();
    } finally {
      setBusy(null);
    }
  };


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
        const status = effectiveStatus(b, now);
        const running = status !== 'rejected' && new Date(b.starts_at) <= now;
        const canCancel = b.created_by === me || b.user_id === me || isAdmin;
        const waiting = waitingFor(b, memberIds);
        // ?? []: prenotazioni salvate sul telefono prima dell'approvazione
        const approvedByMe = !!me && (b.approved_by ?? []).includes(me);
        const deadline = b.approval_deadline ? new Date(b.approval_deadline) : null;
        return (
          <Card key={b.id}>
            <Row>
              <Title>
                {g.memberName(b.user_id)}
                {b.user_id === me ? ' (tu)' : ''}
              </Title>
              {status === 'rejected' ? (
                <Body style={{ color: t.negative, fontWeight: '600' }}>Rifiutata</Body>
              ) : status === 'pending' ? (
                <Body style={{ color: t.warning, fontWeight: '600' }}>Da approvare</Body>
              ) : running ? (
                <Body style={{ color: t.positive, fontWeight: '600' }}>In corso</Body>
              ) : null}
            </Row>
            <Body style={status === 'rejected' ? { textDecorationLine: 'line-through' } : undefined}>
              {formatRange(b.starts_at, b.ends_at, now)}
            </Body>
            {b.created_by && b.created_by !== b.user_id ? <Body muted>Prenotata da {name(b.created_by)}</Body> : null}
            {b.note ? <Body muted>{b.note}</Body> : null}

            {status === 'pending' && !b.pending && deadline && (
              <Body muted>
                Se nessuno la rifiuta entro {dayLabel(deadline, now)} alle {hhmm(deadline)} ({timeLeft(b.approval_deadline!, now)}) vale
                come approvata.
                {waiting.length > 0 ? ` In attesa di: ${waiting.map(name).join(', ')}.` : ''}
              </Body>
            )}
            {status === 'rejected' && (
              <Body muted>
                Rifiutata da {b.rejected_by ? name(b.rejected_by) : 'un ex partecipante'}
                {b.rejection_reason ? `: “${b.rejection_reason}”` : '.'}
              </Body>
            )}
            {b.pending ? <Body muted>⏳ in attesa di invio: gli altri riceveranno la richiesta di approvazione appena arriva</Body> : null}

            {me && canRespond(b, me, memberIds, now) && rejecting?.id === b.id && (
              <>
                <Field
                  label="Motivo del rifiuto"
                  value={rejecting.reason}
                  onChangeText={(reason) => setRejecting({ id: b.id, reason })}
                  placeholder="es. mi serve l’auto per andare al lavoro"
                  maxLength={500}
                  multiline
                  autoFocus
                  hint="Lo leggono chi ha prenotato e la persona per cui è la prenotazione. L’auto torna libera in quell’orario."
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button title="Indietro" variant="secondary" onPress={() => setRejecting(null)} disabled={busy === b.id} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button
                      title="Rifiuta"
                      variant="danger"
                      onPress={() => void respond(b, false, rejecting.reason.trim())}
                      loading={busy === b.id}
                      disabled={!rejecting.reason.trim()}
                    />
                  </View>
                </View>
              </>
            )}
            {me && canRespond(b, me, memberIds, now) && rejecting?.id !== b.id && (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={approvedByMe ? 'Approvata ✓' : 'Approva'}
                    onPress={() => void respond(b, true)}
                    loading={busy === b.id}
                    disabled={approvedByMe}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Rifiuta…"
                    variant="danger"
                    onPress={() => setRejecting({ id: b.id, reason: '' })}
                    disabled={busy === b.id}
                  />
                </View>
              </View>
            )}
            {canCancel && (
              <Button
                title={status === 'rejected' ? 'Elimina' : 'Annulla prenotazione'}
                variant="secondary"
                onPress={() => cancel(b)}
              />
            )}
          </Card>
        );
      })}
    </ScrollView>
  );
}
