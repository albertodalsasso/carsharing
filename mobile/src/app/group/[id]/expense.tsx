import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Button, Card, Chips, Field, parseDecimal, Screen } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { insertRow } from '@/lib/outbox';
import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@/lib/types';

const todayIt = () => new Date().toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** "25/12/2026" → "2026-12-25" */
function itDateToIso(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const date = new Date(Number(y), Number(mo) - 1, Number(d));
  if (date.getMonth() !== Number(mo) - 1) return null;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export default function ExpenseScreen() {
  const g = useGroup();
  const me = useAuth().session!.user.id;
  const cars = g.cars.filter((c) => !c.archived);
  const [carId, setCarId] = useState<string | null>(cars[0]?.id ?? null);
  const [paidBy, setPaidBy] = useState(me);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('carburante');
  const [date, setDate] = useState(todayIt());
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const value = parseDecimal(amount);
  const iso = itDateToIso(date);
  const valid = carId && value > 0 && iso;

  const save = async () => {
    setBusy(true);
    try {
      await insertRow(g.group!.id, 'expenses', {
        car_id: carId,
        paid_by: paidBy,
        amount: Math.round(value * 100) / 100,
        category,
        spent_on: iso,
        description: description.trim() || null,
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
        <Chips label="Auto" value={carId} onChange={setCarId} options={cars.map((c) => ({ value: c.id, label: c.name }))} />
        <Field label="Importo (€)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0,00" autoFocus />
        <Chips<ExpenseCategory>
          label="Categoria"
          value={category}
          onChange={setCategory}
          options={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c[0].toUpperCase() + c.slice(1) }))}
        />
        <Chips
          label="Chi ha pagato"
          value={paidBy}
          onChange={setPaidBy}
          options={g.members.map((m) => ({ value: m.user_id, label: m.user_id === me ? `${m.display_name} (tu)` : m.display_name }))}
        />
        <Field label="Data (gg/mm/aaaa)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" />
        <Field label="Descrizione (facoltativa)" value={description} onChangeText={setDescription} />
        <Button title="Salva spesa" onPress={save} loading={busy} disabled={!valid} />
      </Card>
    </Screen>
  );
}
