import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable } from 'react-native';
import { Body, Button, Card, Field, Notice, Row, Screen, Title, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { clearCache, readCache, writeCache } from '@/lib/cache';
import { clearUser, setOnline, unsentCount } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

export default function Groups() {
  const t = useTheme();
  const userId = useAuth().session!.user.id;
  const [groups, setGroups] = useState<Group[] | null>(() => readCache<Group[]>(userId, 'groups'));
  const [offline, setOffline] = useState(false);
  const [newName, setNewName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error, status } = await supabase.from('groups').select('*').order('created_at');
    if (status === 0) {
      // Offline: resta la lista salvata sul telefono
      setOffline(true);
      setOnline(false);
      setGroups((g) => g ?? []);
      return;
    }
    setOffline(false);
    setOnline(true);
    if (error) return Alert.alert('Errore', error.message);
    setGroups((data ?? []) as Group[]);
    writeCache(userId, 'groups', data);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const open = (g: Group) => router.push({ pathname: '/group/[id]', params: { id: g.id } });

  const create = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('create_group', { p_name: newName.trim() });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per creare un gruppo serve la connessione.');
    if (error) return Alert.alert('Errore', error.message);
    setNewName('');
    open(data as Group);
  };

  const join = async () => {
    setBusy(true);
    const { data, error, status } = await supabase.rpc('join_group', { p_code: code.trim() });
    setBusy(false);
    if (status === 0) return Alert.alert('Sei offline', 'Per entrare in un gruppo serve la connessione.');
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
      {offline && <Notice>Sei offline: vedi i gruppi salvati sul telefono.</Notice>}
      {groups?.map((g) => (
        <Pressable key={g.id} onPress={() => open(g)} accessibilityRole="button">
          <Card>
            <Row>
              <Title>{g.name}</Title>
              <Body muted>›</Body>
            </Row>
          </Card>
        </Pressable>
      ))}
      {groups && groups.length === 0 && (
        <Body muted>Non fai ancora parte di nessun gruppo. Creane uno o entra con il codice invito.</Body>
      )}

      <Card>
        <Title>Nuovo gruppo</Title>
        <Field label="Nome" value={newName} onChangeText={setNewName} placeholder="es. Famiglia Rossi" />
        <Button title="Crea gruppo" onPress={create} disabled={!newName.trim()} loading={busy} />
      </Card>

      <Card>
        <Title>Entra in un gruppo</Title>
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
