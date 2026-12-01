import { router, Tabs } from 'expo-router';
import { Pressable, Text, type ColorValue } from 'react-native';
import { useTheme } from '@/components/ui';
import { useGroup } from '@/lib/group-data';

const icon = (glyph: string) => ({ color }: { color: ColorValue }) => <Text style={{ color, fontSize: 18 }}>{glyph}</Text>;

export default function GroupTabs() {
  const t = useTheme();
  const { group } = useGroup();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: t.card },
        headerTintColor: t.text,
        tabBarStyle: { backgroundColor: t.card },
        tabBarActiveTintColor: t.primary,
        tabBarInactiveTintColor: t.muted,
        headerTitle: group?.name ?? '',
        headerLeft: () => (
          <Pressable onPress={() => router.dismissTo('/')} accessibilityLabel="Torna ai gruppi" style={{ paddingHorizontal: 16 }}>
            <Text style={{ color: t.primary, fontSize: 16 }}>‹ Gruppi</Text>
          </Pressable>
        ),
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Conguaglio', tabBarIcon: icon('€') }} />
      <Tabs.Screen name="history" options={{ title: 'Movimenti', tabBarIcon: icon('☰') }} />
      <Tabs.Screen name="settings" options={{ title: 'Auto e gruppo', tabBarIcon: icon('⚙') }} />
    </Tabs>
  );
}
