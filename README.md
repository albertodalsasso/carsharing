# Auto di Famiglia

App Android/iOS per condividere una o più auto in famiglia: ognuno registra i km del contachilometri a inizio e fine viaggio e le spese sostenute. Il conguaglio si aggiorna in tempo reale su tutti i telefoni.

## Come funziona il conguaglio

Per ogni auto le spese (carburante, manutenzione, assicurazione, bollo, …) si dividono **in proporzione ai km percorsi** da ciascuno.

```
quota(persona) = Σ per auto  spese_auto × km_persona / km_totali_auto
saldo          = pagato − quota + rimborsi versati − rimborsi ricevuti
```

- Saldo positivo: la persona deve ricevere. Saldo negativo: deve versare.
- L'app propone i pagamenti minimi per pareggiare. Con **Segna come pagato** si registra il rimborso e i saldi si azzerano.
- Contano solo i viaggi chiusi. Se un'auto ha spese ma ancora nessun km, la spesa si divide in parti uguali tra i membri, con un avviso.
- Se mancano letture (ad es. un viaggio chiuso a 1.100 km e il successivo partito da 1.150), l'app mostra i km non attribuiti a nessuno.
- I calcoli sono in centesimi, quindi la somma dei saldi è sempre esattamente 0.

La logica sta in `mobile/src/lib/settlement.ts` ed è coperta dai test (`npm test`).

## Funzionamento offline

- Ogni gruppo viene salvato sul telefono, quindi conguaglio e storico si vedono anche senza rete. Un avviso indica quando sono stati aggiornati l'ultima volta.
- Viaggi, spese, rimborsi e auto inseriti offline finiscono in una coda sul telefono (`mobile/src/lib/outbox.ts`). Compaiono subito con l'etichetta "in attesa" e vengono inviati in ordine appena torna la connessione.
- I nuovi movimenti hanno un identificativo generato dal telefono. Così si può avviare e chiudere un viaggio da offline, e un invio ripetuto non crea duplicati.
- Se il server rifiuta un movimento, l'app lo segnala con il motivo e offre **Riprova** o **Scarta**. Succede ad esempio se un altro familiare ha già avviato un viaggio sulla stessa auto.
- Restano solo online la creazione di un gruppo, l'ingresso con codice, l'uscita dal gruppo, la rinomina e l'eliminazione del gruppo.
- All'uscita dall'account i dati salvati sul telefono vengono cancellati. Se ci sono movimenti non inviati, l'app avvisa prima.

La logica della coda sta in `mobile/src/lib/offline.ts` ed è coperta dai test.

## Struttura

```
supabase/migrations/   schema Postgres, regole di accesso (RLS), realtime
mobile/                app Expo (React Native + Expo Router, TypeScript)
  src/app/             schermate (login, gruppi, conguaglio, movimenti, auto e gruppo, moduli)
  src/lib/             client Supabase, dati del gruppo in tempo reale, calcolo del conguaglio
```

## Avvio

1. **Supabase**: crea un progetto su https://supabase.com ed esegui, in ordine, i file di `supabase/migrations/`: prima `20261201000000_init.sql`, poi `20261201000001_grants.sql`, poi `20261201000002_keepalive.sql` e infine `20261202000000_delete_group.sql`. Il file keepalive serve al workflow `.github/workflows/supabase-keepalive.yml`, che due volte a settimana evita la pausa per inattività del piano gratuito. Puoi usare l'SQL Editor oppure `supabase db push` dalla CLI.
2. **Configurazione app**:
   ```bash
   cd mobile
   cp .env.example .env.local   # inserisci URL e publishable key (Project Settings → API)
   npm install
   ```
3. **Prova sul telefono**: `npx expo start`, poi inquadra il QR code con l'app Expo Go.
4. **APK Android per la famiglia**: lo compila GitHub Actions (`.github/workflows/android-apk.yml`) a ogni push su `main` che tocca `mobile/`, oppure a mano da **Actions → APK Android → Run workflow**. L'APK firmato si scarica dalla pagina **Releases** del repository.

   Il workflow richiede questi secrets in *Settings → Secrets and variables → Actions*:

   | Secret | Contenuto |
   |---|---|
   | `EXPO_PUBLIC_SUPABASE_URL` | URL del progetto Supabase |
   | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key di Supabase |
   | `ANDROID_KEYSTORE_BASE64` | keystore di firma codificato in base64 |
   | `ANDROID_KEYSTORE_PASSWORD` | password del keystore |
   | `ANDROID_KEY_ALIAS` | alias della chiave |

   Conserva una copia di sicurezza del keystore: senza la stessa chiave, Android non accetta gli aggiornamenti dell'app già installata.

   In alternativa la build si può fare su EAS (`eas.json`, profili `preview` e `production`), che serve anche per pubblicare sugli store.

Di default Supabase chiede di confermare l'email alla registrazione. Puoi disattivarlo in Authentication → Providers → Email.

## Ruoli

- Chi crea il gruppo ne è **amministratore**: aggiunge e archivia le auto, può eliminare qualsiasi movimento e, da **Auto e gruppo**, rinominare o eliminare il gruppo. L'eliminazione cancella per tutti auto, viaggi, spese e rimborsi del gruppo.
- I **membri** entrano con il codice invito e registrano viaggi, spese e rimborsi, anche per conto di altri (ad es. un figlio senza smartphone). Possono eliminare solo ciò che hanno inserito loro.
- Chi non fa parte del gruppo non vede nulla. Questo è garantito dalle policy RLS del database, non solo dall'app.

## Comandi utili (in `mobile/`)

| Comando | Cosa fa |
|---|---|
| `npm test` | test del calcolo del conguaglio |
| `npm run typecheck` | controllo dei tipi TypeScript |
| `npx expo start` | server di sviluppo |
