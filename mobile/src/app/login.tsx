import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Chips, Field, Screen, Title } from '@/components/ui';
import { supabase } from '@/lib/supabase';

type Mode = 'login' | 'signup';

export default function Login() {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const { data, error } =
      mode === 'login'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { display_name: name.trim() } },
          });
    setBusy(false);
    if (error) return Alert.alert('Errore', error.message);
    if (mode === 'signup' && !data.session) {
      Alert.alert('Controlla la posta', 'Ti abbiamo inviato un link per confermare l’indirizzo email.');
    }
  };

  const valid = email.includes('@') && password.length >= 6 && (mode === 'login' || name.trim().length > 0);

  return (
    <Screen>
      <Title>Auto di Famiglia</Title>
      <Body muted>Registra i km e le spese delle auto condivise: il conguaglio si aggiorna da solo.</Body>
      <Card>
        <Chips<Mode>
          label="Account"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'login', label: 'Ho già un account' },
            { value: 'signup', label: 'Nuovo account' },
          ]}
        />
        {mode === 'signup' && (
          <Field label="Il tuo nome" value={name} onChangeText={setName} placeholder="es. Marco" autoComplete="name" />
        )}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          hint={mode === 'signup' ? 'Almeno 6 caratteri' : undefined}
        />
        <Button title={mode === 'login' ? 'Accedi' : 'Crea account'} onPress={submit} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
