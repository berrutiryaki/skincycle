import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';
import { formatPauseLabel } from '../services/storageService';

/**
 * Bağımsız hatırlatıcılar ve tekil rutin adımları için ortak süreli/süresiz duraklatma modalı.
 * onConfirm({ paused: true, pausedUntil: string | null }) çağırır.
 */
export default function PauseModal({ visible, itemName, onClose, onConfirm }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [mode, setMode] = useState('duration'); // 'indefinite' | 'duration'
  const [amount, setAmount] = useState('7');
  const [unit, setUnit] = useState('day'); // 'day' | 'week'
  const [error, setError] = useState('');

  useEffect(() => {
    if (!visible) return;
    setMode('duration');
    setAmount('7');
    setUnit('day');
    setError('');
  }, [visible]);

  const parsedNum = parseInt(amount, 10);
  const validNum = Number.isInteger(parsedNum) && parsedNum >= 1 && parsedNum <= 365;

  const computeUntil = () => {
    if (mode === 'indefinite') return null;
    if (!validNum) return null;
    const days = unit === 'week' ? parsedNum * 7 : parsedNum;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  };

  const previewUntil = mode === 'duration' && validNum ? computeUntil() : null;
  const previewText = previewUntil
    ? formatPauseLabel({ paused: true, pausedUntil: previewUntil })
    : null;

  const handleConfirm = () => {
    if (mode === 'indefinite') {
      onConfirm({ paused: true, pausedUntil: null });
      return;
    }
    if (!validNum) {
      setError('Lütfen 1 ile 365 arasında geçerli bir sayı gir.');
      return;
    }
    setError('');
    onConfirm({ paused: true, pausedUntil: computeUntil() });
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <Text style={styles.title} numberOfLines={2}>
            "{itemName || 'Bu öğe'}" duraklatılsın mı?
          </Text>
          <Text style={styles.subtitle}>
            Duraklatılan öğeler bildirim göndermez ve günlük akışta atlanır.
          </Text>

          {/* Seçenek 1: Süresiz */}
          <TouchableOpacity
            style={[styles.optionCard, mode === 'indefinite' && styles.optionCardOn]}
            activeOpacity={0.75}
            onPress={() => {
              setMode('indefinite');
              setError('');
            }}
          >
            <View style={[styles.radio, mode === 'indefinite' && styles.radioOn]}>
              {mode === 'indefinite' && <View style={styles.radioDot} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionTitle}>Süresiz</Text>
              <Text style={styles.optionDesc}>Ben tekrar açana kadar duraklatılır.</Text>
            </View>
          </TouchableOpacity>

          {/* Seçenek 2: Belirli bir süre */}
          <TouchableOpacity
            style={[styles.optionCard, mode === 'duration' && styles.optionCardOn]}
            activeOpacity={0.75}
            onPress={() => {
              setMode('duration');
              setError('');
            }}
          >
            <View style={[styles.radio, mode === 'duration' && styles.radioOn]}>
              {mode === 'duration' && <View style={styles.radioDot} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionTitle}>Belirli bir süre</Text>
              <Text style={styles.optionDesc}>Süre dolunca otomatik olarak yeniden açılır.</Text>
            </View>
          </TouchableOpacity>

          {mode === 'duration' && (
            <View style={styles.durationBox}>
              <View style={styles.durationRow}>
                <TextInput
                  style={styles.numInput}
                  keyboardType="number-pad"
                  maxLength={3}
                  value={amount}
                  onChangeText={(t) => {
                    setAmount(t.replace(/[^0-9]/g, ''));
                    setError('');
                  }}
                />
                <View style={styles.unitRow}>
                  {[
                    { id: 'day', label: 'Gün' },
                    { id: 'week', label: 'Hafta' },
                  ].map((u) => {
                    const on = unit === u.id;
                    return (
                      <TouchableOpacity
                        key={u.id}
                        style={[styles.unitChip, on && styles.unitChipOn]}
                        onPress={() => setUnit(u.id)}
                      >
                        <Text style={[styles.unitText, on && styles.unitTextOn]}>{u.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              {!!previewText && <Text style={styles.previewText}>📅 {previewText}</Text>}
            </View>
          )}

          {!!error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.actions}>
            <TouchableOpacity style={[styles.btn, styles.btnGhost]} onPress={onClose}>
              <Text style={styles.btnGhostText}>Vazgeç</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.btn, styles.btnPrimary]} onPress={handleConfirm}>
              <Text style={styles.btnPrimaryText}>Duraklat</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  card: { borderColor: COLORS.border, borderWidth: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 20,
  },
  title: { fontSize: 18, fontFamily: FONT.bold, color: COLORS.text },
  subtitle: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.textSecondary, marginTop: 4, marginBottom: 14, lineHeight: 19 },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    marginBottom: 10,
  },
  optionCardOn: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primaryLight,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLORS.border,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  radioOn: { borderColor: COLORS.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.primary },
  optionTitle: { fontSize: 14, fontFamily: FONT.bold, color: COLORS.text },
  optionDesc: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  durationBox: {
    backgroundColor: COLORS.background,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    marginBottom: 8,
  },
  durationRow: { flexDirection: 'row', alignItems: 'center' },
  numInput: {
    width: 68,
    paddingVertical: 8,
    paddingHorizontal: 10,
    textAlign: 'center',
    fontSize: 18,
    fontFamily: FONT.bold,
    color: COLORS.text,
    backgroundColor: COLORS.surfaceSoft,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginRight: 10,
  },
  unitRow: { flex: 1, flexDirection: 'row' },
  unitChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  unitChipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  unitText: { fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text },
  unitTextOn: { color: COLORS.primaryText, fontFamily: FONT.bold },
  previewText: { marginTop: 8, fontSize: 12, fontFamily: FONT.semibold, color: COLORS.primary },
  error: { fontFamily: FONT.regular, marginTop: 6, fontSize: 12, color: COLORS.danger },
  actions: { flexDirection: 'row', marginTop: 14 },
  btn: { flex: 1, paddingVertical: 13, borderRadius: 999, alignItems: 'center' },
  btnGhost: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  btnGhostText: { color: COLORS.textSecondary, fontFamily: FONT.semibold },
  btnPrimary: { backgroundColor: COLORS.warning, marginLeft: 8 },
  btnPrimaryText: { color: COLORS.primaryText, fontFamily: FONT.bold },
});
