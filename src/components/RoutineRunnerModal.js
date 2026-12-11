import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import { GROUP_META, getActiveById } from '../utils/routineUtils';
import { isItemPaused } from '../services/storageService';

const AUTO_ADVANCE_MS = 240;

/**
 * Sabah / Akşam rutini için tek adımlı, adım adım ilerleyen (step-by-step) uygulama ekranı.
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
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [choices, setChoices] = useState({});
  const [finished, setFinished] = useState(false);
  const [saving, setSaving] = useState(false);
  const advanceTimerRef = useRef(null);

  const clearAdvanceTimer = () => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (visible) {
      clearAdvanceTimer();
      setIndex(0);
      setChoices({});
      setFinished(false);
      setSaving(false);
    }
  }, [visible, group?.id]);

  useEffect(() => clearAdvanceTimer, []);

  if (!group) return null;
  const activeSteps = (steps || []).filter((s) => !isItemPaused(s));
  const meta = GROUP_META[group.id];
  const safeIndex = Math.min(index, Math.max(0, activeSteps.length - 1));
  const step = activeSteps[safeIndex];
  const choice = step ? choices[step.key] : null;
  const isFirst = safeIndex === 0;
  const isLast = safeIndex === activeSteps.length - 1;

  const doneCount = activeSteps.filter((s) => choices[s.key] === 'done').length;
  const skippedCount = activeSteps.filter((s) => choices[s.key] === 'skipped').length;
  const allMarked = activeSteps.length > 0 && doneCount + skippedCount === activeSteps.length;

  const handleClose = () => {
    clearAdvanceTimer();
    onClose();
  };

  const choose = (status) => {
    if (!step || saving) return;
    clearAdvanceTimer();
    setChoices((prev) => ({ ...prev, [step.key]: status }));
    if (!isLast) {
      advanceTimerRef.current = setTimeout(() => {
        advanceTimerRef.current = null;
        setIndex((i) => Math.min(activeSteps.length - 1, i + 1));
      }, AUTO_ADVANCE_MS);
    }
  };

  const goPrev = () => {
    if (isFirst || saving) return;
    clearAdvanceTimer();
    setIndex((i) => Math.max(0, i - 1));
  };

  const goNextOrComplete = async () => {
    if (saving) return;
    clearAdvanceTimer();
    if (!isLast) {
      if (!choice) return;
      setIndex((i) => Math.min(activeSteps.length - 1, i + 1));
      return;
    }
    if (!allMarked) return;
    setSaving(true);
    try {
      await onComplete(activeSteps.map((s) => ({ step: s, status: choices[s.key] })));
    } finally {
      setSaving(false);
    }
    setFinished(true);
  };

  const sosNote =
    sosSkipped.length > 0 ? (
      <View style={styles.sosNote}>
        <Text style={styles.sosNoteText}>
          🛟 SOS Bariyer Onarım Modu açık olduğu için şu adımlar atlandı:{' '}
          {sosSkipped.map((s) => s.name).join(', ')}
        </Text>
      </View>
    ) : null;

  const showStepIndicator = !finished && activeSteps.length > 0;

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
        <TouchableOpacity
          style={[styles.primaryBtn, { alignSelf: 'stretch' }]}
          onPress={handleClose}
          activeOpacity={0.85}
        >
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
        <TouchableOpacity
          style={[styles.primaryBtn, { alignSelf: 'stretch' }]}
          onPress={handleClose}
          activeOpacity={0.85}
        >
          <Text style={styles.primaryBtnText}>Kapat</Text>
        </TouchableOpacity>
      </View>
    );
  } else {
    const active = getActiveById(step.activeId);
    const progressPct = ((safeIndex + 1) / activeSteps.length) * 100;
    const isDone = choice === 'done';
    const isSkipped = choice === 'skipped';
    const canProceed = isLast ? allMarked && !saving : !!choice && !saving;

    body = (
      <>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.stepContent}
          showsVerticalScrollIndicator={false}
        >
          {safeIndex === 0 && sosNote}

          <View style={styles.stage}>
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
                activeOpacity={0.8}
                style={[styles.choiceBtn, isDone && styles.choiceDoneOn]}
                onPress={() => choose('done')}
                accessibilityRole="button"
                accessibilityState={{ selected: isDone }}
              >
                <Ionicons
                  name="checkmark"
                  size={20}
                  color={isDone ? COLORS.success : COLORS.text}
                />
                <Text style={[styles.choiceText, isDone && styles.choiceDoneText]}>Yaptım</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.8}
                style={[styles.choiceBtn, isSkipped && styles.choiceSkipOn]}
                onPress={() => choose('skipped')}
                accessibilityRole="button"
                accessibilityState={{ selected: isSkipped }}
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={isSkipped ? COLORS.danger : COLORS.textSecondary}
                />
                <Text
                  style={[
                    styles.choiceText,
                    styles.choiceSkipIdleText,
                    isSkipped && styles.choiceSkipText,
                  ]}
                >
                  Atladım
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.prevBtn, isFirst && styles.prevBtnDisabled]}
            onPress={goPrev}
            disabled={isFirst || saving}
            activeOpacity={0.75}
          >
            <Text style={styles.prevBtnText}>← Önceki</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.nextBtn, !canProceed && styles.nextBtnOff]}
            onPress={goNextOrComplete}
            disabled={!canProceed}
            activeOpacity={0.85}
          >
            <Text style={[styles.nextBtnText, !canProceed && styles.nextBtnOffText]}>
              {saving ? 'Kaydediliyor...' : isLast ? '✓ Rutini Tamamla' : 'Sonraki →'}
            </Text>
          </TouchableOpacity>
        </View>
      </>
    );
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <LinearGradient
        colors={COLORS.screenGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1 }}
      >
        <View
          style={[
            styles.container,
            { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 14 },
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>
              {meta.emoji} {group.name}
            </Text>
            <View style={styles.headerRight}>
              {showStepIndicator && (
                <Text style={styles.stepBadge}>
                  {safeIndex + 1} / {activeSteps.length}
                </Text>
              )}
              <TouchableOpacity
                onPress={handleClose}
                hitSlop={10}
                accessibilityLabel="Kapat"
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
          </View>
          {body}
        </View>
      </LinearGradient>
    </Modal>
  );
}

const createStyles = (COLORS) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent', paddingHorizontal: 22 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 14,
    },
    title: { flex: 1, fontSize: 18, fontFamily: FONT.bold, color: COLORS.text, paddingRight: 10 },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    stepBadge: {
      fontSize: 13,
      fontFamily: FONT.semibold,
      color: COLORS.textSecondary,
    },
    closeBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    progressTrack: {
      height: 4,
      borderRadius: 999,
      backgroundColor: COLORS.border,
      overflow: 'hidden',
      marginBottom: 8,
    },
    progressFill: {
      height: 4,
      borderRadius: 999,
      backgroundColor: COLORS.primary,
    },
    scroll: { flex: 1, backgroundColor: 'transparent' },
    stepContent: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingVertical: 20,
    },
    stage: {
      width: '100%',
      alignItems: 'center',
    },
    stepName: {
      fontSize: 28,
      fontFamily: FONT.bold,
      color: COLORS.text,
      textAlign: 'center',
      lineHeight: 36,
    },
    stepActive: {
      fontFamily: FONT.medium,
      marginTop: 6,
      fontSize: 13.5,
      color: COLORS.accent,
      textAlign: 'center',
    },
    noteBox: {
      alignSelf: 'stretch',
      marginTop: 22,
      backgroundColor: COLORS.surface,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: COLORS.border,
      paddingVertical: 15,
      paddingHorizontal: 18,
      alignItems: 'center',
    },
    noteLabel: {
      fontSize: 10.5,
      fontFamily: FONT.bold,
      letterSpacing: 1,
      color: COLORS.accent,
      marginBottom: 5,
    },
    noteText: {
      fontFamily: FONT.regular,
      fontSize: 14.5,
      color: COLORS.text,
      textAlign: 'center',
      lineHeight: 21,
    },
    choiceRow: {
      flexDirection: 'row',
      alignSelf: 'stretch',
      gap: 12,
      marginTop: 30,
    },
    choiceBtn: {
      flex: 1,
      minHeight: 58,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 14,
      paddingHorizontal: 14,
      borderRadius: 20,
      borderWidth: 1.5,
      borderColor: COLORS.border,
      backgroundColor: COLORS.surface,
    },
    choiceDoneOn: {
      backgroundColor: COLORS.successSoft,
      borderColor: COLORS.success,
    },
    choiceSkipOn: {
      backgroundColor: COLORS.dangerSoft,
      borderColor: COLORS.danger,
    },
    choiceText: { fontSize: 16, fontFamily: FONT.semibold, color: COLORS.text },
    choiceDoneText: { color: COLORS.success },
    choiceSkipIdleText: { color: COLORS.textSecondary },
    choiceSkipText: { color: COLORS.danger },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingTop: 10,
    },
    prevBtn: {
      paddingVertical: 13,
      paddingHorizontal: 16,
      borderRadius: 999,
      backgroundColor: COLORS.surface,
      borderWidth: 1,
      borderColor: COLORS.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    prevBtnDisabled: { opacity: 0.35 },
    prevBtnText: { fontSize: 14, fontFamily: FONT.semibold, color: COLORS.textSecondary },
    nextBtn: {
      flex: 1,
      backgroundColor: COLORS.primary,
      paddingVertical: 14,
      paddingHorizontal: 18,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    nextBtnOff: {
      backgroundColor: COLORS.surfaceSoft,
      borderWidth: 1,
      borderColor: COLORS.border,
    },
    nextBtnText: { color: COLORS.primaryText, fontSize: 14.5, fontFamily: FONT.semibold },
    nextBtnOffText: { color: COLORS.textSecondary },
    primaryBtn: {
      backgroundColor: COLORS.primary,
      paddingVertical: 14,
      borderRadius: 999,
      alignItems: 'center',
    },
    primaryBtnText: { color: COLORS.primaryText, fontSize: 15, fontFamily: FONT.semibold },
    sosNote: {
      alignSelf: 'stretch',
      backgroundColor: COLORS.dangerSoft,
      borderRadius: 14,
      padding: 12,
      marginBottom: 18,
    },
    sosNoteText: {
      fontFamily: FONT.regular,
      fontSize: 13,
      color: COLORS.danger,
      lineHeight: 19,
      textAlign: 'center',
    },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
    bigEmoji: { fontFamily: FONT.regular, fontSize: 56 },
    doneTitle: {
      marginTop: 12,
      fontSize: 22,
      fontFamily: FONT.bold,
      color: COLORS.text,
      textAlign: 'center',
    },
    doneDesc: {
      fontFamily: FONT.regular,
      marginTop: 8,
      marginBottom: 24,
      fontSize: 14,
      color: COLORS.textSecondary,
      textAlign: 'center',
      lineHeight: 21,
    },
  });
