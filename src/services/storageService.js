import AsyncStorage from '@react-native-async-storage/async-storage';
import { toDateKey } from '../utils/routineUtils';

const ROUTINES_KEY = '@skincycle_routines';
const SOS_MODE_KEY = '@skincycle_sos_mode';

export const getRoutines = async () => {
  try {
    const jsonValue = await AsyncStorage.getItem(ROUTINES_KEY);
    return jsonValue != null ? JSON.parse(jsonValue) : [];
  } catch (e) {
    console.error('Rutinler okunamadı:', e);
    return [];
  }
};

export const saveRoutines = async (routines) => {
  try {
    await AsyncStorage.setItem(ROUTINES_KEY, JSON.stringify(routines));
  } catch (e) {
    console.error('Rutinler kaydedilemedi:', e);
  }
};

export const getSosMode = async () => {
  try {
    const value = await AsyncStorage.getItem(SOS_MODE_KEY);
    return value === 'true';
  } catch (e) {
    return false;
  }
};

export const saveSosMode = async (isActive) => {
  try {
    await AsyncStorage.setItem(SOS_MODE_KEY, isActive ? 'true' : 'false');
  } catch (e) {
    console.error('SOS modu kaydedilemedi:', e);
  }
};


/* ------------------------ Sabah / Akşam rutinleri ------------------------ */

const GROUPS_KEY = '@skincycle_groups';

export const createDefaultGroups = () => ({
  morning: {
    id: 'morning',
    name: 'Sabah Rutinim',
    enabled: true,
    hour: 8,
    minute: 0,
    repeatCount: 0,
    repeatInterval: 15,
    steps: [],
    notificationIds: [],
    backupIds: {},
  },
  evening: {
    id: 'evening',
    name: 'Akşam Rutinim',
    enabled: true,
    hour: 21,
    minute: 0,
    repeatCount: 0,
    repeatInterval: 15,
    steps: [],
    notificationIds: [],
    backupIds: {},
  },
});

const mergeGroup = (base, saved) => {
  const g = { ...base, ...(saved || {}) };
  return {
    ...g,
    steps: Array.isArray(g.steps) ? g.steps : [],
    notificationIds: Array.isArray(g.notificationIds) ? g.notificationIds : [],
    backupIds: g.backupIds && !Array.isArray(g.backupIds) ? g.backupIds : {},
  };
};

export const getGroups = async () => {
  const defaults = createDefaultGroups();
  try {
    const json = await AsyncStorage.getItem(GROUPS_KEY);
    const saved = json != null ? JSON.parse(json) : {};
    return {
      morning: mergeGroup(defaults.morning, saved.morning),
      evening: mergeGroup(defaults.evening, saved.evening),
    };
  } catch (e) {
    console.error('Sabah/Akşam rutinleri okunamadı:', e);
    return defaults;
  }
};

export const saveGroups = async (groups) => {
  try {
    await AsyncStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
  } catch (e) {
    console.error('Sabah/Akşam rutinleri kaydedilemedi:', e);
  }
};

/* --------------------------- Tamamlama geçmişi --------------------------- */

const LOGS_KEY = '@skincycle_completion_logs';
const LOG_RETENTION_DAYS = 14;

/** 14 günden eski günleri ayıklar. */
const pruneLogs = (logs) => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - LOG_RETENTION_DAYS);
  const cutoffKey = toDateKey(cutoff);
  const kept = {};
  let changed = false;
  Object.keys(logs).forEach((key) => {
    if (key >= cutoffKey) kept[key] = logs[key];
    else changed = true;
  });
  return { kept, changed };
};

/** { 'YYYY-MM-DD': [{ id, label, groupId, status: 'done' | 'skipped' }] } */
export const getCompletionLogs = async () => {
  try {
    const json = await AsyncStorage.getItem(LOGS_KEY);
    const logs = json != null ? JSON.parse(json) : {};
    const { kept, changed } = pruneLogs(logs);
    if (changed) await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(kept));
    return kept;
  } catch (e) {
    console.error('Tamamlama geçmişi okunamadı:', e);
    return {};
  }
};

/** Aynı id'li kayıt varsa günceller, yoksa ekler. Güncel kayıtları döner. */
export const addCompletionEntries = async (dateKey, entries) => {
  const logs = await getCompletionLogs();
  const day = [...(logs[dateKey] || [])];
  entries.forEach((entry) => {
    const idx = day.findIndex((e) => e.id === entry.id);
    if (idx >= 0) day[idx] = entry;
    else day.push(entry);
  });
  const next = { ...logs, [dateKey]: day };
  try {
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tamamlama geçmişi kaydedilemedi:', e);
  }
  return next;
};

/**
 * O güne ait belirli bir `groupId` ('morning' | 'evening') kayıtlarını temizleyip
 * yerine yeni adım listesini yazar. Diğer gruba ve bağımsız hatırlatıcılara dokunmaz.
 */
export const replaceGroupCompletionEntries = async (dateKey, groupId, entries) => {
  const logs = await getCompletionLogs();
  const others = (logs[dateKey] || []).filter((e) => e.groupId !== groupId);
  const nextDay = [...others, ...entries];
  const next = { ...logs };
  if (nextDay.length > 0) next[dateKey] = nextDay;
  else delete next[dateKey];
  try {
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tamamlama geçmişi kaydedilemedi:', e);
  }
  return next;
};

/** O güne ait belirtilen id'li tamamlama kaydını kaldırır. Güncel kayıtları döner. */
export const removeCompletionEntry = async (dateKey, entryId) => {
  const logs = await getCompletionLogs();
  const remaining = (logs[dateKey] || []).filter((e) => e.id !== entryId);
  const next = { ...logs };
  if (remaining.length > 0) next[dateKey] = remaining;
  else delete next[dateKey];
  try {
    await AsyncStorage.setItem(LOGS_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tamamlama geçmişi kaydedilemedi:', e);
  }
  return next;
};
