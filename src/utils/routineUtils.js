import db from '../data/ingredientsDb.json';

export const DAY_LABELS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const DAY_FULL_NAMES = [
  'Pazartesi',
  'Salı',
  'Çarşamba',
  'Perşembe',
  'Cuma',
  'Cumartesi',
  'Pazar',
];
export const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

export const GROUP_IDS = ['morning', 'evening'];
export const GROUP_META = {
  morning: { label: 'Sabah Rutinim', short: 'Sabah', emoji: '☀️', icon: 'sunny-outline' },
  evening: { label: 'Akşam Rutinim', short: 'Akşam', emoji: '🌙', icon: 'moon-outline' },
};
export const LOCATION_LABELS = {
  standalone: 'Bağımsız',
  morning: 'Sabah Rutini',
  evening: 'Akşam Rutini',
};

export const getActiveById = (id) => db.actives.find((a) => a.id === id);

export const formatTime = (hour, minute) =>
  `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/* ------------------------------ Tarih ------------------------------ */

/** Yerel saate göre 'YYYY-MM-DD' anahtarı. */
export const toDateKey = (date = new Date()) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

/** Uygulama gün indeksi: 0 = Pazartesi ... 6 = Pazar. */
export const getTodayIndex = (date = new Date()) => (date.getDay() + 6) % 7;

/* ------------------------- Veri normalleştirme ------------------------- */

/** Eski kayıtlarda bulunmayan alanlara varsayılan değer verir. */
export const normalizeRoutine = (r) => ({
  repeatCount: 0,
  repeatInterval: 15,
  snoozeId: null,
  paused: false,
  ...r,
  location: r.location || 'standalone',
  notificationIds: Array.isArray(r.notificationIds) ? r.notificationIds : [],
  backupIds: r.backupIds && !Array.isArray(r.backupIds) ? r.backupIds : {},
});

export const stepDaysText = (step) =>
  step.everyDay || step.days?.length === 7
    ? 'Her gün'
    : (step.days || []).map((d) => DAY_LABELS[d]).join(', ');

export const isLinkedStep = (step) => step?.type === 'linked' && !!step.routineId;

/**
 * Rutinin adım listesini mevcut bağımsız hatırlatıcılarla senkronize eder:
 *  - Artık bu rutine bağlı olmayan veya silinen referansları temizler.
 *  - Bu rutine bağlı olup henüz sırada yer almayan hatırlatıcıları sona ekler.
 *  - Kullanıcının ayarladığı sırayı korur.
 */
export const syncGroupSteps = (group, routines) => {
  const linkedMap = new Map(
    routines.filter((r) => r.location === group.id).map((r) => [r.id, r])
  );
  const seen = new Set();
  const steps = [];
  for (const s of group.steps || []) {
    if (isLinkedStep(s)) {
      if (linkedMap.has(s.routineId) && !seen.has(s.routineId)) {
        seen.add(s.routineId);
        steps.push({ ...s });
      }
    } else {
      steps.push({ ...s });
    }
  }
  for (const r of linkedMap.values()) {
    if (!seen.has(r.id)) {
      steps.push({ id: `link:${r.id}`, type: 'linked', routineId: r.id });
    }
  }
  return steps;
};

/** Sabah ve Akşam rutinlerinin adım listelerini mevcut hatırlatıcılarla hizalar. */
export const reconcileGroups = (groups, routines) => {
  const next = {};
  for (const id of GROUP_IDS) {
    next[id] = { ...groups[id], steps: syncGroupSteps(groups[id], routines) };
  }
  return next;
};

/* ------------------------------ Çakışma ------------------------------ */

/** Rutin adımını çakışma kontrolünün anlayacağı biçime çevirir. */
export const stepToConflictItem = (step) => ({
  id: step.id,
  activeId: step.activeId,
  days: step.everyDay ? ALL_DAYS : step.days || [],
  productName: step.name,
});

/**
 * Yeni rutinin, aynı güne denk gelen mevcut rutinlerle çakışmalarını bulur.
 * existing öğeleri { id, activeId, days, productName } içermelidir.
 */
export const findConflicts = (newRoutine, existingRoutines, ignoreId = null) => {
  const newActive = getActiveById(newRoutine.activeId);
  if (!newActive || newActive.conflictsWith.length === 0) return [];

  const conflicts = [];
  for (const r of existingRoutines) {
    if (r.id === ignoreId) continue;
    if (!newActive.conflictsWith.includes(r.activeId)) continue;
    const other = getActiveById(r.activeId);
    for (const day of r.days) {
      if (newRoutine.days.includes(day)) {
        conflicts.push({
          dayIndex: day,
          message: `${DAY_FULL_NAMES[day]}: ${other?.name ?? r.activeId} (${r.productName})`,
        });
      }
    }
  }
  return conflicts.sort((a, b) => a.dayIndex - b.dayIndex);
};

/** Bir öğe listesinin kendi içindeki (aynı güne denk gelen) çakışmalarını bulur. */
export const findConflictsAmong = (items) => {
  const out = [];
  for (let i = 0; i < items.length; i += 1) {
    const a = getActiveById(items[i].activeId);
    if (!a) continue;
    for (let j = i + 1; j < items.length; j += 1) {
      if (!a.conflictsWith.includes(items[j].activeId)) continue;
      for (const day of items[i].days) {
        if (items[j].days.includes(day)) {
          out.push({
            dayIndex: day,
            message: `${DAY_FULL_NAMES[day]}: ${items[i].productName} ↔ ${items[j].productName}`,
          });
        }
      }
    }
  }
  return out.sort((x, y) => x.dayIndex - y.dayIndex);
};

/* --------------------------- Sabah / Akşam akışı --------------------------- */

/**
 * Belirli bir gün için rutinin adımlarını kullanıcının belirlediği sırayla döner
 * (rutinin kendi adımları + araya yerleştirilmiş bağlı hatırlatıcılar).
 * SOS açıksa 'active' kategorisindekiler `sosSkipped` listesine ayrılır.
 */
export const getStepsForDay = (group, routines, dayIndex, sosActive) => {
  const byId = new Map(routines.map((r) => [r.id, r]));
  const ordered = syncGroupSteps(group, routines);
  const all = [];

  for (const s of ordered) {
    if (isLinkedStep(s)) {
      const r = byId.get(s.routineId);
      if (!r || !r.days.includes(dayIndex)) continue;
      all.push({
        key: `routine:${r.id}`,
        routineId: r.id,
        name: r.productName,
        note: r.note,
        activeId: r.activeId,
        category: r.category,
        source: 'routine',
      });
    } else {
      if (!s.everyDay && !s.days.includes(dayIndex)) continue;
      all.push({
        key: `step:${group.id}:${s.id}`,
        name: s.name,
        note: s.note,
        activeId: s.activeId,
        category: s.category,
        source: 'step',
      });
    }
  }

  if (!sosActive) return { steps: all, sosSkipped: [] };
  return {
    steps: all.filter((s) => s.category !== 'active'),
    sosSkipped: all.filter((s) => s.category === 'active'),
  };
};

/** Rutinin en az bir adımı olan günleri (bildirim planlamak için). */
export const getGroupDays = (group, routines, sosActive) =>
  ALL_DAYS.filter((d) => getStepsForDay(group, routines, d, sosActive).steps.length > 0);

/* ------------------------------ Kayıtlar ------------------------------ */

export const isGroupDoneOn = (logs, dateKey, groupId) =>
  (logs[dateKey] || []).some((e) => e.groupId === groupId);

export const isRoutineDoneOn = (logs, dateKey, routineId) =>
  (logs[dateKey] || []).some((e) => e.id === `routine:${routineId}` && e.status === 'done');
