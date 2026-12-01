import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Button, Card, Field, Screen } from '@/components/ui';
import { useGroup } from '@/lib/group-data';
import { supabase } from '@/lib/supabase';

export default function CarScreen() {
  const g = useGroup();
  const [name, setName] = useState('');
  const [plate, setPlate] = useState('');
  const [km, setKm] = useState('');
  const [busy, setBusy] = useState(false);
  const initialKm = km.trim() === '' ? 0 : Number(km);

  const save = async () => {
    setBusy(true);
    const { error } = await supabase.from('cars').insert({
      group_id: g.group!.id,
      name: name.trim(),
      plate: plate.trim().toUpperCase() || null,
      initial_km: initialKm,
    });
    setBusy(false);
    if (error) Alert.alert('Errore', error.message);
    else router.back();
  };

  return (
    <Screen>
      <Card>
        <Field label="Nome" value={name} onChangeText={setName} placeholder="es. Panda grigia" autoFocus />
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
          onPress={save}
          loading={busy}
          disabled={!name.trim() || !Number.isInteger(initialKm) || initialKm < 0}
        />
      </Card>
    </Screen>
  );
}
