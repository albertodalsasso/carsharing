import { useMemo } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';
import { Body, Loading, Row, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useGroup } from '@/lib/group-data';
import { formatEuro, toCents } from '@/lib/settlement';
import { deleteRow } from '@/lib/outbox';

type Item = {
  key: string;
  table: 'trips' | 'expenses' | 'settlements';
  id: string;
  date: string;
  title: string;
  subtitle: string;
  amount?: string;
  createdBy: string;
  pending?: boolean;
};

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' });

export default function History() {
  const t = useTheme();
  const g = useGroup();
  const me = useAuth().session?.user.id;
  const isAdmin = g.members.find((m) => m.user_id === me)?.role === 'admin';

  const items = useMemo<Item[]>(() => {
    const list: Item[] = [
      ...g.trips.map((x) => ({
        key: `t${x.id}`,
        table: 'trips' as const,
        id: x.id,
        date: x.started_at,
        title: `🚗 ${g.memberName(x.user_id)} · ${g.carName(x.car_id)}`,
        subtitle:
          x.end_km == null
            ? `In corso da ${x.start_km.toLocaleString('it-IT')} km`
            : `${x.start_km.toLocaleString('it-IT')} → ${x.end_km.toLocaleString('it-IT')} km (${(x.end_km - x.start_km).toLocaleString('it-IT')} km)${x.note ? ` · ${x.note}` : ''}`,
        createdBy: x.created_by,
        pending: x.pending,
      })),
      ...g.expenses.map((x) => ({
        key: `e${x.id}`,
        table: 'expenses' as const,
        id: x.id,
        date: x.spent_on,
        title: `💶 ${x.category[0].toUpperCase() + x.category.slice(1)} · ${g.carName(x.car_id)}`,
        subtitle: `Pagato da ${g.memberName(x.paid_by)}${x.description ? ` · ${x.description}` : ''}`,
        amount: formatEuro(toCents(x.amount)),
        createdBy: x.created_by,
        pending: x.pending,
      })),
      ...g.settlements.map((x) => ({
        key: `s${x.id}`,
        table: 'settlements' as const,
        id: x.id,
        date: x.paid_on,
        title: `🤝 ${g.memberName(x.from_user)} → ${g.memberName(x.to_user)}`,
        subtitle: `Rimborso${x.note ? ` · ${x.note}` : ''}`,
        amount: formatEuro(toCents(x.amount)),
        createdBy: x.created_by,
        pending: x.pending,
      })),
    ];
    return list.sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [g]);

  if (g.loading && !g.group) return <Loading />;

  const remove = (item: Item) => {
    if (item.createdBy !== me && !isAdmin) {
      Alert.alert('Non consentito', 'Può eliminarlo solo chi lo ha inserito o un amministratore del gruppo.');
      return;
    }
    Alert.alert('Eliminare?', item.title, [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteRow(g.group!.id, item.table, item.id);
          } catch (e) {
            Alert.alert('Errore', (e as Error).message);
          }
        },
      },
    ]);
  };

  return (
    <FlatList
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, gap: 8 }}
      data={items}
      keyExtractor={(i) => i.key}
      onRefresh={g.refresh}
      refreshing={false}
      ListEmptyComponent={<Body muted>Ancora nessun movimento.</Body>}
      ListHeaderComponent={items.length ? <Body muted>Tieni premuto un movimento per eliminarlo.</Body> : undefined}
      renderItem={({ item }) => (
        <Pressable onLongPress={() => remove(item)} accessibilityHint="Tieni premuto per eliminare">
          <View style={{ backgroundColor: t.card, borderRadius: 10, padding: 12, borderColor: t.border, borderWidth: 1, gap: 2 }}>
            <Row>
              <Body style={{ fontWeight: '600', flexShrink: 1 }}>{item.title}</Body>
              {item.amount ? <Body style={{ fontWeight: '700' }}>{item.amount}</Body> : null}
            </Row>
            <Body muted style={{ fontSize: 13 }}>
              {fmtDate(item.date)} · {item.subtitle}
            </Body>
            {item.pending ? <Body muted style={{ fontSize: 12 }}>⏳ In attesa di invio</Body> : null}
          </View>
        </Pressable>
      )}
    />
  );
}
