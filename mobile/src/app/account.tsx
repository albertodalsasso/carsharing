import { router } from 'expo-router';
import { Alert } from 'react-native';
import { Body, Button, Card, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { clearCache } from '@/lib/cache';
import { clearUser, unsentCount } from '@/lib/outbox';
import { unregisterPush } from '@/lib/push';
import { supabase } from '@/lib/supabase';

/** Menu della home: operazioni una tantum e uscita, tenute fuori dalla home per non premerle per sbaglio */
export default function MenuScreen() {
  const user = useAuth().session!.user;

  const signOut = () => {
    const unsent = unsentCount(user.id);
    const message =
      unsent === 0
        ? 'Per rientrare dovrai inserire di nuovo email e password.'
        : `Hai ${unsent === 1 ? '1 movimento' : `${unsent} movimenti`} non ancora arrivati al server: se esci, andranno persi.`;
    Alert.alert('Uscire dall’account?', message, [
      { text: 'Annulla', style: 'cancel' },
      {
        text: unsent === 0 ? 'Esci' : 'Esci comunque',
        style: 'destructive',
        onPress: async () => {
          clearUser(user.id);
          clearCache(user.id);
          await unregisterPush().catch(() => {});
          await supabase.auth.signOut();
        },
      },
    ]);
  };

  return (
    <Screen>
      <Card>
        <Title>Auto</Title>
        <Body muted>Aggiungi la tua auto oppure entra in una che ti hanno condiviso.</Body>
        {/* replace: dopo l'aggiunta si torna alla home, non a questo menu */}
        <Button title="Aggiungi auto o inserisci codice" onPress={() => router.replace('/add')} />
      </Card>

      <Card>
        <Title>Account</Title>
        <Body muted>Sei collegato come</Body>
        <Body>{user.email}</Body>
      </Card>
      <Button title="Esci dall’account" variant="danger" onPress={signOut} />
    </Screen>
  );
}
