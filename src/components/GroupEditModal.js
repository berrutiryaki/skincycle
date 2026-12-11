import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import db from '../data/ingredientsDb.json';
import TimePicker from './TimePicker';
import Chip from './Chip';
import RepeatSettings from './RepeatSettings';
import PauseModal from './PauseModal';
import { generateUsageNote } from '../services/assistantService';
import { formatPauseLabel, isItemPaused } from '../services/storageService';
import {
  DAY_LABELS,
  GROUP_META,
  LOCATION_LABELS,
  isLinkedStep,
  syncGroupSteps,
  stepDaysText,
  stepToConflictItem,
  findConflictsAmong,
} from '../utils/routineUtils';

const emptyForm = { activeId: null, name: '', note: '', everyDay: true, days: [] };

/** Sabah / Akşam rutini düzenleme modalı. */
export default function GroupEditModal({ visible, group, routines, onClose, onSave }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [draft, setDraft] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [editingStepId, setEditingStepId] = useState(null);
  const [pausingStep, setPausingStep] = useState(null);
  const [noteLoading, setNoteLoading] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef(null);
  const addBoxYRef = useRef(0);

  // Yalnızca açılışta ve rutin değiştiğinde doldur (arka plandaki bildirim güncellemeleri formu sıfırlamasın)
  useEffect(() => {
    if (!visible || !group) return;
    setDraft({ ...group, steps: syncGroupSteps(group, routines) });
    setForm(emptyForm);
    setEditingStepId(null);
    setPausingStep(null);
    setNoteLoading(false);
    setError('');
  }, [visible, group?.id]);

  if (!draft || !group) return null;
  const meta = GROUP_META[group.id];
  const routinesById = new Map(routines.map((r) => [r.id, r]));
  const linkedIds = draft.steps.filter(isLinkedStep).map((s) => s.routineId);
  const selectedActive = db.actives.find((a) => a.id === form.activeId);
  const hasNoteTarget = !!(form.name.trim() || selectedActive);

  const moveStep = (index, dir) =>
    setDraft((d) => {
      const steps = [...d.steps];
      const j = index + dir;
      if (j < 0 || j >= steps.length) return d;
      [steps[index], steps[j]] = [steps[j], steps[index]];
      return { ...d, steps };
    });

  // Kendi adımını siler; bağlı hatırlatıcıysa yalnızca bu rutinden bağlantısını kaldırır
  const removeStep = (id) => {
    setDraft((d) => ({ ...d, steps: d.steps.filter((s) => s.id !== id) }));
    if (editingStepId === id) {
      setEditingStepId(null);
      setForm(emptyForm);
      setError('');
    }
  };

  const startEditStep = (step) => {
    setEditingStepId(step.id);
    setError('');
    setForm({
      activeId: step.activeId ?? null,
      name: step.name ?? '',
      note: step.note ?? '',
      everyDay: !!step.everyDay,
      days: step.everyDay ? [] : [...(step.days || [])],
    });
    if (addBoxYRef.current > 0) {
      setTimeout(() => {
        scrollRef.current?.scrollTo({ y: Math.max(0, addBoxYRef.current - 12), animated: true });
      }, 60);
    }
  };

  const toggleStepPause = (step) => {
    if (isItemPaused(step)) {
      // Duraklatılmış adım tek dokunuşla modal sormadan hemen aktifleşir
      setDraft((d) => ({
        ...d,
        steps: d.steps.map((s) =>
          s.id === step.id ? { ...s, paused: false, pausedUntil: null } : s
        ),
      }));
      return;
    }
    setPausingStep(step);
  };

  const confirmStepPause = ({ paused, pausedUntil }) => {
    if (!pausingStep) return;
    const targetId = pausingStep.id;
    setDraft((d) => ({
      ...d,
      steps: d.steps.map((s) => (s.id === targetId ? { ...s, paused, pausedUntil } : s)),
    }));
    setPausingStep(null);
  };

  const cancelEditStep = () => {
    setEditingStepId(null);
    setForm(emptyForm);
    setError('');
  };

  const toggleDay = (i) =>
    setForm((f) => ({
      ...f,
      everyDay: false,
      days: f.days.includes(i) ? f.days.filter((d) => d !== i) : [...f.days, i].sort(),
    }));

  const formatActiveName = (a) =>
    a?.id === 'cleanser' ? 'Yüz Temizleyici' : String(a?.name || '').replace(/^Nazik\s+/i, '').trim();

  const handleGenerateNote = async () => {
    if (noteLoading) return;
    const customName = form.name.trim();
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

  const submitStep = () => {
    const active = db.actives.find((a) => a.id === form.activeId);
    const name = form.name.trim() || (active ? formatActiveName(active) : '');
    if (!name) return setError('Lütfen bir ürün adı yazın veya aktif içerik seçin.');
    if (!form.everyDay && form.days.length === 0) {
      return setError('"Her gün"ü seç ya da en az bir gün işaretle.');
    }
    setError('');

    const payload = {
      activeId: active?.id ?? null,
      category: active?.category ?? null,
      name,
      note: form.note.trim(),
      everyDay: form.everyDay,
      days: form.everyDay ? [] : form.days,
    };

    if (editingStepId) {
      setDraft((d) => ({
        ...d,
        steps: d.steps.map((s) => (s.id === editingStepId ? { ...s, ...payload } : s)),
      }));
      setEditingStepId(null);
    } else {
      setDraft((d) => ({ ...d, steps: [...d.steps, { id: `${Date.now()}`, ...payload }] }));
    }
    setForm(emptyForm);
  };

  const toggleLink = (routineId) =>
    setDraft((d) => {
      const exists = d.steps.some((s) => isLinkedStep(s) && s.routineId === routineId);
      const steps = exists
        ? d.steps.filter((s) => !(isLinkedStep(s) && s.routineId === routineId))
        : [...d.steps, { id: `link:${routineId}`, type: 'linked', routineId }];
      return { ...d, steps };
    });

  const save = () => {
    const items = draft.steps
      .map((s) => (isLinkedStep(s) ? routinesById.get(s.routineId) : stepToConflictItem(s)))
      .filter(Boolean);
    const conflicts = findConflictsAmong(items);
    const doSave = () => onSave({ group: draft, linkedIds });
    if (conflicts.length === 0) return doSave();
    Alert.alert(
      '⚠️ İçerik Çakışması',
      `Bu rutinde aynı güne çakışan aktifler var:\n\n${conflicts
        .map((c) => `• ${c.message}`)
        .join('\n')}\n\nBu kombinasyon cildini tahriş edebilir. Yine de kaydetmek istiyor musun?`,
      [
        { text: 'Vazgeç', style: 'cancel' },
        { text: 'Yine de Kaydet', style: 'destructive', onPress: doSave },
      ]
    );
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <Text style={styles.title}>
            {meta.emoji} {meta.short} Rutinini Düzenle
          </Text>

          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {/* Bildirim */}
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Bildirim</Text>
              <Switch
                value={draft.enabled}
                onValueChange={(v) => setDraft((d) => ({ ...d, enabled: v }))}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor="#FFFFFF"
              />
            </View>

            <Text style={styles.timeLabel}>Bildirim Saati</Text>
            <TimePicker
              hour={draft.hour}
              minute={draft.minute}
              onChange={({ hour, minute }) => setDraft((d) => ({ ...d, hour, minute }))}
            />

            <RepeatSettings
              count={draft.repeatCount}
              interval={draft.repeatInterval}
              onChange={({ count, interval }) =>
                setDraft((d) => ({ ...d, repeatCount: count, repeatInterval: interval }))
              }
            />

            {/* Adımlar (kendi adımları + bağlı hatırlatıcılar tek sırada) */}
            <Text style={styles.sectionTitle}>Rutin Adımları ({draft.steps.length})</Text>
            {draft.steps.length === 0 && (
              <Text style={styles.hint}>
                Henüz adım yok. Aşağıdan yeni adım ekleyebilir veya bağımsız bir hatırlatıcı
                bağlayabilirsin.
              </Text>
            )}
            {draft.steps.map((s, i) => {
              const linked = isLinkedStep(s);
              const linkedRoutine = linked ? routinesById.get(s.routineId) : null;
              if (linked && !linkedRoutine) return null;

              const title = linked ? linkedRoutine.productName : s.name;
              const daysLabel = linked ? stepDaysText(linkedRoutine) : stepDaysText(s);
              const note = linked ? linkedRoutine.note : s.note;
              const isEditingThis = !linked && editingStepId === s.id;
              const pauseTarget = linked ? linkedRoutine : s;
              const pausedNow = isItemPaused(pauseTarget);
              const pauseLabel = formatPauseLabel(pauseTarget);

              const content = (
                <>
                  <View style={styles.stepTitleRow}>
                    <Text style={styles.stepName} numberOfLines={2}>
                      {title}
                    </Text>
                    {linked && (
                      <View style={styles.linkedTag}>
                        <Text style={styles.linkedTagText}>Bağlı</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.stepMeta}>{daysLabel}</Text>
                  {pausedNow && !!pauseLabel && (
                    <View style={styles.stepPausedTag}>
                      <Text style={styles.stepPausedText}>⏸ {pauseLabel}</Text>
                    </View>
                  )}
                  {!!note && <Text style={styles.stepNote}>📝 {note}</Text>}
                </>
              );

              return (
                <View
                  key={s.id}
                  style={[
                    styles.stepRow,
                    pausedNow && styles.stepRowPaused,
                    isEditingThis && styles.stepRowEditing,
                  ]}
                >
                  <Text style={styles.stepIndex}>{i + 1}</Text>
                  {linked ? (
                    <View style={{ flex: 1, paddingRight: 8 }}>{content}</View>
                  ) : (
                    <TouchableOpacity
                      style={{ flex: 1, paddingRight: 8 }}
                      activeOpacity={0.7}
                      onPress={() => startEditStep(s)}
                    >
                      {content}
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => moveStep(i, -1)} disabled={i === 0} hitSlop={6}>
                    <Ionicons
                      name="arrow-up"
                      size={19}
                      color={i === 0 ? COLORS.border : COLORS.primary}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => moveStep(i, 1)}
                    disabled={i === draft.steps.length - 1}
                    hitSlop={6}
                    style={{ marginHorizontal: 7 }}
                  >
                    <Ionicons
                      name="arrow-down"
                      size={19}
                      color={i === draft.steps.length - 1 ? COLORS.border : COLORS.primary}
                    />
                  </TouchableOpacity>
                  {!linked && (
                    <TouchableOpacity
                      onPress={() => toggleStepPause(s)}
                      hitSlop={6}
                      style={{ marginRight: 7 }}
                      accessibilityLabel={pausedNow ? 'Adımı devam ettir' : 'Adımı duraklat'}
                    >
                      <Ionicons
                        name={pausedNow ? 'play-circle-outline' : 'pause-circle-outline'}
                        size={20}
                        color={pausedNow ? COLORS.primary : COLORS.warning}
                      />
                    </TouchableOpacity>
                  )}
                  {!linked && (
                    <TouchableOpacity
                      onPress={() => startEditStep(s)}
                      hitSlop={6}
                      style={{ marginRight: 7 }}
                      accessibilityLabel="Adımı düzenle"
                    >
                      <Ionicons name="create-outline" size={19} color={COLORS.primary} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={() => removeStep(s.id)}
                    hitSlop={6}
                    accessibilityLabel={linked ? 'Rutinden çıkar' : 'Adımı sil'}
                  >
                    <Ionicons
                      name={linked ? 'close-circle-outline' : 'trash-outline'}
                      size={19}
                      color={COLORS.danger}
                    />
                  </TouchableOpacity>
                </View>
              );
            })}

            {/* Yeni adım / Adım düzenleme formu */}
            <View
              style={styles.addBox}
              onLayout={(e) => {
                addBoxYRef.current = e.nativeEvent.layout.y;
              }}
            >
              <Text style={styles.addTitle}>
                {editingStepId ? 'Adımı Düzenle' : 'Yeni Adım Ekle'}
              </Text>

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
                value={form.name}
                onChangeText={(t) => setForm((f) => ({ ...f, name: t }))}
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
                placeholder="ör. Islak cilde sürme, 10 dk beklet"
                placeholderTextColor={COLORS.textSecondary}
                multiline
                value={form.note}
                onChangeText={(t) => setForm((f) => ({ ...f, note: t }))}
              />

              <Text style={styles.label}>Günler</Text>
              <View style={styles.wrap}>
                <Chip
                  label="Her gün"
                  on={form.everyDay}
                  onPress={() => setForm((f) => ({ ...f, everyDay: true, days: [] }))}
                />
                {DAY_LABELS.map((d, i) => (
                  <Chip
                    key={d}
                    label={d}
                    on={!form.everyDay && form.days.includes(i)}
                    onPress={() => toggleDay(i)}
                    style={styles.dayChip}
                  />
                ))}
              </View>

              {editingStepId ? (
                <View style={styles.stepFormActions}>
                  <TouchableOpacity style={styles.cancelStepBtn} onPress={cancelEditStep}>
                    <Text style={styles.cancelStepText}>İptal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.addBtn, styles.updateStepBtn]}
                    onPress={submitStep}
                  >
                    <Text style={styles.updateStepText}>Adımı Güncelle</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity style={styles.addBtn} onPress={submitStep}>
                  <Text style={styles.addBtnText}>+ Adımı Ekle</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Bağımsız hatırlatıcılar */}
            <Text style={styles.sectionTitle}>Bağımsız Hatırlatıcıları Dahil Et</Text>
            <Text style={styles.hint}>
              Bağlanan hatırlatıcının kendi bildirimi susturulur ve yukarıdaki Rutin Adımları
              listesinde sırasını ayarlayabilirsin.
            </Text>
            {routines.length === 0 && (
              <Text style={styles.hint}>Henüz bağımsız hatırlatıcı yok.</Text>
            )}
            {routines.map((r) => {
              const linked = linkedIds.includes(r.id);
              const elsewhere =
                !linked && r.location !== 'standalone' && r.location !== group.id;
              return (
                <View key={r.id} style={styles.linkRow}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={styles.stepName}>{r.productName}</Text>
                    <Text style={styles.stepMeta}>
                      {stepDaysText(r)}
                      {elsewhere ? ` • şu an ${LOCATION_LABELS[r.location]} içinde` : ''}
                    </Text>
                  </View>
                  <Chip
                    label={linked ? 'Bağlı ✓' : 'Bağla'}
                    on={linked}
                    onPress={() => toggleLink(r.id)}
                    style={{ marginRight: 0, marginBottom: 0 }}
                  />
                </View>
              );
            })}

            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onClose}>
              <Text style={styles.btnGhostText}>Vazgeç</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={save}>
              <Text style={styles.btnPrimaryText}>Kaydet</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      <PauseModal
        visible={!!pausingStep}
        itemName={pausingStep?.name}
        onClose={() => setPausingStep(null)}
        onConfirm={confirmStepPause}
      />
    </Modal>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '94%',
  },
  title: { fontSize: 20, fontFamily: FONT.bold, lineHeight: 28, color: COLORS.text, marginBottom: 12 },
  scrollContent: { paddingTop: 6, paddingBottom: 16 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    marginBottom: 4,
  },
  switchLabel: { fontSize: 15, fontFamily: FONT.semibold, color: COLORS.text },
  timeLabel: {
    fontSize: 14,
    fontFamily: FONT.semibold,
    lineHeight: 20,
    color: COLORS.text,
    marginTop: 14,
    marginBottom: 12,
    paddingTop: 2,
  },
  label: {
    fontSize: 14,
    fontFamily: FONT.semibold,
    lineHeight: 20,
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
  labelInline: { fontSize: 14, fontFamily: FONT.semibold, lineHeight: 20, color: COLORS.text },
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
  sectionTitle: { fontSize: 16, fontFamily: FONT.bold, color: COLORS.text, marginTop: 24, marginBottom: 6 },
  hint: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.textSecondary, lineHeight: 19, marginBottom: 6 },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    marginTop: 8,
  },
  stepRowEditing: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  stepRowPaused: { opacity: 0.65 },
  stepPausedTag: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: COLORS.warningLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  stepPausedText: { fontSize: 10, fontFamily: FONT.bold, color: COLORS.warning },
  stepIndex: {
    width: 24,
    height: 24,
    borderRadius: 12,
    textAlign: 'center',
    lineHeight: 24,
    marginRight: 10,
    backgroundColor: COLORS.primaryLight,
    color: COLORS.primary,
    fontFamily: FONT.bold,
    fontSize: 12,
    overflow: 'hidden',
  },
  stepTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  stepName: { fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text, flexShrink: 1 },
  linkedTag: {
    marginLeft: 6,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  linkedTagText: { fontSize: 10, fontFamily: FONT.bold, color: COLORS.primary },
  stepMeta: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  stepNote: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  addBox: {
    marginTop: 14,
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  addTitle: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.text },
  input: {
    fontFamily: FONT.regular, backgroundColor: COLORS.surfaceSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 12,
    fontSize: 15,
    color: COLORS.text,
  },
  noteInput: { minHeight: 60, textAlignVertical: 'top' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  dayChip: { width: 44, paddingHorizontal: 0, marginRight: 6 },
  addBtn: {
    marginTop: 10,
    backgroundColor: COLORS.primaryLight,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
  },
  addBtnText: { color: COLORS.primary, fontFamily: FONT.bold },
  stepFormActions: { flexDirection: 'row', marginTop: 10 },
  cancelStepBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  cancelStepText: { color: COLORS.textSecondary, fontFamily: FONT.semibold },
  updateStepBtn: { flex: 1, marginTop: 0, backgroundColor: COLORS.primary },
  updateStepText: { color: COLORS.primaryText, fontFamily: FONT.bold },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    marginTop: 8,
  },
  error: { fontFamily: FONT.regular, color: COLORS.danger, marginTop: 12, fontSize: 13 },
  actions: { flexDirection: 'row', marginTop: 16 },
  btn: { flex: 1, paddingVertical: 14, borderRadius: 999, alignItems: 'center' },
  btnGhost: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, marginRight: 8 },
  btnGhostText: { color: COLORS.textSecondary, fontFamily: FONT.semibold },
  btnPrimary: { backgroundColor: COLORS.primary, marginLeft: 8 },
  btnPrimaryText: { color: COLORS.primaryText, fontFamily: FONT.bold },
});
