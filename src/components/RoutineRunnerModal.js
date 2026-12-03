import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import { GROUP_META, getActiveById } from '../utils/routineUtils';
import { isItemPaused } from '../services/storageService';

/**
 * Sabah / Akşam rutini için adım adım akış ekranı.
 * steps: bugüne uyan adımlar; sosSkipped: SOS modu nedeniyle atlananlar.
 * onComplete(results): [{ step, status: 'done' | 'skipped' }] ile çağrılır.
 */
export default function RoutineRunnerModal({
  visible,
  group,
  steps,
  sosSkipped,
  onClose,
  onComplete,
}) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [choices, setChoices] = useState({});
  const [finished, setFinished] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setIndex(0);
      setChoices({});
      setFinished(false);
      setSaving(false);
    }
  }, [visible, group?.id]);

  if (!group) return null;
  const activeSteps = (steps || []).filter((s) => !isItemPaused(s));
  const meta = GROUP_META[group.id];
  const step = activeSteps[index];
  const choice = step ? choices[step.key] : null;
  const isLast = index === activeSteps.length - 1;

  const choose = (status) => setChoices((c) => ({ ...c, [step.key]: status }));

  const next = async () => {
    if (!choice || saving) return;
    if (!isLast) {
      setIndex((i) => i + 1);
      return;
    }
    setSaving(true);
    try {
      await onComplete(activeSteps.map((s) => ({ step: s, status: choices[s.key] })));
    } finally {
      setSaving(false);
    }
    setFinished(true);
  };

  const doneCount = Object.values(choices).filter((c) => c === 'done').length;
  const skippedCount = Object.values(choices).filter((c) => c === 'skipped').length;

  const sosNote =
    sosSkipped.length > 0 ? (
      <View style={styles.sosNote}>
        <Text style={styles.sosNoteText}>
          🛟 SOS Bariyer Onarım Modu açık olduğu için şu adımlar atlandı:{' '}
          {sosSkipped.map((s) => s.name).join(', ')}
        </Text>
      </View>
    ) : null;

  let body;
  if (finished) {
    body = (
      <View style={styles.center}>
        <Text style={styles.bigEmoji}>🎉</Text>
        <Text style={styles.doneTitle}>{meta.short} rutini tamamlandı!</Text>
        <Text style={styles.doneDesc}>
          {doneCount} adım yapıldı{skippedCount > 0 ? `, ${skippedCount} adım atlandı` : ''}.
          Sonuçlar geçmişine işlendi.
        </Text>
        <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'stretch' }]} onPress={onClose}>
          <Text style={styles.primaryBtnText}>Kapat</Text>
        </TouchableOpacity>
      </View>
    );
  } else if (activeSteps.length === 0) {
    body = (
      <View style={styles.center}>
        <Text style={styles.bigEmoji}>🌿</Text>
        <Text style={styles.doneTitle}>Bugün için adım yok</Text>
        <Text style={styles.doneDesc}>
          Bu rutinde bugüne uyan aktif bir adım bulunmuyor. Düzenle ekranından adım
          ekleyebilir ya da duraklatılmış adımları açabilirsin.
        </Text>
        {sosNote}
        <TouchableOpacity style={[styles.primaryBtn, { alignSelf: 'stretch' }]} onPress={onClose}>
          <Text style={styles.primaryBtnText}>Kapat</Text>
        </TouchableOpacity>
      </View>
    );
  } else {
    const active = getActiveById(step.activeId);
    body = (
      <>
        <View style={styles.progressTrack}>
          <View
            style={[styles.progressFill, { width: `${((index + 1) / activeSteps.length) * 100}%` }]}
          />
        </View>
        <Text style={styles.stepCounter}>
          Adım {index + 1} / {activeSteps.length}
        </Text>

        <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
          {sosNote}
          <View style={styles.card}>
            <Text style={styles.stepName}>{step.name}</Text>
            {!!active && active.name !== step.name && (
              <Text style={styles.stepActive}>{active.name}</Text>
            )}

            {!!step.note && (
              <View style={styles.noteBox}>
                <Text style={styles.noteLabel}>NOT</Text>
                <Text style={styles.noteText}>{step.note}</Text>
              </View>
            )}

            <View style={styles.choiceRow}>
              <TouchableOpacity
                style={[styles.choiceBtn, choice === 'done' && styles.choiceDoneOn]}
                onPress={() => choose('done')}
              >
                <Text style={[styles.choiceText, choice === 'done' && styles.choiceTextOn]}>
                  ✓ Yaptım
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.choiceBtn, choice === 'skipped' && styles.choiceSkipOn]}
                onPress={() => choose('skipped')}
              >
                <Text style={[styles.choiceText, choice === 'skipped' && styles.choiceTextOn]}>
                  ✗ Atladım
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {index > 0 && (
            <TouchableOpacity style={styles.backBtn} onPress={() => setIndex((i) => i - 1)}>
              <Text style={styles.backBtnText}>‹ Geri</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.primaryBtn, { flex: 1 }, (!choice || saving) && styles.primaryBtnOff]}
            onPress={next}
            disabled={!choice || saving}
          >
            <Text style={styles.primaryBtnText}>
              {saving ? 'Kaydediliyor...' : isLast ? 'Rutini Tamamla' : 'Devam Et'}
            </Text>
          </TouchableOpacity>
        </View>
      </>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.container,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12 },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title}>
            {meta.emoji} {group.name}
          </Text>
          <TouchableOpacity onPress={onClose} hitSlop={10}>
            <Ionicons name="close" size={26} color={COLORS.text} />
          </TouchableOpacity>
        </View>
        {body}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.text },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: COLORS.border, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: COLORS.primary },
  stepCounter: { marginTop: 10, marginBottom: 12, fontSize: 14, fontWeight: '600', color: COLORS.textSecondary },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
  },
  stepName: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  stepActive: { marginTop: 4, fontSize: 14, color: COLORS.primary },
  noteBox: {
    marginTop: 16,
    backgroundColor: COLORS.warningLight,
    borderRadius: 14,
    padding: 14,
  },
  noteLabel: { fontSize: 11, fontWeight: '800', color: COLORS.warning, marginBottom: 4 },
  noteText: { fontSize: 15, color: COLORS.text, lineHeight: 22 },
  choiceRow: { flexDirection: 'row', marginTop: 20 },
  choiceBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  choiceDoneOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  choiceSkipOn: { backgroundColor: COLORS.danger, borderColor: COLORS.danger },
  choiceText: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  choiceTextOn: { color: '#FFFFFF' },
  footer: { flexDirection: 'row', alignItems: 'center', paddingTop: 8 },
  backBtn: { paddingVertical: 14, paddingHorizontal: 16, marginRight: 8 },
  backBtnText: { fontSize: 15, fontWeight: '600', color: COLORS.textSecondary },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
  },
  primaryBtnOff: { backgroundColor: COLORS.border },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  sosNote: {
    backgroundColor: COLORS.dangerLight,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  sosNoteText: { fontSize: 13, color: COLORS.danger, lineHeight: 19 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  bigEmoji: { fontSize: 56 },
  doneTitle: { marginTop: 12, fontSize: 22, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  doneDesc: {
    marginTop: 8,
    marginBottom: 24,
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 21,
  },
});
