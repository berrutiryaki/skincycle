import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import Chip from './Chip';

const COUNTS = [0, 1, 2, 3];
const INTERVALS = [15, 30];

/** "Tamamlanmazsa tekrar hatırlat" ayarı: tekrar sayısı (0 = kapalı) ve aralık. */
export default function RepeatSettings({ count, interval, onChange }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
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

const createStyles = (COLORS) => StyleSheet.create({
  label: { fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text, marginTop: 14, marginBottom: 8 },
  sub: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginBottom: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
});
