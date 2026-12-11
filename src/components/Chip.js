import React from 'react';
import { Text, TouchableOpacity, StyleSheet } from 'react-native';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';

export default function Chip({ label, on, onPress, style, disabled }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      style={[styles.chip, on && styles.chipOn, style]}
    >
      <Text style={[styles.text, on && styles.textOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 8,
    marginBottom: 8,
    alignItems: 'center',
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  text: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.text },
  textOn: { color: COLORS.primaryText, fontFamily: FONT.semibold },
});
