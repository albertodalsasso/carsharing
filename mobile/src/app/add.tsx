import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Field, Screen, Title } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

/** Operazioni una tantum: aggiungere la propria auto o entrare in una condivisa */
export default function AddScreen() {
  const [name, setName] = useState('');
  const [plate, setPlate] = useState('');
  const [km, setKm] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const initialKm = km.trim() === '' ? 0 : Number(km);

  // Chiude questa schermata e apre l'auto
  const openCar = (g: Group) => router.replace({ pathname: '/group/[id]', params: { id: g.id } });

  const create = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('create_car', {
      p_name: name.trim(),
      p_plate: plate.trim(),
      p_initial_km: initialKm,
    });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per aggiungere un’auto serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    openCar(data as Group);
  };

  const join = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('join_group', { p_code: code.trim() });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per entrare con un codice serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    openCar(data as Group);
  };

  return (
    <Screen>
      <Card>
        <Title>Entra con un codice</Title>
        <Body muted>Chi condivide un’auto con te può mandarti il suo codice invito.</Body>
        <Field
          label="Codice invito"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          placeholder="es. 3FA9C21B"
        />
        <Button title="Entra" onPress={join} disabled={code.trim().length < 4} loading={busy} />
      </Card>

      <Card>
        <Title>Aggiungi la tua auto</Title>
        <Field label="Nome" value={name} onChangeText={setName} placeholder="es. Panda grigia" />
        <Field label="Targa (facoltativa)" value={plate} onChangeText={setPlate} autoCapitalize="characters" />
        <Field
          label="Km attuali"
          value={km}
          onChangeText={setKm}
          keyboardType="number-pad"
          hint="Lettura del contachilometri di oggi: serve a proporre i km del primo viaggio."
        />
        <Button
          title="Aggiungi auto"
          variant="secondary"
          onPress={create}
          disabled={!name.trim() || !Number.isInteger(initialKm) || initialKm < 0}
          loading={busy}
        />
      </Card>
    </Screen>
  );
}
