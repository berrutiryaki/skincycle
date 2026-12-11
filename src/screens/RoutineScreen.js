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
import RoutineCard from '../components/RoutineCard';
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

/** Kutusuz, doğrudan ekran gradyanı üstünde duran 7 günlük takvim şeridi. */
function FramelessWeekStrip({ logs }) {
  const { styles } = useThemedStyles(createStyles);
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
    <View style={styles.weekWrap}>
      <View style={styles.weekStrip}>
        {days.map((d) => {
          const hasDone = (logs[d.key] || []).some((e) => e.status === 'done');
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
          {entries.length === 0 ? (
            <Text style={styles.weekEmpty}>Bu gün için kayıt yok.</Text>
          ) : (
            WEEK_SECTIONS.map((section) => {
              const rows = entries.filter((e) => (e.groupId ?? null) === section.groupId);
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
  const [routines, groups, sosActive, logs] = await Promise.all([
    getRoutines(),
    getGroups(),
    getSosMode(),
    getCompletionLogs(),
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
  });
  const dataRef = useRef(data);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingRoutine, setEditingRoutine] = useState(null);
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [pausingRoutine, setPausingRoutine] = useState(null);
  const [runner, setRunner] = useState({ visible: false, group: null, steps: [], sosSkipped: [] });
  const listRef = useRef(null);

  const { routines, groups, sosActive, logs } = data;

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

  /* ------------------------------ Arayüz ------------------------------ */

  const todayIdx = getTodayIndex();
  const todayKey = toDateKey();
  const editingGroup = editingGroupId ? groups[editingGroupId] : null;

  const header = (
    <View>
      <FramelessWeekStrip logs={logs} />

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
          renderItem={({ item }) => (
            <RoutineCard
              routine={item}
              sosPaused={sosActive && item.location === 'standalone' && item.category === 'active'}
              scheduledToday={item.days.includes(todayIdx)}
              doneToday={isRoutineDoneOn(logs, todayKey, item.id)}
              onEdit={openEdit}
              onDelete={deleteRoutine}
              onDone={toggleDone}
              onSnooze={snooze}
              onTogglePause={handleTogglePause}
            />
          )}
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
});
