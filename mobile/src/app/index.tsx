import { router, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { Body, Button, Card, Notice, Row, Title, useBottomSpace, useTheme } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { readCache, writeCache } from '@/lib/cache';
import { currentOrNext, effectiveStatus, formatRange, upcoming, type BookingLike } from '@/lib/booking';
import { openTrips, withPending, type Row as DataRow } from '@/lib/offline';
import { setOnline, useOutbox } from '@/lib/outbox';
import { supabase } from '@/lib/supabase';
import type { Group } from '@/lib/types';

/** Una condivisione con la sua auto (nel database: un gruppo con una sola auto) */
type SharedCar = Group & {
  cars: { id: string; name: string; plate: string | null }[];
  group_members: { user_id: string; profiles: { display_name: string } | null }[];
};

interface HomeData {
  cars: SharedCar[];
  /** viaggi aperti di tutte le auto */
  trips: DataRow[];
  /** prenotazioni non ancora finite di tutte le auto */
  bookings?: DataRow[];
}

const CACHE_KEY = 'home:v2';
const km = (n: number) => `${n.toLocaleString('it-IT')} km`;

export default function Home() {
  const t = useTheme();
  const userId = useAuth().session!.user.id;
  const outbox = useOutbox();
  const [data, setData] = useState<HomeData | null>(() => readCache<HomeData>(userId, CACHE_KEY));
  const [offline, setOffline] = useState(false);
  const bottom = useBottomSpace();

  const load = useCallback(async () => {
    const startedAt = new Date().toISOString();
    const [g, tr, bk] = await Promise.all([
      supabase
        .from('groups')
        .select('id, name, invite_code, created_by, cars(id, name, plate), group_members(user_id, profiles(display_name))')
        .order('created_at'),
      supabase.from('trips').select('id, group_id, car_id, user_id, start_km, end_km').is('end_km', null),
      supabase.from('bookings').select('id, group_id, car_id, user_id, starts_at, ends_at, status, approval_deadline').gt('ends_at', startedAt),
    ]);
    if (g.status === 0 || tr.status === 0 || bk.status === 0) {
      // Offline: restano i dati salvati sul telefono
      setOffline(true);
      setOnline(false);
      setData((d) => d ?? { cars: [], trips: [] });
      return;
    }
    setOffline(false);
    setOnline(true);
    const error = g.error ?? tr.error ?? bk.error;
    if (error) return Alert.alert('Errore', error.message);
    const next: HomeData = {
      cars: (g.data ?? []) as unknown as SharedCar[],
      trips: (tr.data ?? []) as DataRow[],
      bookings: (bk.data ?? []) as DataRow[],
    };
    setData(next);
    writeCache(userId, CACHE_KEY, next);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Viaggi iniziati o chiusi da altri: aggiorno subito (la RLS limita alle mie auto)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const schedule = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void load(), 250);
    };
    const channel = supabase
      .channel('home-trips')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, schedule);
    channel.subscribe();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && schedule());
    return () => {
      if (timer.current) clearTimeout(timer.current);
      sub.remove();
      void supabase.removeChannel(channel);
    };
  }, [load]);

  // Viaggi aperti, compresi quelli avviati o chiusi offline e non ancora inviati
  const open = useMemo(
    () => openTrips(data?.trips ?? [], outbox.ops.filter((o) => o.userId === userId)),
    [data, outbox.ops, userId],
  );
  const bookings = useMemo(
    () =>
      upcoming(
        withPending('bookings', data?.bookings ?? [], outbox.ops.filter((o) => o.userId === userId)) as unknown as BookingLike[],
        new Date(),
      ),
    [data, outbox.ops, userId],
  );
  const now = new Date();

  const add = () => router.push('/add');

  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: bottom, gap: 12, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
    >
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable onPress={() => router.push('/account')} accessibilityRole="button" accessibilityLabel="Menu" hitSlop={12}>
              <Text style={{ color: t.primary, fontSize: 22, lineHeight: 28 }}>☰</Text>
            </Pressable>
          ),
        }}
      />
      {offline && <Notice>Sei offline: vedi le auto salvate sul telefono.</Notice>}

      {data?.cars.map((share) => {
        const car = share.cars[0];
        if (!car) return null;
        const trip = open.find((x) => x.car_id === car.id);
        const driver = trip
          ? share.group_members.find((m) => m.user_id === trip.user_id)?.profiles?.display_name ?? 'Ex partecipante'
          : null;
        const mine = trip?.user_id === userId;
        const nameOf = (id: string) =>
          id === userId ? 'te' : (share.group_members.find((m) => m.user_id === id)?.profiles?.display_name ?? 'Ex partecipante');
        // Prenotazione in corso, altrimenti la prossima (le rifiutate non contano)
        const booking = currentOrNext(bookings, car.id, now);
        const openCar = () => router.push({ pathname: '/group/[id]', params: { id: share.id } });
        return (
          <Pressable key={share.id} onPress={openCar} accessibilityRole="button" accessibilityHint="Apre conguaglio, movimenti e impostazioni">
            <Card>
              <Row>
                <Title>{car.name}</Title>
                <Body muted>{car.plate ? `${car.plate}  ›` : '›'}</Body>
              </Row>
              <Body muted>
                {trip ? `In uso da ${mine ? 'te' : driver} · partenza ${km(trip.start_km as number)}` : 'Libera'}
                {trip?.pending ? ' · ⏳ in attesa di invio' : ''}
              </Body>
              {booking && (
                <Body muted>
                  📅 Prenotata da {nameOf(booking.user_id)} · {formatRange(booking.starts_at, booking.ends_at, now)}
                  {effectiveStatus(booking, now) === 'pending' ? ' · da approvare' : ''}
                </Body>
              )}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title={trip ? (mine ? 'Termina viaggio' : 'Chiudi viaggio') : 'Inizia viaggio'}
                    variant={trip ? 'primary' : 'secondary'}
                    onPress={() => router.push({ pathname: '/group/[id]/trip', params: { id: share.id } })}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Prenota"
                    variant="secondary"
                    onPress={() => router.push({ pathname: '/group/[id]/booking', params: { id: share.id } })}
                  />
                </View>
              </View>
            </Card>
          </Pressable>
        );
      })}

      {data && data.cars.length === 0 && (
        <Card>
          <Body>Non condividi ancora nessuna auto.</Body>
          <Body muted>Aggiungi la tua oppure entra con il codice invito che ti hanno mandato.</Body>
          <Button title="Aggiungi auto o inserisci codice" onPress={add} />
        </Card>
      )}
    </ScrollView>
  );
}
