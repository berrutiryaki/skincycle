import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { COLORS } from '../theme';
import Chip from './Chip';

const COUNTS = [0, 1, 2, 3];
const INTERVALS = [15, 30];

/** "Tamamlanmazsa tekrar hatırlat" ayarı: tekrar sayısı (0 = kapalı) ve aralık. */
export default function RepeatSettings({ count, interval, onChange }) {
  return (
    <View>
      <Text style={styles.label}>Tamamlanmazsa tekrar hatırlat</Text>
      <View style={styles.wrap}>
        {COUNTS.map((c) => (
          <Chip
            key={c}
            label={c === 0 ? 'Kapalı' : `${c} kez`}
            on={count === c}
            onPress={() => onChange({ count: c, interval })}
          />
        ))}
      </View>
      {count > 0 && (
        <>
          <Text style={styles.sub}>Tekrar aralığı</Text>
          <View style={styles.wrap}>
            {INTERVALS.map((m) => (
              <Chip
                key={m}
                label={`${m} dk`}
                on={interval === m}
                onPress={() => onChange({ count, interval: m })}
              />
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: COLORS.text, marginTop: 14, marginBottom: 8 },
  sub: { fontSize: 12, color: COLORS.textSecondary, marginBottom: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
