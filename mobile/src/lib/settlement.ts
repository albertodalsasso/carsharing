/**
 * Calcolo del conguaglio.
 *
 * Regola: per ogni auto, il totale delle spese viene ripartito tra i membri
 * in proporzione ai km percorsi da ciascuno (solo viaggi chiusi).
 * Se un'auto ha spese ma nessun km registrato, la spesa viene divisa in parti
 * uguali tra tutti i membri del gruppo (e segnalata con `equalSplitFallback`).
 *
 * saldo = pagato - quota + rimborsi versati - rimborsi ricevuti
 *   > 0  → la persona è in credito (deve ricevere)
 *   < 0  → la persona è in debito (deve versare)
 *
 * Tutti i conti sono in centesimi interi; gli arrotondamenti sono distribuiti
 * col metodo del resto più alto, quindi la somma dei saldi è sempre esattamente 0.
 */

export type Id = string;

export interface TripInput {
  carId: Id;
  userId: Id;
  startKm: number;
  endKm: number | null;
}

export interface ExpenseInput {
  carId: Id;
  paidBy: Id;
  amount: number; // euro
}

export interface SettlementInput {
  fromUser: Id;
  toUser: Id;
  amount: number; // euro
}

export interface CarSummary {
  carId: Id;
  totalKm: number;
  totalExpensesCents: number;
  costPerKm: number | null; // euro/km
  kmByUser: Record<Id, number>;
  equalSplitFallback: boolean;
}

export interface MemberBalance {
  userId: Id;
  km: number;
  paidCents: number;
  shareCents: number;
  settlementsSentCents: number;
  settlementsReceivedCents: number;
  balanceCents: number;
}

export interface Transfer {
  from: Id;
  to: Id;
  amountCents: number;
}

export interface SettlementResult {
  members: MemberBalance[];
  cars: CarSummary[];
  transfers: Transfer[];
}

export const toCents = (euro: number): number => Math.round(euro * 100);

/**
 * Divide `totalCents` secondo i pesi indicati. La somma del risultato
 * è esattamente `totalCents`.
 */
export function allocate(totalCents: number, weights: Record<Id, number>): Record<Id, number> {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0);
  const out: Record<Id, number> = {};
  const weightSum = ids.reduce((s, id) => s + weights[id], 0);
  if (ids.length === 0 || weightSum === 0) return out;

  let assigned = 0;
  const remainders: { id: Id; rem: number }[] = [];
  for (const id of ids) {
    const exact = (totalCents * weights[id]) / weightSum;
    const floor = Math.floor(exact);
    out[id] = floor;
    assigned += floor;
    remainders.push({ id, rem: exact - floor });
  }
  // Ordinamento stabile: resto maggiore prima, poi id per determinismo
  remainders.sort((a, b) => b.rem - a.rem || (a.id < b.id ? -1 : 1));
  let left = totalCents - assigned;
  for (let i = 0; left > 0; i = (i + 1) % remainders.length, left--) {
    out[remainders[i].id] += 1;
  }
  return out;
}

export function computeSettlement(
  memberIds: Id[],
  trips: TripInput[],
  expenses: ExpenseInput[],
  settlements: SettlementInput[] = [],
): SettlementResult {
  const balances = new Map<Id, MemberBalance>();
  const ensure = (userId: Id): MemberBalance => {
    let b = balances.get(userId);
    if (!b) {
      b = { userId, km: 0, paidCents: 0, shareCents: 0, settlementsSentCents: 0, settlementsReceivedCents: 0, balanceCents: 0 };
      balances.set(userId, b);
    }
    return b;
  };
  memberIds.forEach(ensure);

  // km per auto e per persona (solo viaggi chiusi)
  const kmByCar = new Map<Id, Record<Id, number>>();
  for (const t of trips) {
    if (t.endKm == null) continue;
    const km = t.endKm - t.startKm;
    if (km <= 0) continue;
    const byUser = kmByCar.get(t.carId) ?? {};
    byUser[t.userId] = (byUser[t.userId] ?? 0) + km;
    kmByCar.set(t.carId, byUser);
    ensure(t.userId).km += km;
  }

  // spese per auto
  const expensesByCar = new Map<Id, number>();
  for (const e of expenses) {
    const cents = toCents(e.amount);
    expensesByCar.set(e.carId, (expensesByCar.get(e.carId) ?? 0) + cents);
    ensure(e.paidBy).paidCents += cents;
  }

  const carIds = new Set<Id>([...kmByCar.keys(), ...expensesByCar.keys()]);
  const cars: CarSummary[] = [];
  for (const carId of carIds) {
    const kmByUser = kmByCar.get(carId) ?? {};
    const totalKm = Object.values(kmByUser).reduce((s, k) => s + k, 0);
    const totalExpensesCents = expensesByCar.get(carId) ?? 0;
    let equalSplitFallback = false;

    let weights: Record<Id, number> = kmByUser;
    if (totalKm === 0 && totalExpensesCents > 0) {
      equalSplitFallback = true;
      weights = Object.fromEntries(memberIds.map((id) => [id, 1]));
    }
    const shares = allocate(totalExpensesCents, weights);
    for (const [userId, cents] of Object.entries(shares)) ensure(userId).shareCents += cents;

    cars.push({
      carId,
      totalKm,
      totalExpensesCents,
      costPerKm: totalKm > 0 ? totalExpensesCents / 100 / totalKm : null,
      kmByUser,
      equalSplitFallback,
    });
  }

  for (const s of settlements) {
    const cents = toCents(s.amount);
    ensure(s.fromUser).settlementsSentCents += cents;
    ensure(s.toUser).settlementsReceivedCents += cents;
  }

  const members = [...balances.values()].map((b) => ({
    ...b,
    balanceCents: b.paidCents - b.shareCents + b.settlementsSentCents - b.settlementsReceivedCents,
  }));
  members.sort((a, b) => b.balanceCents - a.balanceCents || (a.userId < b.userId ? -1 : 1));

  return { members, cars, transfers: suggestTransfers(members) };
}

/** Pagamenti suggeriti per azzerare i saldi (greedy: debitore maggiore → creditore maggiore). */
export function suggestTransfers(members: Pick<MemberBalance, 'userId' | 'balanceCents'>[]): Transfer[] {
  const creditors = members.filter((m) => m.balanceCents > 0).map((m) => ({ id: m.userId, amt: m.balanceCents }));
  const debtors = members.filter((m) => m.balanceCents < 0).map((m) => ({ id: m.userId, amt: -m.balanceCents }));
  creditors.sort((a, b) => b.amt - a.amt);
  debtors.sort((a, b) => b.amt - a.amt);

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].amt, creditors[j].amt);
    if (amt > 0) transfers.push({ from: debtors[i].id, to: creditors[j].id, amountCents: amt });
    debtors[i].amt -= amt;
    creditors[j].amt -= amt;
    if (debtors[i].amt === 0) i++;
    if (creditors[j].amt === 0) j++;
  }
  return transfers;
}

/** Km del contachilometri non coperti da nessun viaggio (letture mancanti), per auto. */
export function findOdometerGaps(
  trips: Pick<TripInput, 'startKm' | 'endKm'>[],
  initialKm = 0,
): { fromKm: number; toKm: number }[] {
  const closed = trips
    .filter((t): t is { startKm: number; endKm: number } => t.endKm != null)
    .sort((a, b) => a.startKm - b.startKm);
  const gaps: { fromKm: number; toKm: number }[] = [];
  let last = initialKm;
  for (const t of closed) {
    if (t.startKm > last && last > 0) gaps.push({ fromKm: last, toKm: t.startKm });
    last = Math.max(last, t.endKm);
  }
  return gaps;
}

export const formatEuro = (cents: number): string =>
  (cents / 100).toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
