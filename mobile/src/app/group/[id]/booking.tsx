import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { DateTimeField } from '@/components/date-time-field';
import { Body, Button, Card, Chips, Field, Loading, Notice, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { approvers, conflicts, formatRange, hhmm } from '@/lib/booking';
import { useGroup } from '@/lib/group-data';
import { insertRow } from '@/lib/outbox';

export default function BookingScreen() {
  const g = useGroup();
  if (g.loading && !g.car) return <Loading />;
  if (!g.car) {
    return (
      <Screen>
        <Notice>{g.error ?? 'Servono la connessione e un primo caricamento per prenotare questa auto.'}</Notice>
        <Button title="Riprova" variant="secondary" onPress={g.refresh} />
      </Screen>
    );
  }
  return <BookingForm />;
}

function BookingForm() {
  const g = useGroup();
  const car = g.car!;
  const me = useAuth().session!.user.id;
  const now = useMemo(() => new Date(), []);

  // Proposta: dalla prossima ora piena, per due ore
  const [who, setWho] = useState(me);
  const [start, setStart] = useState(() => {
    const d = new Date(now);
    d.setHours(d.getHours() + 1, 0, 0, 0);
    return d;
  });
  const [end, setEnd] = useState(() => new Date(start.getTime() + 2 * 3_600_000));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  // Spostando l'inizio, la fine si sposta insieme e la durata resta uguale
  const changeStart = (d: Date) => {
    setEnd(new Date(end.getTime() + (d.getTime() - start.getTime())));
    setStart(d);
  };

  const orderOk = end > start;
  // Si può prenotare da adesso in poi (con qualche minuto di tolleranza)
  const futureOk = start.getTime() >= now.getTime() - 10 * 60_000;
  const clash = orderOk ? conflicts(g.bookings, car.id, start, end) : [];
  const valid = orderOk && futureOk && clash.length === 0;

  const save = async () => {
    setBusy(true);
    try {
      await insertRow(g.group!.id, 'bookings', {
        car_id: car.id,
        user_id: who,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        note: note.trim() || null,
      });
      router.back();
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Chi riceverà la richiesta di approvazione
  const toApprove = car.approval_hours > 0 ? approvers({ created_by: me, user_id: who }, g.members.map((m) => m.user_id)) : [];
  const members = g.members.map((m) => ({ value: m.user_id, label: m.user_id === me ? `${m.display_name} (tu)` : m.display_name }));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  return (
    <Screen>
      <Card>
        <Title>{car.name}</Title>
        <Chips label="Per chi" value={who} onChange={setWho} options={members} />
      </Card>

      <Card>
        <DateTimeField label="Dal" value={start} onChange={changeStart} minimumDate={today} />
        <DateTimeField label="Al" value={end} onChange={setEnd} minimumDate={start} />
        {orderOk && <Body muted>{formatRange(start.toISOString(), end.toISOString(), now)}</Body>}
        {!orderOk && <Notice>La fine deve essere dopo l’inizio.</Notice>}
        {!futureOk && <Notice>L’inizio è già passato (adesso sono le {hhmm(now)}).</Notice>}
        {clash.map((c) => (
          <Notice key={c.id}>
            Già prenotata da {g.memberName(c.user_id)} {formatRange(c.starts_at, c.ends_at, now)}.
          </Notice>
        ))}
      </Card>

      <Card>
        {toApprove.length > 0 && (
          <Body muted>
            {toApprove.map(g.memberName).join(', ')} {toApprove.length === 1 ? 'riceverà' : 'riceveranno'} una notifica e{' '}
            {toApprove.length === 1 ? 'potrà' : 'potranno'} rifiutarla entro {car.approval_hours === 1 ? '1 ora' : `${car.approval_hours} ore`}{' '}
            (al massimo fino all’inizio). Senza rifiuti vale come approvata.
          </Body>
        )}
        <Field label="Nota (facoltativa)" value={note} onChangeText={setNote} placeholder="es. gita al lago" />
        <Button title="Prenota" onPress={save} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
