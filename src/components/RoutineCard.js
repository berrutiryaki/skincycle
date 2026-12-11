import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT, softCardShadow } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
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
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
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
            style={{ marginRight: 12 }}
            accessibilityLabel={userPaused ? 'Devam ettir' : 'Duraklat'}
          >
            <Ionicons
              name={userPaused ? 'play-circle-outline' : 'pause-circle-outline'}
              size={21}
              color={userPaused ? COLORS.primary : COLORS.warning}
            />
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => onEdit(routine)} hitSlop={10} style={{ marginRight: 12 }}>
          <Ionicons name="create-outline" size={20} color={COLORS.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => onDelete(routine)} hitSlop={10}>
          <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
        </TouchableOpacity>
      </View>

      <View style={styles.daysRow}>
        {DAY_LABELS.map((label, i) => {
          const activeDay = routine.days.includes(i);
          return (
            <View key={label} style={[styles.dayBadge, activeDay && styles.dayBadgeOn]}>
              <Text style={[styles.dayText, activeDay && styles.dayTextOn]} numberOfLines={1}>
                {label}
              </Text>
            </View>
          );
        })}
      </View>

      {linkedMeta ? (
        <View style={styles.linkedRow}>
          <Ionicons name={linkedMeta.icon} size={13} color={COLORS.accent} />
          <Text style={styles.linkedText} numberOfLines={1}>
            {linkedMeta.short} rutininde • bildirim rutin saatinde gelir
          </Text>
        </View>
      ) : (
        <View style={styles.timeRow}>
          <Ionicons name="time-outline" size={14} color={COLORS.textSecondary} />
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
        <View style={styles.pausedBadgeInline}>
          <Text style={styles.pausedText} numberOfLines={1}>
            ⏸ {pauseLabel}
          </Text>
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

const createStyles = (COLORS) =>
  StyleSheet.create({
    card: {
      backgroundColor: COLORS.surface,
      borderRadius: 22,
      padding: 15,
      marginBottom: 12,
      gap: 8,
      ...softCardShadow(COLORS),
    },
    cardPaused: { opacity: 0.7 },
    header: { flexDirection: 'row', alignItems: 'flex-start' },
    name: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.text },
    active: { fontFamily: FONT.medium, fontSize: 12, color: COLORS.accent, marginTop: 1 },
    daysRow: { flexDirection: 'row', gap: 4 },
    dayBadge: {
      flex: 1,
      height: 26,
      paddingHorizontal: 0,
      borderRadius: 999,
      backgroundColor: COLORS.surfaceSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayBadgeOn: { backgroundColor: COLORS.primary },
    dayText: { fontFamily: FONT.medium, fontSize: 11, color: COLORS.textSecondary },
    dayTextOn: { color: COLORS.primaryText, fontFamily: FONT.semibold },
    timeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
    time: { marginLeft: 5, fontSize: 13, fontFamily: FONT.semibold, color: COLORS.text },
    repeat: { fontFamily: FONT.regular, marginLeft: 8, fontSize: 12, color: COLORS.textSecondary },
    linkedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    linkedText: {
      flex: 1,
      fontSize: 12,
      color: COLORS.textSecondary,
      fontFamily: FONT.medium,
    },
    pausedBadge: {
      marginLeft: 8,
      backgroundColor: COLORS.warningSoft,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
    },
    pausedBadgeInline: {
      alignSelf: 'flex-start',
      backgroundColor: COLORS.warningSoft,
      paddingHorizontal: 9,
      paddingVertical: 3,
      borderRadius: 999,
    },
    pausedText: { fontSize: 11, color: COLORS.warning, fontFamily: FONT.semibold },
    note: { fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.textSecondary, lineHeight: 17 },
    notToday: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary },
    actions: { flexDirection: 'row', gap: 8, marginTop: 2 },
    btn: { flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center' },
    btnDone: {
      backgroundColor: COLORS.successSoft,
      borderWidth: COLORS.isDark ? 1 : 0,
      borderColor: COLORS.border,
    },
    btnDoneText: { color: COLORS.success, fontSize: 13, fontFamily: FONT.semibold },
    btnPrimary: { backgroundColor: COLORS.primary },
    btnPrimaryText: { color: COLORS.primaryText, fontSize: 13, fontFamily: FONT.semibold },
    btnGhost: {
      backgroundColor: COLORS.surfaceSoft,
      borderWidth: COLORS.isDark ? 1 : 0,
      borderColor: COLORS.border,
    },
    btnGhostText: { color: COLORS.text, fontSize: 13, fontFamily: FONT.semibold },
  });
