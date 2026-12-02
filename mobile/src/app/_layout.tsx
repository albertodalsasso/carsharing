import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Loading, useTheme } from '@/components/ui';
import { AuthProvider, useAuth } from '@/lib/auth';
import { usePush } from '@/lib/push';

function RootStack() {
  const { session, loading } = useAuth();
  const t = useTheme();
  usePush(session?.user.id);
  if (loading) return <Loading />;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
        contentStyle: { backgroundColor: t.bg },
      }}
    >
      <Stack.Protected guard={!session}>
        <Stack.Screen name="login" options={{ title: 'Accedi' }} />
      </Stack.Protected>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="index" options={{ title: 'Le mie auto' }} />
        <Stack.Screen name="add" options={{ presentation: 'modal', title: 'Aggiungi' }} />
        <Stack.Screen name="account" options={{ presentation: 'modal', title: 'Menu' }} />
        <Stack.Screen name="group/[id]" options={{ headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <StatusBar style="auto" />
      <RootStack />
    </AuthProvider>
  );
}
