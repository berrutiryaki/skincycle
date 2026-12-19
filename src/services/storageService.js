import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ALL_DAYS,
  getActiveById,
  isLinkedStep,
  normalizeRoutine,
  reconcileGroups,
  syncGroupSteps,
  toDateKey,
} from '../utils/routineUtils';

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

/**
 * Geçmiş bir gün için Sabah/Akşam rutinini tek dokunuşla manuel olarak yapıldı/yapılmadı işaretler.
 * Mevcut `{ id, label, groupId, status }` tamamlama kaydı biçimini birebir kullanır.
 */
export const toggleManualGroupCompletion = async (dateKey, groupId) => {
  if (!dateKey || (groupId !== 'morning' && groupId !== 'evening')) {
    return getCompletionLogs();
  }
  const logs = await getCompletionLogs();
  const hasDone = (logs[dateKey] || []).some(
    (e) => e.groupId === groupId && e.status === 'done'
  );
  if (hasDone) {
    return replaceGroupCompletionEntries(dateKey, groupId, []);
  }
  const label = groupId === 'morning' ? 'Sabah Rutini' : 'Akşam Rutini';
  return replaceGroupCompletionEntries(dateKey, groupId, [
    {
      id: `manual:${groupId}`,
      label,
      groupId,
      status: 'done',
    },
  ]);
};

/* ------------------------- Günlük kullanılan aktifler ------------------------- */

const DAILY_ACTIVES_KEY = '@skincycle_daily_actives_v1';

const pruneDailyActives = (map) => {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - LOG_RETENTION_DAYS);
  const cutoffKey = toDateKey(cutoff);
  const kept = {};
  let changed = false;
  Object.keys(map || {}).forEach((key) => {
    const actives = Array.isArray(map[key]?.actives)
      ? map[key].actives.map((a) => String(a || '').trim()).filter(Boolean)
      : [];
    if (key >= cutoffKey && actives.length > 0) {
      kept[key] = { actives: [...new Set(actives)] };
    } else {
      changed = true;
    }
  });
  return { kept, changed };
};

/** { 'YYYY-MM-DD': { actives: string[] } } */
export const getDailyActives = async () => {
  try {
    const json = await AsyncStorage.getItem(DAILY_ACTIVES_KEY);
    const parsed = json != null ? JSON.parse(json) : {};
    const { kept, changed } = pruneDailyActives(parsed);
    if (changed) await AsyncStorage.setItem(DAILY_ACTIVES_KEY, JSON.stringify(kept));
    return kept;
  } catch (e) {
    console.error('Günlük aktif kayıtları okunamadı:', e);
    return {};
  }
};

/**
 * Belirli tarihe (`YYYY-MM-DD`) ait `actives: string[]` kaydında verilen aktif etiketi ekler veya kaldırır.
 * Mevcut sabah/akşam tamamlama kayıtlarına (`@skincycle_completion_logs`) dokunmaz.
 */
export const toggleDailyActive = async (dateKey, activeLabel) => {
  const cleanLabel = String(activeLabel ?? '').trim();
  if (!dateKey || !cleanLabel) return getDailyActives();

  const current = await getDailyActives();
  const prevList = Array.isArray(current[dateKey]?.actives) ? current[dateKey].actives : [];
  const exists = prevList.includes(cleanLabel);
  const nextList = exists
    ? prevList.filter((item) => item !== cleanLabel)
    : [...prevList, cleanLabel];

  const next = { ...current };
  if (nextList.length > 0) {
    next[dateKey] = { actives: nextList };
  } else {
    delete next[dateKey];
  }

  try {
    await AsyncStorage.setItem(DAILY_ACTIVES_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Günlük aktif kaydı güncellenemedi:', e);
  }
  return next;
};


/* ----------------------- Asistan rutin aksiyonu ----------------------- */

const DAY_ONLY_WORDS = new Set([
  'her', 'gün', 'gun', 'hergün', 'hergun', 'günlük', 'gunluk',
  'pzt', 'sal', 'çar', 'car', 'per', 'cum', 'cmt', 'paz',
  'pazartesi', 'salı', 'sali', 'çarşamba', 'carsamba',
  'perşembe', 'persembe', 'cuma', 'cumartesi', 'pazar',
  've', 'ile', 'günler', 'gunler', 'günleri', 'gunleri',
]);

const normStr = (s) => String(s ?? '').trim().toLocaleLowerCase('tr-TR');

const isDayOnlyNote = (note) => {
  const trimmed = String(note ?? '').trim();
  if (!trimmed) return true;
  const cleaned = trimmed
    .toLocaleLowerCase('tr-TR')
    .replace(/[,.;:/\-–—()\[\]]+/g, ' ')
    .trim();
  if (!cleaned) return true;
  return cleaned.split(/\s+/).every((t) => DAY_ONLY_WORDS.has(t));
};

/**
 * Cilt Asistanı'ndan gelen onaylı rutin aksiyonunu akıllı koruma ile uygular:
 *  - linkedId veya isim/activeId eşleşmesiyle mevcut bağlı hatırlatıcıların bağını,
 *    günlerini ve susturulmuş tekil bildirim durumunu korur.
 *  - "Her gün" / gün adı gibi sahte notları ayıklar; aynı isimli mevcut adımın
 *    gerçek kullanım notunu korur.
 * Güncel { routines, groups, sosActive, logs } nesnesini döner (çağıran bildirimleri senkronize eder).
 */
export const applyRoutineAction = async (action) => {
  const [rawRoutines, groups, sosActive, logs] = await Promise.all([
    getRoutines(),
    getGroups(),
    getSosMode(),
    getCompletionLogs(),
  ]);
  let nextRoutines = rawRoutines.map(normalizeRoutine);
  let nextGroups = { ...groups };
  const baseNow = Date.now();

  if (action?.type === 'set_group') {
    const groupId = action.groupId === 'morning' ? 'morning' : 'evening';
    const target = nextGroups[groupId];
    const routinesById = new Map(nextRoutines.map((r) => [r.id, r]));
    const currentlyLinked = nextRoutines.filter((r) => r.location === groupId);
    const existingSteps = syncGroupSteps(target, nextRoutines);
    const existingOwnSteps = existingSteps.filter((es) => !isLinkedStep(es));

    const keptLinkedIds = new Set();
    const usedLinkedIds = new Set();
    const usedOwnIds = new Set();

    // append modunda mevcut bağlı hatırlatıcılar zaten grupta kalır
    if (action.mode !== 'replace') {
      currentlyLinked.forEach((r) => keptLinkedIds.add(r.id));
    }

    const findMatchedLinked = (s) => {
      // a) Açık linkedId eşleşmesi
      const explicitId = typeof s.linkedId === 'string' ? s.linkedId.trim() : '';
      if (explicitId && routinesById.has(explicitId) && !usedLinkedIds.has(explicitId)) {
        return routinesById.get(explicitId);
      }

      // b) AI linkedId yazmayı unuttuysa bu gruba zaten bağlı olan hatırlatıcılarla isim / activeId eşleştir
      const stepNameNorm = normStr(s.name);
      if (stepNameNorm) {
        const byName = currentlyLinked.find(
          (r) => !usedLinkedIds.has(r.id) && normStr(r.productName) === stepNameNorm
        );
        if (byName) return byName;
      }
      if (s.activeId) {
        const byActive = currentlyLinked.find(
          (r) => !usedLinkedIds.has(r.id) && r.activeId === s.activeId
        );
        if (byActive) return byActive;
      }
      return null;
    };

    const resolvedSteps = [];
    (action.steps || []).forEach((s, idx) => {
      const matchedLinked = findMatchedLinked(s);
      if (matchedLinked) {
        usedLinkedIds.add(matchedLinked.id);
        keptLinkedIds.add(matchedLinked.id);
        // append modunda bu bağlı hatırlatıcı zaten mevcut sırada varsa kopya ekleme
        const alreadyInExisting =
          action.mode !== 'replace' &&
          existingSteps.some((es) => isLinkedStep(es) && es.routineId === matchedLinked.id);
        if (!alreadyInExisting) {
          resolvedSteps.push({
            id: `link:${matchedLinked.id}`,
            type: 'linked',
            routineId: matchedLinked.id,
          });
        }
        return;
      }

      const active = s.activeId ? getActiveById(s.activeId) : null;
      const days = Array.isArray(s.days) && s.days.length > 0 ? s.days : [...ALL_DAYS];
      const everyDay = s.everyDay ?? days.length === 7;
      const rawStepName = String(s.name || active?.name || 'Adım').trim();
      const name = rawStepName.replace(/\bNazik\s+(Yüz\s+)?Temizleyici/gi, (_, yuz) =>
        yuz ? 'Yüz Temizleyici' : 'Temizleyici'
      );

      // c) Mevcut aynı isimli düz adımla eşleştirip kullanım notunu koru
      const prevOwn = existingOwnSteps.find(
        (es) => !usedOwnIds.has(es.id) && normStr(es.name) === normStr(name)
      );
      if (prevOwn) usedOwnIds.add(prevOwn.id);

      const incomingNote = String(s.note ?? '').trim();
      let finalNote;
      if (!incomingNote || isDayOnlyNote(incomingNote)) {
        finalNote = prevOwn && !isDayOnlyNote(prevOwn.note) ? String(prevOwn.note).trim() : '';
      } else {
        finalNote = incomingNote;
      }

      resolvedSteps.push({
        id: action.mode === 'replace' && prevOwn ? prevOwn.id : `${baseNow}_${idx}`,
        activeId: active?.id ?? null,
        category: active?.category ?? null,
        name,
        note: finalNote,
        everyDay,
        days: everyDay ? [] : days,
      });
    });

    if (action.mode === 'replace') {
      // Korunan bağlı hatırlatıcıların bağını (ve günlerini/ayarlarını) koru; sadece çıkarılanları bağımsız yap
      nextRoutines = nextRoutines.map((r) => {
        if (keptLinkedIds.has(r.id)) return { ...r, location: groupId };
        if (r.location === groupId) return { ...r, location: 'standalone' };
        return r;
      });
      nextGroups[groupId] = { ...target, steps: resolvedSteps };
    } else {
      // append modunda yeni bir linkedId bağlandıysa onun konumunu güncelle
      nextRoutines = nextRoutines.map((r) =>
        keptLinkedIds.has(r.id) ? { ...r, location: groupId } : r
      );
      nextGroups[groupId] = { ...target, steps: [...existingSteps, ...resolvedSteps] };
    }
    nextGroups = reconcileGroups(nextGroups, nextRoutines);
  } else if (action?.type === 'add_standalone') {
    const defaultHour = action.groupId === 'morning' ? 8 : 21;
    const added = (action.steps || []).map((s, idx) => {
      const active = s.activeId ? getActiveById(s.activeId) : null;
      const days = Array.isArray(s.days) && s.days.length > 0 ? s.days : [...ALL_DAYS];
      const rawNote = String(s.note ?? '').trim();
      const rawProdName = String(s.name || active?.name || 'Hatırlatıcı').trim();
      const productName = rawProdName.replace(/\bNazik\s+(Yüz\s+)?Temizleyici/gi, (_, yuz) =>
        yuz ? 'Yüz Temizleyici' : 'Temizleyici'
      );
      return normalizeRoutine({
        id: `${baseNow}_${idx}`,
        productName,
        activeId: active?.id ?? null,
        category: active?.category ?? 'safe',
        note: isDayOnlyNote(rawNote) ? '' : rawNote,
        days,
        hour: defaultHour,
        minute: 0,
        location: 'standalone',
      });
    });
    nextRoutines = [...nextRoutines, ...added];
    nextGroups = reconcileGroups(nextGroups, nextRoutines);
  }

  await Promise.all([saveRoutines(nextRoutines), saveGroups(nextGroups)]);
  return { routines: nextRoutines, groups: nextGroups, sosActive, logs };
};


/* -------------------------- Tarama geçmişi (Son 15) -------------------------- */

const SCAN_HISTORY_KEY = '@skincycle_scan_history_v1';
const MAX_SCAN_HISTORY = 15;

/** Base64 vb. görsel verilerini dışarıda bırakarak yalnızca analiz sonucunu saklar. */
const sanitizeScanResult = (result) => ({
  overallStatus: result?.overallStatus ?? 'Dikkatli Kullanılmalı',
  summary: String(result?.summary ?? ''),
  marketingTrap: String(result?.marketingTrap ?? ''),
  isOffline: !!result?.isOffline,
  items: Array.isArray(result?.items)
    ? result.items.map((i) => ({
        name: String(i.name ?? ''),
        role: String(i.role ?? ''),
        comedogenic: Number(i.comedogenic) || 0,
        safety: Number(i.safety) || 1,
        fungalSafe: i.fungalSafe !== false,
        warning: i.warning ? String(i.warning) : null,
      }))
    : [],
});

export const getScanHistory = async () => {
  try {
    const json = await AsyncStorage.getItem(SCAN_HISTORY_KEY);
    const list = json != null ? JSON.parse(json) : [];
    return Array.isArray(list) ? list.slice(0, MAX_SCAN_HISTORY) : [];
  } catch (e) {
    console.error('Tarama geçmişi okunamadı:', e);
    return [];
  }
};

export const addScanHistory = async ({ id, title, createdAt, result }) => {
  const current = await getScanHistory();
  const entry = {
    id: id || `scan_${Date.now()}`,
    title: String(title || 'Ürün Taraması').trim(),
    createdAt: createdAt || Date.now(),
    result: sanitizeScanResult(result),
  };
  const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(
    0,
    MAX_SCAN_HISTORY
  );
  try {
    await AsyncStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tarama geçmişi kaydedilemedi:', e);
  }
  return next;
};

export const updateScanHistoryTitle = async (id, title) => {
  const current = await getScanHistory();
  const cleanTitle = String(title || 'Ürün Taraması').trim();
  const next = current.map((item) =>
    item.id === id ? { ...item, title: cleanTitle } : item
  );
  try {
    await AsyncStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tarama başlığı güncellenemedi:', e);
  }
  return next;
};

export const deleteScanHistoryItem = async (id) => {
  const current = await getScanHistory();
  const next = current.filter((item) => item.id !== id);
  try {
    await AsyncStorage.setItem(SCAN_HISTORY_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Tarama geçmişi silinemedi:', e);
  }
  return next;
};


export const clearScanHistory = async () => {
  try {
    await AsyncStorage.removeItem(SCAN_HISTORY_KEY);
  } catch (e) {
    console.error('Tarama geçmişi temizlenemedi:', e);
  }
};

/* ----------------------------- Cilt profili ----------------------------- */

const SKIN_PROFILE_KEY = '@skincycle_skin_profile_v1';
const VALID_SKIN_TYPES = ['Yağlı', 'Kuru', 'Karma', 'Normal'];

export const createDefaultSkinProfile = () => ({
  skinType: null,
  concerns: [],
  notes: '',
});

export const getSkinProfile = async () => {
  const fallback = createDefaultSkinProfile();
  try {
    const json = await AsyncStorage.getItem(SKIN_PROFILE_KEY);
    if (!json) return fallback;
    const parsed = JSON.parse(json);
    return {
      skinType: VALID_SKIN_TYPES.includes(parsed?.skinType) ? parsed.skinType : null,
      concerns: Array.isArray(parsed?.concerns) ? parsed.concerns.map(String) : [],
      notes: String(parsed?.notes ?? ''),
    };
  } catch (e) {
    console.error('Cilt profili okunamadı:', e);
    return fallback;
  }
};

export const saveSkinProfile = async (profile) => {
  const clean = {
    skinType: VALID_SKIN_TYPES.includes(profile?.skinType) ? profile.skinType : null,
    concerns: Array.isArray(profile?.concerns) ? profile.concerns.map(String) : [],
    notes: String(profile?.notes ?? ''),
  };
  try {
    await AsyncStorage.setItem(SKIN_PROFILE_KEY, JSON.stringify(clean));
  } catch (e) {
    console.error('Cilt profili kaydedilemedi:', e);
  }
  return clean;
};

/* ------------------------------ Ürünlerim ------------------------------ */

const USER_PRODUCTS_KEY = '@skincycle_user_products_v1';

/** Base64 görsel kesinlikle saklanmaz; yalnızca yerel dosya URI'si tutulur. */
const sanitizeProduct = (p) => {
  const rawUri =
    typeof p?.imageUri === 'string' && p.imageUri.trim() && !p.imageUri.startsWith('data:')
      ? p.imageUri.trim()
      : null;
  return {
    id: String(p?.id || `prod_${Date.now()}`),
    name: String(p?.name || 'Ürün').trim(),
    category: String(p?.category || 'Diğer'),
    status: p?.status === 'passive' ? 'passive' : 'active',
    note: String(p?.note ?? '').trim(),
    imageUri: rawUri,
    createdAt: Number(p?.createdAt) || Date.now(),
    scanSummary: p?.scanSummary ? String(p.scanSummary).trim() : null,
    ingredients: Array.isArray(p?.ingredients)
      ? p.ingredients.map((i) => String(i).trim()).filter(Boolean)
      : [],
  };
};

export const getUserProducts = async () => {
  try {
    const json = await AsyncStorage.getItem(USER_PRODUCTS_KEY);
    const list = json != null ? JSON.parse(json) : [];
    return Array.isArray(list) ? list.map(sanitizeProduct) : [];
  } catch (e) {
    console.error('Ürünler okunamadı:', e);
    return [];
  }
};

export const saveUserProducts = async (products) => {
  const clean = (Array.isArray(products) ? products : []).map(sanitizeProduct);
  try {
    await AsyncStorage.setItem(USER_PRODUCTS_KEY, JSON.stringify(clean));
  } catch (e) {
    console.error('Ürünler kaydedilemedi:', e);
  }
  return clean;
};


/* ----------------------------- Hesap bilgisi ----------------------------- */

const USER_ACCOUNT_KEY = '@skincycle_user_account_v1';

export const createDefaultUserAccount = () => ({
  name: '',
  email: '',
});

export const getUserAccount = async () => {
  const fallback = createDefaultUserAccount();
  try {
    const json = await AsyncStorage.getItem(USER_ACCOUNT_KEY);
    if (!json) return fallback;
    const parsed = JSON.parse(json);
    return {
      name: String(parsed?.name ?? '').trim(),
      email: String(parsed?.email ?? '').trim(),
    };
  } catch (e) {
    console.error('Hesap bilgisi okunamadı:', e);
    return fallback;
  }
};

export const saveUserAccount = async (account) => {
  const clean = {
    name: String(account?.name ?? '').trim(),
    email: String(account?.email ?? '').trim(),
  };
  try {
    await AsyncStorage.setItem(USER_ACCOUNT_KEY, JSON.stringify(clean));
  } catch (e) {
    console.error('Hesap bilgisi kaydedilemedi:', e);
  }
  return clean;
};


/* ------------------------ Bildirim anahtarı & sıfırlama ------------------------ */

const NOTIFICATIONS_ENABLED_KEY = '@skincycle_notifications_enabled_v1';

const THEME_MODE_KEY = '@skincycle_theme_mode_v1';

export const getThemeMode = async () => {
  try {
    const v = await AsyncStorage.getItem(THEME_MODE_KEY);
    return v === 'dark' ? 'dark' : 'light';
  } catch (e) {
    return 'light';
  }
};

export const saveThemeMode = async (mode) => {
  try {
    await AsyncStorage.setItem(THEME_MODE_KEY, mode === 'dark' ? 'dark' : 'light');
  } catch (e) {
    // sessizce yoksay
  }
};

const ALL_SKINCYCLE_KEYS = [
  ROUTINES_KEY,
  SOS_MODE_KEY,
  GROUPS_KEY,
  LOGS_KEY,
  DAILY_ACTIVES_KEY,
  SCAN_HISTORY_KEY,
  '@skincycle_scan_cache_v1',
  SKIN_PROFILE_KEY,
  USER_PRODUCTS_KEY,
  USER_ACCOUNT_KEY,
  NOTIFICATIONS_ENABLED_KEY,
  '@skincycle_chat_sessions',
  '@skincycle_chat_history',
];

export const getNotificationsEnabled = async () => {
  try {
    const value = await AsyncStorage.getItem(NOTIFICATIONS_ENABLED_KEY);
    return value === null ? true : value === 'true';
  } catch (e) {
    return true;
  }
};

export const setNotificationsEnabled = async (enabled) => {
  try {
    await AsyncStorage.setItem(NOTIFICATIONS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch (e) {
    console.error('Bildirim ayarı kaydedilemedi:', e);
  }
};

export const clearAllUserData = async () => {
  try {
    await AsyncStorage.multiRemove(ALL_SKINCYCLE_KEYS);
  } catch (e) {
    console.error('Veriler sıfırlanamadı:', e);
    await Promise.all(
      ALL_SKINCYCLE_KEYS.map((k) => AsyncStorage.removeItem(k).catch(() => {}))
    );
  }
};


/* ------------------------- Süreli duraklatma yardımcıları ------------------------- */

const PAUSE_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

/** Öğe (bağımsız hatırlatıcı veya tekil rutin adımı) şu an duraklatılmış mı? */
export const isItemPaused = (item, now = Date.now()) => {
  if (!item?.paused) return false;
  if (!item.pausedUntil) return true;
  const ts = new Date(item.pausedUntil).getTime();
  if (!Number.isFinite(ts)) return true;
  return now < ts;
};

/** Duraklatma rozeti metni ("Duraklatıldı" veya "10 Ara tarihine kadar duraklatıldı"). */
export const formatPauseLabel = (item, now = Date.now()) => {
  if (!isItemPaused(item, now)) return null;
  if (!item.pausedUntil) return 'Duraklatıldı';
  const d = new Date(item.pausedUntil);
  if (Number.isNaN(d.getTime())) return 'Duraklatıldı';
  return `${d.getDate()} ${PAUSE_MONTHS[d.getMonth()]} tarihine kadar duraklatıldı`;
};

const clearIfExpired = (item, now) => {
  if (!item?.paused || !item.pausedUntil) return { item, changed: false };
  const ts = new Date(item.pausedUntil).getTime();
  if (Number.isFinite(ts) && now >= ts) {
    return { item: { ...item, paused: false, pausedUntil: null }, changed: true };
  }
  return { item, changed: false };
};

/**
 * Süresi dolmuş tüm duraklatmaları (hem bağımsız hatırlatıcılarda hem Sabah/Akşam adımlarında)
 * otomatik olarak tekrar aktif yapar. { routines, groups, changed } döner.
 */
export const resolveExpiredPauses = (routines = [], groups = null, now = Date.now()) => {
  let changed = false;

  const nextRoutines = routines.map((r) => {
    const res = clearIfExpired(r, now);
    if (res.changed) changed = true;
    return res.item;
  });

  let nextGroups = groups;
  if (groups) {
    nextGroups = { ...groups };
    ['morning', 'evening'].forEach((id) => {
      const g = groups[id];
      if (!g) return;
      let groupChanged = false;
      const nextSteps = (g.steps || []).map((s) => {
        if (isLinkedStep(s)) return s;
        const res = clearIfExpired(s, now);
        if (res.changed) {
          groupChanged = true;
          changed = true;
        }
        return res.item;
      });
      if (groupChanged) {
        nextGroups[id] = { ...g, steps: nextSteps };
      }
    });
  }

  return { routines: nextRoutines, groups: nextGroups, changed };
};

/**
 * Günlük akış, adım sayısı ve bildirim planlaması için aktif (duraklatılmamış)
 * adımları ve hatırlatıcıları ayıklar.
 */
export const filterActiveForDay = (group, routines = [], now = Date.now()) => {
  const activeRoutines = routines.filter((r) => !isItemPaused(r, now));
  const activeGroup = group
    ? {
        ...group,
        steps: (group.steps || []).filter((s) => isLinkedStep(s) || !isItemPaused(s, now)),
      }
    : group;
  return { activeGroup, activeRoutines };
};
