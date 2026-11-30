import React from 'react';
import { View, Text, Switch, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { GROUP_META, formatTime } from '../utils/routineUtils';

/** Sabah / Akşam rutini özet kartı. */
export default function GroupCard({
  group,
  stepCount,
  skippedCount,
  doneToday,
  onToggle,
  onStart,
  onEdit,
}) {
  const meta = GROUP_META[group.id];

  return (
    <View style={[styles.card, !group.enabled && styles.cardOff]}>
      <View style={styles.header}>
        <Ionicons name={meta.icon} size={22} color={COLORS.primary} />
        <Text style={styles.name}>{group.name}</Text>
        <Switch
          value={group.enabled}
          onValueChange={onToggle}
          trackColor={{ false: COLORS.border, true: COLORS.primary }}
          thumbColor="#FFFFFF"
        />
      </View>

      <View style={styles.timeRow}>
        <Ionicons name="time-outline" size={16} color={COLORS.textSecondary} />
        <Text style={styles.time}>{formatTime(group.hour, group.minute)}</Text>
        {group.repeatCount > 0 && (
          <Text style={styles.repeat}>
            • Tekrar: {group.repeatCount} kez / {group.repeatInterval} dk
          </Text>
        )}
        {!group.enabled && <Text style={styles.offText}>• Bildirim kapalı</Text>}
      </View>

      <Text style={styles.steps}>
        Bugün {stepCount} adım
        {skippedCount > 0 ? ` (SOS nedeniyle ${skippedCount} adım atlanır)` : ''}
      </Text>
      {doneToday && <Text style={styles.done}>✓ Bugün tamamlandı</Text>}

      <View style={styles.actions}>
        <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={onStart}>
          <Ionicons name="play" size={14} color="#FFFFFF" />
          <Text style={styles.btnPrimaryText}>Başlat</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onEdit}>
          <Ionicons name="create-outline" size={16} color={COLORS.primary} />
          <Text style={styles.btnGhostText}>Düzenle</Text>
        </TouchableOpacity>
      </View>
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
  cardOff: { opacity: 0.75 },
  header: { flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1, marginLeft: 8, fontSize: 16, fontWeight: '700', color: COLORS.text },
  timeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  time: { marginLeft: 6, fontSize: 14, fontWeight: '600', color: COLORS.text },
  repeat: { marginLeft: 8, fontSize: 12, color: COLORS.textSecondary },
  offText: { marginLeft: 8, fontSize: 12, color: COLORS.warning },
  steps: { marginTop: 8, fontSize: 13, color: COLORS.textSecondary },
  done: { marginTop: 4, fontSize: 13, fontWeight: '600', color: COLORS.primary },
  actions: { flexDirection: 'row', marginTop: 12 },
  btn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 12,
  },
  btnPrimary: { backgroundColor: COLORS.primary, marginRight: 8 },
  btnPrimaryText: { color: '#FFFFFF', fontWeight: '700', marginLeft: 6 },
  btnGhost: { backgroundColor: COLORS.primaryLight, marginLeft: 8 },
  btnGhostText: { color: COLORS.primary, fontWeight: '700', marginLeft: 6 },
});
