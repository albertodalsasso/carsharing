import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './auth';
import { readCache, writeCache } from './cache';
import { applyPending, type PendingOp, type Tables } from './offline';
import { flush, prune, setOnline, useOutbox } from './outbox';
import { upcoming } from './booking';
import { computeSettlement, findOdometerGaps, type SettlementResult } from './settlement';
import { supabase } from './supabase';
import type { Booking, Car, Expense, Group, Member, Settlement, Trip } from './types';

interface Snapshot {
  group: Group;
  members: Member[];
  cars: Car[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  /** prenotazioni non ancora finite al momento dello scaricamento */
  bookings?: Booking[];
  /** quando i dati sono stati scaricati dal server */
  fetchedAt: string;
}

export interface GroupData {
  group: Group | null;
  /** L'auto condivisa (una sola per condivisione) */
  car: Car | null;
  members: Member[];
  cars: Car[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  /** prenotazioni non ancora finite, dalla più vicina */
  bookings: Booking[];
  loading: boolean;
  error: string | null;
  /** false se l'ultimo tentativo di contattare il server è fallito per la rete */
  online: boolean;
  /** quando i dati mostrati sono stati scaricati dal server */
  fetchedAt: string | null;
  /** operazioni di questa auto non ancora arrivate al server */
  pendingOps: PendingOp[];
  failedOps: PendingOp[];
  refresh: () => Promise<void>;
  /** Conguaglio ricalcolato a ogni modifica (movimenti in coda compresi) */
  result: SettlementResult;
  memberName: (userId: string) => string;
  carName: (carId: string) => string;
  /** Ultima lettura nota del contachilometri per ogni auto */
  lastKm: (carId: string) => number;
  openTrip: (carId: string) => Trip | undefined;
  gaps: (carId: string) => { fromKm: number; toKm: number }[];
}

const Ctx = createContext<GroupData | null>(null);

const REALTIME_TABLES = ['trips', 'expenses', 'settlements', 'cars', 'group_members', 'bookings'] as const;

export function GroupDataProvider({ groupId, children }: { groupId: string; children: ReactNode }) {
  const userId = useAuth().session?.user.id ?? '';
  const cacheKey = `group:${groupId}`;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(() => readCache<Snapshot>(userId, cacheKey));
  const [loading, setLoading] = useState(snapshot == null);
  const [error, setError] = useState<string | null>(null);
  const outbox = useOutbox();

  const refresh = useCallback(async () => {
    const startedAt = new Date().toISOString();
    const [g, m, c, t, e, s, b] = await Promise.all([
      supabase.from('groups').select('*').eq('id', groupId).single(),
      supabase.from('group_members').select('user_id, role, profiles(display_name)').eq('group_id', groupId),
      supabase.from('cars').select('*').eq('group_id', groupId).order('created_at'),
      supabase.from('trips').select('*').eq('group_id', groupId).order('started_at', { ascending: false }),
      supabase.from('expenses').select('*').eq('group_id', groupId).order('spent_on', { ascending: false }),
      supabase.from('settlements').select('*').eq('group_id', groupId).order('paid_on', { ascending: false }),
      supabase.from('bookings').select('*').eq('group_id', groupId).gt('ends_at', startedAt).order('starts_at'),
    ]);
    const results = [g, m, c, t, e, s, b];
    const failed = results.find((r) => r.error);
    if (failed) {
      if (failed.status === 0 || failed.status >= 500) {
        // Senza rete: si continua a mostrare la copia locale
        setOnline(false);
        setError(null);
      } else {
        setOnline(true);
        setError(failed.error!.message);
      }
    } else {
      const next: Snapshot = {
        group: g.data as Group,
        members: (m.data ?? []).map((row: any) => ({
          user_id: row.user_id,
          role: row.role,
          display_name: row.profiles?.display_name ?? '?',
        })),
        cars: (c.data ?? []) as Car[],
        trips: (t.data ?? []) as Trip[],
        expenses: ((e.data ?? []) as Expense[]).map((x) => ({ ...x, amount: Number(x.amount) })),
        settlements: ((s.data ?? []) as Settlement[]).map((x) => ({ ...x, amount: Number(x.amount) })),
        bookings: (b.data ?? []) as Booking[],
        fetchedAt: new Date().toISOString(),
      };
      setSnapshot(next);
      writeCache(userId, cacheKey, next);
      setError(null);
      setOnline(true);
      // Le operazioni inviate prima di questo scaricamento sono ormai nei dati del server
      prune(startedAt);
    }
    setLoading(false);
  }, [groupId, userId, cacheKey]);

  // Raggruppa le notifiche ravvicinate in un solo ricaricamento
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleRefresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void refresh(), 250);
  }, [refresh]);

  useEffect(() => {
    void refresh();
    const channel = supabase.channel(`group-${groupId}`);
    for (const table of REALTIME_TABLES) {
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `group_id=eq.${groupId}` }, scheduleRefresh);
      channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `group_id=eq.${groupId}` }, scheduleRefresh);
      // I DELETE non sono filtrabili: ricarico sempre (sono rari)
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, scheduleRefresh);
    }
    // A ogni (ri)connessione del canale ricarico: recupera le modifiche perse mentre ero offline
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') scheduleRefresh();
    });
    // Quando l'app torna in primo piano: invio la coda e ricarico
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        void flush();
        scheduleRefresh();
      }
    });
    return () => {
      if (timer.current) clearTimeout(timer.current);
      sub.remove();
      void supabase.removeChannel(channel);
    };
  }, [groupId, refresh, scheduleRefresh]);

  // Quando un'operazione della coda arriva al server, ricarico per avere i dati definitivi
  const syncedCount = outbox.ops.filter((o) => o.groupId === groupId && o.status === 'synced').length;
  useEffect(() => {
    if (syncedCount > 0) scheduleRefresh();
  }, [syncedCount, scheduleRefresh]);

  const value = useMemo<GroupData>(() => {
    const groupOps = outbox.ops.filter((o) => o.groupId === groupId && o.userId === userId);
    const base: Tables = {
      trips: (snapshot?.trips ?? []) as any,
      expenses: (snapshot?.expenses ?? []) as any,
      settlements: (snapshot?.settlements ?? []) as any,
      cars: (snapshot?.cars ?? []) as any,
      bookings: (snapshot?.bookings ?? []) as any,
    };
    const merged = applyPending(base, groupOps, groupId);
    const cars = merged.cars as unknown as Car[];
    const trips = (merged.trips as unknown as Trip[]).slice().sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    const expenses = merged.expenses as unknown as Expense[];
    const settlements = merged.settlements as unknown as Settlement[];
    const bookings = upcoming(merged.bookings as unknown as Booking[], new Date());
    const members = snapshot?.members ?? [];

    const result = computeSettlement(
      members.map((m) => m.user_id),
      trips.map((t) => ({ carId: t.car_id, userId: t.user_id, startKm: t.start_km, endKm: t.end_km })),
      expenses.map((e) => ({ carId: e.car_id, paidBy: e.paid_by, amount: Number(e.amount) })),
      settlements.map((s) => ({ fromUser: s.from_user, toUser: s.to_user, amount: Number(s.amount) })),
    );
    const names = new Map(members.map((m) => [m.user_id, m.display_name]));
    const carNames = new Map(cars.map((c) => [c.id, c.name]));
    return {
      group: snapshot?.group ?? null,
      car: cars[0] ?? null,
      members,
      cars,
      trips,
      expenses,
      settlements,
      bookings,
      loading,
      error,
      online: outbox.online,
      fetchedAt: snapshot?.fetchedAt ?? null,
      pendingOps: groupOps.filter((o) => o.status === 'pending'),
      failedOps: groupOps.filter((o) => o.status === 'failed'),
      refresh,
      result,
      memberName: (id) => names.get(id) ?? 'Ex membro',
      carName: (id) => carNames.get(id) ?? 'Auto eliminata',
      lastKm: (carId) => {
        const car = cars.find((c) => c.id === carId);
        return trips
          .filter((t) => t.car_id === carId)
          .reduce((max, t) => Math.max(max, t.end_km ?? t.start_km), car?.initial_km ?? 0);
      },
      openTrip: (carId) => trips.find((t) => t.car_id === carId && t.end_km == null),
      gaps: (carId) =>
        findOdometerGaps(
          trips.filter((t) => t.car_id === carId).map((t) => ({ startKm: t.start_km, endKm: t.end_km })),
          cars.find((c) => c.id === carId)?.initial_km ?? 0,
        ),
    };
  }, [snapshot, outbox, groupId, userId, loading, error, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGroup(): GroupData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGroup deve essere usato dentro GroupDataProvider');
  return v;
}
