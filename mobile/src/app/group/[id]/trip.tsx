import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Chips, Field, Notice, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { deleteRow, insertRow, updateRow } from '@/lib/outbox';

type Mode = 'start' | 'full';

const confirm = (title: string, msg: string) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(title, msg, [
      { text: 'Annulla', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Conferma', onPress: () => resolve(true) },
    ]),
  );

const parseKm = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN);

export default function TripScreen() {
  const { carId: initialCar } = useLocalSearchParams<{ carId?: string }>();
  const g = useGroup();
  const me = useAuth().session!.user.id;
  const cars = g.cars.filter((c) => !c.archived);
  const [carId, setCarId] = useState<string | null>(initialCar ?? cars[0]?.id ?? null);
  const open = carId ? g.openTrip(carId) : undefined;
  const last = carId ? g.lastKm(carId) : 0;

  const [mode, setMode] = useState<Mode>('start');
  const [driver, setDriver] = useState<string>(me);
  const [startKm, setStartKm] = useState(String(last || ''));
  const [endKm, setEndKm] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const selectCar = (id: string) => {
    setCarId(id);
    setStartKm(String(g.lastKm(id) || ''));
    setEndKm('');
  };

  const groupId = g.group!.id;
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      router.back();
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // ---- Chiusura di un viaggio aperto ----
  if (open) {
    const end = parseKm(endKm);
    const closeTrip = async () => {
      if (end - open.start_km > 2000 && !(await confirm('Controlla i km', `Risultano ${end - open.start_km} km: confermi?`))) return;
      await run(() =>
        updateRow(groupId, 'trips', open.id, {
          end_km: end,
          ended_at: new Date().toISOString(),
          note: note.trim() || open.note,
        }),
      );
    };
    const cancelTrip = async () => {
      if (!(await confirm('Annulla viaggio', 'Il viaggio aperto verrà eliminato.'))) return;
      await run(() => deleteRow(groupId, 'trips', open.id));
    };
    return (
      <Screen>
        <Card>
          <Title>{g.carName(open.car_id)}</Title>
          <Body>
            Viaggio di {g.memberName(open.user_id)} partito da {open.start_km.toLocaleString('it-IT')} km
          </Body>
          <Field
            label="Km finali (contachilometri)"
            value={endKm}
            onChangeText={setEndKm}
            keyboardType="number-pad"
            autoFocus
          />
          {Number.isFinite(end) && end >= open.start_km && (
            <Body muted>Percorsi: {(end - open.start_km).toLocaleString('it-IT')} km</Body>
          )}
          {Number.isFinite(end) && end < open.start_km && (
            <Notice>I km finali non possono essere inferiori a quelli di partenza.</Notice>
          )}
          <Field label="Nota (facoltativa)" value={note} onChangeText={setNote} />
          <Button title="Termina viaggio" onPress={closeTrip} loading={busy} disabled={!(end >= open.start_km)} />
          <Button title="Annulla viaggio" variant="danger" onPress={cancelTrip} />
        </Card>
      </Screen>
    );
  }

  // ---- Nuovo viaggio ----
  const start = parseKm(startKm);
  const end = parseKm(endKm);
  const valid = carId && Number.isFinite(start) && (mode === 'start' || (Number.isFinite(end) && end >= start));

  const save = async () => {
    if (!carId) return;
    if (last > 0 && start < last) {
      if (!(await confirm('Km inferiori all’ultima lettura', `L’ultima lettura registrata è ${last} km. Confermi ${start}?`))) return;
    } else if (last > 0 && start > last) {
      const ok = await confirm(
        'Km mancanti',
        `Dall’ultima lettura (${last}) mancano ${start - last} km non registrati da nessuno. Salvare comunque?`,
      );
      if (!ok) return;
    }
    const now = new Date().toISOString();
    await run(() =>
      insertRow(groupId, 'trips', {
        car_id: carId,
        user_id: driver,
        start_km: start,
        end_km: mode === 'full' ? end : null,
        started_at: now,
        ended_at: mode === 'full' ? now : null,
        note: note.trim() || null,
      }),
    );
  };

  return (
    <Screen>
      <Card>
        <Chips label="Auto" value={carId} onChange={selectCar} options={cars.map((c) => ({ value: c.id, label: c.name }))} />
        <Chips<Mode>
          label="Tipo"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'start', label: 'Parto ora' },
            { value: 'full', label: 'Viaggio già fatto' },
          ]}
        />
        <Chips
          label="Chi guida"
          value={driver}
          onChange={setDriver}
          options={g.members.map((m) => ({ value: m.user_id, label: m.user_id === me ? `${m.display_name} (tu)` : m.display_name }))}
        />
        <Field
          label="Km iniziali"
          value={startKm}
          onChangeText={setStartKm}
          keyboardType="number-pad"
          hint={last > 0 ? `Ultima lettura: ${last.toLocaleString('it-IT')} km` : undefined}
        />
        {mode === 'full' && (
          <Field label="Km finali" value={endKm} onChangeText={setEndKm} keyboardType="number-pad" />
        )}
        <Field label="Nota (facoltativa)" value={note} onChangeText={setNote} placeholder="es. spesa al supermercato" />
        <Button title={mode === 'start' ? 'Inizia viaggio' : 'Salva viaggio'} onPress={save} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
