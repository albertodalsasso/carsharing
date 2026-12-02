import { Stack, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/components/ui';
import { GroupDataProvider } from '@/lib/group-data';

export default function GroupLayout() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useTheme();
  return (
    <GroupDataProvider groupId={id}>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: t.card },
          headerTintColor: t.text,
          contentStyle: { backgroundColor: t.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="trip" options={{ presentation: 'modal', title: 'Viaggio' }} />
        <Stack.Screen name="expense" options={{ presentation: 'modal', title: 'Nuova spesa' }} />
        <Stack.Screen name="settle" options={{ presentation: 'modal', title: 'Registra rimborso' }} />
        <Stack.Screen name="booking" options={{ presentation: 'modal', title: 'Prenota' }} />
      </Stack>
    </GroupDataProvider>
  );
}
