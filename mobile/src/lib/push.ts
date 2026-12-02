import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { supabase } from './supabase';

/**
 * Notifiche push: le manda il database (vedi la migrazione sull'approvazione delle
 * prenotazioni) tramite il servizio push di Expo. Qui l'app registra il token del
 * telefono e, al tocco su una notifica, apre la schermata indicata in `data.url`.
 */

export const BOOKINGS_CHANNEL = 'prenotazioni';

// Con l'app aperta la notifica si mostra lo stesso
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let registeredToken: string | null = null;

/**
 * Chiede il permesso e registra il token del telefono per l'utente collegato.
 * Se mancano la configurazione Firebase o l'id del progetto Expo (build senza
 * notifiche, Expo Go) non fa nulla: l'app funziona, senza notifiche push.
 */
export async function registerForPush(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    // Su Android 13+ il canale va creato prima di chiedere il token, altrimenti il permesso non viene chiesto
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(BOOKINGS_CHANNEL, {
        name: 'Prenotazioni',
        description: 'Nuove prenotazioni da approvare e prenotazioni rifiutate',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return;

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { error } = await supabase.rpc('register_push_token', { p_token: token });
    if (!error) registeredToken = token;
  } catch (e) {
    // Senza google-services.json o senza rete il token non si ottiene: si riprova al prossimo avvio
    console.warn('Notifiche push non disponibili:', (e as Error).message);
  }
}

/** All'uscita dall'account il telefono smette di ricevere le notifiche di quell'utente */
export async function unregisterPush(): Promise<void> {
  if (!registeredToken) return;
  await supabase.rpc('unregister_push_token', { p_token: registeredToken });
  registeredToken = null;
}

/** Registra il token a ogni accesso e apre la schermata giusta al tocco su una notifica */
export function usePush(userId: string | undefined) {
  useEffect(() => {
    if (userId) void registerForPush();
  }, [userId]);

  useEffect(() => {
    if (!userId || Platform.OS === 'web') return;
    let active = true;
    const open = (n: Notifications.Notification) => {
      const url = n.request.content.data?.url;
      if (typeof url === 'string') router.push(url as never);
    };
    // App aperta dal tocco su una notifica
    void Notifications.getLastNotificationResponseAsync().then((r) => {
      if (active && r) {
        open(r.notification);
        void Notifications.clearLastNotificationResponseAsync();
      }
    });
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      open(r.notification);
      void Notifications.clearLastNotificationResponseAsync();
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [userId]);
}
