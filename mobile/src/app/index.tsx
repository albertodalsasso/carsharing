import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable } from 'react-native';
import { Body, Button, Card, Field, Notice, Row, Screen, Title, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { clearCache, readCache, writeCache } from '@/lib/cache';
import { clearUser, setOnline, unsentCount } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

/** Una condivisione con la sua auto (nel database: un gruppo con una sola auto) */
type SharedCar = Group & { cars: { name: string; plate: string | null }[] };

const CACHE_KEY = 'shared-cars';

export default function Cars() {
  const t = useTheme();
  const userId = useAuth().session!.user.id;
  const [cars, setCars] = useState<SharedCar[] | null>(() => readCache<SharedCar[]>(userId, CACHE_KEY));
  const [offline, setOffline] = useState(false);
  const [newName, setNewName] = useState('');
  const [plate, setPlate] = useState('');
  const [km, setKm] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const initialKm = km.trim() === '' ? 0 : Number(km);

  const load = useCallback(async () => {
    const { data, error, status } = await supabase
      .from('groups')
      .select('id, name, invite_code, created_by, cars(name, plate)')
      .order('created_at');
    if (status === 0) {
      // Offline: resta la lista salvata sul telefono
      setOffline(true);
      setOnline(false);
      setCars((c) => c ?? []);
      return;
    }
    setOffline(false);
    setOnline(true);
    if (error) return Alert.alert('Errore', error.message);
    setCars((data ?? []) as SharedCar[]);
    writeCache(userId, CACHE_KEY, data);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const open = (g: Group) => router.push({ pathname: '/group/[id]', params: { id: g.id } });

  const create = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('create_car', {
      p_name: newName.trim(),
      p_plate: plate.trim(),
      p_initial_km: initialKm,
    });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per aggiungere un’auto serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    setNewName('');
    setPlate('');
    setKm('');
    open(data as Group);
  };

  const join = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('join_group', { p_code: code.trim() });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per entrare con un codice serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    setCode('');
    open(data as Group);
  };

  const signOut = () => {
    const doSignOut = async () => {
      clearUser(userId);
      clearCache(userId);
      await supabase.auth.signOut();
    };
    const unsent = unsentCount(userId);
    if (unsent === 0) return void doSignOut();
    Alert.alert(
      'Movimenti non inviati',
      `Hai ${unsent === 1 ? '1 movimento' : `${unsent} movimenti`} non ancora arrivati al server. Se esci, andranno persi.`,
      [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Esci comunque', style: 'destructive', onPress: () => void doSignOut() },
      ],
    );
  };

  return (
    <Screen>
      {offline && <Notice>Sei offline: vedi le auto salvate sul telefono.</Notice>}
      {cars?.map((c) => (
        <Pressable key={c.id} onPress={() => open(c)} accessibilityRole="button">
          <Card>
            <Row>
              <Title>{c.cars[0]?.name ?? c.name}</Title>
              <Body muted>
                {c.cars[0]?.plate ? `${c.cars[0].plate}  ` : ''}›
              </Body>
            </Row>
          </Card>
        </Pressable>
      ))}
      {cars && cars.length === 0 && (
        <Body muted>Non condividi ancora nessuna auto. Aggiungi la tua o entra con il codice invito che ti hanno mandato.</Body>
      )}

      <Card>
        <Title>Nuova auto</Title>
        <Field label="Nome" value={newName} onChangeText={setNewName} placeholder="es. Panda grigia" />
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
          onPress={create}
          disabled={!newName.trim() || !Number.isInteger(initialKm) || initialKm < 0}
          loading={busy}
        />
      </Card>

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
        <Button title="Entra" onPress={join} disabled={code.trim().length < 4} loading={busy} variant="secondary" />
      </Card>

      <Pressable onPress={signOut} accessibilityRole="button">
        <Body style={{ color: t.primary, textAlign: 'center', paddingVertical: 12 }}>Esci</Body>
      </Pressable>
    </Screen>
  );
}
