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
  findConflicts,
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
import GroupCard from '../components/GroupCard';
import GroupEditModal from '../components/GroupEditModal';
import RoutineRunnerModal from '../components/RoutineRunnerModal';

const SYNC_INTERVAL_MS = 30 * 60 * 1000;
let lastSyncAt = 0;

// Bildirim senkronları art arda çalışırsa birbirini ezmesin diye sıraya alınır
let syncQueue = Promise.resolve();
const enqueue = (task) => {
  const run = syncQueue.then(task);
  syncQueue = run.catch(() => {});
  return run;
};

const loadAll = async () => {
  const [routines, groups, sosActive, logs] = await Promise.all([
    getRoutines(),
    getGroups(),
    getSosMode(),
    getCompletionLogs(),
  ]);
  const normalized = routines.map(normalizeRoutine);
  return {
    routines: normalized,
    groups: reconcileGroups(groups, normalized),
    sosActive,
    logs,
  };
};

/** Senkron sonucundaki bildirim kimliklerini güncel verinin üstüne işler. */
const mergeSync = (cur, res) => {
  const byId = new Map(res.routines.map((r) => [r.id, r]));
  const groups = { ...cur.groups };
  GROUP_IDS.forEach((id) => {
    const s = res.groups[id];
    if (s && groups[id]) {
      groups[id] = { ...groups[id], notificationIds: s.notificationIds, backupIds: s.backupIds };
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
  const [runner, setRunner] = useState({ visible: false, group: null, steps: [], sosSkipped: [] });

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
      commit(loaded);
      if (Date.now() - lastSyncAt > SYNC_INTERVAL_MS) runSync();
    };

    reload();
    const unsubscribe = navigation?.addListener('focus', reload);
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [navigation]);

  /* ------------------------ Rutin akışı (Başlat) ------------------------ */

  const openRunner = async (groupId) => {
    const [gs, rs, sos] = await Promise.all([getGroups(), getRoutines(), getSosMode()]);
    const group = gs[groupId];
    if (!group) return;
    const { steps, sosSkipped } = getStepsForDay(
      group,
      rs.map(normalizeRoutine),
      getTodayIndex(),
      sos
    );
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
        normalizeRoutine({ ...form, id: Date.now().toString() }),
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
        const info = getStepsForDay(group, routines, todayIdx, sosActive);
        return (
          <GroupCard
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
        data={routines}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <RoutineCard
            routine={item}
            scheduledToday={item.days.includes(todayIdx)}
            doneToday={isRoutineDoneOn(logs, todayKey, item.id)}
            onEdit={openEdit}
            onDelete={deleteRoutine}
            onDone={toggleDone}
            onSnooze={snooze}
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
