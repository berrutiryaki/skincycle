import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import {
  DAY_LABELS,
  GROUP_META,
  formatTime,
  getActiveById,
} from '../utils/routineUtils';
import { formatPauseLabel, isItemPaused } from '../services/storageService';

export default function RoutineCard({
  routine,
  sosPaused = false,
  scheduledToday,
  doneToday,
  onEdit,
  onDelete,
  onDone,
  onSnooze,
  onTogglePause,
}) {
  const active = getActiveById(routine.activeId);
  const linkedMeta = routine.location !== 'standalone' ? GROUP_META[routine.location] : null;
  const userPaused = isItemPaused(routine);
  const pauseLabel = formatPauseLabel(routine);
  const isDimmed = userPaused || sosPaused;
  const showActions = !linkedMeta && !userPaused && !sosPaused;

  return (
    <View style={[styles.card, isDimmed && styles.cardPaused]}>
      <View style={styles.header}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={styles.name}>{routine.productName}</Text>
          <Text style={styles.active}>{active?.name ?? 'Bilinmeyen içerik'}</Text>
        </View>
        {onTogglePause && (
          <TouchableOpacity
            onPress={() => onTogglePause(routine)}
            hitSlop={10}
            style={{ marginRight: 14 }}
            accessibilityLabel={userPaused ? 'Devam ettir' : 'Duraklat'}
          >
            <Ionicons
              name={userPaused ? 'play-circle-outline' : 'pause-circle-outline'}
              size={22}
              color={userPaused ? COLORS.primary : COLORS.warning}
            />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => onEdit(routine)} hitSlop={10} style={{ marginRight: 14 }}>
          <Ionicons name="create-outline" size={22} color={COLORS.primary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onDelete(routine)} hitSlop={10}>
          <Ionicons name="trash-outline" size={22} color={COLORS.danger} />
        </TouchableOpacity>
      </View>

      <View style={styles.daysRow}>
        {DAY_LABELS.map((label, i) => (
          <View
            key={label}
            style={[styles.dayBadge, routine.days.includes(i) && styles.dayBadgeOn]}
          >
            <Text
              style={[styles.dayText, routine.days.includes(i) && styles.dayTextOn]}
            >
              {label}
            </Text>
          </View>
        ))}
      </View>

      {linkedMeta ? (
        <View style={styles.linkedBadge}>
          <Ionicons name={linkedMeta.icon} size={14} color={COLORS.primary} />
          <Text style={styles.linkedText}>
            {linkedMeta.short} rutininde • bildirim rutin saatinde gelir
          </Text>
        </View>
      ) : (
        <View style={styles.timeRow}>
          <Ionicons name="time-outline" size={16} color={COLORS.textSecondary} />
          <Text style={styles.time}>{formatTime(routine.hour, routine.minute)}</Text>
          {routine.repeatCount > 0 && (
            <Text style={styles.repeat}>
              • Tekrar: {routine.repeatCount} kez / {routine.repeatInterval} dk
            </Text>
          )}
          {!userPaused && sosPaused && (
            <View style={styles.pausedBadge}>
              <Text style={styles.pausedText}>SOS: Duraklatıldı</Text>
            </View>
          )}
        </View>
      )}

      {userPaused && !!pauseLabel && (
        <View style={styles.userPausedRow}>
          <View style={styles.pausedBadgeInline}>
            <Text style={styles.pausedText}>⏸ {pauseLabel}</Text>
          </View>
          {onTogglePause && (
            <TouchableOpacity
              style={styles.resumeChip}
              onPress={() => onTogglePause(routine)}
            >
              <Text style={styles.resumeChipText}>▶ Devam Ettir</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {!!routine.note && <Text style={styles.note}>📝 {routine.note}</Text>}

      {showActions &&
        (!scheduledToday ? (
          <Text style={styles.notToday}>Bugün planlı değil</Text>
        ) : doneToday ? (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btn, styles.btnDone]}
              onPress={() => onDone(routine)}
              accessibilityRole="button"
              accessibilityState={{ selected: true }}
            >
              <Text style={styles.btnDoneText}>✓ Yapıldı</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => onDone(routine)}
              accessibilityRole="button"
              accessibilityState={{ selected: false }}
            >
              <Text style={styles.btnPrimaryText}>✓ Yaptım</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={() => onSnooze(routine)}>
              <Text style={styles.btnGhostText}>+15 dk Ertele</Text>
            </TouchableOpacity>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    marginBottom: 12,
  },
  cardPaused: { opacity: 0.65 },
  header: { flexDirection: 'row', alignItems: 'flex-start' },
  name: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  active: { fontSize: 13, color: COLORS.primary, marginTop: 2 },
  daysRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12 },
  dayBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: COLORS.background,
    marginRight: 6,
    marginBottom: 4,
  },
  dayBadgeOn: { backgroundColor: COLORS.primary },
  dayText: { fontSize: 12, color: COLORS.textSecondary },
  dayTextOn: { color: '#FFFFFF', fontWeight: '600' },
  timeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  time: { marginLeft: 6, fontSize: 14, fontWeight: '600', color: COLORS.text },
  repeat: { marginLeft: 8, fontSize: 12, color: COLORS.textSecondary },
  linkedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 8,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  linkedText: { marginLeft: 6, fontSize: 12, color: COLORS.primary, fontWeight: '600' },
  pausedBadge: {
    marginLeft: 10,
    backgroundColor: COLORS.warningLight,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  userPausedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    marginTop: 10,
  },
  pausedBadgeInline: {
    backgroundColor: COLORS.warningLight,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    marginRight: 8,
    marginBottom: 4,
  },
  pausedText: { fontSize: 11, color: COLORS.warning, fontWeight: '700' },
  resumeChip: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    marginBottom: 4,
  },
  resumeChipText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  note: { marginTop: 8, fontSize: 13, color: COLORS.textSecondary, lineHeight: 18 },
  notToday: { marginTop: 10, fontSize: 12, color: COLORS.textSecondary },
  actions: { flexDirection: 'row', marginTop: 12 },
  btn: { flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center' },
  btnDone: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
  },
  btnDoneText: { color: COLORS.primary, fontWeight: '700' },
  btnPrimary: { backgroundColor: COLORS.primary, marginRight: 8 },
  btnPrimaryText: { color: '#FFFFFF', fontWeight: '700' },
  btnGhost: { backgroundColor: COLORS.primaryLight, marginLeft: 8 },
  btnGhostText: { color: COLORS.primary, fontWeight: '700' },
});
