import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable } from 'react-native';
import { Body, Button, Card, Field, Row, Screen, Title, useTheme } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

export default function Groups() {
  const t = useTheme();
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [newName, setNewName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('groups').select('*').order('created_at');
    if (error) Alert.alert('Errore', error.message);
    setGroups((data ?? []) as Group[]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const open = (g: Group) => router.push({ pathname: '/group/[id]', params: { id: g.id } });

  const create = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('create_group', { p_name: newName.trim() });
    setBusy(false);
    if (error) return Alert.alert('Errore', error.message);
    setNewName('');
    open(data as Group);
  };

  const join = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('join_group', { p_code: code.trim() });
    setBusy(false);
    if (error) return Alert.alert('Errore', error.message);
    setCode('');
    open(data as Group);
  };

  return (
    <Screen>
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

      <Pressable onPress={() => supabase.auth.signOut()} accessibilityRole="button">
        <Body style={{ color: t.primary, textAlign: 'center', paddingVertical: 12 }}>Esci</Body>
      </Pressable>
    </Screen>
  );
}
