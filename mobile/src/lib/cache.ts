/**
 * Copia locale degli ultimi dati scaricati, per mostrarli anche senza rete.
 * Le chiavi includono l'utente, così due account sullo stesso telefono non si mescolano.
 */

const PREFIX = 'cache:v1:';

export function readCache<T>(userId: string, key: string): T | null {
  try {
    const raw = localStorage.getItem(`${PREFIX}${userId}:${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeCache(userId: string, key: string, value: unknown) {
  try {
    localStorage.setItem(`${PREFIX}${userId}:${key}`, JSON.stringify(value));
  } catch {
    // storage pieno o non disponibile: si continua senza copia locale
  }
}

/** All'uscita dall'account cancella i dati salvati di quell'utente */
export function clearCache(userId: string) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(`${PREFIX}${userId}:`)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    // niente da fare
  }
}
