import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  GROUP_IDS,
  GROUP_META,
  getGroupDays,
  getTodayIndex,
  toDateKey,
  isGroupDoneOn,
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

const routineContent = (routine, extra = {}) => ({
  title: routine.productName,
  body: routine.note ? routine.note : 'Uygulama zamanı!',
  data: { type: 'routine', routineId: routine.id },
  ...extra,
});

const scheduleRoutineMain = async (routine) => {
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

/** Sabah/Akşam rutini için toplu tek bildirim (adım başına değil). */
const scheduleGroupMain = async (group, days) => {
  if (!group.enabled || days.length === 0) return [];
  const meta = GROUP_META[group.id];
  const content = {
    title: `${meta.emoji} ${group.name}`,
    body: 'Bugünün adımları hazır. Başlamak için dokun.',
    data: { type: 'group', groupId: group.id },
  };
  if (days.length === 7) {
    const id = await scheduleDaily(content, group.hour, group.minute);
    return id ? [id] : [];
  }
  const ids = [];
  for (const day of days) {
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
const scheduleBackups = async ({ content, days, hour, minute, repeatCount, repeatInterval, doneToday }) => {
  const map = {};
  if (!repeatCount || days.length === 0) return map;
  const now = Date.now();
  for (let d = 0; d < BACKUP_WINDOW_DAYS; d += 1) {
    const base = new Date();
    base.setDate(base.getDate() + d);
    base.setHours(Number(hour), Number(minute), 0, 0);
    if (!days.includes(getTodayIndex(base))) continue;
    if (d === 0 && doneToday) continue;
    const key = toDateKey(base);
    for (let k = 1; k <= repeatCount; k += 1) {
      const when = new Date(base.getTime() + k * repeatInterval * 60000);
      if (when.getTime() <= now + 5000) continue;
      const id = await scheduleAt(
        { ...content, data: { ...content.data, backup: true, backupIndex: k } },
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
    const sosPaused = !linked && sosActive && r.category === 'active';
    const userPaused = isItemPaused(r, now);
    let notificationIds = [];
    let backupIds = {};
    if (!linked && !sosPaused && !userPaused && r.days.length > 0 && (await canSchedule())) {
      notificationIds = await scheduleRoutineMain(r);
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
        notificationIds = await scheduleGroupMain(g, days);
        backupIds = await scheduleBackups({
          content: {
            title: `${GROUP_META[id].emoji} ${g.name} – hatırlatma`,
            body: 'Rutinini henüz tamamlamadın. Başlamak için dokun.',
            data: { type: 'group', groupId: id },
          },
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
