import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Body, Button, Card, Chips, Field, parseDecimal, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { localIsoDate } from '@/lib/offline';
import { insertRow } from '@/lib/outbox';

export default function SettleScreen() {
  const params = useLocalSearchParams<{ from?: string; to?: string; amount?: string }>();
  const g = useGroup();
  const me = useAuth().session!.user.id;
  const [from, setFrom] = useState<string>(params.from ?? me);
  const [to, setTo] = useState<string | null>(params.to ?? null);
  const [amount, setAmount] = useState(params.amount?.replace('.', ',') ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const options = g.members.map((m) => ({ value: m.user_id, label: m.user_id === me ? `${m.display_name} (tu)` : m.display_name }));
  const value = parseDecimal(amount);
  const valid = to && to !== from && value > 0;

  const save = async () => {
    setBusy(true);
    try {
      await insertRow(g.group!.id, 'settlements', {
        group_id: g.group!.id,
        from_user: from,
        to_user: to,
        amount: Math.round(value * 100) / 100,
        paid_on: localIsoDate(),
        note: note.trim() || null,
      });
      router.back();
    } catch (e) {
      Alert.alert('Errore', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Body muted>Registra un pagamento fatto tra due persone (contanti, bonifico…) per chiudere il conguaglio.</Body>
        <Chips label="Chi paga" value={from} onChange={setFrom} options={options} />
        <Chips label="Chi riceve" value={to} onChange={setTo} options={options.filter((o) => o.value !== from)} />
        <Field label="Importo (€)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <Field label="Nota (facoltativa)" value={note} onChangeText={setNote} placeholder="es. bonifico" />
        <Button title="Registra rimborso" onPress={save} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
