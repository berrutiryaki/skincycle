import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  GROUP_IDS,
  GROUP_META,
  getGroupDays,
  getStepsForDay,
  getTodayIndex,
  toDateKey,
  isGroupDoneOn,
  isLinkedStep,
  isRoutineDoneOn,
  normalizeRoutine,
} from '../utils/routineUtils';
import {
  filterActiveForDay,
  getCompletionLogs,
  getGroups,
  getNotificationsEnabled,
  getRoutines,
  getSosMode,
  isItemPaused,
  resolveExpiredPauses,
  saveGroups,
  saveRoutines,
} from './storageService';

const CHANNEL_ID = 'routines';
// iOS aynı anda en fazla 64 bekleyen bildirime izin verir; yedek bildirimler bu yüzden
// yalnızca önümüzdeki birkaç güne planlanır ve ekran açıldıkça yenilenir.
const BACKUP_WINDOW_DAYS = 3;
const SNOOZE_MINUTES = 15;

// Uygulama ön plandayken de bildirim göster ve ses çal
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/* ------------------------- Kanal ve izin ------------------------- */

/** Android kanalı: hata verse bile akış devam eder. */
const setupAndroidChannel = async () => {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Rutin Hatırlatıcıları',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
    });
  } catch (e) {
    console.warn('Bildirim kanalı oluşturulamadı:', e);
  }
};

/** İzin kontrolü (kanal kurulumundan bağımsız). İzin varsa true döner. */
const checkPermissions = async () => {
  let granted = false;
  try {
    const current = await Notifications.getPermissionsAsync();
    granted = !!current.granted;
  } catch (e) {
    console.warn('İzin durumu okunamadı:', e);
  }
  if (granted) return true;
  try {
    const req = await Notifications.requestPermissionsAsync();
    granted = !!req.granted;
  } catch (e) {
    console.warn('Bildirim izni istenemedi:', e);
  }
  return granted;
};

/** Kanal + izin hazırlığı. */
export const ensureNotificationSetup = async () => {
  await setupAndroidChannel();
  return checkPermissions();
};

/* ------------------------- Düşük seviye planlama ------------------------- */

/**
 * Uygulama gün indeksi (0 = Pazartesi ... 6 = Pazar) -> Expo weekday.
 * Pazar = 1, Pazartesi = 2, Salı = 3, Çarşamba = 4, Perşembe = 5, Cuma = 6, Cumartesi = 7
 */
const EXPO_WEEKDAYS = [2, 3, 4, 5, 6, 7, 1];

const TYPES = Notifications.SchedulableTriggerInputTypes;
const WEEKLY = TYPES?.WEEKLY ?? 'weekly';
const DAILY = TYPES?.DAILY ?? 'daily';
const DATE = TYPES?.DATE ?? 'date';

const scheduleOne = async (content, trigger, info) => {
  try {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: { sound: 'default', ...content },
      trigger: {
        ...trigger,
        ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
      },
    });
    console.log('Bildirim başarıyla kuruldu:', { id: notificationId, ...info });
    return notificationId;
  } catch (e) {
    console.warn('Bildirim planlanamadı:', e);
    return null;
  }
};

const scheduleWeekly = (content, dayIndex, hour, minute) => {
  const weekday = EXPO_WEEKDAYS[dayIndex];
  const h = Number(hour);
  const m = Number(minute);
  return scheduleOne(content, { type: WEEKLY, weekday, hour: h, minute: m }, {
    weekday,
    hour: h,
    minute: m,
  });
};

const scheduleDaily = (content, hour, minute) => {
  const h = Number(hour);
  const m = Number(minute);
  return scheduleOne(content, { type: DAILY, hour: h, minute: m }, {
    weekday: 'her gün',
    hour: h,
    minute: m,
  });
};

const scheduleAt = (content, date) =>
  scheduleOne(content, { type: DATE, date }, { date: date.toISOString() });

/** Verilen bildirim kimliklerini iptal eder. */
export const cancelNotifications = async (ids = []) => {
  await Promise.all(
    (ids || []).map((id) =>
      Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
    )
  );
};

/** Bir günün yedek bildirimlerini iptal eder; kalan yedek haritasını döner. */
export const cancelBackupsForDate = async (backupIds = {}, dateKey) => {
  await cancelNotifications(backupIds[dateKey]);
  const rest = { ...backupIds };
  delete rest[dateKey];
  return rest;
};

/** Bir bağımsız hatırlatıcının tüm bildirimlerini (asıl, yedek, erteleme) iptal eder. */
export const cancelRoutineNotifications = async (routine) => {
  const backups = Object.values(routine.backupIds || {}).flat();
  await cancelNotifications([
    ...(routine.notificationIds || []),
    ...backups,
    ...(routine.snoozeId ? [routine.snoozeId] : []),
  ]);
};

/* ---------------------- Bağımsız hatırlatıcılar ---------------------- */

const MAX_INTERVAL_SLOTS_PER_DAY = 8;
const SOS_ACTIVE_NAME_REGEX =
  /\b(bha|salisilik|salicylic|aha|glikolik|glycolic|laktik|lactic|mandelik|mandelic|retinol|retinal|retinoid|adapalen|tretinoin|azelaik|azelaic|benzoil|benzoyl|peeling|eksfoliyan|c\s*vitamini|vitamin\s*c|askorbik|ascorbic)\b/i;

const isSosAffectedRoutine = (routine) =>
  routine?.category === 'active' ||
  SOS_ACTIVE_NAME_REGEX.test(String(routine?.productName || ''));

const parseTimeToMinutes = (timeStr, fallbackHour = 9, fallbackMinute = 0) => {
  const m = String(timeStr || '').match(/^(\d{1,2}):(\d{2})$/);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (Number.isFinite(h) && Number.isFinite(min) && h >= 0 && h <= 23 && min >= 0 && min <= 59) {
      return h * 60 + min;
    }
  }
  return Number(fallbackHour) * 60 + Number(fallbackMinute);
};

/**
 * Saatlik tekrarlı (`scheduleType === 'interval'`) hatırlatıcı için startTime..endTime
 * arasındaki gün içi saat slotlarını hesaplar (en fazla 8 slot, gece taşması yok).
 */
const computeIntervalSlots = (routine) => {
  const intervalHours = Number(routine?.intervalHours);
  if (!Number.isFinite(intervalHours) || intervalHours <= 0) return [];
  const stepMins = Math.round(intervalHours * 60);
  const startMin = parseTimeToMinutes(routine.startTime, routine.hour ?? 9, routine.minute ?? 0);
  const endMin = parseTimeToMinutes(routine.endTime, 21, 0);
  if (endMin <= startMin || stepMins <= 0) return [];

  const slots = [];
  for (
    let m = startMin;
    m <= endMin && m < 24 * 60 && slots.length < MAX_INTERVAL_SLOTS_PER_DAY;
    m += stepMins
  ) {
    slots.push({ hour: Math.floor(m / 60), minute: m % 60 });
  }
  return slots;
};

const routineContent = (routine, extra = {}) => ({
  title: routine.productName,
  body: routine.note ? routine.note : 'Uygulama zamanı!',
  data: { type: 'routine', routineId: routine.id },
  ...extra,
});

const scheduleRoutineMain = async (routine) => {
  if (routine.scheduleType === 'interval') {
    const slots = computeIntervalSlots(routine);
    if (slots.length === 0 || !Array.isArray(routine.days) || routine.days.length === 0) {
      return [];
    }
    const content = routineContent(routine);
    const ids = [];
    // Tüm 7 gün seçiliyse slot başına tek DAILY trigger kullan (bildirim kotasını korur)
    if (routine.days.length === 7) {
      for (const slot of slots) {
        const id = await scheduleDaily(content, slot.hour, slot.minute);
        if (id) ids.push(id);
      }
      return ids;
    }
    for (const day of routine.days) {
      for (const slot of slots) {
        const id = await scheduleWeekly(content, day, slot.hour, slot.minute);
        if (id) ids.push(id);
      }
    }
    return ids;
  }

  const ids = [];
  for (const day of routine.days) {
    const id = await scheduleWeekly(routineContent(routine), day, routine.hour, routine.minute);
    if (id) ids.push(id);
  }
  return ids;
};

/**
 * Rutin için seçilen her güne haftalık tekrarlayan bildirim planlar.
 * Bildirim başlığında ürün (ya da özel ürün) adı görünür.
 * Oluşturulan bildirim kimliklerinin dizisini döner.
 */
export const scheduleRoutineNotifications = async (routine) => {
  const granted = await ensureNotificationSetup();
  if (!granted) return [];
  return scheduleRoutineMain(routine);
};

/** Tek seferlik +15 dk erteleme bildirimi kurar. Kimliği döner (izin yoksa null). */
export const snoozeRoutine = async (routine) => {
  const granted = await ensureNotificationSetup();
  if (!granted) return null;
  if (routine.snoozeId) await cancelNotifications([routine.snoozeId]);
  const when = new Date(Date.now() + SNOOZE_MINUTES * 60000);
  return scheduleAt(
    {
      title: routine.productName,
      body: routine.note
        ? `Ertelenen hatırlatma: ${routine.note}`
        : 'Ertelenen hatırlatma: uygulama zamanı!',
      data: { type: 'routine', routineId: routine.id, snoozed: true },
    },
    when
  );
};

/* ------------------------ Sabah / Akşam rutinleri ------------------------ */

const FEATURED_ACTIVE_RULES = [
  { label: 'BHA', regex: /\b(bha|salisilik|salicylic|betaine\s+salicylate)\b/i },
  { label: 'AHA', regex: /\b(aha|glikolik|glycolic|laktik|lactic|mandelik|mandelic)\b/i },
  { label: 'Retinal', regex: /\bretinal(dehyde)?\b/i },
  { label: 'Retinol', regex: /\b(retinol|retinoid|adapalen|adapalene|tretinoin)\b/i },
  { label: 'C Vitamini', regex: /\b(c\s*vitamini|vitamin\s*c|askorbik|ascorbic)\b/i },
  { label: 'Azelaik Asit', regex: /\b(azelaik|azelaic)\b/i },
  { label: 'Benzoil Peroksit', regex: /\b(benzoil\s*peroksit|benzoyl\s*peroxide)\b/i },
  { label: 'Peeling', regex: /\bpeeling\b/i },
];

const ACTIVE_ID_LABELS = {
  bha: 'BHA',
  aha: 'AHA',
  retinoid: 'Retinol',
  vitc: 'C Vitamini',
};

/**
 * Belirli bir haftanın günü (0 = Pzt ... 6 = Paz) için o rutindeki öne çıkan
 * aktif içerikleri (en fazla 2 adet, tekrarsız) çıkarır.
 * SOS ve duraklatma filtreleri getStepsForDay + filterActiveForDay üzerinden korunur.
 */
const getFeaturedActivesForDay = (activeGroup, activeRoutines, dayIndex, sosActive) => {
  if (!activeGroup) return [];
  const { steps } = getStepsForDay(activeGroup, activeRoutines, dayIndex, sosActive);
  if (steps.length === 0) return [];

  const routinesById = new Map((activeRoutines || []).map((r) => [r.id, r]));
  const ownStepsByKey = new Map(
    (activeGroup.steps || [])
      .filter((s) => !isLinkedStep(s))
      .map((s) => [`step:${activeGroup.id}:${s.id}`, s])
  );

  const found = [];
  const pushLabel = (label) => {
    const clean = String(label || '').trim();
    if (clean && !found.includes(clean)) found.push(clean);
  };

  for (const step of steps) {
    const stepName = String(step.name || '').trim();
    let matched = false;

    for (const rule of FEATURED_ACTIVE_RULES) {
      if (rule.regex.test(stepName)) {
        pushLabel(rule.label);
        matched = true;
        break;
      }
    }

    if (!matched && step.activeId && ACTIVE_ID_LABELS[step.activeId]) {
      pushLabel(ACTIVE_ID_LABELS[step.activeId]);
      matched = true;
    }

    if (!matched) {
      let isSelectedDayActive = false;
      if (step.source === 'routine') {
        const r = routinesById.get(step.routineId);
        isSelectedDayActive =
          !!r && r.category === 'active' && Array.isArray(r.days) && r.days.length > 0 && r.days.length < 7;
      } else {
        const raw = ownStepsByKey.get(step.key);
        isSelectedDayActive =
          !!raw &&
          raw.category === 'active' &&
          !raw.everyDay &&
          Array.isArray(raw.days) &&
          raw.days.length > 0 &&
          raw.days.length < 7;
      }
      if (isSelectedDayActive && stepName) {
        pushLabel(stepName.length > 22 ? `${stepName.slice(0, 21)}…` : stepName);
      }
    }

    if (found.length >= 2) break;
  }

  return found.slice(0, 2);
};

/** Belirli gün için sabah/akşam rutini bildirim içeriğini (aktif varsa dinamik) oluşturur. */
const buildGroupDayContent = (
  group,
  activeGroup,
  activeRoutines,
  dayIndex,
  sosActive,
  isBackup = false
) => {
  const meta = GROUP_META[group.id];
  const actives = getFeaturedActivesForDay(activeGroup, activeRoutines, dayIndex, sosActive);

  if (actives.length > 0) {
    const titleBase = `Bugün ${actives.join(' & ')} günü ✨`;
    const periodName = group.id === 'morning' ? 'Sabah rutinin' : 'Akşam rutinin';
    if (isBackup) {
      return {
        title: `${titleBase} – hatırlatma`,
        body: `${periodName}i henüz tamamlamadın. Başlamak için dokun.`,
        data: { type: 'group', groupId: group.id },
      };
    }
    return {
      title: titleBase,
      body: `${periodName} seni bekliyor.`,
      data: { type: 'group', groupId: group.id },
    };
  }

  if (isBackup) {
    return {
      title: `${meta.emoji} ${group.name} – hatırlatma`,
      body: 'Rutinini henüz tamamlamadın. Başlamak için dokun.',
      data: { type: 'group', groupId: group.id },
    };
  }

  return {
    title: `${meta.emoji} ${group.name}`,
    body: 'Bugünün adımları hazır. Başlamak için dokun.',
    data: { type: 'group', groupId: group.id },
  };
};

/** Sabah/Akşam rutini için toplu bildirim (güne özel aktif varsa gün bazında dinamik başlık). */
const scheduleGroupMain = async (group, days, activeGroup, activeRoutines, sosActive) => {
  if (!group.enabled || days.length === 0) return [];
  const dayItems = days.map((day) => ({
    day,
    content: buildGroupDayContent(group, activeGroup, activeRoutines, day, sosActive, false),
  }));

  const first = dayItems[0].content;
  const allSame = dayItems.every(
    (item) => item.content.title === first.title && item.content.body === first.body
  );

  if (days.length === 7 && allSame) {
    const id = await scheduleDaily(first, group.hour, group.minute);
    return id ? [id] : [];
  }

  const ids = [];
  for (const { day, content } of dayItems) {
    const id = await scheduleWeekly(content, day, group.hour, group.minute);
    if (id) ids.push(id);
  }
  return ids;
};

/**
 * Tekrar hatırlatma (yedek) bildirimleri: asıl saatten itibaren her `repeatInterval`
 * dakikada bir, `repeatCount` adet; tek seferlik olarak önümüzdeki birkaç güne planlanır.
 * { 'YYYY-MM-DD': [bildirimId] } haritası döner; böylece o günün yedekleri tamamlanınca iptal edilebilir.
 */
const scheduleBackups = async ({
  content,
  getContent,
  days,
  hour,
  minute,
  repeatCount,
  repeatInterval,
  doneToday,
}) => {
  const map = {};
  if (!repeatCount || days.length === 0) return map;
  const now = Date.now();
  for (let d = 0; d < BACKUP_WINDOW_DAYS; d += 1) {
    const base = new Date();
    base.setDate(base.getDate() + d);
    base.setHours(Number(hour), Number(minute), 0, 0);
    const dayIdx = getTodayIndex(base);
    if (!days.includes(dayIdx)) continue;
    if (d === 0 && doneToday) continue;
    const itemContent = typeof getContent === 'function' ? getContent(dayIdx) : content;
    const key = toDateKey(base);
    for (let k = 1; k <= repeatCount; k += 1) {
      const when = new Date(base.getTime() + k * repeatInterval * 60000);
      if (when.getTime() <= now + 5000) continue;
      const id = await scheduleAt(
        { ...itemContent, data: { ...itemContent.data, backup: true, backupIndex: k } },
        when
      );
      if (id) {
        map[key] = map[key] || [];
        map[key].push(id);
      }
    }
  }
  return map;
};

/* ----------------------------- Toplu senkron ----------------------------- */

/**
 * Tüm bildirimleri verilerden yeniden kurar (idempotent):
 *  - Bağımsız hatırlatıcılar: haftalık asıl bildirim + yedekler (Sabah/Akşam'a bağlı olanlar susturulur,
 *    SOS açıkken 'active' olanlar duraklatılır).
 *  - Sabah/Akşam: adımı olan günlere toplu bildirim + yedekler.
 * Güncel bildirim kimlikleriyle birlikte { routines, groups } döner; çağıran kaydetmelidir.
 */
export const syncAllNotifications = async (params = null) => {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch (e) {
    console.warn('Eski bildirimler temizlenemedi:', e);
  }

  let routines;
  let groups;
  let sosActive;
  let logs;

  if (params && params.routines && params.groups) {
    ({ routines, groups, sosActive, logs } = params);
  } else {
    const [rawRoutines, loadedGroups, loadedSos, loadedLogs] = await Promise.all([
      getRoutines(),
      getGroups(),
      getSosMode(),
      getCompletionLogs(),
    ]);
    routines = rawRoutines.map(normalizeRoutine);
    groups = loadedGroups;
    sosActive = loadedSos;
    logs = loadedLogs;
  }

  // Süresi dolmuş duraklatmaları otomatik olarak tekrar aktif yap
  const now = Date.now();
  const resolved = resolveExpiredPauses(routines, groups, now);
  routines = resolved.routines;
  groups = resolved.groups;
  if (resolved.changed) {
    await Promise.all([saveRoutines(routines), saveGroups(groups)]);
  }

  // Uygulama geneli bildirim anahtarı kapalıysa tüm bildirimleri temizleyip çık
  const notificationsEnabled = await getNotificationsEnabled();
  if (!notificationsEnabled) {
    const clearedRoutines = routines.map((r) => ({
      ...r,
      notificationIds: [],
      backupIds: {},
      snoozeId: null,
    }));
    const clearedGroups = {};
    for (const id of GROUP_IDS) {
      clearedGroups[id] = { ...groups[id], notificationIds: [], backupIds: {} };
    }
    return { routines: clearedRoutines, groups: clearedGroups };
  }

  // Yalnızca planlanacak bir şey varsa izin iste
  let granted = null;
  const canSchedule = async () => {
    if (granted === null) granted = await ensureNotificationSetup();
    return granted;
  };

  const todayKey = toDateKey();

  const nextRoutines = [];
  for (const r of routines) {
    const linked = r.location !== 'standalone';
    const isInterval = r.scheduleType === 'interval';
    const sosPaused = !linked && sosActive && isSosAffectedRoutine(r);
    const userPaused = isItemPaused(r, now);
    let notificationIds = [];
    let backupIds = {};
    if (!linked && !sosPaused && !userPaused && r.days.length > 0 && (await canSchedule())) {
      notificationIds = await scheduleRoutineMain(r);
      // Saatlik hatırlatıcılara ekstra tekrar/yedek alt bildirimi eklenmez
      if (!isInterval) {
        backupIds = await scheduleBackups({
          content: routineContent(r, { body: r.note ? `Hatırlatma: ${r.note}` : 'Hatırlatma: henüz yapmadın.' }),
          days: r.days,
          hour: r.hour,
          minute: r.minute,
          repeatCount: r.repeatCount,
          repeatInterval: r.repeatInterval,
          doneToday: isRoutineDoneOn(logs, todayKey, r.id),
        });
      }
    }
    // Kullanıcının süreli/süresiz paused & pausedUntil değerlerini SOS durumuyla ezme
    nextRoutines.push({ ...r, notificationIds, backupIds, snoozeId: null });
  }

  const nextGroups = {};
  for (const id of GROUP_IDS) {
    const g = groups[id];
    let notificationIds = [];
    let backupIds = {};
    if (g.enabled) {
      const { activeGroup, activeRoutines } = filterActiveForDay(g, nextRoutines, now);
      const days = getGroupDays(activeGroup, activeRoutines, sosActive);
      if (days.length > 0 && (await canSchedule())) {
        notificationIds = await scheduleGroupMain(g, days, activeGroup, activeRoutines, sosActive);
        backupIds = await scheduleBackups({
          getContent: (dayIdx) =>
            buildGroupDayContent(g, activeGroup, activeRoutines, dayIdx, sosActive, true),
          days,
          hour: g.hour,
          minute: g.minute,
          repeatCount: g.repeatCount,
          repeatInterval: g.repeatInterval,
          doneToday: isGroupDoneOn(logs, todayKey, id),
        });
      }
    }
    nextGroups[id] = { ...g, notificationIds, backupIds };
  }

  return { routines: nextRoutines, groups: nextGroups };
};

/* ------------------------- Bildirime dokunma ------------------------- */

/**
 * Sabah/Akşam rutini bildirimine (ya da yedeğine) dokunulduğunda `onGroupTap(groupId)` çağırır.
 * Uygulama kapalıyken bildirimle açılma durumunu da yakalar. Temizleme fonksiyonu döner.
 */
export const subscribeToGroupTaps = (onGroupTap) => {
  const handled = new Set();
  const handle = (response) => {
    const request = response?.notification?.request;
    const data = request?.content?.data;
    if (data?.type !== 'group' || !data.groupId) return;
    const key = `${request.identifier}:${response.notification.date}`;
    if (handled.has(key)) return;
    handled.add(key);
    onGroupTap(data.groupId);
  };

  const subscription = Notifications.addNotificationResponseReceivedListener(handle);

  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response) {
        handle(response);
        Notifications.clearLastNotificationResponse();
      }
    })
    .catch(() => {});

  return () => subscription.remove();
};
