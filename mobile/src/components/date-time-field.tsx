import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from './ui';

const dateText = (d: Date) =>
  d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
const timeText = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Copia in `base` la data (giorno) oppure l'ora di `picked` */
function merge(base: Date, picked: Date, part: 'date' | 'time'): Date {
  const d = new Date(base);
  if (part === 'date') d.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
  else d.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
  return d;
}

/**
 * Scelta di giorno e ora con il selettore nativo del telefono:
 * su Android calendario e orologio di sistema, su iOS il selettore compatto.
 */
export function DateTimeField({
  label,
  value,
  onChange,
  minimumDate,
}: {
  label: string;
  value: Date;
  onChange: (d: Date) => void;
  minimumDate?: Date;
}) {
  const t = useTheme();

  if (Platform.OS === 'ios') {
    return (
      <View style={styles.field}>
        <Text style={[styles.label, { color: t.muted }]}>{label}</Text>
        <DateTimePicker
          value={value}
          mode="datetime"
          display="compact"
          minimumDate={minimumDate}
          onValueChange={(_, d) => onChange(d)}
          style={{ alignSelf: 'flex-start' }}
        />
      </View>
    );
  }

  const open = (part: 'date' | 'time') =>
    DateTimePickerAndroid.open({
      value,
      mode: part,
      is24Hour: true,
      // Android rispetta il minimo solo nel calendario, non nell'orologio
      minimumDate: part === 'date' ? minimumDate : undefined,
      onValueChange: (_, d) => onChange(merge(value, d, part)),
    });

  const box = [styles.box, { borderColor: t.border, backgroundColor: t.card }];
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.muted }]}>{label}</Text>
      <View style={styles.row}>
        <Pressable
          onPress={() => open('date')}
          style={[box, { flex: 3 }]}
          accessibilityRole="button"
          accessibilityLabel={`${label}: giorno ${dateText(value)}. Tocca per cambiarlo`}
        >
          <Text style={[styles.value, { color: t.text }]}>📅 {dateText(value)}</Text>
        </Pressable>
        <Pressable
          onPress={() => open('time')}
          style={[box, { flex: 2 }]}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ora ${timeText(value)}. Tocca per cambiarla`}
        >
          <Text style={[styles.value, { color: t.text }]}>🕒 {timeText(value)}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  row: { flexDirection: 'row', gap: 8 },
  box: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, minHeight: 48, justifyContent: 'center' },
  value: { fontSize: 16 },
});
