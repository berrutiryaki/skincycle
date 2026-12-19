import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import db from '../data/ingredientsDb.json';
import Chip from './Chip';
import RepeatSettings from './RepeatSettings';
import { generateUsageNote } from '../services/assistantService';
import { DAY_LABELS, LOCATION_LABELS } from '../utils/routineUtils';

const LOCATIONS = ['standalone', 'morning', 'evening'];
const INTERVAL_OPTIONS = [2, 3, 4, 6];
const ALL_DAYS_LIST = [0, 1, 2, 3, 4, 5, 6];

const QUICK_INTERVAL_PRESETS = [
  { id: 'spf', chip: '☀️ Güneş Kremi (2 sa)', productName: 'Güneş Kremi', intervalHours: 2 },
  { id: 'water', chip: '💧 Su İç (2 sa)', productName: 'Su İç', intervalHours: 2 },
  { id: 'topical', chip: '🧴 Topikal Bakım (4 sa)', productName: 'Topikal Bakım', intervalHours: 4 },
];

const ITEM_H = 38;
const VISIBLE = 3;
const PAD = ITEM_H * ((VISIBLE - 1) / 2);
const LOOPS = 5;
const MID = Math.floor(LOOPS / 2);
const pad2 = (n) => String(n).padStart(2, '0');
const toHHMM = ({ hour, minute }) => `${pad2(hour)}:${pad2(minute)}`;

const parseHHMM = (str, fallback) => {
  const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return { ...fallback };
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return { ...fallback };
  }
  return { hour: h, minute: min };
};

const computePreviewSlots = (startTime, endTime, intervalHours) => {
  const startMin = startTime.hour * 60 + startTime.minute;
  const endMin = endTime.hour * 60 + endTime.minute;
  const step = Number(intervalHours) * 60;
  if (!step || endMin <= startMin) return [];
  const out = [];
  for (let m = startMin; m <= endMin && out.length < 8 && m < 24 * 60; m += step) {
    out.push(`${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`);
  }
  return out;
};

const initialState = {
  productName: '',
  activeId: null,
  note: '',
  days: [],
  time: { hour: 21, minute: 0 },
  repeatCount: 0,
  repeatInterval: 15,
  location: 'standalone',
  scheduleType: 'fixed',
  intervalHours: 2,
  startTime: { hour: 9, minute: 0 },
  endTime: { hour: 21, minute: 0 },
};

/** 3 satırlı, döngüsel (sonsuz) saat/dakika tekerleği. */
function TimeWheel({ count, value, onChange, styles }) {
  const ref = useRef(null);
  const initializedRef = useRef(false);
  const isMomentumRef = useRef(false);
  const dragTimerRef = useRef(null);
  const lastEmittedRef = useRef(value);

  const items = useMemo(
    () => Array.from({ length: count * LOOPS }, (_, idx) => idx % count),
    [count]
  );

  const middleY = (v) => (MID * count + v) * ITEM_H;

  useEffect(() => {
    if (value === lastEmittedRef.current && initializedRef.current) return;
    lastEmittedRef.current = value;
    ref.current?.scrollTo({ y: middleY(value), animated: false });
  }, [value, count]);

  useEffect(
    () => () => {
      if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
    },
    []
  );

  const settle = (y) => {
    const maxIdx = count * LOOPS - 1;
    const rawIdx = Math.round(y / ITEM_H);
    const clampedIdx = Math.max(0, Math.min(maxIdx, rawIdx));
    const nextVal = ((clampedIdx % count) + count) % count;
    const targetIdx = MID * count + nextVal;

    if (clampedIdx !== targetIdx || Math.abs(y - clampedIdx * ITEM_H) > 0.5) {
      ref.current?.scrollTo({ y: targetIdx * ITEM_H, animated: false });
    }
    if (nextVal !== value) {
      lastEmittedRef.current = nextVal;
      onChange(nextVal);
    }
  };

  const handleContentSizeChange = () => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    ref.current?.scrollTo({ y: middleY(value), animated: false });
  };

  const handleScrollBeginDrag = () => {
    if (dragTimerRef.current) {
      clearTimeout(dragTimerRef.current);
      dragTimerRef.current = null;
    }
  };

  const handleMomentumBegin = () => {
    isMomentumRef.current = true;
    if (dragTimerRef.current) {
      clearTimeout(dragTimerRef.current);
      dragTimerRef.current = null;
    }
  };

  const handleScrollEndDrag = (e) => {
    const y = e.nativeEvent.contentOffset.y;
    if (dragTimerRef.current) clearTimeout(dragTimerRef.current);
    dragTimerRef.current = setTimeout(() => {
      dragTimerRef.current = null;
      if (!isMomentumRef.current) settle(y);
    }, 80);
  };

  const handleMomentumEnd = (e) => {
    isMomentumRef.current = false;
    if (dragTimerRef.current) {
      clearTimeout(dragTimerRef.current);
      dragTimerRef.current = null;
    }
    settle(e.nativeEvent.contentOffset.y);
  };

  const handlePressItem = (val) => {
    if (val === value) return;
    lastEmittedRef.current = val;
    ref.current?.scrollTo({ y: middleY(val), animated: false });
    onChange(val);
  };

  return (
    <View style={styles.wheelCol}>
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        nestedScrollEnabled
        contentOffset={{ x: 0, y: middleY(value) }}
        contentContainerStyle={{ paddingVertical: PAD }}
        onContentSizeChange={handleContentSizeChange}
        onScrollBeginDrag={handleScrollBeginDrag}
        onMomentumScrollBegin={handleMomentumBegin}
        onScrollEndDrag={handleScrollEndDrag}
        onMomentumScrollEnd={handleMomentumEnd}
      >
        {items.map((val, idx) => (
          <TouchableOpacity
            key={idx}
            activeOpacity={0.7}
            style={styles.wheelItem}
            onPress={() => handlePressItem(val)}
          >
            <Text style={[styles.wheelText, val === value && styles.wheelTextOn]}>
              {pad2(val)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

/** Sade dijital başlık (dokunup yazılabilir) + birleşik saat/dakika tekerleği. */
function CompactTimeSelector({
  label = 'Hatırlatma Saati',
  hour,
  minute,
  onChange,
  styles,
  colors,
}) {
  const [hText, setHText] = useState(pad2(hour));
  const [mText, setMText] = useState(pad2(minute));
  const [hFocus, setHFocus] = useState(false);
  const [mFocus, setMFocus] = useState(false);

  useEffect(() => {
    if (!hFocus) setHText(pad2(hour));
  }, [hour, hFocus]);

  useEffect(() => {
    if (!mFocus) setMText(pad2(minute));
  }, [minute, mFocus]);

  const handleHourText = (t) => {
    const d = t.replace(/[^0-9]/g, '').slice(0, 2);
    setHText(d);
    if (d !== '') {
      const n = parseInt(d, 10);
      if (n <= 23) onChange({ hour: n, minute });
    }
  };

  const commitHour = () => {
    setHFocus(false);
    const n = parseInt(hText, 10);
    if (Number.isNaN(n)) return setHText(pad2(hour));
    const clamped = Math.min(n, 23);
    onChange({ hour: clamped, minute });
    setHText(pad2(clamped));
  };

  const handleMinText = (t) => {
    const d = t.replace(/[^0-9]/g, '').slice(0, 2);
    setMText(d);
    if (d !== '') {
      const n = parseInt(d, 10);
      if (n <= 59) onChange({ hour, minute: n });
    }
  };

  const commitMin = () => {
    setMFocus(false);
    const n = parseInt(mText, 10);
    if (Number.isNaN(n)) return setMText(pad2(minute));
    const clamped = Math.min(n, 59);
    onChange({ hour, minute: clamped });
    setMText(pad2(clamped));
  };

  return (
    <View style={styles.timeSection}>
      <View style={styles.timeHeaderRow}>
        <Text style={styles.labelInline}>{label}</Text>
        <View style={[styles.digitalPill, (hFocus || mFocus) && styles.digitalPillActive]}>
          <TextInput
            style={styles.digitalInput}
            value={hText}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            placeholderTextColor={colors.textSecondary}
            onFocus={() => setHFocus(true)}
            onChangeText={handleHourText}
            onBlur={commitHour}
            onEndEditing={commitHour}
          />
          <Text style={styles.digitalColon}>:</Text>
          <TextInput
            style={styles.digitalInput}
            value={mText}
            keyboardType="number-pad"
            maxLength={2}
            selectTextOnFocus
            placeholderTextColor={colors.textSecondary}
            onFocus={() => setMFocus(true)}
            onChangeText={handleMinText}
            onBlur={commitMin}
            onEndEditing={commitMin}
          />
        </View>
      </View>

      <View style={styles.wheelCard}>
        <View pointerEvents="none" style={styles.wheelHighlight} />
        <TimeWheel
          count={24}
          value={hour}
          onChange={(h) => onChange({ hour: h, minute })}
          styles={styles}
        />
        <Text style={styles.wheelColon}>:</Text>
        <TimeWheel
          count={60}
          value={minute}
          onChange={(m) => onChange({ hour, minute: m })}
          styles={styles}
        />
      </View>
    </View>
  );
}

export default function AddRoutineModal({ visible, routine, onClose, onSubmit }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState(initialState);
  const [editingRange, setEditingRange] = useState('start'); // 'start' | 'end'
  const [noteLoading, setNoteLoading] = useState(false);
  const [error, setError] = useState('');
  const isEdit = !!routine;

  // Modal açıldığında formu yeni/düzenleme durumuna göre doldur
  useEffect(() => {
    if (!visible) return;
    setError('');
    setNoteLoading(false);
    setEditingRange('start');
    setForm(
      routine
        ? {
            productName: routine.productName,
            activeId: routine.activeId,
            note: routine.note ?? '',
            days: [...routine.days],
            time: { hour: routine.hour ?? 21, minute: routine.minute ?? 0 },
            repeatCount: routine.repeatCount ?? 0,
            repeatInterval: routine.repeatInterval ?? 15,
            location: routine.location ?? 'standalone',
            scheduleType: routine.scheduleType === 'interval' ? 'interval' : 'fixed',
            intervalHours: INTERVAL_OPTIONS.includes(Number(routine.intervalHours))
              ? Number(routine.intervalHours)
              : 2,
            startTime: parseHHMM(routine.startTime, { hour: 9, minute: 0 }),
            endTime: parseHHMM(routine.endTime, { hour: 21, minute: 0 }),
          }
        : initialState
    );
  }, [visible, routine]);

  const close = () => {
    setError('');
    onClose();
  };

  const toggleDay = (i) =>
    setForm((f) => ({
      ...f,
      days: f.days.includes(i) ? f.days.filter((d) => d !== i) : [...f.days, i].sort(),
    }));

  const formatActiveName = (a) =>
    a?.id === 'cleanser' ? 'Yüz Temizleyici' : String(a?.name || '').replace(/^Nazik\s+/i, '').trim();

  const selectedActive = db.actives.find((a) => a.id === form.activeId);
  const hasNoteTarget = !!(form.productName.trim() || selectedActive);

  const handleGenerateNote = async () => {
    if (noteLoading) return;
    const customName = form.productName.trim();
    const activeName = selectedActive ? formatActiveName(selectedActive) : '';
    const itemName =
      customName && activeName && customName.toLowerCase() !== activeName.toLowerCase()
        ? `${customName} (${activeName})`
        : customName || activeName;

    if (!itemName) {
      setError('AI notu için önce bir aktif içerik seç veya ürün adı yaz.');
      return;
    }

    setError('');
    setNoteLoading(true);
    try {
      const res = await generateUsageNote(itemName);
      if (res.isError) {
        setError(res.error || 'Kullanım notu üretilemedi.');
      } else if (res.invalidProduct || String(res.note ?? '').includes('INVALID_PRODUCT')) {
        Alert.alert(
          'Geçersiz Ürün Adı',
          'Lütfen geçerli bir cilt bakımı ürünü veya aktif içerik adı yazın.'
        );
      } else {
        setForm((f) => ({ ...f, note: res.note }));
      }
    } finally {
      setNoteLoading(false);
    }
  };

  const switchScheduleType = (nextType) => {
    setError('');
    setForm((f) => ({
      ...f,
      scheduleType: nextType,
      days: nextType === 'interval' && f.days.length === 0 ? [...ALL_DAYS_LIST] : f.days,
    }));
  };

  const applyIntervalPreset = (preset) => {
    setError('');
    setForm((f) => ({
      ...f,
      productName: preset.productName,
      intervalHours: preset.intervalHours,
    }));
  };

  const submit = () => {
    const cleanName = form.productName.trim();
    if (!selectedActive && !cleanName) {
      return setError('Lütfen bir ürün adı yazın veya aktif içerik seçin.');
    }
    if (form.days.length === 0) return setError('En az bir gün seçmelisin.');

    const isInterval = form.location === 'standalone' && form.scheduleType === 'interval';
    if (isInterval) {
      const startMin = form.startTime.hour * 60 + form.startTime.minute;
      const endMin = form.endTime.hour * 60 + form.endTime.minute;
      if (endMin <= startMin) {
        return setError('Bitiş saati başlangıç saatinden sonra olmalıdır.');
      }
    }

    setError('');
    onSubmit({
      // Ürün adı boşsa seçilen aktifin adı kullanılır
      productName: cleanName || formatActiveName(selectedActive),
      activeId: selectedActive?.id ?? null,
      category: selectedActive?.category ?? 'safe',
      note: form.note.trim(),
      days: form.days,
      hour: isInterval ? form.startTime.hour : form.time.hour,
      minute: isInterval ? form.startTime.minute : form.time.minute,
      repeatCount: isInterval ? 0 : form.repeatCount,
      repeatInterval: form.repeatInterval,
      location: form.location,
      scheduleType: isInterval ? 'interval' : 'fixed',
      intervalHours: isInterval ? form.intervalHours : null,
      startTime: isInterval ? toHHMM(form.startTime) : null,
      endTime: isInterval ? toHHMM(form.endTime) : null,
    });
  };

  const standalone = form.location === 'standalone';
  const isIntervalMode = standalone && form.scheduleType === 'interval';
  const rangeStartMin = form.startTime.hour * 60 + form.startTime.minute;
  const rangeEndMin = form.endTime.hour * 60 + form.endTime.minute;
  const rangeInvalid = isIntervalMode && rangeEndMin <= rangeStartMin;
  const previewSlots = isIntervalMode
    ? computePreviewSlots(form.startTime, form.endTime, form.intervalHours)
    : [];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 16) }]}>
          <Text style={styles.title}>{isEdit ? 'Hatırlatıcıyı Düzenle' : 'Yeni Rutin Ekle'}</Text>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 8 }}
          >
            <Text style={styles.label}>Aktif İçerik</Text>
            <View style={styles.wrap}>
              {db.actives.map((a) => (
                <Chip
                  key={a.id}
                  label={formatActiveName(a)}
                  on={form.activeId === a.id}
                  onPress={() =>
                    setForm((f) => ({ ...f, activeId: f.activeId === a.id ? null : a.id }))
                  }
                />
              ))}
            </View>

            <Text style={styles.label}>Ürün / Adım Adı</Text>
            <TextInput
              style={styles.input}
              placeholder="ör. Yüz Temizleyici, Nemlendirici..."
              placeholderTextColor={COLORS.textSecondary}
              value={form.productName}
              onChangeText={(t) => setForm((f) => ({ ...f, productName: t }))}
            />

            <View style={styles.labelRow}>
              <Text style={styles.labelInline}>Kullanım Notu</Text>
              <TouchableOpacity
                style={[styles.aiNoteBtn, !hasNoteTarget && styles.aiNoteBtnMuted]}
                onPress={handleGenerateNote}
                disabled={noteLoading}
              >
                {noteLoading ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Text style={styles.aiNoteText}>✨ AI ile Yaz</Text>
                )}
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.input, styles.noteInput]}
              placeholder="ör. Kuru cilde uygula, üstüne bariyer kremi sür"
              placeholderTextColor={COLORS.textSecondary}
              multiline
              value={form.note}
              onChangeText={(t) => setForm((f) => ({ ...f, note: t }))}
            />

            <Text style={styles.label}>Haftanın Günleri</Text>
            <View style={styles.daysRow}>
              {DAY_LABELS.map((d, i) => {
                const on = form.days.includes(i);
                return (
                  <TouchableOpacity
                    key={d}
                    activeOpacity={0.75}
                    onPress={() => toggleDay(i)}
                    style={[styles.dayCircle, on && styles.dayCircleOn]}
                  >
                    <Text
                      style={[styles.dayCircleText, on && styles.dayCircleTextOn]}
                      numberOfLines={1}
                    >
                      {d}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Konum</Text>
            <View style={styles.wrap}>
              {LOCATIONS.map((loc) => (
                <Chip
                  key={loc}
                  label={LOCATION_LABELS[loc]}
                  on={form.location === loc}
                  onPress={() => setForm((f) => ({ ...f, location: loc }))}
                />
              ))}
            </View>

            {standalone ? (
              <>
                <Text style={styles.label}>Zamanlama</Text>
                <View style={styles.scheduleSegment}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    style={[
                      styles.segmentBtn,
                      form.scheduleType === 'fixed' && styles.segmentBtnOn,
                    ]}
                    onPress={() => switchScheduleType('fixed')}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        form.scheduleType === 'fixed' && styles.segmentTextOn,
                      ]}
                    >
                      Sabit Saat
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    style={[
                      styles.segmentBtn,
                      form.scheduleType === 'interval' && styles.segmentBtnOn,
                    ]}
                    onPress={() => switchScheduleType('interval')}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        form.scheduleType === 'interval' && styles.segmentTextOn,
                      ]}
                    >
                      Saatlik Tekrar
                    </Text>
                  </TouchableOpacity>
                </View>

                {form.scheduleType === 'interval' ? (
                  <View style={styles.intervalBox}>
                    <Text style={styles.subHint}>Hızlı Doldur</Text>
                    <View style={styles.wrap}>
                      {QUICK_INTERVAL_PRESETS.map((preset) => {
                        const matched =
                          form.productName.trim().toLowerCase() ===
                            preset.productName.toLowerCase() &&
                          form.intervalHours === preset.intervalHours;
                        return (
                          <TouchableOpacity
                            key={preset.id}
                            activeOpacity={0.8}
                            style={[styles.presetChip, matched && styles.presetChipOn]}
                            onPress={() => applyIntervalPreset(preset)}
                          >
                            <Text
                              style={[
                                styles.presetChipText,
                                matched && styles.presetChipTextOn,
                              ]}
                            >
                              {preset.chip}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={styles.label}>Tekrar Sıklığı</Text>
                    <View style={styles.intervalGrid}>
                      {INTERVAL_OPTIONS.map((hrs) => {
                        const on = form.intervalHours === hrs;
                        return (
                          <TouchableOpacity
                            key={hrs}
                            activeOpacity={0.8}
                            style={[styles.intervalPill, on && styles.intervalPillOn]}
                            onPress={() => setForm((f) => ({ ...f, intervalHours: hrs }))}
                          >
                            <Text
                              style={[
                                styles.intervalPillText,
                                on && styles.intervalPillTextOn,
                              ]}
                            >
                              {hrs} saatte bir
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <Text style={styles.label}>Aktif Saat Aralığı</Text>
                    <View style={styles.rangeRow}>
                      <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                          styles.rangeCard,
                          editingRange === 'start' && styles.rangeCardActive,
                        ]}
                        onPress={() => setEditingRange('start')}
                      >
                        <Text style={styles.rangeCardLabel}>Başlangıç</Text>
                        <Text
                          style={[
                            styles.rangeCardValue,
                            editingRange === 'start' && styles.rangeCardValueActive,
                          ]}
                        >
                          {toHHMM(form.startTime)}
                        </Text>
                      </TouchableOpacity>

                      <Text style={styles.rangeDash}>–</Text>

                      <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                          styles.rangeCard,
                          editingRange === 'end' && styles.rangeCardActive,
                        ]}
                        onPress={() => setEditingRange('end')}
                      >
                        <Text style={styles.rangeCardLabel}>Bitiş</Text>
                        <Text
                          style={[
                            styles.rangeCardValue,
                            editingRange === 'end' && styles.rangeCardValueActive,
                          ]}
                        >
                          {toHHMM(form.endTime)}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    <CompactTimeSelector
                      key={editingRange}
                      label={editingRange === 'start' ? 'Başlangıç Saati' : 'Bitiş Saati'}
                      hour={
                        editingRange === 'start' ? form.startTime.hour : form.endTime.hour
                      }
                      minute={
                        editingRange === 'start' ? form.startTime.minute : form.endTime.minute
                      }
                      onChange={(t) =>
                        setForm((f) =>
                          editingRange === 'start'
                            ? { ...f, startTime: t }
                            : { ...f, endTime: t }
                        )
                      }
                      styles={styles}
                      colors={COLORS}
                    />

                    {rangeInvalid ? (
                      <Text style={styles.rangeWarn}>
                        Bitiş saati başlangıç saatinden sonra olmalıdır.
                      </Text>
                    ) : (
                      previewSlots.length > 0 && (
                        <Text style={styles.slotPreview}>
                          Bildirim saatleri ({previewSlots.length}): {previewSlots.join(' · ')}
                        </Text>
                      )
                    )}
                  </View>
                ) : (
                  <>
                    <CompactTimeSelector
                      hour={form.time.hour}
                      minute={form.time.minute}
                      onChange={(time) => setForm((f) => ({ ...f, time }))}
                      styles={styles}
                      colors={COLORS}
                    />
                    <RepeatSettings
                      count={form.repeatCount}
                      interval={form.repeatInterval}
                      onChange={({ count, interval }) =>
                        setForm((f) => ({ ...f, repeatCount: count, repeatInterval: interval }))
                      }
                    />
                  </>
                )}
              </>
            ) : (
              <Text style={styles.info}>
                Bu hatırlatıcı {LOCATION_LABELS[form.location]}'na bağlanacak: kendi bildirimi
                susturulur, ilgili günde rutinin adım adım akışında yer alır.
              </Text>
            )}

            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={close}>
              <Text style={styles.btnGhostText}>Vazgeç</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={submit}>
              <Text style={styles.btnPrimaryText}>Kaydet</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (COLORS) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: COLORS.background,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingTop: 20,
      paddingHorizontal: 20,
      paddingBottom: 24,
      maxHeight: '92%',
    },
    title: { fontSize: 20, fontFamily: FONT.bold, color: COLORS.text, marginBottom: 8 },
    label: {
      fontSize: 14,
      fontFamily: FONT.semibold,
      color: COLORS.text,
      marginTop: 14,
      marginBottom: 8,
    },
    labelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 14,
      marginBottom: 8,
    },
    labelInline: { fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text },
    aiNoteBtn: {
      backgroundColor: COLORS.primaryLight,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      minWidth: 92,
      alignItems: 'center',
    },
    aiNoteBtnMuted: { opacity: 0.6 },
    aiNoteText: { fontSize: 12, fontFamily: FONT.bold, color: COLORS.primary },
    input: {
      fontFamily: FONT.regular,
      backgroundColor: COLORS.surfaceSoft,
      borderWidth: 1,
      borderColor: COLORS.border,
      borderRadius: 16,
      padding: 12,
      fontSize: 15,
      color: COLORS.text,
    },
    noteInput: { minHeight: 70, textAlignVertical: 'top' },
    wrap: { flexDirection: 'row', flexWrap: 'wrap' },
    daysRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    dayCircle: {
      width: 40,
      height: 40,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: COLORS.border,
      backgroundColor: COLORS.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    dayCircleOn: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    dayCircleText: {
      fontSize: 12,
      fontFamily: FONT.medium,
      color: COLORS.text,
    },
    dayCircleTextOn: {
      color: COLORS.primaryText,
      fontFamily: FONT.bold,
    },
    scheduleSegment: {
      flexDirection: 'row',
      backgroundColor: COLORS.surfaceSoft,
      borderRadius: 999,
      padding: 4,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    segmentBtn: {
      flex: 1,
      paddingVertical: 9,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    segmentBtnOn: {
      backgroundColor: COLORS.primary,
    },
    segmentText: {
      fontSize: 13,
      fontFamily: FONT.semibold,
      color: COLORS.textSecondary,
    },
    segmentTextOn: {
      color: COLORS.primaryText,
      fontFamily: FONT.bold,
    },
    intervalBox: {
      marginTop: 10,
    },
    subHint: {
      fontSize: 12,
      fontFamily: FONT.semibold,
      color: COLORS.textSecondary,
      marginBottom: 8,
    },
    presetChip: {
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      marginRight: 8,
      marginBottom: 8,
    },
    presetChipOn: {
      backgroundColor: COLORS.primarySoft,
      borderColor: COLORS.primary,
    },
    presetChipText: {
      fontSize: 12,
      fontFamily: FONT.semibold,
      color: COLORS.text,
    },
    presetChipTextOn: {
      color: COLORS.primary,
    },
    intervalGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    intervalPill: {
      width: '48%',
      paddingVertical: 10,
      paddingHorizontal: 10,
      borderRadius: 999,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      alignItems: 'center',
    },
    intervalPillOn: {
      backgroundColor: COLORS.primary,
      borderColor: COLORS.primary,
    },
    intervalPillText: {
      fontSize: 13,
      fontFamily: FONT.semibold,
      color: COLORS.text,
    },
    intervalPillTextOn: {
      color: COLORS.primaryText,
      fontFamily: FONT.bold,
    },
    rangeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    rangeCard: {
      flex: 1,
      backgroundColor: COLORS.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: COLORS.border,
      paddingVertical: 10,
      paddingHorizontal: 14,
      alignItems: 'center',
    },
    rangeCardActive: {
      borderColor: COLORS.primary,
      backgroundColor: COLORS.primarySoft,
    },
    rangeCardLabel: {
      fontSize: 11,
      fontFamily: FONT.semibold,
      color: COLORS.textSecondary,
    },
    rangeCardValue: {
      marginTop: 2,
      fontSize: 18,
      fontFamily: FONT.bold,
      color: COLORS.text,
    },
    rangeCardValueActive: {
      color: COLORS.primary,
    },
    rangeDash: {
      fontSize: 16,
      fontFamily: FONT.bold,
      color: COLORS.textSecondary,
    },
    rangeWarn: {
      marginTop: 8,
      fontSize: 12,
      fontFamily: FONT.semibold,
      color: COLORS.danger,
    },
    slotPreview: {
      marginTop: 8,
      fontSize: 12,
      fontFamily: FONT.medium,
      color: COLORS.textSecondary,
      lineHeight: 18,
    },
    timeSection: { marginTop: 14 },
    timeHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    digitalPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: COLORS.primarySoft,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 999,
    },
    digitalPillActive: {
      borderWidth: 1,
      borderColor: COLORS.primary,
    },
    digitalInput: {
      fontFamily: FONT.bold,
      fontSize: 16,
      color: COLORS.primary,
      width: 26,
      paddingVertical: 0,
      paddingHorizontal: 0,
      textAlign: 'center',
    },
    digitalColon: {
      fontFamily: FONT.bold,
      fontSize: 16,
      color: COLORS.primary,
      marginHorizontal: 2,
    },
    wheelCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: COLORS.surface,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: COLORS.border,
      height: ITEM_H * VISIBLE,
      overflow: 'hidden',
      position: 'relative',
    },
    wheelHighlight: {
      position: 'absolute',
      top: PAD,
      left: 12,
      right: 12,
      height: ITEM_H,
      borderRadius: 12,
      backgroundColor: COLORS.primarySoft,
    },
    wheelCol: {
      width: 76,
      height: ITEM_H * VISIBLE,
    },
    wheelColon: {
      fontSize: 22,
      fontFamily: FONT.bold,
      color: COLORS.text,
      marginHorizontal: 8,
    },
    wheelItem: {
      height: ITEM_H,
      alignItems: 'center',
      justifyContent: 'center',
    },
    wheelText: {
      fontFamily: FONT.regular,
      fontSize: 18,
      color: COLORS.textSecondary,
    },
    wheelTextOn: {
      fontFamily: FONT.bold,
      fontSize: 22,
      color: COLORS.text,
    },
    info: {
      fontFamily: FONT.regular,
      marginTop: 14,
      fontSize: 13,
      color: COLORS.textSecondary,
      lineHeight: 19,
    },
    error: { fontFamily: FONT.regular, color: COLORS.danger, marginTop: 12, fontSize: 13 },
    actions: { flexDirection: 'row', marginTop: 16 },
    btn: { flex: 1, paddingVertical: 14, borderRadius: 999, alignItems: 'center' },
    btnGhost: {
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      marginRight: 8,
    },
    btnGhostText: { color: COLORS.textSecondary, fontFamily: FONT.semibold },
    btnPrimary: { backgroundColor: COLORS.primary, marginLeft: 8 },
    btnPrimaryText: { color: COLORS.primaryText, fontFamily: FONT.bold },
  });
