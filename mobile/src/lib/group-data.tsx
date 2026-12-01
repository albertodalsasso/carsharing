import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { computeSettlement, findOdometerGaps, type SettlementResult } from './settlement';
import { supabase } from './supabase';
import type { Car, Expense, Group, Member, Settlement, Trip } from './types';

export interface GroupData {
  group: Group | null;
  members: Member[];
  cars: Car[];
  trips: Trip[];
  expenses: Expense[];
  settlements: Settlement[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Conguaglio ricalcolato a ogni modifica */
  result: SettlementResult;
  memberName: (userId: string) => string;
  carName: (carId: string) => string;
  /** Ultima lettura nota del contachilometri per ogni auto */
  lastKm: (carId: string) => number;
  openTrip: (carId: string) => Trip | undefined;
  gaps: (carId: string) => { fromKm: number; toKm: number }[];
}

const Ctx = createContext<GroupData | null>(null);

const REALTIME_TABLES = ['trips', 'expenses', 'settlements', 'cars', 'group_members'] as const;

export function GroupDataProvider({ groupId, children }: { groupId: string; children: ReactNode }) {
  const [group, setGroup] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [cars, setCars] = useState<Car[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [g, m, c, t, e, s] = await Promise.all([
      supabase.from('groups').select('*').eq('id', groupId).single(),
      supabase.from('group_members').select('user_id, role, profiles(display_name)').eq('group_id', groupId),
      supabase.from('cars').select('*').eq('group_id', groupId).order('created_at'),
      supabase.from('trips').select('*').eq('group_id', groupId).order('started_at', { ascending: false }),
      supabase.from('expenses').select('*').eq('group_id', groupId).order('spent_on', { ascending: false }),
      supabase.from('settlements').select('*').eq('group_id', groupId).order('paid_on', { ascending: false }),
    ]);
    const firstError = [g, m, c, t, e, s].find((r) => r.error)?.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setError(null);
      setGroup(g.data as Group);
      setMembers(
        (m.data ?? []).map((row: any) => ({
          user_id: row.user_id,
          role: row.role,
          display_name: row.profiles?.display_name ?? '?',
        })),
      );
      setCars((c.data ?? []) as Car[]);
      setTrips((t.data ?? []) as Trip[]);
      setExpenses(((e.data ?? []) as Expense[]).map((x) => ({ ...x, amount: Number(x.amount) })));
      setSettlements(((s.data ?? []) as Settlement[]).map((x) => ({ ...x, amount: Number(x.amount) })));
    }
    setLoading(false);
  }, [groupId]);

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
      // INSERT/UPDATE filtrabili per gruppo
      channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `group_id=eq.${groupId}` }, scheduleRefresh);
      channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `group_id=eq.${groupId}` }, scheduleRefresh);
      // I DELETE non sono filtrabili: ricarico sempre (sono rari)
      channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, scheduleRefresh);
    }
    channel.subscribe();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void supabase.removeChannel(channel);
    };
  }, [groupId, refresh, scheduleRefresh]);

  const value = useMemo<GroupData>(() => {
    const result = computeSettlement(
      members.map((m) => m.user_id),
      trips.map((t) => ({ carId: t.car_id, userId: t.user_id, startKm: t.start_km, endKm: t.end_km })),
      expenses.map((e) => ({ carId: e.car_id, paidBy: e.paid_by, amount: e.amount })),
      settlements.map((s) => ({ fromUser: s.from_user, toUser: s.to_user, amount: s.amount })),
    );
    const names = new Map(members.map((m) => [m.user_id, m.display_name]));
    const carNames = new Map(cars.map((c) => [c.id, c.name]));
    return {
      group,
      members,
      cars,
      trips,
      expenses,
      settlements,
      loading,
      error,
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
  }, [group, members, cars, trips, expenses, settlements, loading, error, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useGroup(): GroupData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useGroup deve essere usato dentro GroupDataProvider');
  return v;
}
