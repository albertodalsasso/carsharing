# Family Cars

App Android/iOS per condividere un'auto: chi la possiede la aggiunge e manda il codice invito a chi la usa. Ognuno registra i km del contachilometri a inizio e fine viaggio e le spese sostenute. Il conguaglio si fa auto per auto e si aggiorna in tempo reale su tutti i telefoni.

## Come funziona il conguaglio

Le spese di un'auto (carburante, manutenzione, assicurazione, bollo, …) si dividono tra chi la condivide **in proporzione ai km percorsi** da ciascuno. Ogni auto ha il suo conguaglio, indipendente dalle altre.

```
quota(persona) = spese_auto × km_persona / km_totali_auto
saldo          = pagato − quota + rimborsi versati − rimborsi ricevuti
```

- Saldo positivo: la persona deve ricevere. Saldo negativo: deve versare.
- L'app propone i pagamenti minimi per pareggiare. Con **Segna come pagato** si registra il rimborso e i saldi si azzerano.
- Contano solo i viaggi chiusi. Se l'auto ha spese ma ancora nessun km, la spesa si divide in parti uguali tra i partecipanti, con un avviso.
- Se mancano letture (ad es. un viaggio chiuso a 1.100 km e il successivo partito da 1.150), l'app mostra i km non attribuiti a nessuno.
- I calcoli sono in centesimi, quindi la somma dei saldi è sempre esattamente 0.

La logica sta in `mobile/src/lib/settlement.ts` ed è coperta dai test (`npm test`).

## Prenotazioni

- Chi condivide un'auto può prenotarla per sé o per un altro partecipante, indicando giorno e ora di inizio e di fine. Si prenota dal pulsante **Prenota** in home o nella scheda **Prenotazioni** dell'auto.
- Due prenotazioni della stessa auto non possono sovrapporsi: lo impedisce il database (vincolo `bookings_no_overlap`), anche per le prenotazioni fatte offline e inviate dopo. Una prenotazione può iniziare esattamente quando finisce la precedente.
- In home e nel conguaglio compare la prenotazione in corso o la prossima. Se si inizia un viaggio mentre l'auto è prenotata da un altro, l'app chiede conferma ma non lo impedisce.
- Una prenotazione la annulla chi l'ha fatta, la persona per cui è stata fatta o l'amministratore dell'auto.

### Approvazione

- Una prenotazione deve essere approvata dagli altri partecipanti dell'auto: tutti tranne chi l'ha fatta e la persona per cui è stata fatta.
- Vale il **tacito assenso**: se nessuno la rifiuta entro le ore impostate nelle impostazioni dell'auto (*Ore per rifiutare una prenotazione*, di default 24, da 0 a 168), è approvata. La scadenza non va mai oltre l'inizio della prenotazione. Con 0 ore le prenotazioni valgono subito.
- Basta un rifiuto per respingerla: l'auto torna libera in quell'orario. Chi rifiuta deve scrivere il motivo, che compare nella prenotazione e nella notifica di rifiuto. Se tutti approvano esplicitamente, è approvata subito senza aspettare la scadenza.
- Una prenotazione in attesa occupa già l'auto: nessun altro può prenotare lo stesso orario finché non viene rifiutata.
- Approvare e rifiutare richiede la connessione. Stato, scadenza e approvazioni li scrive solo il database (funzione `respond_booking`), che controlla anche la scadenza.
- Lo stato salvato resta "in attesa" anche dopo la scadenza: l'app la mostra come approvata confrontando la scadenza con l'ora, senza processi periodici sul server.

### Notifiche

- Ogni nuova prenotazione manda una notifica push a chi deve approvarla, con la scadenza per rifiutarla, e alla persona per cui è stata fatta, se non l'ha fatta lei. Un rifiuto avvisa chi ha prenotato e il destinatario, con il motivo. Toccando la notifica si apre la scheda **Prenotazioni** dell'auto.
- Le notifiche le manda il database (trigger `bookings_notify`) tramite il servizio push di Expo, chiamato con l'estensione `pg_net` di Supabase. Gli orari nei testi sono nel fuso di Roma.
- Il telefono registra il proprio token all'accesso e lo cancella all'uscita dall'account. Le notifiche push non funzionano in Expo Go su Android: serve l'APK (vedi *Notifiche push* più sotto).

La logica di date e sovrapposizioni sta in `mobile/src/lib/booking.ts` ed è coperta dai test.

## Funzionamento offline

- Ogni auto viene salvata sul telefono, quindi conguaglio e storico si vedono anche senza rete. Un avviso indica quando sono stati aggiornati l'ultima volta.
- Viaggi, spese, rimborsi, prenotazioni e modifiche a nome e targa dell'auto fatti offline finiscono in una coda sul telefono (`mobile/src/lib/outbox.ts`). Compaiono subito con l'etichetta "in attesa" e vengono inviati in ordine appena torna la connessione.
- I nuovi movimenti hanno un identificativo generato dal telefono. Così si può avviare e chiudere un viaggio da offline, e un invio ripetuto non crea duplicati.
- Se il server rifiuta un movimento, l'app lo segnala con il motivo e offre **Riprova** o **Scarta**. Succede ad esempio se un altro familiare ha già avviato un viaggio sulla stessa auto.
- Restano solo online l'aggiunta di un'auto, l'ingresso con codice, l'uscita da un'auto condivisa e la sua eliminazione.
- All'uscita dall'account i dati salvati sul telefono vengono cancellati. Se ci sono movimenti non inviati, l'app avvisa prima.

La logica della coda sta in `mobile/src/lib/offline.ts` ed è coperta dai test.

## Struttura

```
supabase/migrations/   schema Postgres, regole di accesso (RLS), realtime
mobile/                app Expo (React Native + Expo Router, TypeScript)
  src/app/             schermate (login, le mie auto, conguaglio, movimenti, impostazioni, moduli)
  src/lib/             client Supabase, dati dell'auto in tempo reale, calcolo del conguaglio
```

## Avvio

1. **Supabase**: crea un progetto su https://supabase.com ed esegui, in ordine, i file di `supabase/migrations/`: prima `20261201000000_init.sql`, poi `20261201000001_grants.sql`, poi `20261201000002_keepalive.sql`, `20261202000000_delete_group.sql`, `20261202000001_auto_condivisa.sql`, `20261202000002_prenotazioni.sql`, `20261202000003_approvazione_prenotazioni.sql` e infine `20261202000004_motivo_rifiuto.sql`. Il file keepalive serve al workflow `.github/workflows/supabase-keepalive.yml`, che due volte a settimana evita la pausa per inattività del piano gratuito. Puoi usare l'SQL Editor oppure `supabase db push` dalla CLI.
2. **Configurazione app**:
   ```bash
   cd mobile
   cp .env.example .env.local   # inserisci URL e publishable key (Project Settings → API)
   npm install
   ```
3. **Prova sul telefono**: `npx expo start`, poi inquadra il QR code con l'app Expo Go.
4. **APK Android**: lo compila GitHub Actions (`.github/workflows/android-apk.yml`) a ogni push su `main` che tocca `mobile/`, oppure a mano da **Actions → APK Android → Run workflow**. L'APK firmato si scarica dalla pagina **Releases** del repository. L'ultima versione è sempre a questo indirizzo, che si può mandare a chi deve installare l'app:

   https://github.com/albertodalsasso/carsharing/releases/latest/download/family-cars.apk

   Il workflow richiede questi secrets in *Settings → Secrets and variables → Actions*:

   | Secret | Contenuto |
   |---|---|
   | `EXPO_PUBLIC_SUPABASE_URL` | URL del progetto Supabase |
   | `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key di Supabase |
   | `ANDROID_KEYSTORE_BASE64` | keystore di firma codificato in base64 |
   | `ANDROID_KEYSTORE_PASSWORD` | password del keystore |
   | `ANDROID_KEY_ALIAS` | alias della chiave |

   Per le notifiche push servono anche questi due secrets. Sono facoltativi: senza, l'APK si compila lo stesso ma non riceve notifiche.

   | Secret | Contenuto |
   |---|---|
   | `GOOGLE_SERVICES_JSON` | contenuto del file `google-services.json` di Firebase |
   | `EAS_PROJECT_ID` | id del progetto Expo (lo mostra `npx eas init` o la pagina del progetto su expo.dev) |

   Conserva una copia di sicurezza del keystore: senza la stessa chiave, Android non accetta gli aggiornamenti dell'app già installata.

   In alternativa la build si può fare su EAS (`eas.json`, profili `preview` e `production`), che serve anche per pubblicare sugli store. La prima volta va collegato un progetto Expo con `npx eas init`, che aggiunge il suo `projectId` in `app.json`.

### Notifiche push

Il telefono riceve le notifiche tramite Firebase Cloud Messaging; le invia il servizio push di Expo. Da fare una volta:

1. **Firebase**: crea un progetto su https://console.firebase.google.com e aggiungi un'app Android con nome pacchetto `it.familycars.app`. Scarica `google-services.json` e mettine il contenuto nel secret `GOOGLE_SERVICES_JSON`. Per provare in locale copialo in `mobile/google-services.json`: `app.config.js` lo usa solo se c'è.
2. **Progetto Expo**: da `mobile/` esegui `npx eas init`, poi metti l'id del progetto nel secret `EAS_PROJECT_ID`.
3. **Chiave FCM per Expo**: in Firebase, *Impostazioni progetto → Account di servizio → Genera nuova chiave privata*. Caricala su expo.dev in *Project settings → Credentials → Android → FCM V1 service account key*, oppure con `npx eas-cli@latest credentials`. Non metterla nel repository.
4. **Supabase**: la migrazione `20261202000003_approvazione_prenotazioni.sql` attiva l'estensione `pg_net`. Se nel progetto risulta disattivata, attivala da *Database → Extensions*.

Se su expo.dev attivi la *enhanced push security*, le richieste del database vengono rifiutate: lasciala disattivata.

Di default Supabase chiede di confermare l'email alla registrazione. Puoi disattivarlo in Authentication → Providers → Email.

## Ruoli

- Chi aggiunge un'auto ne è **amministratore**: ne cambia nome e targa, può eliminare qualsiasi movimento e, da **Impostazioni**, eliminare l'auto. L'eliminazione cancella per tutti viaggi, spese e rimborsi di quell'auto.
- I **partecipanti** entrano con il codice invito dell'auto e registrano viaggi, spese e rimborsi, anche per conto di altri (ad es. un figlio senza smartphone). Possono eliminare solo ciò che hanno inserito loro.
- Chi non condivide un'auto non ne vede nulla. Questo è garantito dalle policy RLS del database, non solo dall'app.

Nel database ogni auto ha la sua "condivisione" (tabella `groups`), che tiene codice invito e partecipanti e contiene esattamente un'auto. La migrazione `20261202000001_auto_condivisa.sql` divide i vecchi gruppi con più auto: ogni auto diventa una condivisione a sé con gli stessi partecipanti, i suoi viaggi e le sue spese. I rimborsi già registrati restano sull'auto più vecchia del gruppo.

## Comandi utili (in `mobile/`)

| Comando | Cosa fa |
|---|---|
| `npm test` | test del calcolo del conguaglio |
| `npm run typecheck` | controllo dei tipi TypeScript |
| `npx expo start` | server di sviluppo |
