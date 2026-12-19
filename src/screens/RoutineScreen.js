import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Switch,
  FlatList,
  TouchableOpacity,
  Alert,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { FONT, softCardShadow } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import {
  getRoutines,
  saveRoutines,
  getSosMode,
  saveSosMode,
  getGroups,
  saveGroups,
  createDefaultGroups,
  getCompletionLogs,
  addCompletionEntries,
  replaceGroupCompletionEntries,
  removeCompletionEntry,
  toggleManualGroupCompletion,
  getDailyActives,
  toggleDailyActive,
  formatPauseLabel,
  isItemPaused,
  resolveExpiredPauses,
  filterActiveForDay,
} from '../services/storageService';
import {
  syncAllNotifications,
  cancelNotifications,
  cancelBackupsForDate,
  cancelRoutineNotifications,
  snoozeRoutine,
  subscribeToGroupTaps,
} from '../services/notificationService';
import {
  DAY_FULL_NAMES,
  DAY_LABELS,
  GROUP_IDS,
  GROUP_META,
  findConflicts,
  formatTime,
  getActiveById,
  getStepsForDay,
  getTodayIndex,
  isGroupDoneOn,
  isLinkedStep,
  isRoutineDoneOn,
  normalizeRoutine,
  reconcileGroups,
  stepToConflictItem,
  toDateKey,
} from '../utils/routineUtils';
import AddRoutineModal from '../components/AddRoutineModal';
import GroupEditModal from '../components/GroupEditModal';
import RoutineRunnerModal from '../components/RoutineRunnerModal';
import PauseModal from '../components/PauseModal';

const SYNC_INTERVAL_MS = 30 * 60 * 1000;
let lastSyncAt = 0;

// Bildirim senkronları art arda çalışırsa birbirini ezmesin diye sıraya alınır
let syncQueue = Promise.resolve();
const enqueue = (task) => {
  const run = syncQueue.then(task);
  syncQueue = run.catch(() => {});
  return run;
};

const WEEK_SECTIONS = [
  { groupId: 'morning', title: GROUP_META.morning.label },
  { groupId: 'evening', title: GROUP_META.evening.label },
  { groupId: null, title: 'Hatırlatıcılar' },
];

const DEFAULT_ACTIVE_CHIPS = ['BHA', 'AHA', 'Retinol', 'C Vitamini'];

const ACTIVE_CHIP_RULES = [
  { label: 'BHA', regex: /\b(bha|salisilik|salicylic|betaine\s+salicylate)\b/i },
  { label: 'AHA', regex: /\b(aha|glikolik|glycolic|laktik|lactic|mandelik|mandelic)\b/i },
  { label: 'Retinal', regex: /\bretinal(dehyde)?\b/i },
  { label: 'Retinol', regex: /\b(retinol|retinoid|adapalen|adapalene|tretinoin)\b/i },
  { label: 'C Vitamini', regex: /\b(c\s*vitamini|vitamin\s*c|askorbik|ascorbic)\b/i },
  { label: 'Azelaik Asit', regex: /\b(azelaik|azelaic)\b/i },
  { label: 'Benzoil Peroksit', regex: /\b(benzoil\s*peroksit|benzoyl\s*peroxide)\b/i },
  { label: 'Peeling', regex: /\bpeeling\b/i },
];

const ACTIVE_ID_CHIP_LABELS = {
  bha: 'BHA',
  aha: 'AHA',
  retinoid: 'Retinol',
  vitc: 'C Vitamini',
};

/** Kullanıcının mevcut rutin adımlarından ve hatırlatıcılarından aktif çip listesi çıkarır. */
const extractUserActiveChips = (groups, routines) => {
  const found = [];
  const pushChip = (label) => {
    const clean = String(label || '').trim();
    if (clean && !found.includes(clean)) found.push(clean);
  };

  const inspect = (name, activeId, category) => {
    const cleanName = String(name || '').trim();
    for (const rule of ACTIVE_CHIP_RULES) {
      if (rule.regex.test(cleanName)) {
        pushChip(rule.label);
        return;
      }
    }
    if (activeId && ACTIVE_ID_CHIP_LABELS[activeId]) {
      pushChip(ACTIVE_ID_CHIP_LABELS[activeId]);
      return;
    }
    if (category === 'active' && cleanName) {
      pushChip(cleanName.length > 20 ? `${cleanName.slice(0, 19)}…` : cleanName);
    }
  };

  GROUP_IDS.forEach((id) => {
    const steps = groups?.[id]?.steps || [];
    steps.forEach((s) => {
      if (!isLinkedStep(s)) inspect(s.name, s.activeId, s.category);
    });
  });

  (routines || []).forEach((r) => {
    inspect(r.productName, r.activeId, r.category);
  });

  return found.length > 0 ? found : DEFAULT_ACTIVE_CHIPS;
};

/** Kutusuz, doğrudan ekran gradyanı üstünde duran 7 günlük takvim şeridi. */
function FramelessWeekStrip({
  logs,
  dailyActives,
  activeChipOptions,
  onTogglePastGroup,
  onToggleDayActive,
}) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [selectedKey, setSelectedKey] = useState(null);

  const todayKey = toDateKey();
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
  const selectedActives = selected ? dailyActives?.[selected.key]?.actives || [] : [];
  const isPastDay = !!selected && selected.key < todayKey;
  const isNotFuture = !!selected && selected.key <= todayKey;
  const morningDone =
    isPastDay && entries.some((e) => e.groupId === 'morning' && e.status === 'done');
  const eveningDone =
    isPastDay && entries.some((e) => e.groupId === 'evening' && e.status === 'done');
  const mergedChips = isNotFuture
    ? [...new Set([...(activeChipOptions || DEFAULT_ACTIVE_CHIPS), ...selectedActives])]
    : [];
  const visibleSections = isPastDay
    ? WEEK_SECTIONS.filter((s) => s.groupId === null)
    : WEEK_SECTIONS;
  const visibleEntries = isPastDay
    ? entries.filter((e) => (e.groupId ?? null) === null)
    : entries;
  const hasPastActivity = morningDone || eveningDone || selectedActives.length > 0;
  const activeChipIconColor = COLORS.isDark ? '#F3B8C8' : '#A65A70';

  return (
    <View style={styles.weekWrap}>
      <View style={styles.weekStrip}>
        {days.map((d) => {
          const dayActives = dailyActives?.[d.key]?.actives || [];
          const hasDone =
            (logs[d.key] || []).some((e) => e.status === 'done') || dayActives.length > 0;
          const isSelected = d.key === selectedKey;
          return (
            <TouchableOpacity
              key={d.key}
              activeOpacity={0.75}
              style={styles.weekCell}
              onPress={() => setSelectedKey(isSelected ? null : d.key)}
            >
              <Text style={[styles.weekDayLabel, (d.isToday || isSelected) && styles.weekDayLabelOn]}>
                {DAY_LABELS[d.dayIndex]}
              </Text>
              <View
                style={[
                  styles.weekDateCircle,
                  d.isToday && styles.weekDateCircleToday,
                  isSelected && styles.weekDateCircleSelected,
                ]}
              >
                <Text
                  style={[
                    styles.weekDateText,
                    d.isToday && styles.weekDateTextToday,
                    isSelected && styles.weekDateTextSelected,
                  ]}
                >
                  {d.date}
                </Text>
              </View>
              <View style={[styles.weekDot, hasDone && styles.weekDotOn]} />
            </TouchableOpacity>
          );
        })}
      </View>

      {selected && (
        <View style={styles.weekSummary}>
          <Text style={styles.weekSummaryTitle}>
            {DAY_FULL_NAMES[selected.dayIndex]}, {selected.date}
            {selected.isToday ? ' (Bugün)' : ''}
          </Text>

          {isPastDay && onTogglePastGroup && (
            <View style={styles.weekManualRow}>
              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.weekManualBtn, morningDone && styles.weekManualBtnOn]}
                onPress={() => onTogglePastGroup(selected.key, 'morning')}
                accessibilityRole="button"
                accessibilityState={{ selected: morningDone }}
              >
                <Ionicons
                  name={morningDone ? 'checkmark-circle' : 'sunny-outline'}
                  size={15}
                  color={morningDone ? COLORS.primaryText : COLORS.textSecondary}
                />
                <Text
                  style={[styles.weekManualText, morningDone && styles.weekManualTextOn]}
                  numberOfLines={1}
                >
                  Sabah Yapıldı
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.weekManualBtn, eveningDone && styles.weekManualBtnOn]}
                onPress={() => onTogglePastGroup(selected.key, 'evening')}
                accessibilityRole="button"
                accessibilityState={{ selected: eveningDone }}
              >
                <Ionicons
                  name={eveningDone ? 'checkmark-circle' : 'moon-outline'}
                  size={15}
                  color={eveningDone ? COLORS.primaryText : COLORS.textSecondary}
                />
                <Text
                  style={[styles.weekManualText, eveningDone && styles.weekManualTextOn]}
                  numberOfLines={1}
                >
                  Akşam Yapıldı
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {isNotFuture && onToggleDayActive && (
            <View style={styles.weekActivesBlock}>
              <Text style={styles.weekActivesTitle}>Kullanılan Aktifler</Text>
              <View style={styles.weekActivesWrap}>
                {mergedChips.map((chip) => {
                  const active = selectedActives.includes(chip);
                  return (
                    <TouchableOpacity
                      key={chip}
                      activeOpacity={0.8}
                      style={[styles.weekActiveChip, active && styles.weekActiveChipOn]}
                      onPress={() => onToggleDayActive(selected.key, chip)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      {active && (
                        <Ionicons name="checkmark" size={12} color={activeChipIconColor} />
                      )}
                      <Text
                        style={[
                          styles.weekActiveChipText,
                          active && styles.weekActiveChipTextOn,
                        ]}
                      >
                        {chip}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          )}

          {visibleEntries.length === 0 ? (
            !isPastDay ? (
              selectedActives.length === 0 && (
                <Text style={styles.weekEmpty}>Bu gün için kayıt yok.</Text>
              )
            ) : (
              !hasPastActivity && (
                <Text style={styles.weekEmpty}>
                  O gün yaptığın rutinleri ve aktifleri yukarıdan işaretleyebilirsin.
                </Text>
              )
            )
          ) : (
            visibleSections.map((section) => {
              const rows = visibleEntries.filter((e) => (e.groupId ?? null) === section.groupId);
              if (rows.length === 0) return null;
              return (
                <View key={section.title} style={{ marginTop: 8 }}>
                  <Text style={styles.weekSectionTitle}>{section.title}</Text>
                  {rows.map((e) => (
                    <View key={e.id} style={styles.weekEntryRow}>
                      <Text
                        style={[
                          styles.weekMark,
                          e.status === 'done' ? styles.weekMarkDone : styles.weekMarkSkipped,
                        ]}
                      >
                        {e.status === 'done' ? '✓' : '✗'}
                      </Text>
                      <Text style={styles.weekEntryText}>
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

const SOS_ACTIVE_NAME_REGEX =
  /\b(bha|salisilik|salicylic|aha|glikolik|glycolic|laktik|lactic|mandelik|mandelic|retinol|retinal|retinoid|adapalen|tretinoin|azelaik|azelaic|benzoil|benzoyl|peeling|eksfoliyan|c\s*vitamini|vitamin\s*c|askorbik|ascorbic)\b/i;

const isRoutineSosAffected = (routine) =>
  routine?.category === 'active' ||
  SOS_ACTIVE_NAME_REGEX.test(String(routine?.productName || ''));

/** Bağımsız ve bağlı hatırlatıcı kartı (sabit saatli ve saatlik tekrarlı). */
function ReminderCard({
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
  const isInterval = !linkedMeta && routine.scheduleType === 'interval';
  const userPaused = isItemPaused(routine);
  const pauseLabel = formatPauseLabel(routine);
  const isDimmed = userPaused || sosPaused;
  const showActions = !linkedMeta && !userPaused && !sosPaused;
  const allDays = Array.isArray(routine.days) && new Set(routine.days).size === 7;
  const hours = Number(routine.intervalHours) || 2;
  const startText = routine.startTime || '09:00';
  const endText = routine.endTime || '21:00';
  const softDayAccent = COLORS.isDark ? COLORS.accent : COLORS.primary;

  return (
    <View style={[styles.ivCard, isDimmed && styles.ivCardPaused]}>
      <View style={styles.ivHeader}>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text style={styles.ivName}>{routine.productName}</Text>
          <Text style={styles.ivActive}>
            {active
              ? active.id === 'cleanser'
                ? 'Yüz Temizleyici'
                : active.name
              : isInterval
              ? 'Saatlik hatırlatıcı'
              : 'Özel hatırlatıcı'}
          </Text>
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

      {allDays ? (
        <View style={styles.ivEveryDayPill}>
          <Ionicons name="calendar-outline" size={12} color={softDayAccent} />
          <Text style={styles.ivEveryDayText}>Her gün</Text>
        </View>
      ) : (
        <View style={styles.ivDaysRow}>
          {DAY_LABELS.map((label, i) => {
            const activeDay = routine.days.includes(i);
            return (
              <View key={label} style={[styles.ivDayBadge, activeDay && styles.ivDayBadgeOn]}>
                <Text style={[styles.ivDayText, activeDay && styles.ivDayTextOn]} numberOfLines={1}>
                  {label}
                </Text>
              </View>
            );
          })}
        </View>
      )}

      {linkedMeta ? (
        <View style={styles.ivLinkedRow}>
          <Ionicons name={linkedMeta.icon} size={13} color={COLORS.accent} />
          <Text style={styles.ivLinkedText} numberOfLines={1}>
            {linkedMeta.short} rutininde • bildirim rutin saatinde gelir
          </Text>
        </View>
      ) : isInterval ? (
        <View style={styles.ivScheduleRow}>
          <View style={styles.ivSchedulePill}>
            <Ionicons name="repeat-outline" size={14} color={softDayAccent} />
            <Text style={styles.ivScheduleText}>
              Her {hours} saatte bir · {startText} – {endText}
            </Text>
          </View>
          {!userPaused && sosPaused && (
            <View style={styles.ivPausedBadge}>
              <Text style={styles.ivPausedText}>SOS: Duraklatıldı</Text>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.ivTimeRow}>
          <Ionicons name="time-outline" size={14} color={COLORS.textSecondary} />
          <Text style={styles.ivTimeText}>{formatTime(routine.hour, routine.minute)}</Text>
          {routine.repeatCount > 0 && (
            <Text style={styles.ivRepeatText}>
              • Tekrar: {routine.repeatCount} kez / {routine.repeatInterval} dk
            </Text>
          )}
          {!userPaused && sosPaused && (
            <View style={styles.ivPausedBadge}>
              <Text style={styles.ivPausedText}>SOS: Duraklatıldı</Text>
            </View>
          )}
        </View>
      )}

      {userPaused && !!pauseLabel && (
        <View style={styles.ivPausedBadgeInline}>
          <Text style={styles.ivPausedText} numberOfLines={1}>
            ⏸ {pauseLabel}
          </Text>
        </View>
      )}

      {!!routine.note && <Text style={styles.ivNote}>📝 {routine.note}</Text>}

      {showActions &&
        (!scheduledToday ? (
          <Text style={styles.ivNotToday}>Bugün planlı değil</Text>
        ) : isInterval ? null : doneToday ? (
          <View style={styles.ivActions}>
            <TouchableOpacity
              style={[styles.ivBtn, styles.ivBtnDone]}
              onPress={() => onDone(routine)}
              accessibilityRole="button"
              accessibilityState={{ selected: true }}
            >
              <Text style={styles.ivBtnDoneText}>✓ Yapıldı</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.ivActions}>
            <TouchableOpacity
              style={[styles.ivBtn, styles.ivBtnPrimary]}
              onPress={() => onDone(routine)}
              accessibilityRole="button"
              accessibilityState={{ selected: false }}
            >
              <Text style={styles.ivBtnPrimaryText}>✓ Yaptım</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.ivBtn, styles.ivBtnGhost]}
              onPress={() => onSnooze(routine)}
            >
              <Text style={styles.ivBtnGhostText}>+15 dk Ertele</Text>
            </TouchableOpacity>
          </View>
        ))}
    </View>
  );
}

/** Sabah / Akşam rutini özet kartı. */
function RoutineGroupCard({
  group,
  stepCount,
  skippedCount,
  doneToday,
  onToggle,
  onStart,
  onEdit,
}) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const meta = GROUP_META[group.id];
  const isMorning = group.id === 'morning';

  return (
    <View style={[styles.groupCardShadow, !group.enabled && styles.groupCardOff]}>
      <LinearGradient
        colors={isMorning ? COLORS.morningGradient : COLORS.eveningGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.groupCard}
      >
      <View pointerEvents="none" style={styles.groupDecorIcon}>
        <Ionicons
          name={isMorning ? 'sunny-outline' : 'moon-outline'}
          size={84}
          color={isMorning ? COLORS.warning : COLORS.accent}
        />
      </View>

      <View style={styles.groupHeader}>
        <View
          style={[
            styles.groupIconBadge,
            isMorning ? styles.groupIconMorning : styles.groupIconEvening,
          ]}
        >
          <Ionicons
            name={meta.icon}
            size={20}
            color={isMorning ? COLORS.warning : COLORS.accent}
          />
        </View>
        <Text style={styles.groupName}>{group.name}</Text>
        <Switch
          value={group.enabled}
          onValueChange={onToggle}
          trackColor={{ false: COLORS.border, true: COLORS.primary }}
          thumbColor={group.enabled ? COLORS.primaryText : COLORS.surface}
        />
      </View>

      <View style={styles.groupTimeRow}>
        <Ionicons name="time-outline" size={15} color={COLORS.textSecondary} />
        <Text style={styles.groupTime}>{formatTime(group.hour, group.minute)}</Text>
        {doneToday && (
          <View style={styles.doneBadge}>
            <Text style={styles.doneBadgeText} numberOfLines={1}>
              ✓ Tamamlandı
            </Text>
          </View>
        )}
        {group.repeatCount > 0 && (
          <Text style={styles.groupRepeat}>
            • Tekrar: {group.repeatCount} kez / {group.repeatInterval} dk
          </Text>
        )}
        {!group.enabled && <Text style={styles.groupOffText}>• Bildirim kapalı</Text>}
      </View>

      <Text style={styles.groupSteps}>
        Bugün {stepCount} adım
        {skippedCount > 0 ? ` (SOS nedeniyle ${skippedCount} adım atlanır)` : ''}
      </Text>

      <View style={styles.groupActions}>
        <TouchableOpacity
          style={[
            styles.groupBtn,
            doneToday ? styles.groupBtnDone : styles.groupBtnPrimary,
          ]}
          onPress={onStart}
        >
          {doneToday ? (
            <Text style={styles.groupBtnDoneText} numberOfLines={1}>
              ↻ Tekrarla
            </Text>
          ) : (
            <>
              <Ionicons name="play" size={14} color={COLORS.primaryText} />
              <Text style={styles.groupBtnPrimaryText} numberOfLines={1}>
                Başlat
              </Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.groupBtn, styles.groupBtnGhost]} onPress={onEdit}>
          <Ionicons name="create-outline" size={16} color={COLORS.primary} />
          <Text style={styles.groupBtnGhostText} numberOfLines={1}>
            Düzenle
          </Text>
        </TouchableOpacity>
      </View>
      </LinearGradient>
    </View>
  );
}

const loadAll = async () => {
  const [routines, groups, sosActive, logs, dailyActives] = await Promise.all([
    getRoutines(),
    getGroups(),
    getSosMode(),
    getCompletionLogs(),
    getDailyActives(),
  ]);
  const normalized = routines.map(normalizeRoutine);
  const reconciled = reconcileGroups(groups, normalized);
  const resolved = resolveExpiredPauses(normalized, reconciled);
  if (resolved.changed) {
    await Promise.all([saveRoutines(resolved.routines), saveGroups(resolved.groups)]);
  }
  return {
    routines: resolved.routines,
    groups: resolved.groups,
    sosActive,
    logs,
    dailyActives,
    expiredReactivated: resolved.changed,
  };
};

/** Senkron sonucundaki bildirim kimliklerini ve süresi dolan duraklatmaları güncel verinin üstüne işler. */
const mergeSync = (cur, res) => {
  const byId = new Map(res.routines.map((r) => [r.id, r]));
  const groups = { ...cur.groups };
  GROUP_IDS.forEach((id) => {
    const s = res.groups[id];
    if (s && groups[id]) {
      groups[id] = {
        ...groups[id],
        steps: s.steps ?? groups[id].steps,
        notificationIds: s.notificationIds,
        backupIds: s.backupIds,
      };
    }
  });
  return {
    ...cur,
    groups,
    routines: cur.routines.map((r) => {
      const s = byId.get(r.id);
      return s
        ? {
            ...r,
            notificationIds: s.notificationIds,
            backupIds: s.backupIds,
            snoozeId: s.snoozeId,
            paused: s.paused,
            pausedUntil: s.pausedUntil ?? null,
          }
        : r;
    }),
  };
};

export default function RoutineScreen({ navigation }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [data, setData] = useState({
    routines: [],
    groups: createDefaultGroups(),
    sosActive: false,
    logs: {},
    dailyActives: {},
  });
  const dataRef = useRef(data);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState(null);
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [pausingRoutine, setPausingRoutine] = useState(null);
  const [runner, setRunner] = useState({ visible: false, group: null, steps: [], sosSkipped: [] });
  const listRef = useRef(null);

  const { routines, groups, sosActive, logs, dailyActives } = data;

  /* ------------------------- Durum yönetimi ------------------------- */

  const commit = (next) => {
    dataRef.current = next;
    setData(next);
  };

  const runSync = () =>
    enqueue(async () => {
      const res = await syncAllNotifications(dataRef.current);
      const merged = mergeSync(dataRef.current, res);
      commit(merged);
      await Promise.all([saveRoutines(merged.routines), saveGroups(merged.groups)]);
      lastSyncAt = Date.now();
    }).catch((e) => console.warn('Bildirim senkronu başarısız:', e));

  const update = async (next, { sync = true } = {}) => {
    commit(next);
    await Promise.all([saveRoutines(next.routines), saveGroups(next.groups)]);
    if (sync) runSync();
  };

  useEffect(() => {
    let alive = true;
    const reload = async () => {
      const loaded = await loadAll();
      if (!alive) return;
      commit({
        routines: loaded.routines,
        groups: loaded.groups,
        sosActive: loaded.sosActive,
        logs: loaded.logs,
        dailyActives: loaded.dailyActives,
      });
      if (loaded.expiredReactivated || Date.now() - lastSyncAt > SYNC_INTERVAL_MS) {
        runSync();
      }
    };

    reload();
    const unsubscribe = navigation?.addListener('focus', reload);
    const unsubTab = navigation?.addListener('tabPress', () => {
      if (navigation.isFocused()) {
        listRef.current?.scrollToOffset({ offset: 0, animated: true });
      }
    });
    return () => {
      alive = false;
      unsubscribe?.();
      unsubTab?.();
    };
  }, [navigation]);

  useLayoutEffect(() => {
    navigation?.setOptions({
      headerRight: () => (
        <TouchableOpacity
          style={styles.headerAddBtn}
          onPress={() => setModalVisible(true)}
          activeOpacity={0.8}
          hitSlop={8}
          accessibilityLabel="Yeni Rutin Ekle"
        >
          <Ionicons name="add" size={16} color={COLORS.primaryText} />
          <Text style={styles.headerAddText}>Ekle</Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, styles, COLORS]);

  /* ------------------------ Rutin akışı (Başlat) ------------------------ */

  const openRunner = async (groupId) => {
    const [gs, rs, sos] = await Promise.all([getGroups(), getRoutines(), getSosMode()]);
    const normalized = rs.map(normalizeRoutine);
    const resolved = resolveExpiredPauses(normalized, reconcileGroups(gs, normalized));
    if (resolved.changed) {
      await Promise.all([saveRoutines(resolved.routines), saveGroups(resolved.groups)]);
    }
    const group = resolved.groups[groupId];
    if (!group) return;
    const { activeGroup, activeRoutines } = filterActiveForDay(group, resolved.routines);
    const { steps, sosSkipped } = getStepsForDay(activeGroup, activeRoutines, getTodayIndex(), sos);
    setRunner({ visible: true, group, steps, sosSkipped });
  };

  // Bildirime dokunulunca (data.groupId) akışı aç
  const openRunnerRef = useRef(openRunner);
  openRunnerRef.current = openRunner;
  useEffect(() => subscribeToGroupTaps((groupId) => openRunnerRef.current(groupId)), []);

  const completeRunner = async (results) => {
    const groupId = runner.group.id;
    const todayKey = toDateKey();
    const entries = results.map(({ step, status }) => ({
      id: step.key,
      label: step.name,
      groupId,
      status,
    }));
    const nextLogs = await replaceGroupCompletionEntries(todayKey, groupId, entries);
    const cur = dataRef.current;
    // Bugünün kalan yedek (tekrar) bildirimlerini iptal et
    const backupIds = await cancelBackupsForDate(cur.groups[groupId].backupIds, todayKey);
    await update(
      {
        ...cur,
        logs: nextLogs,
        groups: { ...cur.groups, [groupId]: { ...cur.groups[groupId], backupIds } },
      },
      { sync: false }
    );
  };

  /* --------------------------- SOS modu --------------------------- */

  const toggleSos = async (value) => {
    await saveSosMode(value);
    await update({ ...dataRef.current, sosActive: value });
  };

  /* ----------------------- Sabah / Akşam düzenleme ----------------------- */

  const toggleGroup = (id, value) => {
    const cur = dataRef.current;
    update({ ...cur, groups: { ...cur.groups, [id]: { ...cur.groups[id], enabled: value } } });
  };

  const saveGroupEdit = async ({ group, linkedIds }) => {
    const cur = dataRef.current;
    const nextRoutines = cur.routines.map((r) => {
      if (linkedIds.includes(r.id)) return { ...r, location: group.id };
      if (r.location === group.id) return { ...r, location: 'standalone' };
      return r;
    });
    const nextGroups = reconcileGroups({ ...cur.groups, [group.id]: group }, nextRoutines);
    setEditingGroupId(null);
    await update({ ...cur, routines: nextRoutines, groups: nextGroups });
  };

  /* ---------------------- Bağımsız hatırlatıcılar ---------------------- */

  const closeModal = () => {
    setModalVisible(false);
    setEditingRoutine(null);
  };

  const openEdit = (routine) => {
    setEditingRoutine(routine);
    setModalVisible(true);
  };

  const saveRoutine = async (form) => {
    const cur = dataRef.current;
    let nextRoutines;
    if (editingRoutine) {
      nextRoutines = cur.routines.map((r) => (r.id === editingRoutine.id ? { ...r, ...form } : r));
    } else {
      nextRoutines = [
        ...cur.routines,
        normalizeRoutine({ ...form, id: Date.now().toString(), paused: false, pausedUntil: null }),
      ];
    }
    const nextGroups = reconcileGroups(cur.groups, nextRoutines);
    closeModal();
    await update({ ...cur, routines: nextRoutines, groups: nextGroups });
  };

  const handleSubmit = (form) => {
    const cur = dataRef.current;
    const group = form.location !== 'standalone' ? cur.groups[form.location] : null;
    const ownSteps = group
      ? group.steps.filter((s) => !isLinkedStep(s)).map(stepToConflictItem)
      : [];
    const existing = [...cur.routines, ...ownSteps];
    const conflicts = findConflicts(form, existing, editingRoutine?.id ?? null);
    if (conflicts.length === 0) {
      saveRoutine(form);
      return;
    }
    Alert.alert(
      '⚠️ İçerik Çakışması',
      `Aynı güne çakışan aktifler ekleniyor:\n\n${conflicts
        .map((c) => `• ${c.message}`)
        .join('\n')}\n\nBu kombinasyon cildini tahriş edebilir. Yine de kaydetmek istiyor musun?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Yine de Kaydet', style: 'destructive', onPress: () => saveRoutine(form) },
      ]
    );
  };

  const deleteRoutine = (routine) => {
    Alert.alert('Rutini Sil', `"${routine.productName}" silinsin mi?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          await cancelRoutineNotifications(routine);
          const cur = dataRef.current;
          const nextRoutines = cur.routines.filter((r) => r.id !== routine.id);
          const nextGroups = reconcileGroups(cur.groups, nextRoutines);
          await update({ ...cur, routines: nextRoutines, groups: nextGroups });
        },
      },
    ]);
  };

  // Süreli / süresiz duraklatma (duraklatılmışsa modal sormadan hemen aç)
  const handleTogglePause = async (routine) => {
    if (isItemPaused(routine)) {
      const cur = dataRef.current;
      const nextRoutines = cur.routines.map((r) =>
        r.id === routine.id ? { ...r, paused: false, pausedUntil: null } : r
      );
      await update({ ...cur, routines: nextRoutines }, { sync: true });
      return;
    }
    setPausingRoutine(routine);
  };

  const confirmPauseRoutine = async ({ paused, pausedUntil }) => {
    if (!pausingRoutine) return;
    const targetId = pausingRoutine.id;
    setPausingRoutine(null);
    const cur = dataRef.current;
    const nextRoutines = cur.routines.map((r) =>
      r.id === targetId ? { ...r, paused, pausedUntil } : r
    );
    await update({ ...cur, routines: nextRoutines }, { sync: true });
  };

  // ✓ Yaptım / ✓ Yapıldı (toggle):
  // İşaretli değilse geçmişe işleyip bugünün yedek/erteleme bildirimlerini iptal eder;
  // işaretliyse geçmişten kaldırıp bildirimleri yeniden senkronize eder.
  const toggleDone = async (routine) => {
    const todayKey = toDateKey();
    const cur = dataRef.current;
    const entryId = `routine:${routine.id}`;

    if (isRoutineDoneOn(cur.logs, todayKey, routine.id)) {
      const nextLogs = await removeCompletionEntry(todayKey, entryId);
      await update({ ...dataRef.current, logs: nextLogs }, { sync: true });
      return;
    }

    const nextLogs = await addCompletionEntries(todayKey, [
      { id: entryId, label: routine.productName, groupId: null, status: 'done' },
    ]);
    const backupIds = await cancelBackupsForDate(routine.backupIds, todayKey);
    if (routine.snoozeId) await cancelNotifications([routine.snoozeId]);
    const latest = dataRef.current;
    await update(
      {
        ...latest,
        logs: nextLogs,
        routines: latest.routines.map((r) =>
          r.id === routine.id ? { ...r, backupIds, snoozeId: null } : r
        ),
      },
      { sync: false }
    );
  };

  // +15 dk Ertele: tek seferlik bildirim kur
  const snooze = async (routine) => {
    const id = await snoozeRoutine(routine);
    if (!id) {
      Alert.alert('Bildirim Kurulamadı', 'Erteleme için bildirim izni vermen gerekiyor.');
      return;
    }
    const cur = dataRef.current;
    await update(
      {
        ...cur,
        routines: cur.routines.map((r) => (r.id === routine.id ? { ...r, snoozeId: id } : r)),
      },
      { sync: false }
    );
    Alert.alert('Ertelendi ⏰', `"${routine.productName}" 15 dakika sonra tekrar hatırlatılacak.`);
  };

  const handleTogglePastGroup = async (dateKey, groupId) => {
    if (!dateKey || dateKey >= toDateKey()) return;
    const nextLogs = await toggleManualGroupCompletion(dateKey, groupId);
    commit({ ...dataRef.current, logs: nextLogs });
  };

  const handleToggleDayActive = async (dateKey, activeLabel) => {
    if (!dateKey || dateKey > toDateKey()) return;
    const nextDailyActives = await toggleDailyActive(dateKey, activeLabel);
    commit({ ...dataRef.current, dailyActives: nextDailyActives });
  };

  /* ------------------------------ Arayüz ------------------------------ */

  const todayIdx = getTodayIndex();
  const todayKey = toDateKey();
  const editingGroup = editingGroupId ? groups[editingGroupId] : null;
  const activeChipOptions = extractUserActiveChips(groups, routines);

  const header = (
    <View>
      <FramelessWeekStrip
        logs={logs}
        dailyActives={dailyActives}
        activeChipOptions={activeChipOptions}
        onTogglePastGroup={handleTogglePastGroup}
        onToggleDayActive={handleToggleDayActive}
      />

      <View style={[styles.sosCard, sosActive && styles.sosCardOn]}>
        <Ionicons
          name={sosActive ? 'shield-checkmark' : 'shield-outline'}
          size={19}
          color={sosActive ? COLORS.danger : COLORS.accent}
          style={styles.sosIcon}
        />
        <View style={{ flex: 1, paddingRight: 10 }}>
          <Text style={styles.sosTitle} numberOfLines={1}>
            SOS Bariyer Onarım Modu
          </Text>
          <Text style={styles.sosDesc} numberOfLines={1}>
            {sosActive
              ? 'Aktif içerik bildirimleri duraklatıldı'
              : 'Aktif içerik bildirimlerini duraklatır'}
          </Text>
        </View>
        <Switch
          value={sosActive}
          onValueChange={toggleSos}
          trackColor={{ false: COLORS.border, true: COLORS.danger }}
          thumbColor="#FFFFFF"
        />
      </View>

      {GROUP_IDS.map((id) => {
        const group = groups[id];
        const { activeGroup, activeRoutines } = filterActiveForDay(group, routines);
        const info = getStepsForDay(activeGroup, activeRoutines, todayIdx, sosActive);
        return (
          <RoutineGroupCard
            key={id}
            group={group}
            stepCount={info.steps.length}
            skippedCount={info.sosSkipped.length}
            doneToday={isGroupDoneOn(logs, todayKey, id)}
            onToggle={(v) => toggleGroup(id, v)}
            onStart={() => openRunner(id)}
            onEdit={() => setEditingGroupId(id)}
          />
        );
      })}

      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() =>
          navigation?.navigate('Cilt Asistanı', {
            autoPrompt:
              'Mevcut sabah, akşam ve bağımsız rutinlerimi aktif uyumu, sıralama ve eksikler açısından inceler misin?',
          })
        }
        style={styles.aiReviewWrap}
      >
        <LinearGradient
          colors={COLORS.heroGradient}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.aiReviewBtn}
        >
          <Text style={styles.aiReviewText}>✨ Rutinimi AI'a Yorumlat</Text>
        </LinearGradient>
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Bağımsız Hatırlatıcılar</Text>
    </View>
  );

  return (
    <LinearGradient
      colors={COLORS.screenGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ flex: 1 }}
    >
      <View style={styles.container}>
        <FlatList
          ref={listRef}
          style={{ backgroundColor: 'transparent' }}
          data={routines}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={header}
          renderItem={({ item }) => {
            const sosPaused =
              sosActive && item.location === 'standalone' && isRoutineSosAffected(item);
            return (
              <ReminderCard
                routine={item}
                sosPaused={sosPaused}
                scheduledToday={item.days.includes(todayIdx)}
                doneToday={isRoutineDoneOn(logs, todayKey, item.id)}
                onEdit={openEdit}
                onDelete={deleteRoutine}
                onDone={toggleDone}
                onSnooze={snooze}
                onTogglePause={handleTogglePause}
              />
            );
          }}
          contentContainerStyle={{ paddingBottom: 32 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyText}>
                Henüz rutin eklemedin. Başlamak için sağ üstteki + Ekle butonunu kullan.
              </Text>
            </View>
          }
        />

        <AddRoutineModal
          visible={modalVisible}
          routine={editingRoutine}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />

        <GroupEditModal
          visible={!!editingGroup}
          group={editingGroup}
          routines={routines}
          onClose={() => setEditingGroupId(null)}
          onSave={saveGroupEdit}
        />

        <RoutineRunnerModal
          visible={runner.visible}
          group={runner.group}
          steps={runner.steps}
          sosSkipped={runner.sosSkipped}
          onClose={() => setRunner((r) => ({ ...r, visible: false }))}
          onComplete={completeRunner}
        />

        <PauseModal
          visible={!!pausingRoutine}
          itemName={pausingRoutine?.productName}
          onClose={() => setPausingRoutine(null)}
          onConfirm={confirmPauseRoutine}
        />
      </View>
    </LinearGradient>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent', paddingHorizontal: 16, paddingTop: 6 },
  headerAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 14,
  },
  headerAddText: {
    color: COLORS.primaryText,
    fontSize: 13,
    fontFamily: FONT.semibold,
    marginLeft: 3,
  },

  /* Kutusuz Haftalık Takvim Şeridi */
  weekWrap: { marginBottom: 14 },
  weekStrip: {
    flexDirection: 'row',
    backgroundColor: 'transparent',
    borderWidth: 0,
    elevation: 0,
    paddingVertical: 4,
  },
  weekCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  weekDayLabel: {
    fontFamily: FONT.medium,
    fontSize: 11,
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  weekDayLabelOn: {
    fontFamily: FONT.bold,
    color: COLORS.text,
  },
  weekDateCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekDateCircleToday: {
    backgroundColor: COLORS.primary,
  },
  weekDateCircleSelected: {
    backgroundColor: COLORS.accent,
  },
  weekDateText: {
    fontSize: 14,
    fontFamily: FONT.semibold,
    color: COLORS.text,
  },
  weekDateTextToday: {
    color: COLORS.primaryText,
    fontFamily: FONT.bold,
  },
  weekDateTextSelected: {
    color: COLORS.isDark ? COLORS.primaryText : '#FFFFFF',
    fontFamily: FONT.bold,
  },
  weekDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 5,
    backgroundColor: 'transparent',
  },
  weekDotOn: {
    backgroundColor: COLORS.accent,
  },
  weekSummary: {
    marginTop: 10,
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    padding: 15,
    ...softCardShadow(COLORS),
  },
  weekSummaryTitle: { fontSize: 14, fontFamily: FONT.bold, color: COLORS.text },
  weekManualRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    marginBottom: 4,
  },
  weekManualBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  weekManualBtnOn: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  weekManualText: {
    fontSize: 12,
    fontFamily: FONT.semibold,
    color: COLORS.text,
  },
  weekManualTextOn: {
    color: COLORS.primaryText,
  },
  weekActivesBlock: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  weekActivesTitle: {
    fontSize: 11.5,
    fontFamily: FONT.semibold,
    color: COLORS.textSecondary,
    marginBottom: 7,
  },
  weekActivesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  weekActiveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  weekActiveChipOn: {
    backgroundColor: COLORS.isDark
      ? 'rgba(201, 123, 144, 0.22)'
      : 'rgba(201, 123, 144, 0.14)',
    borderColor: COLORS.isDark ? '#D98FA4' : COLORS.accent,
  },
  weekActiveChipText: {
    fontSize: 12,
    fontFamily: FONT.medium,
    color: COLORS.text,
  },
  weekActiveChipTextOn: {
    color: COLORS.isDark ? '#F3B8C8' : '#A65A70',
    fontFamily: FONT.semibold,
  },
  weekEmpty: { fontFamily: FONT.regular, marginTop: 6, fontSize: 13, color: COLORS.textSecondary },
  weekSectionTitle: {
    fontSize: 12,
    fontFamily: FONT.semibold,
    color: COLORS.textSecondary,
    marginBottom: 2,
  },
  weekEntryRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  weekMark: { width: 20, fontSize: 15, fontFamily: FONT.bold },
  weekMarkDone: { color: COLORS.success },
  weekMarkSkipped: { color: COLORS.danger },
  weekEntryText: { fontFamily: FONT.regular, flex: 1, fontSize: 13, color: COLORS.text },

  /* SOS Şeridi */
  sosCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 14,
    ...softCardShadow(COLORS),
  },
  sosCardOn: {
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.danger,
  },
  sosIcon: { marginRight: 10 },
  sosTitle: { fontSize: 14, fontFamily: FONT.bold, color: COLORS.text },
  sosDesc: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },

  /* Sabah / Akşam Kartları */
  groupCardShadow: {
    borderRadius: 24,
    marginBottom: 14,
    backgroundColor: COLORS.surface,
    ...softCardShadow(COLORS),
  },
  groupCard: {
    borderRadius: 24,
    padding: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  groupCardOff: { opacity: 0.75 },
  groupDecorIcon: {
    position: 'absolute',
    top: -10,
    right: -10,
    opacity: 0.12,
  },
  groupHeader: { flexDirection: 'row', alignItems: 'center' },
  groupIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupIconMorning: { backgroundColor: COLORS.warningSoft },
  groupIconEvening: { backgroundColor: COLORS.surface },
  groupName: { flex: 1, marginLeft: 10, fontSize: 16, fontFamily: FONT.bold, color: COLORS.text },
  groupTimeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  groupTime: { marginLeft: 6, fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text },
  doneBadge: {
    backgroundColor: COLORS.successSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    marginLeft: 8,
  },
  doneBadgeText: {
    fontSize: 11,
    fontFamily: FONT.semibold,
    color: COLORS.success,
  },
  groupRepeat: { fontFamily: FONT.regular, marginLeft: 8, fontSize: 12, color: COLORS.textSecondary },
  groupOffText: { fontFamily: FONT.regular, marginLeft: 8, fontSize: 12, color: COLORS.warning },
  groupSteps: { fontFamily: FONT.regular, marginTop: 8, fontSize: 13, color: COLORS.textSecondary },
  groupActions: { flexDirection: 'row', marginTop: 14 },
  groupBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  groupBtnPrimary: { backgroundColor: COLORS.primary, marginRight: 8 },
  groupBtnPrimaryText: { color: COLORS.primaryText, fontSize: 14, fontFamily: FONT.semibold, marginLeft: 6 },
  groupBtnDone: {
    backgroundColor: COLORS.surface,
    borderWidth: COLORS.isDark ? 1 : 0,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  groupBtnDoneText: { color: COLORS.text, fontSize: 14, fontFamily: FONT.semibold },
  groupBtnGhost: {
    backgroundColor: COLORS.surface,
    borderWidth: COLORS.isDark ? 1 : 0,
    borderColor: COLORS.border,
    marginLeft: 8,
  },
  groupBtnGhostText: { color: COLORS.text, fontSize: 14, fontFamily: FONT.semibold, marginLeft: 6 },
  aiReviewWrap: {
    marginBottom: 14,
    borderRadius: 999,
    ...softCardShadow(COLORS),
  },
  aiReviewBtn: {
    borderWidth: COLORS.isDark ? 1 : 0,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    overflow: 'hidden',
  },
  aiReviewText: { color: COLORS.text, fontSize: 14, fontFamily: FONT.semibold },
  sectionTitle: { fontSize: 16, fontFamily: FONT.bold, color: COLORS.text, marginTop: 6, marginBottom: 10 },
  empty: { padding: 24, alignItems: 'center' },
  emptyText: { color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20 },

  /* Bağımsız / Bağlı Hatırlatıcı Kartı */
  ivCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 15,
    marginBottom: 12,
    gap: 8,
    ...softCardShadow(COLORS),
  },
  ivCardPaused: { opacity: 0.7 },
  ivHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  ivName: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.text },
  ivActive: { fontFamily: FONT.medium, fontSize: 12, color: COLORS.accent, marginTop: 1 },
  ivEveryDayPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.isDark ? COLORS.secondary : 'rgba(58, 90, 72, 0.18)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  ivEveryDayText: {
    fontSize: 11.5,
    fontFamily: FONT.semibold,
    color: COLORS.isDark ? COLORS.accent : COLORS.primary,
  },
  ivDaysRow: { flexDirection: 'row', gap: 4 },
  ivDayBadge: {
    flex: 1,
    height: 26,
    paddingHorizontal: 0,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ivDayBadgeOn: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.isDark ? COLORS.secondary : 'rgba(58, 90, 72, 0.2)',
  },
  ivDayText: { fontFamily: FONT.medium, fontSize: 11, color: COLORS.textSecondary },
  ivDayTextOn: {
    color: COLORS.isDark ? COLORS.accent : COLORS.primary,
    fontFamily: FONT.semibold,
  },
  ivLinkedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ivLinkedText: {
    flex: 1,
    fontSize: 12,
    color: COLORS.textSecondary,
    fontFamily: FONT.medium,
  },
  ivTimeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  ivTimeText: { marginLeft: 5, fontSize: 13, fontFamily: FONT.semibold, color: COLORS.text },
  ivRepeatText: {
    fontFamily: FONT.regular,
    marginLeft: 8,
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  ivScheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  ivSchedulePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ivScheduleText: {
    fontSize: 12.5,
    fontFamily: FONT.semibold,
    color: COLORS.isDark ? COLORS.accent : COLORS.primary,
  },
  ivPausedBadge: {
    marginLeft: 4,
    backgroundColor: COLORS.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  ivPausedBadgeInline: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.warningSoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  ivPausedText: { fontSize: 11, color: COLORS.warning, fontFamily: FONT.semibold },
  ivNote: { fontFamily: FONT.regular, fontSize: 12.5, color: COLORS.textSecondary, lineHeight: 17 },
  ivNotToday: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary },
  ivActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  ivBtn: { flex: 1, paddingVertical: 9, borderRadius: 999, alignItems: 'center' },
  ivBtnDone: {
    backgroundColor: COLORS.successSoft,
    borderWidth: COLORS.isDark ? 1 : 0,
    borderColor: COLORS.border,
  },
  ivBtnDoneText: { color: COLORS.success, fontSize: 13, fontFamily: FONT.semibold },
  ivBtnPrimary: { backgroundColor: COLORS.primary },
  ivBtnPrimaryText: { color: COLORS.primaryText, fontSize: 13, fontFamily: FONT.semibold },
  ivBtnGhost: {
    backgroundColor: COLORS.surfaceSoft,
    borderWidth: COLORS.isDark ? 1 : 0,
    borderColor: COLORS.border,
  },
  ivBtnGhostText: { color: COLORS.text, fontSize: 13, fontFamily: FONT.semibold },
});
