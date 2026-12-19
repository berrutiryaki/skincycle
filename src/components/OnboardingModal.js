import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { FONT, softCardShadow } from '../theme';
import { useThemedStyles } from '../context/ThemeContext';

const SLIDES = [
  {
    key: 'profile',
    icon: 'sparkles-outline',
    badgeIcon: 'person-outline',
    tag: 'Kişiselleştirme',
    title: 'Cilt Profilini Tanımla',
    description:
      'Cilt tipini ve hassasiyetlerini Profil ekranından girerek analiz ve önerileri sana özel hale getir.',
  },
  {
    key: 'routine',
    icon: 'calendar-outline',
    badgeIcon: 'sunny-outline',
    tag: 'Akıllı Planlama',
    title: 'Rutinini Özgürce Kur',
    description:
      'İster Sabah/Akşam adımlarını planla ister bağımsız aktif hatırlatıcı ekle; çakışma uyarısı ve SOS Bariyer Modu cildini korur.',
  },
  {
    key: 'scanner',
    icon: 'scan-outline',
    badgeIcon: 'flask-outline',
    tag: 'İçerik Analizi',
    title: 'İçerikleri Tara ve Kaydet',
    description:
      'Ürün arkasını çek veya yapıştır; formülasyon mantığını inceleyip tek tıkla Ürünlerim listene ekle.',
  },
  {
    key: 'assistant',
    icon: 'chatbubbles-outline',
    badgeIcon: 'sparkles',
    tag: 'Yapay Zekâ Rehberi',
    title: 'Cilt Asistanına Danış',
    description:
      'Rutinin veya ürün uyumları hakkında aklına takılanları yalnızca cilt bakımına odaklı yapay zekâ asistanına sor.',
  },
];

export default function OnboardingModal({ visible, onDone }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scrollRef = useRef(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (visible) {
      setPage(0);
      requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ x: 0, animated: false });
      });
    }
  }, [visible]);

  const isLast = page === SLIDES.length - 1;

  const goToPage = (nextPage) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, nextPage));
    setPage(clamped);
    scrollRef.current?.scrollTo({ x: clamped * width, animated: true });
  };

  const handlePrimaryPress = () => {
    if (isLast) {
      onDone?.();
      return;
    }
    goToPage(page + 1);
  };

  const handleMomentumEnd = (e) => {
    const offsetX = e.nativeEvent.contentOffset.x;
    if (width > 0) {
      const idx = Math.round(offsetX / width);
      setPage(Math.max(0, Math.min(SLIDES.length - 1, idx)));
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onDone}
    >
      <LinearGradient
        colors={COLORS.screenGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ flex: 1 }}
      >
        <View
          style={[
            styles.root,
            {
              paddingTop: Math.max(16, insets.top + 10),
              paddingBottom: Math.max(24, insets.bottom + 16),
            },
          ]}
        >
          {/* Üst satır: marka + Atla butonu */}
          <View style={styles.topRow}>
            <Text style={styles.brandText}>SkinCycle</Text>
            <TouchableOpacity
              onPress={onDone}
              hitSlop={10}
              activeOpacity={0.75}
              style={styles.skipBtn}
            >
              <Text style={styles.skipText}>Atla</Text>
            </TouchableOpacity>
          </View>

          {/* Yatay kaydırılabilir 4 kart */}
          <View style={styles.pagerWrap}>
            <ScrollView
              ref={scrollRef}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={handleMomentumEnd}
              scrollEventThrottle={16}
            >
              {SLIDES.map((slide, idx) => (
                <View key={slide.key} style={[styles.slidePage, { width }]}>
                  <View style={styles.card}>
                    <View style={styles.iconRing}>
                      <Ionicons name={slide.icon} size={38} color={COLORS.primary} />
                      <View style={styles.accentBadge}>
                        <Ionicons name={slide.badgeIcon} size={14} color={COLORS.primaryText} />
                      </View>
                    </View>

                    <View style={styles.tagPill}>
                      <Text style={styles.tagText}>
                        {idx + 1} / {SLIDES.length} • {slide.tag}
                      </Text>
                    </View>

                    <Text style={styles.title}>{slide.title}</Text>
                    <Text style={styles.desc}>{slide.description}</Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>

          {/* Alt kısım: noktalar + İleri / Başla */}
          <View style={styles.footer}>
            <View style={styles.dotsRow}>
              {SLIDES.map((s, idx) => {
                const active = idx === page;
                return (
                  <TouchableOpacity
                    key={s.key}
                    hitSlop={8}
                    onPress={() => goToPage(idx)}
                    style={[styles.dot, active && styles.dotActive]}
                    accessibilityLabel={`Sayfa ${idx + 1}`}
                  />
                );
              })}
            </View>

            <TouchableOpacity
              style={styles.primaryBtn}
              activeOpacity={0.85}
              onPress={handlePrimaryPress}
            >
              <Text style={styles.primaryBtnText}>{isLast ? 'Başla' : 'İleri'}</Text>
              <Ionicons
                name={isLast ? 'checkmark' : 'arrow-forward'}
                size={18}
                color={COLORS.primaryText}
              />
            </TouchableOpacity>
          </View>
        </View>
      </LinearGradient>
    </Modal>
  );
}

const createStyles = (COLORS) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: 'transparent',
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 22,
      marginBottom: 8,
    },
    brandText: {
      fontSize: 16,
      fontFamily: FONT.bold,
      color: COLORS.primary,
      letterSpacing: -0.2,
    },
    skipBtn: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      borderRadius: 999,
      backgroundColor: COLORS.surface,
      ...softCardShadow(COLORS),
    },
    skipText: {
      fontSize: 13,
      fontFamily: FONT.semibold,
      color: COLORS.textSecondary,
    },
    pagerWrap: {
      flex: 1,
      justifyContent: 'center',
    },
    slidePage: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: 24,
    },
    card: {
      backgroundColor: COLORS.surface,
      borderRadius: 24,
      paddingHorizontal: 26,
      paddingVertical: 36,
      alignItems: 'center',
      ...softCardShadow(COLORS),
    },
    iconRing: {
      width: 88,
      height: 88,
      borderRadius: 44,
      backgroundColor: COLORS.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 22,
      position: 'relative',
    },
    accentBadge: {
      position: 'absolute',
      right: -2,
      bottom: 2,
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: COLORS.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: COLORS.surface,
    },
    tagPill: {
      backgroundColor: COLORS.surfaceSoft,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 999,
      marginBottom: 14,
    },
    tagText: {
      fontSize: 11.5,
      fontFamily: FONT.semibold,
      color: COLORS.accent,
    },
    title: {
      fontSize: 22,
      fontFamily: FONT.bold,
      color: COLORS.text,
      textAlign: 'center',
      letterSpacing: -0.3,
      marginBottom: 12,
    },
    desc: {
      fontSize: 14.5,
      fontFamily: FONT.regular,
      color: COLORS.textSecondary,
      textAlign: 'center',
      lineHeight: 22,
    },
    footer: {
      paddingHorizontal: 24,
      paddingTop: 12,
    },
    dotsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      marginBottom: 22,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: COLORS.border,
    },
    dotActive: {
      width: 24,
      backgroundColor: COLORS.accent,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: COLORS.primary,
      paddingVertical: 15,
      borderRadius: 999,
    },
    primaryBtnText: {
      fontSize: 15.5,
      fontFamily: FONT.bold,
      color: COLORS.primaryText,
    },
  });
