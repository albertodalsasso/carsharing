import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Chips, Field, Loading, Notice, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { atTime, conflicts, dayLabel, dayStart, formatRange, hhmm, parseTime } from '@/lib/booking';
import { useGroup } from '@/lib/group-data';
import { insertRow } from '@/lib/outbox';

/** Quanti giorni in avanti si possono scegliere */
const DAYS = 30;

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
  const nextHour = (now.getHours() + 1) % 24;
  const [who, setWho] = useState(me);
  const [startDay, setStartDay] = useState(String(nextHour === 0 ? 1 : 0));
  const [startTime, setStartTime] = useState(`${String(nextHour).padStart(2, '0')}:00`);
  const [endDay, setEndDay] = useState(String(nextHour === 0 || nextHour >= 22 ? 1 : 0));
  const [endTime, setEndTime] = useState(`${String((nextHour + 2) % 24).padStart(2, '0')}:00`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const days = Array.from({ length: DAYS }, (_, i) => {
    const d = dayStart(now, i);
    const label = dayLabel(d, now);
    return { value: String(i), label: label[0].toUpperCase() + label.slice(1) };
  });

  const sMin = parseTime(startTime);
  const eMin = parseTime(endTime);
  const start = sMin == null ? null : atTime(dayStart(now, Number(startDay)), sMin);
  const end = eMin == null ? null : atTime(dayStart(now, Number(endDay)), eMin);
  const orderOk = start && end && end > start;
  // Si può prenotare da adesso in poi (con qualche minuto di tolleranza)
  const futureOk = start && start.getTime() >= now.getTime() - 10 * 60_000;
  const clash = start && end && orderOk ? conflicts(g.bookings, car.id, start, end) : [];
  const valid = orderOk && futureOk && clash.length === 0;

  const pickStartDay = (v: string) => {
    setStartDay(v);
    if (Number(endDay) < Number(v)) setEndDay(v);
  };

  const save = async () => {
    setBusy(true);
    try {
      await insertRow(g.group!.id, 'bookings', {
        car_id: car.id,
        user_id: who,
        starts_at: start!.toISOString(),
        ends_at: end!.toISOString(),
        note: note.trim() || null,
      });
      router.back();
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const members = g.members.map((m) => ({ value: m.user_id, label: m.user_id === me ? `${m.display_name} (tu)` : m.display_name }));

  return (
    <Screen>
      <Card>
        <Title>{car.name}</Title>
        <Chips label="Per chi" value={who} onChange={setWho} options={members} />
      </Card>

      <Card>
        <Title>Dal</Title>
        <Chips label="Giorno" value={startDay} onChange={pickStartDay} options={days.slice(0, 14)} />
        <Field label="Ora" value={startTime} onChangeText={setStartTime} keyboardType="numbers-and-punctuation" placeholder="es. 8:30" />
      </Card>

      <Card>
        <Title>Al</Title>
        <Chips
          label="Giorno"
          value={endDay}
          onChange={setEndDay}
          options={days.slice(Number(startDay), Number(startDay) + 14)}
        />
        <Field label="Ora" value={endTime} onChangeText={setEndTime} keyboardType="numbers-and-punctuation" placeholder="es. 18:00" />
      </Card>

      <Card>
        {start && end && orderOk && <Body>Prenotazione: {formatRange(start.toISOString(), end.toISOString(), now)}</Body>}
        {(sMin == null || eMin == null) && <Notice>Scrivi l’ora come 8:30 oppure 18.</Notice>}
        {start && end && !orderOk && <Notice>La fine deve essere dopo l’inizio.</Notice>}
        {start && !futureOk && <Notice>L’inizio è già passato (adesso sono le {hhmm(now)}).</Notice>}
        {clash.map((c) => (
          <Notice key={c.id}>
            Già prenotata da {g.memberName(c.user_id)} {formatRange(c.starts_at, c.ends_at, now)}.
          </Notice>
        ))}
        <Field label="Nota (facoltativa)" value={note} onChangeText={setNote} placeholder="es. gita al lago" />
        <Button title="Prenota" onPress={save} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
