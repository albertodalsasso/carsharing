export type Role = 'admin' | 'member';

export interface Group {
  id: string;
  name: string;
  invite_code: string;
  created_by: string;
}

export interface Member {
  user_id: string;
  role: Role;
  display_name: string;
}

export interface Car {
  id: string;
  /** true se la modifica è ancora in coda sul telefono */
  pending?: boolean;
  group_id: string;
  name: string;
  plate: string | null;
  initial_km: number;
  archived: boolean;
  /** ore entro cui gli altri partecipanti possono rifiutare una prenotazione (0 = nessuna approvazione) */
  approval_hours: number;
}

export interface Trip {
  id: string;
  /** true se la modifica è ancora in coda sul telefono */
  pending?: boolean;
  car_id: string;
  group_id: string;
  user_id: string;
  start_km: number;
  end_km: number | null;
  started_at: string;
  ended_at: string | null;
  note: string | null;
  created_by: string;
}

export const EXPENSE_CATEGORIES = [
  'carburante',
  'manutenzione',
  'assicurazione',
  'bollo',
  'pedaggio',
  'parcheggio',
  'lavaggio',
  'altro',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  /** true se la modifica è ancora in coda sul telefono */
  pending?: boolean;
  car_id: string;
  group_id: string;
  paid_by: string;
  amount: number;
  category: ExpenseCategory;
  description: string | null;
  spent_on: string;
  created_by: string;
}

export interface Booking {
  id: string;
  /** true se la modifica è ancora in coda sul telefono */
  pending?: boolean;
  car_id: string;
  group_id: string;
  /** per chi è la prenotazione */
  user_id: string;
  starts_at: string;
  ends_at: string;
  note: string | null;
  created_by: string;
  /** stato salvato: "pending" con la scadenza passata vale come approvata (tacito assenso), vedi effectiveStatus */
  status: BookingStatus;
  /** entro quando si può rifiutare */
  approval_deadline: string | null;
  /** chi ha approvato esplicitamente */
  approved_by: string[];
  rejected_by: string | null;
  rejected_at: string | null;
  /** motivo indicato da chi ha rifiutato */
  rejection_reason: string | null;
}

export type BookingStatus = 'pending' | 'approved' | 'rejected';

export interface Settlement {
  id: string;
  /** true se la modifica è ancora in coda sul telefono */
  pending?: boolean;
  group_id: string;
  from_user: string;
  to_user: string;
  amount: number;
  paid_on: string;
  note: string | null;
  created_by: string;
}
