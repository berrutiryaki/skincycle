import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import {
  DAY_LABELS,
  DAY_FULL_NAMES,
  GROUP_META,
  getTodayIndex,
  toDateKey,
} from '../utils/routineUtils';

const SECTIONS = [
  { groupId: 'morning', title: GROUP_META.morning.label },
  { groupId: 'evening', title: GROUP_META.evening.label },
  { groupId: null, title: 'Hatırlatıcılar' },
];

/** Son 7 günlük geçmiş şeridi. Güne dokununca altında yapılan/atlanan özet açılır. */
export default function WeekStrip({ logs }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [selectedKey, setSelectedKey] = useState(null);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return {
      key: toDateKey(d),
      dayIndex: getTodayIndex(d),
      date: d.getDate(),
      isToday: i === 6,
    };
  });

  const selected = days.find((d) => d.key === selectedKey);
  const entries = selected ? logs[selected.key] || [] : [];

  return (
    <View style={styles.wrap}>
      <View style={styles.strip}>
        {days.map((d) => {
          const hasDone = (logs[d.key] || []).some((e) => e.status === 'done');
          const isSelected = d.key === selectedKey;
          return (
            <TouchableOpacity
              key={d.key}
              style={[styles.cell, isSelected && styles.cellSelected]}
              onPress={() => setSelectedKey(isSelected ? null : d.key)}
            >
              <Text style={styles.dayLabel}>{DAY_LABELS[d.dayIndex]}</Text>
              <View style={[styles.dateCircle, d.isToday && styles.dateCircleToday]}>
                <Text style={[styles.dateText, d.isToday && styles.dateTextToday]}>{d.date}</Text>
              </View>
              <View style={[styles.dot, hasDone && styles.dotOn]} />
            </TouchableOpacity>
          );
        })}
      </View>

      {selected && (
        <View style={styles.summary}>
          <Text style={styles.summaryTitle}>
            {DAY_FULL_NAMES[selected.dayIndex]}, {selected.date}
            {selected.isToday ? ' (Bugün)' : ''}
          </Text>
          {entries.length === 0 ? (
            <Text style={styles.empty}>Bu gün için kayıt yok.</Text>
          ) : (
            SECTIONS.map((section) => {
              const rows = entries.filter((e) => (e.groupId ?? null) === section.groupId);
              if (rows.length === 0) return null;
              return (
                <View key={section.title} style={{ marginTop: 8 }}>
                  <Text style={styles.sectionTitle}>{section.title}</Text>
                  {rows.map((e) => (
                    <View key={e.id} style={styles.entryRow}>
                      <Text style={[styles.mark, e.status === 'done' ? styles.markDone : styles.markSkipped]}>
                        {e.status === 'done' ? '✓' : '✗'}
                      </Text>
                      <Text style={styles.entryText}>
                        {e.label} {e.status === 'done' ? '' : '(atlandı)'}
                      </Text>
                    </View>
                  ))}
                </View>
              );
            })
          )}
        </View>
      )}
    </View>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  wrap: { marginBottom: 14 },
  strip: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  cell: { flex: 1, alignItems: 'center', paddingVertical: 4, borderRadius: 12, marginHorizontal: 1 },
  cellSelected: { backgroundColor: COLORS.primaryLight },
  dayLabel: { fontFamily: FONT.regular, fontSize: 11, color: COLORS.textSecondary, marginBottom: 4 },
  dateCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCircleToday: { backgroundColor: COLORS.primary },
  dateText: { fontSize: 13, fontFamily: FONT.semibold, color: COLORS.text },
  dateTextToday: { color: COLORS.primaryText },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 4, backgroundColor: 'transparent' },
  dotOn: { backgroundColor: COLORS.primary },
  summary: {
    marginTop: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  summaryTitle: { fontSize: 14, fontFamily: FONT.bold, color: COLORS.text },
  empty: { fontFamily: FONT.regular, marginTop: 6, fontSize: 13, color: COLORS.textSecondary },
  sectionTitle: { fontSize: 12, fontFamily: FONT.semibold, color: COLORS.textSecondary, marginBottom: 2 },
  entryRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  mark: { width: 20, fontSize: 15, fontFamily: FONT.bold },
  markDone: { color: COLORS.primary },
  markSkipped: { color: COLORS.danger },
  entryText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, color: COLORS.text },
});
