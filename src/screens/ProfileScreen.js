import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Switch,
  Modal,
  Image,
  Alert,
  ActivityIndicator,
  BackHandler,
  Linking,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { FONT, softCardShadow } from '../theme';
import { useThemedStyles, useTheme } from '../context/ThemeContext';
import OnboardingModal from '../components/OnboardingModal';
import { analyzeIngredients } from '../services/ingredientAnalyzerService';
import { syncAllNotifications } from '../services/notificationService';
import {
  createDefaultUserAccount,
  getUserAccount,
  saveUserAccount,
  createDefaultSkinProfile,
  getSkinProfile,
  saveSkinProfile,
  getUserProducts,
  saveUserProducts,
  saveRoutines,
  saveGroups,
  getNotificationsEnabled,
  setNotificationsEnabled,
  clearAllUserData,
} from '../services/storageService';

const SKIN_TYPES = ['Yağlı', 'Kuru', 'Karma', 'Normal'];

const CONCERNS = [
  'Akneye meyilli',
  'Mantar aknesi hassasiyeti',
  'Hassas bariyer',
  'Parfüm/Alkol istemiyorum',
  'Leke odaklı',
];

const CATEGORIES = [
  { id: 'Temizleyici', icon: 'water-outline' },
  { id: 'Tonik', icon: 'flask-outline' },
  { id: 'Serum', icon: 'sparkles-outline' },
  { id: 'Nemlendirici', icon: 'heart-outline' },
  { id: 'Güneş Kremi', icon: 'sunny-outline' },
  { id: 'Aktif / Asit', icon: 'flame-outline' },
  { id: 'Diğer', icon: 'cube-outline' },
];

const FILTER_CATEGORIES = ['Tümü', ...CATEGORIES.map((c) => c.id)];

const SECTION_TITLES = {
  account: 'Hesabım',
  skin: 'Cilt Tipim',
  products: 'Ürünlerim',
  settings: 'Ayarlar',
};

const categoryIcon = (category) =>
  CATEGORIES.find((c) => c.id === category)?.icon || 'cube-outline';

const getInitials = (name) => {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toLocaleUpperCase('tr-TR');
};

const parseManualIngredients = (raw) =>
  String(raw ?? '')
    .replace(/^\s*(ingredients|içindekiler|içerik)\s*:/i, '')
    .split(/[,;\n]+/)
    .map((s) => s.replace(/\.$/, '').trim())
    .filter(Boolean);

const emptyProductForm = {
  name: '',
  category: 'Serum',
  status: 'active',
  note: '',
  imageUri: null,
};

export default function ProfileScreen({ navigation }) {
  const { styles, colors: COLORS } = useThemedStyles(createStyles);
  const { isDark, setThemeMode } = useTheme();
  const [activeSection, setActiveSection] = useState(null); // null | 'account' | 'skin' | 'products' | 'settings'

  // Hesap bilgileri
  const [account, setAccount] = useState(createDefaultUserAccount());
  const [accountForm, setAccountForm] = useState(createDefaultUserAccount());
  const [accountSavedTag, setAccountSavedTag] = useState(false);

  // Cilt profili
  const [profile, setProfile] = useState(createDefaultSkinProfile());
  const [savedTag, setSavedTag] = useState(false);

  // Ürünlerim & Ayarlar
  const [products, setProducts] = useState([]);
  const [tab, setTab] = useState('active'); // 'active' | 'passive'
  const [selectedCategory, setSelectedCategory] = useState('Tümü');
  const [notifEnabled, setNotifEnabled] = useState(true);
  const [notifGranted, setNotifGranted] = useState(null);

  // Ürün ekleme / düzenleme modalı
  const [modalVisible, setModalVisible] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [form, setForm] = useState(emptyProductForm);
  const [formError, setFormError] = useState('');

  // Kayıtlı içerik özeti modalı
  const [detailProduct, setDetailProduct] = useState(null);

  // Sonradan içerik ekleme / güncelleme modalı
  const [ingModalProduct, setIngModalProduct] = useState(null);
  const [ingText, setIngText] = useState('');
  const [ingLoading, setIngLoading] = useState(false);
  const [ingError, setIngError] = useState('');
  const [onboardingVisible, setOnboardingVisible] = useState(false);

  const savedTimerRef = useRef(null);
  const accountSavedTimerRef = useRef(null);
  const noteDebounceRef = useRef(null);

  const flashSaved = () => {
    setSavedTag(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedTag(false), 1600);
  };

  const flashAccountSaved = () => {
    setAccountSavedTag(true);
    if (accountSavedTimerRef.current) clearTimeout(accountSavedTimerRef.current);
    accountSavedTimerRef.current = setTimeout(() => setAccountSavedTag(false), 1800);
  };

  const loadAll = useCallback(async () => {
    const [acc, p, prods, enabled] = await Promise.all([
      getUserAccount(),
      getSkinProfile(),
      getUserProducts(),
      getNotificationsEnabled(),
    ]);
    setAccount(acc);
    setAccountForm(acc);
    setProfile(p);
    setProducts(prods);
    setNotifEnabled(enabled);
    try {
      const perm = await Notifications.getPermissionsAsync();
      setNotifGranted(!!perm.granted);
    } catch {
      setNotifGranted(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const unsubscribe = navigation?.addListener('focus', loadAll);
    const unsubTab = navigation?.addListener('tabPress', () => {
      if (navigation.isFocused()) {
        setActiveSection(null);
      }
    });
    return () => {
      unsubscribe?.();
      unsubTab?.();
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (accountSavedTimerRef.current) clearTimeout(accountSavedTimerRef.current);
      if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
    };
  }, [navigation, loadAll]);

  const openAddProduct = useCallback(() => {
    setEditingProduct(null);
    setForm({ ...emptyProductForm, status: tab });
    setFormError('');
    setModalVisible(true);
  }, [tab]);

  // React Navigation üst başlığını alt ekrana göre dinamik güncelle (tek üst çubuk)
  useLayoutEffect(() => {
    if (activeSection === null) {
      navigation?.setOptions({
        headerTitle: 'Profil',
        headerLeft: undefined,
        headerRight: undefined,
      });
      return;
    }

    navigation?.setOptions({
      headerTitle: SECTION_TITLES[activeSection],
      headerLeft: () => (
        <TouchableOpacity
          style={styles.headerBackBtn}
          onPress={() => setActiveSection(null)}
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={22} color={COLORS.primary} />
          <Text style={styles.headerBackText}>Geri</Text>
        </TouchableOpacity>
      ),
      headerRight:
        activeSection === 'products'
          ? () => (
              <TouchableOpacity
                style={styles.headerAddBtn}
                onPress={openAddProduct}
                hitSlop={8}
              >
                <Ionicons name="add" size={16} color={COLORS.primaryText} />
                <Text style={styles.addBtnText}>Ekle</Text>
              </TouchableOpacity>
            )
          : undefined,
    });
  }, [navigation, activeSection, openAddProduct, styles, COLORS]);

  // Android geri tuşu alt ekrandayken ana Profil menüsüne dönsün
  useEffect(() => {
    if (!activeSection) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (modalVisible || detailProduct || ingModalProduct) return false;
      setActiveSection(null);
      return true;
    });
    return () => sub.remove();
  }, [activeSection, modalVisible, detailProduct, ingModalProduct]);

  /* ---------------------------- Hesabım ---------------------------- */

  const openAccountSection = () => {
    setAccountForm(account);
    setAccountSavedTag(false);
    setActiveSection('account');
  };

  const handleSaveAccount = async () => {
    const saved = await saveUserAccount(accountForm);
    setAccount(saved);
    setAccountForm(saved);
    flashAccountSaved();
  };

  /* -------------------------- Cilt Tipim -------------------------- */

  const persistProfile = async (next) => {
    setProfile(next);
    await saveSkinProfile(next);
    flashSaved();
  };

  const selectSkinType = (type) => {
    const nextType = profile.skinType === type ? null : type;
    persistProfile({ ...profile, skinType: nextType });
  };

  const toggleConcern = (concern) => {
    const exists = profile.concerns.includes(concern);
    const concerns = exists
      ? profile.concerns.filter((c) => c !== concern)
      : [...profile.concerns, concern];
    persistProfile({ ...profile, concerns });
  };

  const handleNotesChange = (text) => {
    const next = { ...profile, notes: text };
    setProfile(next);
    if (noteDebounceRef.current) clearTimeout(noteDebounceRef.current);
    noteDebounceRef.current = setTimeout(async () => {
      await saveSkinProfile(next);
      flashSaved();
    }, 500);
  };

  const handleNotesBlur = async () => {
    if (noteDebounceRef.current) {
      clearTimeout(noteDebounceRef.current);
      noteDebounceRef.current = null;
    }
    await saveSkinProfile(profile);
    flashSaved();
  };

  /* --------------------------- Ürünlerim --------------------------- */

  const openEditProduct = (product) => {
    setEditingProduct(product);
    setForm({
      name: product.name,
      category: product.category || 'Diğer',
      status: product.status || 'active',
      note: product.note || '',
      imageUri: product.imageUri || null,
    });
    setFormError('');
    setModalVisible(true);
  };

  const closeProductModal = () => {
    setModalVisible(false);
    setEditingProduct(null);
    setFormError('');
  };

  const pickProductPhoto = async (source) => {
    try {
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('İzin Gerekli', 'Kamerayı kullanabilmek için izin vermelisin.');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: false,
          quality: 0.5,
        });
        if (!res.canceled && res.assets?.[0]?.uri) {
          setForm((f) => ({ ...f, imageUri: res.assets[0].uri }));
        }
      } else {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: false,
          quality: 0.5,
        });
        if (!res.canceled && res.assets?.[0]?.uri) {
          setForm((f) => ({ ...f, imageUri: res.assets[0].uri }));
        }
      }
    } catch {
      Alert.alert('Hata', 'Fotoğraf seçilemedi.');
    }
  };

  const submitProduct = async () => {
    const cleanName = form.name.trim();
    if (!cleanName) {
      setFormError('Lütfen ürün adını gir.');
      return;
    }
    setFormError('');

    let nextList;
    if (editingProduct) {
      nextList = products.map((p) =>
        p.id === editingProduct.id
          ? {
              ...p,
              name: cleanName,
              category: form.category,
              status: form.status,
              note: form.note.trim(),
              imageUri: form.imageUri,
            }
          : p
      );
    } else {
      const created = {
        id: `prod_${Date.now()}`,
        name: cleanName,
        category: form.category,
        status: form.status,
        note: form.note.trim(),
        imageUri: form.imageUri,
        createdAt: Date.now(),
        scanSummary: null,
        ingredients: [],
      };
      nextList = [created, ...products];
    }

    const saved = await saveUserProducts(nextList);
    setProducts(saved);
    setTab(form.status);
    closeProductModal();
  };

  const toggleProductStatus = async (product) => {
    const nextStatus = product.status === 'active' ? 'passive' : 'active';
    const nextList = products.map((p) =>
      p.id === product.id ? { ...p, status: nextStatus } : p
    );
    const saved = await saveUserProducts(nextList);
    setProducts(saved);
  };

  const confirmDeleteProduct = (product) => {
    Alert.alert('Ürünü Sil', `"${product.name}" listeden silinsin mi?`, [
      { text: 'İptal', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          const saved = await saveUserProducts(products.filter((p) => p.id !== product.id));
          setProducts(saved);
        },
      },
    ]);
  };

  /* -------------------- Ürüne Sonradan İçerik Ekleme -------------------- */

  const openIngredientModal = (product) => {
    setDetailProduct(null);
    setIngModalProduct(product);
    setIngText((product.ingredients || []).join(', '));
    setIngError('');
    setIngLoading(false);
  };

  const closeIngredientModal = () => {
    if (ingLoading) return;
    setIngModalProduct(null);
    setIngText('');
    setIngError('');
  };

  const saveProductIngredients = async (productId, ingredients, scanSummary) => {
    const nextList = products.map((p) =>
      p.id === productId
        ? {
            ...p,
            ingredients,
            scanSummary,
          }
        : p
    );
    const saved = await saveUserProducts(nextList);
    setProducts(saved);
  };

  const handleAnalyzePhotoForProduct = async (source) => {
    if (!ingModalProduct || ingLoading) return;
    setIngError('');
    try {
      let picked;
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('İzin Gerekli', 'Kamerayı kullanabilmek için izin vermelisin.');
          return;
        }
        picked = await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.4,
        });
      } else {
        picked = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.4,
        });
      }

      if (picked.canceled || !picked.assets?.[0]?.base64) return;
      const base64Data = picked.assets[0].base64;

      setIngLoading(true);
      const res = await analyzeIngredients({ base64: base64Data });
      const items = (res.items || []).map((i) => i.name).filter(Boolean);
      const summary = `${res.overallStatus || 'Analiz'}${res.summary ? ` — ${res.summary}` : ''}`;
      // Base64 kesinlikle kaydedilmez; yalnızca içerik adları ve metin özeti saklanır
      await saveProductIngredients(ingModalProduct.id, items, summary);
      setIngModalProduct(null);
      setIngText('');
      Alert.alert('İçerik Kaydedildi', `${items.length} içerik analiz edilip ürüne eklendi.`);
    } catch (e) {
      if (e?.code === 'IMAGE_OFFLINE') {
        Alert.alert(
          'Görsel Analizi Kullanılamıyor',
          'Fotoğraf analizi için internet ve Gemini API anahtarı gerekiyor. Aşağıdaki metin alanından içerik listesini yazabilirsin.'
        );
      } else {
        Alert.alert('Analiz Hatası', 'Fotoğraf analiz edilirken bir sorun oluştu. Lütfen tekrar dene.');
      }
    } finally {
      setIngLoading(false);
    }
  };

  const handleAnalyzeTextForProduct = async () => {
    if (!ingModalProduct || ingLoading) return;
    const trimmed = ingText.trim();
    if (!trimmed) {
      setIngError('Lütfen içerik listesini veya notunu yaz.');
      return;
    }
    setIngError('');
    setIngLoading(true);
    try {
      const res = await analyzeIngredients({ text: trimmed });
      const items = (res.items || []).map((i) => i.name).filter(Boolean);
      const summary = `${res.overallStatus || 'Analiz'}${res.summary ? ` — ${res.summary}` : ''}`;
      await saveProductIngredients(ingModalProduct.id, items, summary);
      setIngModalProduct(null);
      setIngText('');
      Alert.alert('İçerik Kaydedildi', `${items.length} içerik analiz edilip ürüne eklendi.`);
    } catch {
      Alert.alert('Analiz Hatası', 'İçerik metni analiz edilirken bir sorun oluştu.');
    } finally {
      setIngLoading(false);
    }
  };

  const handleSaveManualIngredients = async () => {
    if (!ingModalProduct || ingLoading) return;
    const trimmed = ingText.trim();
    if (!trimmed) {
      setIngError('Lütfen içerik listesini veya notunu yaz.');
      return;
    }
    const items = parseManualIngredients(trimmed);
    if (items.length === 0) {
      setIngError('Geçerli bir içerik metni gir.');
      return;
    }
    setIngError('');
    // 0 API isteği: doğrudan ürünün içerik listesine kaydedilir
    await saveProductIngredients(ingModalProduct.id, items, ingModalProduct.scanSummary || null);
    setIngModalProduct(null);
    setIngText('');
  };

  /* ---------------------------- Ayarlar ---------------------------- */

  const handleToggleNotifications = async (value) => {
    setNotifEnabled(value);
    await setNotificationsEnabled(value);
    try {
      const synced = await syncAllNotifications();
      if (synced?.routines && synced?.groups) {
        await Promise.all([saveRoutines(synced.routines), saveGroups(synced.groups)]);
      }
      if (value) {
        const perm = await Notifications.getPermissionsAsync();
        setNotifGranted(!!perm.granted);
      }
    } catch (e) {
      console.warn('Bildirimler güncellenemedi:', e);
    }
  };

  const handleOpenDeviceSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      Alert.alert('Ayarlar Açılamadı', 'Cihaz ayarlarını manuel olarak açabilirsin.');
    }
  };

  const handleResetAllData = () => {
    Alert.alert(
      'Hesabı ve Tüm Verileri Sıfırla',
      'Hesap bilgilerin, cilt profilin, ürünlerin, rutinlerin, sohbet geçmişin ve son taramaların kalıcı olarak silinecek. Devam etmek istiyor musun?',
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Sıfırla',
          style: 'destructive',
          onPress: async () => {
            try {
              await Notifications.cancelAllScheduledNotificationsAsync();
            } catch {}
            await clearAllUserData();
            setTab('active');
            setSelectedCategory('Tümü');
            setActiveSection(null);
            await loadAll();
            Alert.alert('Sıfırlandı', 'Tüm verilerin temizlendi ve zamanlanmış bildirimler iptal edildi.');
          },
        },
      ]
    );
  };

  /* --------------------------- Özet & Filtreler --------------------------- */

  const activeProducts = products.filter((p) => p.status === 'active');
  const passiveProducts = products.filter((p) => p.status === 'passive');
  const tabProducts = tab === 'active' ? activeProducts : passiveProducts;
  const displayedProducts =
    selectedCategory === 'Tümü'
      ? tabProducts
      : tabProducts.filter((p) => p.category === selectedCategory);

  const initials = getInitials(account.name);

  const skinSummary = (() => {
    const parts = [];
    if (profile.skinType) parts.push(profile.skinType);
    if (profile.concerns.length > 0) parts.push(`${profile.concerns.length} hassasiyet`);
    return parts.length > 0 ? parts.join(' • ') : 'Cilt tipini ve hassasiyetlerini belirle';
  })();

  const productsSummary = `${activeProducts.length} aktif, ${passiveProducts.length} pasif`;

  /* ----------------------------- Ana Menü ----------------------------- */

  const renderMainMenu = () => {
    const menuItems = [
      {
        id: 'skin',
        icon: 'sparkles-outline',
        title: 'Cilt Tipim',
        subtitle: skinSummary,
        onPress: () => setActiveSection('skin'),
      },
      {
        id: 'products',
        icon: 'bag-handle-outline',
        title: 'Ürünlerim',
        subtitle: productsSummary,
        onPress: () => setActiveSection('products'),
      },
      {
        id: 'settings',
        icon: 'settings-outline',
        title: 'Ayarlar',
        subtitle: 'Bildirimler ve veri yönetimi',
        onPress: () => setActiveSection('settings'),
      },
    ];

    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Üst Hesap Başlığı (Hesabım ekranına tek giriş noktası) */}
        <TouchableOpacity
          style={styles.profileHero}
          activeOpacity={0.75}
          onPress={openAccountSection}
        >
          <View style={styles.avatar}>
            {initials ? (
              <Text style={styles.avatarText}>{initials}</Text>
            ) : (
              <Ionicons name="person-outline" size={26} color={COLORS.primary} />
            )}
          </View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={styles.heroName} numberOfLines={1}>
              {account.name || 'Misafir Kullanıcı'}
            </Text>
            <Text style={styles.heroEmail} numberOfLines={1}>
              {account.email || 'Hesap bilgilerini ekle'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.textSecondary} />
        </TouchableOpacity>

        {/* 3 Satırlı Dikey Menü Listesi */}
        <View style={styles.menuCard}>
          {menuItems.map((item, idx) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.menuRow, idx > 0 && styles.menuRowDivider]}
              activeOpacity={0.7}
              onPress={item.onPress}
            >
              <View style={styles.menuIconWrap}>
                <Ionicons name={item.icon} size={21} color={COLORS.primary} />
              </View>
              <View style={{ flex: 1, marginLeft: 12, paddingRight: 8 }}>
                <Text style={styles.menuTitle}>{item.title}</Text>
                <Text style={styles.menuSubtitle} numberOfLines={1}>
                  {item.subtitle}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={19} color={COLORS.textSecondary} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Uygulama Rehberini Tekrar Aç */}
        <TouchableOpacity
          style={styles.guideCard}
          activeOpacity={0.75}
          onPress={() => setOnboardingVisible(true)}
        >
          <View style={styles.guideIconWrap}>
            <Ionicons name="compass-outline" size={20} color={COLORS.accent} />
          </View>
          <View style={{ flex: 1, marginLeft: 12, paddingRight: 8 }}>
            <Text style={styles.guideTitle}>Uygulama Rehberini Gör</Text>
            <Text style={styles.menuSubtitle} numberOfLines={1}>
              4 adımda SkinCycle kullanım özeti
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={19} color={COLORS.textSecondary} />
        </TouchableOpacity>
      </ScrollView>
    );
  };

  /* --------------------------- Alt Ekranlar --------------------------- */

  const renderActiveSection = () => (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {/* 1. Hesabım */}
      {activeSection === 'account' && (
        <>
          <View style={styles.card}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Hesap Bilgileri</Text>
              {accountSavedTag && <Text style={styles.savedTag}>✓ Kaydedildi</Text>}
            </View>

            <Text style={styles.subLabel}>Ad Soyad</Text>
            <TextInput
              style={styles.input}
              placeholder="ör. Berru Tiryaki"
              placeholderTextColor={COLORS.textSecondary}
              value={accountForm.name}
              onChangeText={(t) => setAccountForm((f) => ({ ...f, name: t }))}
              maxLength={60}
            />

            <Text style={styles.subLabel}>E-posta</Text>
            <TextInput
              style={styles.input}
              placeholder="ör. ornek@eposta.com"
              placeholderTextColor={COLORS.textSecondary}
              keyboardType="email-address"
              autoCapitalize="none"
              value={accountForm.email}
              onChangeText={(t) => setAccountForm((f) => ({ ...f, email: t }))}
              maxLength={100}
            />

            <TouchableOpacity style={styles.primaryFullBtn} onPress={handleSaveAccount}>
              <Text style={styles.primaryFullBtnText}>Kaydet</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.syncInfoCard}>
            <Ionicons
              name="shield-checkmark-outline"
              size={22}
              color={COLORS.primary}
              style={{ marginTop: 1 }}
            />
            <Text style={styles.syncInfoText}>
              Verilerin şu an bu cihazda güvenle saklanıyor. Google ile Giriş desteği Play Store
              sürümüyle eklenecek.
            </Text>
          </View>
        </>
      )}

      {/* 2. Cilt Tipim */}
      {activeSection === 'skin' && (
        <View style={styles.skinSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.skinSectionTitle}>Cilt Tipi</Text>
            {savedTag && <Text style={styles.savedTag}>✓ Kaydedildi</Text>}
          </View>
          <View style={styles.wrap}>
            {SKIN_TYPES.map((type) => {
              const on = profile.skinType === type;
              return (
                <TouchableOpacity
                  key={type}
                  style={[styles.skinChip, on && styles.skinChipOn]}
                  onPress={() => selectSkinType(type)}
                >
                  <Text style={[styles.skinChipText, on && styles.skinChipTextOn]}>{type}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.skinSectionTitle, styles.skinBlockSpacing]}>
            Hassasiyet ve Hedefler
          </Text>
          <View style={styles.wrap}>
            {CONCERNS.map((concern) => {
              const on = profile.concerns.includes(concern);
              return (
                <TouchableOpacity
                  key={concern}
                  style={[styles.skinChip, on && styles.skinChipOn]}
                  onPress={() => toggleConcern(concern)}
                >
                  <Text style={[styles.skinChipText, on && styles.skinChipTextOn]}>{concern}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.skinSectionTitle, styles.skinBlockSpacing]}>Kişisel Not</Text>
          <TextInput
            style={styles.skinNoteInput}
            placeholder="ör. Göz çevrem çabuk yanıyor, kışın kuruyor..."
            placeholderTextColor={COLORS.textSecondary}
            multiline
            maxLength={250}
            value={profile.notes}
            onChangeText={handleNotesChange}
            onBlur={handleNotesBlur}
          />

          <TouchableOpacity
            style={styles.aiSkinBtn}
            activeOpacity={0.8}
            onPress={() =>
              navigation?.navigate('Cilt Asistanı', {
                autoPrompt:
                  'Cilt tipimi ve hassasiyetlerimi tam bilmiyorum. Bana 3 kısa soru sorup cevaplarıma göre cilt profilimi belirleyip kaydedebilir misin?',
              })
            }
          >
            <Text style={styles.aiSkinBtnText}>✨ Cilt Tipimi Bilmiyorum / AI ile Belirle</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 3. Ürünlerim */}
      {activeSection === 'products' && (
        <View style={styles.card}>
          <View style={styles.tabRow}>
            <TouchableOpacity
              style={[styles.tabBtn, tab === 'active' && styles.tabBtnOn]}
              onPress={() => setTab('active')}
            >
              <Text style={[styles.tabText, tab === 'active' && styles.tabTextOn]}>
                Aktif ({activeProducts.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tabBtn, tab === 'passive' && styles.tabBtnOn]}
              onPress={() => setTab('passive')}
            >
              <Text style={[styles.tabText, tab === 'passive' && styles.tabTextOn]}>
                Pasif ({passiveProducts.length})
              </Text>
            </TouchableOpacity>
          </View>

          {/* Yatay kategori filtre şeridi */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.catFilterRow}
            style={styles.catFilterScroll}
          >
            {FILTER_CATEGORIES.map((cat) => {
              const on = selectedCategory === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[styles.catFilterChip, on && styles.catFilterChipOn]}
                  onPress={() => setSelectedCategory(cat)}
                >
                  <Text style={[styles.catFilterText, on && styles.catFilterTextOn]}>{cat}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {displayedProducts.length === 0 ? (
            <Text style={styles.emptyText}>
              {selectedCategory !== 'Tümü'
                ? 'Bu kategoride ürün bulunmuyor.'
                : tab === 'active'
                ? 'Henüz aktif ürün eklemedin. Sağ üstteki "+ Ekle" ile veya İçerik Tara sonuçlarından ekleyebilirsin.'
                : 'Pasif olarak işaretlediğin bir ürün yok.'}
            </Text>
          ) : (
            displayedProducts.map((item) => {
              const ingCount = item.ingredients?.length || 0;
              const hasSavedScan = ingCount > 0 || !!item.scanSummary;
              return (
                <View key={item.id} style={styles.productCard}>
                  <View style={styles.productTop}>
                    {item.imageUri ? (
                      <Image source={{ uri: item.imageUri }} style={styles.productThumb} />
                    ) : (
                      <View style={styles.iconBadge}>
                        <Ionicons
                          name={categoryIcon(item.category)}
                          size={24}
                          color={COLORS.primary}
                        />
                      </View>
                    )}

                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={styles.productName}>{item.name}</Text>
                      <Text style={styles.productCategory}>{item.category}</Text>
                      {!!item.note && <Text style={styles.productNote}>📝 {item.note}</Text>}

                      {hasSavedScan ? (
                        <TouchableOpacity
                          style={styles.scanTag}
                          onPress={() => setDetailProduct(item)}
                        >
                          <Ionicons
                            name="document-text-outline"
                            size={14}
                            color={COLORS.primary}
                          />
                          <Text style={styles.scanTagText}>
                            {ingCount > 0
                              ? `İçeriği Gör (${ingCount} madde)`
                              : 'Analiz Özetini Gör'}
                          </Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={styles.addIngTag}
                          onPress={() => openIngredientModal(item)}
                        >
                          <Ionicons
                            name="add-circle-outline"
                            size={14}
                            color={COLORS.primary}
                          />
                          <Text style={styles.addIngTagText}>+ İçerik Ekle</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>

                  <View style={styles.productActions}>
                    <TouchableOpacity
                      style={styles.statusSwitchBtn}
                      onPress={() => toggleProductStatus(item)}
                    >
                      <Ionicons
                        name="swap-horizontal-outline"
                        size={15}
                        color={COLORS.primary}
                      />
                      <Text style={styles.statusSwitchText}>
                        {item.status === 'active' ? 'Pasife Al' : 'Aktife Al'}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.iconActions}>
                      <TouchableOpacity
                        onPress={() => openEditProduct(item)}
                        hitSlop={8}
                        style={{ marginRight: 14 }}
                        accessibilityLabel="Ürünü düzenle"
                      >
                        <Ionicons name="create-outline" size={20} color={COLORS.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => confirmDeleteProduct(item)}
                        hitSlop={8}
                        accessibilityLabel="Ürünü sil"
                      >
                        <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              );
            })
          )}
        </View>
      )}

      {/* 4. Ayarlar */}
      {activeSection === 'settings' && (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Görünüm</Text>
            <View style={styles.settingSwitchRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <View style={styles.settingLeft}>
                  <Ionicons name={isDark ? 'moon-outline' : 'sunny-outline'} size={20} color={COLORS.text} />
                  <Text style={styles.settingLabel}>Koyu Tema</Text>
                </View>
                <Text style={styles.settingSub}>
                  {isDark ? 'Koyu tema aktif.' : 'Açık tema aktif.'}
                </Text>
              </View>
              <Switch
                value={isDark}
                onValueChange={(v) => setThemeMode(v ? 'dark' : 'light')}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor={isDark ? COLORS.primaryText : COLORS.surface}
              />
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.settingSwitchRow}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <View style={styles.settingLeft}>
                  <Ionicons name="notifications-outline" size={20} color={COLORS.text} />
                  <Text style={styles.settingLabel}>Tüm Bildirimler</Text>
                </View>
                <Text style={styles.settingSub}>
                  {notifEnabled
                    ? 'Sabah, akşam ve bağımsız rutin hatırlatıcıları aktif.'
                    : 'Tüm rutin bildirimleri geçici olarak kapatıldı.'}
                </Text>
              </View>
              <Switch
                value={notifEnabled}
                onValueChange={handleToggleNotifications}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor={notifEnabled ? COLORS.primaryText : COLORS.surface}
              />
            </View>

            <TouchableOpacity
              style={styles.deviceSettingRow}
              activeOpacity={0.7}
              onPress={handleOpenDeviceSettings}
            >
              <View style={styles.settingLeft}>
                <Ionicons name="settings-outline" size={20} color={COLORS.text} />
                <Text style={styles.settingLabel}>Cihaz Bildirim Ayarları</Text>
              </View>
              <View style={styles.settingRight}>
                <View
                  style={[
                    styles.permPill,
                    {
                      backgroundColor: notifGranted ? COLORS.primaryLight : COLORS.warningLight,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.permPillText,
                      { color: notifGranted ? COLORS.primary : COLORS.warning },
                    ]}
                  >
                    {notifGranted ? 'Açık' : 'Kapalı'}
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color={COLORS.textSecondary}
                  style={{ marginLeft: 6 }}
                />
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.card}>
            <TouchableOpacity style={styles.dangerBtn} onPress={handleResetAllData}>
              <Ionicons name="trash-outline" size={18} color={COLORS.danger} />
              <Text style={styles.dangerBtnText}>Hesabı ve Tüm Verileri Sıfırla</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </ScrollView>
  );

  return (
    <LinearGradient
      colors={COLORS.screenGradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ flex: 1 }}
    >
      <View style={styles.container}>
        {activeSection === null ? renderMainMenu() : renderActiveSection()}

      {/* Ürün Ekle / Düzenle Modalı */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeProductModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>
              {editingProduct ? 'Ürünü Düzenle' : 'Yeni Ürün Ekle'}
            </Text>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.subLabel}>Ürün Adı</Text>
              <TextInput
                style={styles.input}
                placeholder="ör. Cosrx Temizleyici Jel"
                placeholderTextColor={COLORS.textSecondary}
                value={form.name}
                onChangeText={(t) => setForm((f) => ({ ...f, name: t }))}
                maxLength={80}
              />

              <Text style={styles.subLabel}>Kategori</Text>
              <View style={styles.wrap}>
                {CATEGORIES.map((cat) => {
                  const on = form.category === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[styles.chip, on && styles.chipOn]}
                      onPress={() => setForm((f) => ({ ...f, category: cat.id }))}
                    >
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{cat.id}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.subLabel}>Durum</Text>
              <View style={styles.wrap}>
                {[
                  { id: 'active', label: 'Aktif (Kullanıyorum)' },
                  { id: 'passive', label: 'Pasif (Bıraktım / Beklemede)' },
                ].map((opt) => {
                  const on = form.status === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.chip, on && styles.chipOn]}
                      onPress={() => setForm((f) => ({ ...f, status: opt.id }))}
                    >
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.subLabel}>Deneyim Notu (isteğe bağlı)</Text>
              <TextInput
                style={[styles.input, styles.noteInput]}
                placeholder="ör. Sivilce yaptı, kışın çok iyi nemlendiriyor..."
                placeholderTextColor={COLORS.textSecondary}
                multiline
                maxLength={200}
                value={form.note}
                onChangeText={(t) => setForm((f) => ({ ...f, note: t }))}
              />

              <Text style={styles.subLabel}>Fotoğraf (isteğe bağlı)</Text>
              {form.imageUri ? (
                <View style={styles.photoPreviewRow}>
                  <Image source={{ uri: form.imageUri }} style={styles.photoPreview} />
                  <TouchableOpacity
                    style={styles.removePhotoBtn}
                    onPress={() => setForm((f) => ({ ...f, imageUri: null }))}
                  >
                    <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
                    <Text style={styles.removePhotoText}>Fotoğrafı Kaldır</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.photoBtnsRow}>
                  <TouchableOpacity
                    style={[styles.photoBtn, { marginRight: 8 }]}
                    onPress={() => pickProductPhoto('gallery')}
                  >
                    <Ionicons name="images-outline" size={18} color={COLORS.primary} />
                    <Text style={styles.photoBtnText}>Galeriden Seç</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.photoBtn}
                    onPress={() => pickProductPhoto('camera')}
                  >
                    <Ionicons name="camera-outline" size={18} color={COLORS.primary} />
                    <Text style={styles.photoBtnText}>Kamerayla Çek</Text>
                  </TouchableOpacity>
                </View>
              )}

              {!!formError && <Text style={styles.errorText}>{formError}</Text>}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnGhost]}
                onPress={closeProductModal}
              >
                <Text style={styles.modalBtnGhostText}>Vazgeç</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary]}
                onPress={submitProduct}
              >
                <Text style={styles.modalBtnPrimaryText}>Kaydet</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Kayıtlı İçerik Özeti Modalı */}
      <Modal
        visible={!!detailProduct}
        animationType="fade"
        transparent
        onRequestClose={() => setDetailProduct(null)}
      >
        <View style={styles.detailOverlay}>
          <View style={styles.detailCard}>
            <View style={styles.detailHeader}>
              <Text style={styles.detailTitle} numberOfLines={2}>
                {detailProduct?.name}
              </Text>
              <TouchableOpacity onPress={() => setDetailProduct(null)} hitSlop={8}>
                <Ionicons name="close" size={24} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {!!detailProduct?.scanSummary && (
                <View style={styles.detailSummaryBox}>
                  <Text style={styles.detailBoxLabel}>TARAMA ÖZETİ</Text>
                  <Text style={styles.detailSummaryText}>{detailProduct.scanSummary}</Text>
                </View>
              )}

              {detailProduct?.ingredients?.length > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={styles.detailBoxLabel}>
                    KAYITLI İÇERİKLER ({detailProduct.ingredients.length})
                  </Text>
                  <Text style={styles.detailIngredientsText}>
                    {detailProduct.ingredients.join(', ')}
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.detailActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.detailUpdateBtn]}
                onPress={() => openIngredientModal(detailProduct)}
              >
                <Text style={styles.detailUpdateText}>İçeriği Güncelle</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary]}
                onPress={() => setDetailProduct(null)}
              >
                <Text style={styles.modalBtnPrimaryText}>Kapat</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Sonradan İçerik Ekle / Güncelle Modalı */}
      <Modal
        visible={!!ingModalProduct}
        animationType="slide"
        transparent
        onRequestClose={closeIngredientModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <View style={styles.detailHeader}>
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={styles.modalTitle}>
                  {(ingModalProduct?.ingredients?.length || 0) > 0
                    ? 'İçeriği Güncelle'
                    : 'İçerik Ekle'}
                </Text>
                <Text style={styles.ingModalProductName} numberOfLines={1}>
                  {ingModalProduct?.name}
                </Text>
              </View>
              <TouchableOpacity
                onPress={closeIngredientModal}
                disabled={ingLoading}
                hitSlop={8}
              >
                <Ionicons name="close" size={24} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.subLabel}>Fotoğraftan Otomatik Tara</Text>
              <View style={styles.photoBtnsRow}>
                <TouchableOpacity
                  style={[
                    styles.photoBtn,
                    { marginRight: 8 },
                    ingLoading && styles.btnDisabled,
                  ]}
                  onPress={() => handleAnalyzePhotoForProduct('camera')}
                  disabled={ingLoading}
                >
                  <Ionicons name="camera-outline" size={18} color={COLORS.primary} />
                  <Text style={styles.photoBtnText}>Kamerayla Çek</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.photoBtn, ingLoading && styles.btnDisabled]}
                  onPress={() => handleAnalyzePhotoForProduct('gallery')}
                  disabled={ingLoading}
                >
                  <Ionicons name="images-outline" size={18} color={COLORS.primary} />
                  <Text style={styles.photoBtnText}>Galeriden Seç</Text>
                </TouchableOpacity>
              </View>

              {ingLoading && (
                <View style={styles.ingLoadingBox}>
                  <ActivityIndicator size="small" color={COLORS.primary} />
                  <Text style={styles.ingLoadingText}>
                    İçerik analiz ediliyor, lütfen bekle...
                  </Text>
                </View>
              )}

              <Text style={styles.subLabel}>Metin / Not Olarak Gir</Text>
              <TextInput
                style={[styles.input, styles.ingTextArea]}
                placeholder="Ürün arkasındaki INCI listesini (virgülle ayrılmış) veya kendi içerik notunu yaz..."
                placeholderTextColor={COLORS.textSecondary}
                multiline
                editable={!ingLoading}
                value={ingText}
                onChangeText={setIngText}
              />

              {!!ingError && <Text style={styles.errorText}>{ingError}</Text>}

              <View style={styles.ingTextActions}>
                <TouchableOpacity
                  style={[
                    styles.ingPrimaryBtn,
                    (ingLoading || !ingText.trim()) && styles.btnDisabled,
                  ]}
                  onPress={handleAnalyzeTextForProduct}
                  disabled={ingLoading || !ingText.trim()}
                >
                  <Text style={styles.ingPrimaryBtnText}>Analiz Et ve Kaydet</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.ingSecondaryBtn,
                    (ingLoading || !ingText.trim()) && styles.btnDisabled,
                  ]}
                  onPress={handleSaveManualIngredients}
                  disabled={ingLoading || !ingText.trim()}
                >
                  <Text style={styles.ingSecondaryBtnText}>Sadece Not Olarak Kaydet</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <OnboardingModal
        visible={onboardingVisible}
        onDone={() => setOnboardingVisible(false)}
      />
      </View>
    </LinearGradient>
  );
}

const createStyles = (COLORS) => StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 16, paddingBottom: 40 },

  /* Dinamik React Navigation Üst Bar Butonları */
  headerBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 4,
  },
  headerBackText: { marginLeft: 4, fontSize: 15, fontFamily: FONT.bold, color: COLORS.primary },
  headerAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 14,
  },

  /* Ana Profil Menüsü */
  profileHero: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 18,
    marginBottom: 14,
    ...softCardShadow(COLORS),
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 19, fontFamily: FONT.bold, color: COLORS.primary },
  heroName: { fontSize: 17, fontFamily: FONT.bold, color: COLORS.text },
  heroEmail: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.textSecondary, marginTop: 2 },
  menuCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    ...softCardShadow(COLORS),
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 15,
  },
  menuRowDivider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  menuIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.text },
  menuSubtitle: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  guideCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 14,
    ...softCardShadow(COLORS),
  },
  guideIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideTitle: { fontSize: 14.5, fontFamily: FONT.semibold, color: COLORS.text },

  /* Ortak Kart / Form */
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 18,
    marginBottom: 14,
    ...softCardShadow(COLORS),
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sectionTitle: { fontSize: 17, fontFamily: FONT.bold, color: COLORS.text },
  savedTag: { fontSize: 12, fontFamily: FONT.semibold, color: COLORS.success },
  skinSection: { paddingHorizontal: 2, paddingTop: 4, paddingBottom: 12 },
  skinSectionTitle: {
    fontSize: 14,
    fontFamily: FONT.semibold,
    color: COLORS.text,
    marginBottom: 10,
  },
  skinBlockSpacing: { marginTop: 18 },
  skinChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.surface,
    marginRight: 8,
    marginBottom: 8,
    ...softCardShadow(COLORS),
  },
  skinChipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  skinChipText: { fontFamily: FONT.medium, fontSize: 13, color: COLORS.text },
  skinChipTextOn: { color: COLORS.primaryText, fontFamily: FONT.semibold },
  skinNoteInput: {
    fontFamily: FONT.regular,
    backgroundColor: COLORS.surface,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 84,
    textAlignVertical: 'top',
    fontSize: 14,
    color: COLORS.text,
    ...softCardShadow(COLORS),
  },
  subLabel: { fontSize: 13, fontFamily: FONT.semibold, color: COLORS.text, marginTop: 12, marginBottom: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 8,
    marginBottom: 8,
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontFamily: FONT.medium, fontSize: 13, color: COLORS.text },
  chipTextOn: { color: COLORS.primaryText, fontFamily: FONT.semibold },
  input: {
    fontFamily: FONT.regular, backgroundColor: COLORS.surfaceSoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    padding: 12,
    fontSize: 14,
    color: COLORS.text,
  },
  noteInput: { minHeight: 68, textAlignVertical: 'top' },
  aiSkinBtn: {
    marginTop: 18,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingVertical: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  aiSkinBtnText: { color: COLORS.text, fontSize: 13, fontFamily: FONT.semibold, textAlign: 'center' },
  primaryFullBtn: {
    marginTop: 16,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 999,
    alignItems: 'center',
  },
  primaryFullBtnText: { color: COLORS.primaryText, fontSize: 15, fontFamily: FONT.bold },
  syncInfoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.primary,
    padding: 18,
  },
  syncInfoText: {
    fontFamily: FONT.regular, flex: 1,
    marginLeft: 10,
    fontSize: 13,
    color: COLORS.text,
    lineHeight: 19,
  },

  /* Ürünlerim */
  addBtnText: { color: COLORS.primaryText, fontSize: 13, fontFamily: FONT.bold, marginLeft: 3 },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.background,
    borderRadius: 12,
    padding: 4,
    marginBottom: 10,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
  },
  tabBtnOn: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border },
  tabText: { fontSize: 13, fontFamily: FONT.semibold, color: COLORS.textSecondary },
  tabTextOn: { color: COLORS.primary, fontFamily: FONT.bold },
  catFilterScroll: { marginBottom: 12 },
  catFilterRow: { paddingRight: 4 },
  catFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    marginRight: 8,
  },
  catFilterChipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  catFilterText: { fontSize: 12, fontFamily: FONT.semibold, color: COLORS.textSecondary },
  catFilterTextOn: { color: COLORS.primaryText, fontFamily: FONT.bold },
  emptyText: {
    fontFamily: FONT.regular, fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    paddingVertical: 16,
    lineHeight: 19,
  },
  productCard: {
    backgroundColor: COLORS.background,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    marginBottom: 10,
  },
  productTop: { flexDirection: 'row', alignItems: 'flex-start' },
  productThumb: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: COLORS.surface,
  },
  iconBadge: {
    width: 52,
    height: 52,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  productName: { fontSize: 15, fontFamily: FONT.bold, color: COLORS.text },
  productCategory: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  productNote: { fontFamily: FONT.regular, fontSize: 12, color: COLORS.textSecondary, marginTop: 4, lineHeight: 17 },
  scanTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 8,
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  scanTagText: { marginLeft: 5, fontSize: 12, fontFamily: FONT.bold, color: COLORS.primary },
  addIngTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  addIngTagText: { marginLeft: 4, fontSize: 12, fontFamily: FONT.bold, color: COLORS.primary },
  productActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  statusSwitchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  statusSwitchText: { marginLeft: 5, fontSize: 12, fontFamily: FONT.bold, color: COLORS.primary },
  iconActions: { flexDirection: 'row', alignItems: 'center' },

  /* Ayarlar */
  settingSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  deviceSettingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
  },
  settingLeft: { flexDirection: 'row', alignItems: 'center' },
  settingRight: { flexDirection: 'row', alignItems: 'center' },
  settingLabel: { marginLeft: 8, fontSize: 14, fontFamily: FONT.semibold, color: COLORS.text },
  settingSub: { fontFamily: FONT.regular, marginTop: 4, fontSize: 12, color: COLORS.textSecondary, lineHeight: 17 },
  permPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  permPillText: { fontSize: 12, fontFamily: FONT.bold },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 12,
    borderRadius: 999,
  },
  dangerBtnText: { marginLeft: 6, fontSize: 14, fontFamily: FONT.bold, color: COLORS.danger },

  /* Modallar */
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '92%',
  },
  modalTitle: { fontSize: 19, fontFamily: FONT.bold, color: COLORS.text, marginBottom: 4 },
  ingModalProductName: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.textSecondary, marginBottom: 4 },
  photoBtnsRow: { flexDirection: 'row' },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 999,
    backgroundColor: COLORS.primaryLight,
  },
  photoBtnText: { marginLeft: 6, fontSize: 13, fontFamily: FONT.bold, color: COLORS.primary },
  photoPreviewRow: { flexDirection: 'row', alignItems: 'center' },
  photoPreview: { width: 64, height: 64, borderRadius: 12, backgroundColor: COLORS.background },
  removePhotoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.dangerLight,
  },
  removePhotoText: { marginLeft: 4, fontSize: 12, fontFamily: FONT.bold, color: COLORS.danger },
  errorText: { fontFamily: FONT.regular, marginTop: 10, fontSize: 13, color: COLORS.danger },
  modalActions: { flexDirection: 'row', marginTop: 16 },
  modalBtn: { flex: 1, paddingVertical: 13, borderRadius: 999, alignItems: 'center' },
  modalBtnGhost: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  modalBtnGhostText: { color: COLORS.textSecondary, fontFamily: FONT.semibold },
  modalBtnPrimary: { backgroundColor: COLORS.primary, marginLeft: 8 },
  modalBtnPrimaryText: { color: COLORS.primaryText, fontFamily: FONT.bold },

  /* İçerik Detay & Ekleme Modalı */
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  detailCard: { borderColor: COLORS.border, borderWidth: 1,
    backgroundColor: COLORS.surface,
    borderRadius: 22,
    padding: 18,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  detailTitle: { flex: 1, fontSize: 17, fontFamily: FONT.bold, color: COLORS.text, paddingRight: 8 },
  detailSummaryBox: {
    backgroundColor: COLORS.background,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  detailBoxLabel: {
    fontSize: 11,
    fontFamily: FONT.bold,
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  detailSummaryText: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.text, lineHeight: 19 },
  detailIngredientsText: { fontFamily: FONT.regular, fontSize: 13, color: COLORS.textSecondary, lineHeight: 20 },
  detailActions: { flexDirection: 'row', marginTop: 16 },
  detailUpdateBtn: {
    backgroundColor: COLORS.primaryLight,
    borderWidth: 1,
    borderColor: COLORS.primary,
    marginRight: 8,
  },
  detailUpdateText: { color: COLORS.primary, fontFamily: FONT.bold },
  ingLoadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
  },
  ingLoadingText: { marginLeft: 8, fontSize: 12, fontFamily: FONT.semibold, color: COLORS.primary },
  ingTextArea: { minHeight: 100, textAlignVertical: 'top' },
  ingTextActions: { marginTop: 14 },
  ingPrimaryBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    borderRadius: 999,
    alignItems: 'center',
    marginBottom: 8,
  },
  ingPrimaryBtnText: { color: COLORS.primaryText, fontSize: 14, fontFamily: FONT.bold },
  ingSecondaryBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
  },
  ingSecondaryBtnText: { color: COLORS.primary, fontSize: 14, fontFamily: FONT.bold },
  btnDisabled: { opacity: 0.5 },
});
