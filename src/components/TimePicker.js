import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { FONT } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';

const ITEM_H = 40;
const VISIBLE = 3; // Üstte 1, ortada seçili 1, altta 1
const PAD = ITEM_H * ((VISIBLE - 1) / 2);
const LOOPS = 5;
const MID = Math.floor(LOOPS / 2);

const pad2 = (n) => String(n).padStart(2, '0');

/** 3 satırlı, döngüsel (sonsuz) kaydırmalı çark. */
function Wheel({ count, value, onChange }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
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

  // Dışarıdan (klavye girişi veya ilk açılış) değer değişince orta bloğa hizala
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

    // Orta bloğun dışındaysak veya tam hizada değilsek sessizce ortaya zıplat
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
    // Momentum başlamazsa (yavaş bırakma) kısa süre sonra konumlandır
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
    <View style={styles.wheel}>
      <View pointerEvents="none" style={styles.highlight} />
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
            style={styles.item}
            onPress={() => handlePressItem(val)}
          >
            <Text style={[styles.itemText, val === value && styles.itemTextOn]}>{pad2(val)}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

/** Klavyeyle doğrudan sayı girişi. */
function NumberInput({ value, max, onChange }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const [text, setText] = useState(pad2(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(pad2(value));
  }, [value, focused]);

  const handle = (t) => {
    const digits = t.replace(/[^0-9]/g, '').slice(0, 2);
    setText(digits);
    if (digits !== '') {
      const n = parseInt(digits, 10);
      if (n <= max) onChange(n);
    }
  };

  const commit = () => {
    setFocused(false);
    const n = parseInt(text, 10);
    if (Number.isNaN(n)) return setText(pad2(value));
    const clamped = Math.min(n, max);
    onChange(clamped);
    setText(pad2(clamped));
  };

  return (
    <TextInput
      style={styles.input}
      value={text}
      keyboardType="number-pad"
      maxLength={2}
      selectTextOnFocus
      onFocus={() => setFocused(true)}
      onChangeText={handle}
      onBlur={commit}
      onEndEditing={commit}
    />
  );
}

/** Harici kütüphanesiz saat/dakika seçici: kaydır veya klavyeyle yaz. */
export default function TimePicker({ hour, minute, onChange }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  return (
    <View style={styles.root}>
      <View style={styles.row}>
        <NumberInput value={hour} max={23} onChange={(h) => onChange({ hour: h, minute })} />
        <Text style={styles.colon}>:</Text>
        <NumberInput value={minute} max={59} onChange={(m) => onChange({ hour, minute: m })} />
      </View>
      <View style={[styles.row, { marginTop: 8 }]}>
        <Wheel count={24} value={hour} onChange={(h) => onChange({ hour: h, minute })} />
        <Text style={styles.colon}>:</Text>
        <Wheel count={60} value={minute} onChange={(m) => onChange({ hour, minute: m })} />
      </View>
      <Text style={styles.hint}>Kaydırarak seç ya da üstteki kutulara saati yaz.</Text>
    </View>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  root: { paddingTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  colon: { fontSize: 28, fontFamily: FONT.bold, color: COLORS.text, marginHorizontal: 10 },
  input: {
    width: 80,
    paddingVertical: 8,
    textAlign: 'center',
    fontSize: 30,
    fontFamily: FONT.bold,
    color: COLORS.text,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.surfaceSoft,
  },
  wheel: {
    width: 80,
    height: ITEM_H * VISIBLE,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
  },
  highlight: {
    position: 'absolute',
    top: PAD,
    left: 0,
    right: 0,
    height: ITEM_H,
    backgroundColor: COLORS.primaryLight,
  },
  item: { height: ITEM_H, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontFamily: FONT.regular, fontSize: 20, color: COLORS.textSecondary },
  itemTextOn: { fontSize: 24, fontFamily: FONT.bold, color: COLORS.text },
  hint: { fontFamily: FONT.regular, textAlign: 'center', fontSize: 12, color: COLORS.textSecondary, marginTop: 8 },
});
