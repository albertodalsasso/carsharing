import { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const light = {
  bg: '#F4F6F8',
  card: '#FFFFFF',
  text: '#14202B',
  muted: '#5F6B76',
  border: '#DCE1E6',
  primary: '#1565C0',
  primaryText: '#FFFFFF',
  positive: '#1B7F3B',
  negative: '#C62828',
  warning: '#9A6200',
  warningBg: '#FFF4DC',
  chip: '#E8EDF2',
};
const dark: typeof light = {
  bg: '#0E141A',
  card: '#18212A',
  text: '#E9EEF2',
  muted: '#9AA7B2',
  border: '#2A3742',
  primary: '#64A8F0',
  primaryText: '#0E141A',
  positive: '#5CCB7E',
  negative: '#F07070',
  warning: '#F0C060',
  warningBg: '#3A2E12',
  chip: '#24303B',
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);

/** Altezza della tastiera aperta (0 se chiusa) */
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}

/**
 * Spazio da lasciare in fondo a una schermata scorrevole: l'app disegna fino al bordo
 * dello schermo (edge-to-edge), quindi sotto ci sono la barra di sistema e, se aperta,
 * la tastiera. Nelle schede la barra di sistema è già coperta dalla barra delle schede.
 */
export function useBottomSpace(systemBar = true): number {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  return 16 + Math.max(systemBar ? insets.bottom : 0, keyboard);
}

export function Screen({
  children,
  scroll = true,
  inTabs = false,
}: {
  children: ReactNode;
  scroll?: boolean;
  /** true nelle schermate con la barra delle schede in basso */
  inTabs?: boolean;
}) {
  const t = useTheme();
  const bottom = useBottomSpace(!inTabs);
  if (!scroll) return <View style={[styles.screen, { backgroundColor: t.bg, paddingBottom: bottom }]}>{children}</View>;
  return (
    <ScrollView
      style={{ backgroundColor: t.bg }}
      contentContainerStyle={[styles.screen, { paddingBottom: bottom }]}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }, style]}>{children}</View>;
}

export function Title({ children }: { children: ReactNode }) {
  const t = useTheme();
  return <Text style={[styles.title, { color: t.text }]}>{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: object }) {
  const t = useTheme();
  return <Text style={[styles.body, { color: muted ? t.muted : t.text }, style]}>{children}</Text>;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  loading,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  loading?: boolean;
}) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.primary : variant === 'danger' ? t.negative : t.chip;
  const fg = variant === 'secondary' ? t.text : t.primaryText;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.muted }]}>{label}</Text>
      <TextInput
        placeholderTextColor={t.muted}
        {...props}
        style={[styles.input, { color: t.text, borderColor: t.border, backgroundColor: t.card }]}
      />
      {hint ? <Text style={[styles.hint, { color: t.muted }]}>{hint}</Text> : null}
    </View>
  );
}

/** Selettore a "chip" per scegliere un valore da una lista breve */
export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  const t = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.muted }]}>{label}</Text>
      <View style={styles.chips}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              style={[styles.chip, { backgroundColor: selected ? t.primary : t.chip }]}
            >
              <Text style={{ color: selected ? t.primaryText : t.text, fontWeight: selected ? '600' : '400' }}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: t.warningBg }]}>
      <Text style={{ color: t.warning }}>{children}</Text>
    </View>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: t.bg }]}>
      <ActivityIndicator color={t.primary} size="large" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12, flexGrow: 1 },
  card: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 8 },
  title: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 15 },
  button: { borderRadius: 10, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  hint: { fontSize: 12 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 16 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderRadius: 18, paddingVertical: 8, paddingHorizontal: 14 },
  notice: { borderRadius: 10, padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

/** Converte input italiano ("12,50") in numero */
export const parseDecimal = (s: string): number => Number(s.replace(/\s/g, '').replace(',', '.'));
