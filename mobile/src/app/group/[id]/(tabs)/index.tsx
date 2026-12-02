import { router } from 'expo-router';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { SyncStatus } from '@/components/sync-status';
import { Body, Button, Card, Loading, Notice, Row, Title, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { currentOrNext, effectiveStatus, formatRange } from '@/lib/booking';
import { formatEuro } from '@/lib/settlement';

const km = (n: number) => `${n.toLocaleString('it-IT')} km`;

export default function Dashboard() {
  const t = useTheme();
  const g = useGroup();
  const me = useAuth().session?.user.id;
  if (g.loading && !g.group) return <Loading />;
  if (!g.group) {
    return (
      <View style={{ padding: 16, gap: 12 }}>
        <Notice>{g.error ?? 'Servono la connessione e un primo caricamento per vedere questa auto.'}</Notice>
        <Button title="Riprova" variant="secondary" onPress={g.refresh} />
      </View>
    );
  }

  const groupId = g.group!.id;
  const car = g.car;
  const open = car ? g.openTrip(car.id) : undefined;
  const mine = open && open.user_id === me;
  const now = new Date();
  // Prenotazione in corso, altrimenti la prossima (le rifiutate non contano)
  const booking = car ? currentOrNext(g.bookings, car.id, now) : undefined;

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 12 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={g.refresh} />}
    >
      <SyncStatus />
      {g.error && <Notice>{g.error}</Notice>}

      {/* Stato auto */}
      {!car && <Notice>Quest’auto non è più disponibile.</Notice>}
      {car && (
        <Card>
          <Row>
            <Title>{car.name}</Title>
            <Body muted>{car.plate ?? ''}</Body>
          </Row>
          <Body muted>
            {open
              ? `In uso da ${g.memberName(open.user_id)} · partenza ${km(open.start_km)}`
              : `Libera · ultimo km ${km(g.lastKm(car.id))}`}
            {open?.pending ? ' · ⏳ in attesa di invio' : ''}
          </Body>
          {booking && (
            <Body muted>
              📅 Prenotata da {booking.user_id === me ? 'te' : g.memberName(booking.user_id)} ·{' '}
              {formatRange(booking.starts_at, booking.ends_at, now)}
              {effectiveStatus(booking, now) === 'pending' ? ' · da approvare' : ''}
            </Body>
          )}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button
                title={open ? (mine ? 'Termina viaggio' : 'Chiudi viaggio in corso') : 'Inizia viaggio'}
                variant={open ? 'primary' : 'secondary'}
                onPress={() => router.push({ pathname: '/group/[id]/trip', params: { id: groupId } })}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Prenota"
                variant="secondary"
                onPress={() => router.push({ pathname: '/group/[id]/booking', params: { id: groupId } })}
              />
            </View>
          </View>
        </Card>
      )}

      <Button
        title="+ Aggiungi spesa"
        onPress={() => router.push({ pathname: '/group/[id]/expense', params: { id: groupId } })}
        disabled={!car}
      />

      {/* Conguaglio */}
      <Card>
        <Title>Conguaglio</Title>
        <Body muted>Le spese dell’auto sono divise in proporzione ai km percorsi da ciascuno.</Body>
        {g.result.members.map((m) => {
          const color = m.balanceCents > 0 ? t.positive : m.balanceCents < 0 ? t.negative : t.muted;
          return (
            <View key={m.userId} style={{ paddingVertical: 6, borderTopWidth: 1, borderTopColor: t.border }}>
              <Row>
                <Body style={{ fontWeight: '600' }}>
                  {g.memberName(m.userId)}
                  {m.userId === me ? ' (tu)' : ''}
                </Body>
                <Text style={{ color, fontWeight: '700', fontSize: 16 }}>
                  {m.balanceCents > 0 ? '+' : ''}
                  {formatEuro(m.balanceCents)}
                </Text>
              </Row>
              <Body muted style={{ fontSize: 13 }}>
                {km(m.km)} · pagato {formatEuro(m.paidCents)} · quota {formatEuro(m.shareCents)}
                {m.settlementsSentCents || m.settlementsReceivedCents
                  ? ` · rimborsi ${formatEuro(m.settlementsSentCents - m.settlementsReceivedCents)}`
                  : ''}
              </Body>
            </View>
          );
        })}
      </Card>

      {/* Pagamenti suggeriti */}
      <Card>
        <Title>Per pareggiare</Title>
        {g.result.transfers.length === 0 ? (
          <Body muted>Tutti in pari 🎉</Body>
        ) : (
          g.result.transfers.map((tr) => (
            <View key={`${tr.from}-${tr.to}`} style={{ gap: 6, paddingVertical: 4 }}>
              <Body>
                <Text style={{ fontWeight: '600' }}>{g.memberName(tr.from)}</Text> dà{' '}
                <Text style={{ fontWeight: '700' }}>{formatEuro(tr.amountCents)}</Text> a{' '}
                <Text style={{ fontWeight: '600' }}>{g.memberName(tr.to)}</Text>
              </Body>
              <Button
                title="Segna come pagato"
                variant="secondary"
                onPress={() =>
                  router.push({
                    pathname: '/group/[id]/settle',
                    params: { id: groupId, from: tr.from, to: tr.to, amount: (tr.amountCents / 100).toFixed(2) },
                  })
                }
              />
            </View>
          ))
        )}
      </Card>

      {/* Statistiche per auto */}
      {g.result.cars.map((c) => {
        const gaps = g.gaps(c.carId);
        const missing = gaps.reduce((s, x) => s + x.toKm - x.fromKm, 0);
        return (
          <Card key={c.carId}>
            <Title>Statistiche</Title>
            <Body>
              {km(c.totalKm)} registrati · spese {formatEuro(c.totalExpensesCents)}
            </Body>
            {c.costPerKm != null && <Body muted>Costo medio: {c.costPerKm.toFixed(3).replace('.', ',')} €/km</Body>}
            {c.equalSplitFallback && (
              <Notice>Nessun km registrato: per ora le spese sono divise in parti uguali tra tutti.</Notice>
            )}
            {missing > 0 && (
              <Notice>
                {km(missing)} non attribuiti a nessuno (letture mancanti tra{' '}
                {gaps.map((x) => `${x.fromKm}–${x.toKm}`).join(', ')}). Le spese sono divise solo sui km registrati.
              </Notice>
            )}
          </Card>
        );
      })}
    </ScrollView>
  );
}
