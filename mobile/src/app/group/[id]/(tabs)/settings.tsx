import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Share } from 'react-native';
import { Body, Button, Card, Field, Loading, Row, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { removeCache } from '@/lib/cache';
import { useGroup } from '@/lib/group-data';
import { clearGroup, updateRow } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

export default function Settings() {
  const g = useGroup();
  const me = useAuth().session?.user.id;
  // null finché l'utente non modifica il campo: si mostra il valore attuale
  const [name, setName] = useState<string | null>(null);
  const [plate, setPlate] = useState<string | null>(null);
  const [hours, setHours] = useState<string | null>(null);
  if (!g.group || !g.car) return <Loading />;
  const group = g.group;
  const car = g.car;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';

  const newName = (name ?? car.name).trim();
  const newPlate = (plate ?? car.plate ?? '').trim().toUpperCase();
  // ?? 24: auto salvata sul telefono prima dell'approvazione delle prenotazioni
  const currentHours = car.approval_hours ?? 24;
  const newHours = hours == null ? currentHours : Number(hours.trim());
  const hoursOk = Number.isInteger(newHours) && newHours >= 0 && newHours <= 168 && (hours == null || hours.trim() !== '');
  const changed = newName !== car.name || newPlate !== (car.plate ?? '') || newHours !== currentHours;

  // Passa dalla coda: funziona anche offline
  const save = async () => {
    try {
      await updateRow(group.id, 'cars', car.id, { name: newName, plate: newPlate || null, approval_hours: newHours });
      setName(null);
      setPlate(null);
      setHours(null);
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    }
  };

  const invite = () =>
    Share.share({
      message: `Condividi con me l’auto "${car.name}" su Family Cars: apri l’app e inserisci il codice invito ${group.invite_code}`,
    });

  const leave = () =>
    Alert.alert('Lasciare quest’auto?', 'Non la vedrai più. I tuoi viaggi e le tue spese restano nel suo storico.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Lascia',
        style: 'destructive',
        onPress: async () => {
          const { error, status } = await supabase.from('group_members').delete().eq('group_id', group.id).eq('user_id', me!);
          if (status === 0) Alert.alert('Sei offline', 'Per lasciare l’auto serve la connessione.');
          else if (error) Alert.alert('Errore', error.message);
          else router.dismissTo('/');
        },
      },
    ]);

  const remove = () =>
    Alert.alert(
      `Eliminare "${car.name}"?`,
      'Verranno cancellati per tutti i partecipanti viaggi, spese e rimborsi di quest’auto. Non si può annullare.',
      [
        { text: 'Annulla', style: 'cancel' },
        {
          text: 'Elimina',
          style: 'destructive',
          onPress: async () => {
            const { data, error, status } = await supabase.from('groups').delete().eq('id', group.id).select('id');
            if (status === 0) return Alert.alert('Sei offline', 'Per eliminare l’auto serve la connessione.');
            if (error) return Alert.alert('Errore', error.message);
            if (!data?.length) return Alert.alert('Non consentito', 'Solo un amministratore può eliminare l’auto.');
            clearGroup(group.id);
            if (me) removeCache(me, `group:${group.id}`);
            router.dismissTo('/');
          },
        },
      ],
    );

  return (
    <Screen inTabs>
      <Card>
        <Title>Auto</Title>
        {isAdmin ? (
          <>
            <Field label="Nome" value={name ?? car.name} onChangeText={setName} maxLength={60} />
            <Field
              label="Targa (facoltativa)"
              value={plate ?? car.plate ?? ''}
              onChangeText={setPlate}
              autoCapitalize="characters"
            />
            <Field
              label="Ore per rifiutare una prenotazione"
              value={hours ?? String(currentHours)}
              onChangeText={setHours}
              keyboardType="number-pad"
              maxLength={3}
              hint={
                hoursOk
                  ? newHours === 0
                    ? 'Le prenotazioni valgono subito, senza approvazione degli altri.'
                    : 'Se nessuno rifiuta entro questo tempo (o prima dell’inizio), la prenotazione vale come approvata.'
                  : 'Da 0 a 168 ore (una settimana).'
              }
            />
            <Button title="Salva" variant="secondary" onPress={save} disabled={!newName || !changed || !hoursOk} />
          </>
        ) : (
          <>
            <Body>
              {car.name}
              {car.plate ? ` · ${car.plate}` : ''}
            </Body>
            <Body muted>
              {currentHours === 0
                ? 'Le prenotazioni valgono subito, senza approvazione.'
                : `Una prenotazione si può rifiutare entro ${currentHours === 1 ? '1 ora' : `${currentHours} ore`}, poi vale come approvata.`}
            </Body>
          </>
        )}
      </Card>

      <Card>
        <Title>Condividi</Title>
        <Body>
          Codice invito: <Body style={{ fontWeight: '700', letterSpacing: 2 }}>{group.invite_code}</Body>
        </Body>
        <Body muted>Chi lo inserisce nell’app vede quest’auto e partecipa al suo conguaglio.</Body>
        <Button title="Condividi codice" variant="secondary" onPress={invite} />
      </Card>

      <Card>
        <Title>Partecipanti</Title>
        {g.members.map((m) => (
          <Row key={m.user_id}>
            <Body>
              {m.display_name}
              {m.user_id === me ? ' (tu)' : ''}
            </Body>
            <Body muted>{m.role === 'admin' ? 'Amministratore' : 'Partecipante'}</Body>
          </Row>
        ))}
      </Card>

      <Button title="Lascia quest’auto" variant="danger" onPress={leave} />
      {isAdmin && <Button title="Elimina auto" variant="danger" onPress={remove} />}
    </Screen>
  );
}
