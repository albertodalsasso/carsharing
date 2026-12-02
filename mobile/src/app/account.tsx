import { Alert } from 'react-native';
import { Body, Button, Card, Screen, Title } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { clearCache } from '@/lib/cache';
import { clearUser, unsentCount } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';

/** Uscita dall'account, tenuta fuori dalla home per non premerla per sbaglio */
export default function AccountScreen() {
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
          await supabase.auth.signOut();
        },
      },
    ]);
  };

  return (
    <Screen>
      <Card>
        <Title>Account</Title>
        <Body muted>Sei collegato come</Body>
        <Body>{user.email}</Body>
      </Card>
      <Button title="Esci dall’account" variant="danger" onPress={signOut} />
    </Screen>
  );
}
