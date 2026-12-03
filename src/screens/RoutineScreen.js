import React, { useEffect, useRef, useState } from 'react';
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
import { COLORS } from '../theme';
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
import WeekStrip from '../components/WeekStrip';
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

/** Sabah / Akşam rutini özet kartı (tamamlandığında buton "✓ Tamamlandı • Tekrarla" olur). */
function RoutineGroupCard({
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
    <View style={[styles.groupCard, !group.enabled && styles.groupCardOff]}>
      <View style={styles.groupHeader}>
        <Ionicons name={meta.icon} size={22} color={COLORS.primary} />
        <Text style={styles.groupName}>{group.name}</Text>
        <Switch
          value={group.enabled}
          onValueChange={onToggle}
          trackColor={{ false: COLORS.border, true: COLORS.primary }}
          thumbColor="#FFFFFF"
        />
      </View>

      <View style={styles.groupTimeRow}>
        <Ionicons name="time-outline" size={16} color={COLORS.textSecondary} />
        <Text style={styles.groupTime}>{formatTime(group.hour, group.minute)}</Text>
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
            <Text style={styles.groupBtnDoneText}>✓ Tamamlandı • Tekrarla</Text>
          ) : (
            <>
              <Ionicons name="play" size={14} color="#FFFFFF" />
              <Text style={styles.groupBtnPrimaryText}>Başlat</Text>
            </>
          )}
        </TouchableOpacity>
        <TouchableOpacity style={[styles.groupBtn, styles.groupBtnGhost]} onPress={onEdit}>
          <Ionicons name="create-outline" size={16} color={COLORS.primary} />
          <Text style={styles.groupBtnGhostText}>Düzenle</Text>
        </TouchableOpacity>
      </View>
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
      <WeekStrip logs={logs} />

      <View style={[styles.sosCard, sosActive && styles.sosCardOn]}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={styles.sosTitle}>SOS Bariyer Onarım Modu</Text>
          <Text style={styles.sosDesc}>
            {sosActive
              ? 'Aktif içerik hatırlatıcıları duraklatıldı. Yalnızca bariyer/temizleyici rutinleri çalışıyor.'
              : 'Cildin tahriş olduysa aç: aktif içerik bildirimleri duraklatılır.'}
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
        style={styles.aiReviewBtn}
        onPress={() =>
          navigation?.navigate('Cilt Asistanı', {
            autoPrompt:
              'Mevcut sabah, akşam ve bağımsız rutinlerimi aktif uyumu, sıralama ve eksikler açısından inceler misin?',
          })
        }
      >
        <Text style={styles.aiReviewText}>✨ Rutinimi AI'a Yorumlat</Text>
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Bağımsız Hatırlatıcılar</Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        ref={listRef}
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
        contentContainerStyle={{ paddingBottom: 90 }}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={styles.emptyText}>Henüz rutin eklemedin. Başlamak için aşağıdaki butonu kullan.</Text>
          </View>
        }
      />

      <TouchableOpacity style={styles.fab} onPress={() => setModalVisible(true)}>
        <Text style={styles.fabText}>+ Yeni Rutin Ekle</Text>
      </TouchableOpacity>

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
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background, padding: 16 },
  sosCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    marginBottom: 12,
  },
  sosCardOn: { backgroundColor: COLORS.dangerLight, borderColor: COLORS.danger },
  sosTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  sosDesc: { fontSize: 13, color: COLORS.textSecondary, marginTop: 4, lineHeight: 18 },
  groupCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    marginBottom: 12,
  },
  groupCardOff: { opacity: 0.75 },
  groupHeader: { flexDirection: 'row', alignItems: 'center' },
  groupName: { flex: 1, marginLeft: 8, fontSize: 16, fontWeight: '700', color: COLORS.text },
  groupTimeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, flexWrap: 'wrap' },
  groupTime: { marginLeft: 6, fontSize: 14, fontWeight: '600', color: COLORS.text },
  groupRepeat: { marginLeft: 8, fontSize: 12, color: COLORS.textSecondary },
  groupOffText: { marginLeft: 8, fontSize: 12, color: COLORS.warning },
  groupSteps: { marginTop: 8, fontSize: 13, color: COLORS.textSecondary },
  groupActions: { flexDirection: 'row', marginTop: 12 },
  groupBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 12,
  },
  groupBtnPrimary: { backgroundColor: COLORS.primary, marginRight: 8 },
  groupBtnPrimaryText: { color: '#FFFFFF', fontWeight: '700', marginLeft: 6 },
  groupBtnDone: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginRight: 8,
  },
  groupBtnDoneText: { color: COLORS.primary, fontWeight: '700', fontSize: 13 },
  groupBtnGhost: { backgroundColor: COLORS.primaryLight, marginLeft: 8 },
  groupBtnGhostText: { color: COLORS.primary, fontWeight: '700', marginLeft: 6 },
  aiReviewBtn: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  aiReviewText: { color: COLORS.primary, fontSize: 14, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 8, marginBottom: 10 },
  empty: { padding: 24, alignItems: 'center' },
  emptyText: { color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20 },
  fab: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
  },
  fabText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
