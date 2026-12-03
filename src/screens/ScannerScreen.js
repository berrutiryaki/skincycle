import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  StyleSheet,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../theme';
import db from '../data/ingredientsDb.json';
import {
  analyzeIngredients,
  SAMPLE_INGREDIENTS,
  hasApiKey,
} from '../services/ingredientAnalyzerService';
import {
  getGroups,
  getRoutines,
  getScanHistory,
  addScanHistory,
  updateScanHistoryTitle,
  deleteScanHistoryItem,
  clearScanHistory,
  getUserProducts,
  saveUserProducts,
} from '../services/storageService';
import { isLinkedStep, normalizeRoutine } from '../utils/routineUtils';

const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

const PRODUCT_CATEGORIES = [
  'Temizleyici',
  'Tonik',
  'Serum',
  'Nemlendirici',
  'Güneş Kremi',
  'Aktif / Asit',
  'Diğer',
];

const guessCategory = (title, items = []) => {
  const hay = `${title || ''} ${items.slice(0, 6).map((i) => `${i.name} ${i.role}`).join(' ')}`.toLowerCase();
  if (/spf|sunscreen|güneş|gunes|uv/.test(hay)) return 'Güneş Kremi';
  if (/cleanser|wash|temizleyici|köpük|kopuk|jel/.test(hay)) return 'Temizleyici';
  if (/toner|tonik/.test(hay)) return 'Tonik';
  if (/salicylic|glycolic|lactic|retinol|retinal|aha|bha|asit/.test(hay)) return 'Aktif / Asit';
  if (/cream|krem|balm|lotion|nemlendirici|ceramide/.test(hay)) return 'Nemlendirici';
  if (/serum|niacinamide|hyaluron/.test(hay)) return 'Serum';
  return 'Diğer';
};

const GENERIC_BASES = new Set([
  'aqua',
  'water',
  'su',
  'glycerin',
  'gliserin',
  'butylene glycol',
  'propylene glycol',
  'propanediol',
  'pentylene glycol',
  'caprylic/capric triglyceride',
  'dimethicone',
]);

const ACTIVE_RULES = [
  { id: 'bha', regex: /\b(salicylic|salisilik|betaine salicylate|bha)\b/i },
  {
    id: 'aha',
    regex: /\b(glycolic|glikolik|lactic acid|laktik asit|mandelic|mandelik|malic acid|tartaric acid|aha)\b/i,
  },
  {
    id: 'retinoid',
    regex: /\b(retinol|retinal|retinaldehyde|retinoid|adapalene|tretinoin|retinyl|hydroxypinacolone retinoate)\b/i,
  },
  { id: 'vitc', regex: /\b(ascorbic|askorbik|ascorbyl|vitamin c|c vitamini)\b/i },
  { id: 'niacinamide', regex: /\b(niacinamide|nicotinamide|niasinamid)\b/i },
];

const STATUS_STYLE = {
  Güvenli: { bg: COLORS.primaryLight, fg: COLORS.primary, icon: 'checkmark-circle' },
  'Dikkatli Kullanılmalı': { bg: COLORS.warningLight, fg: COLORS.warning, icon: 'alert-circle' },
  'Yüksek Risk': { bg: COLORS.dangerLight, fg: COLORS.danger, icon: 'warning' },
};

const levelColor = (ratio) =>
  ratio <= 0.3
    ? { bg: COLORS.primaryLight, fg: COLORS.primary }
    : ratio <= 0.6
    ? { bg: COLORS.warningLight, fg: COLORS.warning }
    : { bg: COLORS.dangerLight, fg: COLORS.danger };

const formatShortDate = (timestamp) => {
  const d = new Date(timestamp || Date.now());
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]}`;
};

const buildDefaultTitle = (result, createdAt) => {
  const items = result?.items || [];
  const prominent =
    items.find((i) => !GENERIC_BASES.has(String(i.name || '').trim().toLowerCase())) || items[0];
  const base = prominent?.name ? String(prominent.name).trim() : 'Ürün Taraması';
  return `${base} • ${formatShortDate(createdAt)}`;
};

const RISK_WORD_REGEX =
  /(risk|tahri[şs]|alerji|t[ıi]ka|hassas|kurut|ka[çc][ıi]n|komedojenik|sivilce|akne\s*(yap|tetik|olu[şs])|zarar|yanma|k[ıi]zar[ıi]kl[ıi]k|soyulma|uygun\s*de[ğg]il|dikkat)/i;

const hasGenuineRisk = (item) => {
  if (Number(item.safety) >= 4) return true;
  if (Number(item.comedogenic) >= 3) return true;
  if (item.fungalSafe === false) return true;
  if (item.warning && RISK_WORD_REGEX.test(String(item.warning))) return true;
  return false;
};

const isRiskyItem = (item) =>
  Number(item.safety) >= 4 || (!!item.warning && hasGenuineRisk(item));
const isPoreOrFungalItem = (item) => Number(item.comedogenic) >= 3 || item.fungalSafe === false;

const detectScannedActiveIds = (items = []) => {
  const found = new Set();
  for (const item of items) {
    const haystack = `${item.name || ''} ${item.role || ''}`;
    for (const rule of ACTIVE_RULES) {
      if (rule.regex.test(haystack)) found.add(rule.id);
    }
  }
  return [...found];
};

/** 0 API isteğiyle yerel rutin uyum kontrolü. */
const computeRoutineCompatibility = (result, groups, routines) => {
  const ownSteps = [
    ...(groups?.morning?.steps || []).filter((s) => !isLinkedStep(s)),
    ...(groups?.evening?.steps || []).filter((s) => !isLinkedStep(s)),
  ];
  const hasAnyRoutine = ownSteps.length > 0 || routines.length > 0;
  if (!hasAnyRoutine || !result) {
    return { hasAnyRoutine, conflicts: [] };
  }

  const routineActiveIds = new Set();
  ownSteps.forEach((s) => {
    if (s.activeId) routineActiveIds.add(s.activeId);
  });
  routines.forEach((r) => {
    if (r.activeId) routineActiveIds.add(r.activeId);
  });

  const scannedActiveIds = detectScannedActiveIds(result.items);
  const activesById = new Map(db.actives.map((a) => [a.id, a]));
  const conflicts = [];
  const seenPairs = new Set();

  for (const scannedId of scannedActiveIds) {
    const scannedDef = activesById.get(scannedId);
    if (!scannedDef) continue;
    for (const routineId of routineActiveIds) {
      const routineDef = activesById.get(routineId);
      if (!routineDef) continue;
      const isConflict =
        scannedDef.conflictsWith.includes(routineId) ||
        routineDef.conflictsWith.includes(scannedId);
      if (!isConflict) continue;
      const pairKey = `${routineId}->${scannedId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      conflicts.push({
        key: pairKey,
        routineActiveName: routineDef.name,
        scannedActiveName: scannedDef.name,
      });
    }
  }

  return { hasAnyRoutine: true, conflicts };
};

function Badge({ label, bg, fg }) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

function ItemCard({ item }) {
  const com = levelColor(item.comedogenic / 5);
  const saf = levelColor(item.safety / 10);
  const fun = item.fungalSafe
    ? { bg: COLORS.primaryLight, fg: COLORS.primary }
    : { bg: COLORS.dangerLight, fg: COLORS.danger };
  const warningIsRisk = !!item.warning && hasGenuineRisk(item);
  return (
    <View style={styles.itemCard}>
      <Text style={styles.itemName}>{item.name}</Text>
      {!!item.role && <Text style={styles.itemRole}>{item.role}</Text>}
      <View style={styles.badgeRow}>
        <Badge label={`Komedojenik ${item.comedogenic}/5`} {...com} />
        <Badge label={`Güvenlik ${item.safety}/10`} {...saf} />
        <Badge label={item.fungalSafe ? 'Fungal Akne: Uygun' : 'Fungal Akne: Riskli'} {...fun} />
      </View>
      {!!item.warning && (
        <Text style={warningIsRisk ? styles.itemWarning : styles.itemBenefit}>
          {warningIsRisk ? `⚠️ ${item.warning}` : `✨ ${item.warning}`}
        </Text>
      )}
    </View>
  );
}

export default function ScannerScreen({ navigation }) {
  const [mode, setMode] = useState('text'); // 'image' | 'text'
  const [text, setText] = useState('');
  const [image, setImage] = useState(null); // { uri, base64 }
  const [loading, setLoading] = useState(false);

  const [result, setResult] = useState(null);
  const [filter, setFilter] = useState('all'); // 'all' | 'risky' | 'pore'
  const [history, setHistory] = useState([]);
  const [activeScan, setActiveScan] = useState(null); // { id, defaultTitle, title, createdAt, isLiveImage }
  const [titleInput, setTitleInput] = useState('');

  // Ürünlerime ekleme modalı
  const [addedToProducts, setAddedToProducts] = useState(false);
  const [addProdVisible, setAddProdVisible] = useState(false);
  const [prodForm, setProdForm] = useState({
    name: '',
    category: 'Serum',
    status: 'active',
    note: '',
  });
  const [prodError, setProdError] = useState('');

  const [routineData, setRoutineData] = useState({ groups: null, routines: [] });
  const scrollRef = useRef(null);

  const loadLocalData = useCallback(async () => {
    const [scans, groups, rawRoutines] = await Promise.all([
      getScanHistory(),
      getGroups(),
      getRoutines(),
    ]);
    setHistory(scans);
    setRoutineData({ groups, routines: rawRoutines.map(normalizeRoutine) });
  }, []);

  const clearResult = useCallback(() => {
    setResult(null);
    setActiveScan(null);
    setTitleInput('');
    setFilter('all');
    setAddedToProducts(false);
  }, []);

  useEffect(() => {
    loadLocalData();
    const unsubscribe = navigation?.addListener('focus', loadLocalData);
    const unsubTab = navigation?.addListener('tabPress', () => {
      if (navigation.isFocused()) {
        clearResult();
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      }
    });
    return () => {
      unsubscribe?.();
      unsubTab?.();
    };
  }, [navigation, loadLocalData, clearResult]);

  const handlePicked = (res) => {
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    setImage({ uri: a.uri, base64: a.base64 });
    setMode('image');
    clearResult();
  };

  const pickCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('İzin Gerekli', 'Kamerayı kullanabilmek için izin vermelisin.');
        return;
      }
      handlePicked(
        await ImagePicker.launchCameraAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.4,
        })
      );
    } catch (e) {
      Alert.alert('Hata', 'Kamera açılamadı.');
    }
  };

  const pickGallery = async () => {
    try {
      handlePicked(
        await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          base64: true,
          quality: 0.4,
        })
      );
    } catch (e) {
      Alert.alert('Hata', 'Galeri açılamadı.');
    }
  };

  const showTextMode = () => {
    setMode('text');
    clearResult();
  };

  const analyze = async () => {
    const useImage = mode === 'image' && image?.base64;
    if (!useImage && !text.trim()) {
      Alert.alert('Eksik Bilgi', 'Lütfen içerik listesini yaz ya da bir fotoğraf seç.');
      return;
    }
    setLoading(true);
    clearResult();
    try {
      const res = await analyzeIngredients({
        base64: useImage ? image.base64 : undefined,
        text: mode === 'text' ? text : undefined,
      });
      const createdAt = Date.now();
      const id = `scan_${createdAt}`;
      const defaultTitle = buildDefaultTitle(res, createdAt);
      const updatedHistory = await addScanHistory({
        id,
        title: defaultTitle,
        createdAt,
        result: res,
      });

      // Uyum kontrolü için güncel rutinleri yerelden tazele (0 API)
      const [groups, rawRoutines] = await Promise.all([getGroups(), getRoutines()]);
      setRoutineData({ groups, routines: rawRoutines.map(normalizeRoutine) });

      setHistory(updatedHistory);
      setResult(res);
      setFilter('all');
      setAddedToProducts(false);
      setActiveScan({
        id,
        defaultTitle,
        title: defaultTitle,
        createdAt,
        isLiveImage: !!useImage,
      });
      setTitleInput('');
    } catch (e) {
      if (e.code === 'IMAGE_OFFLINE') {
        Alert.alert(
          'Görsel Analizi Kullanılamıyor',
          'Görsel analiz için internet ve bir Gemini API anahtarı gerekiyor. Bunun yerine içerik listesini "Metin / Örnek" bölümüne yapıştırabilir veya örnek listeyi deneyebilirsin.',
          [
            { text: 'Tamam', style: 'cancel' },
            {
              text: 'Metin Moduna Geç',
              onPress: () => {
                setMode('text');
                if (!text.trim()) setText(SAMPLE_INGREDIENTS);
              },
            },
          ]
        );
      } else {
        Alert.alert('Hata', 'Analiz sırasında bir sorun oluştu. Lütfen tekrar dene.');
      }
    } finally {
      setLoading(false);
    }
  };

  const saveProductTitle = async (rawValue) => {
    if (!activeScan) return;
    const trimmed = String(rawValue ?? titleInput).trim();
    const nextTitle = trimmed || activeScan.defaultTitle;
    if (nextTitle === activeScan.title) return;
    const updated = await updateScanHistoryTitle(activeScan.id, nextTitle);
    setHistory(updated);
    setActiveScan((prev) => (prev ? { ...prev, title: nextTitle } : prev));
  };

  const openHistoryItem = async (entry) => {
    const defaultTitle = buildDefaultTitle(entry.result, entry.createdAt);
    const [groups, rawRoutines] = await Promise.all([getGroups(), getRoutines()]);
    setRoutineData({ groups, routines: rawRoutines.map(normalizeRoutine) });
    setResult(entry.result);
    setFilter('all');
    setAddedToProducts(false);
    setActiveScan({
      id: entry.id,
      defaultTitle,
      title: entry.title,
      createdAt: entry.createdAt,
      isLiveImage: false,
    });
    setTitleInput(entry.title === defaultTitle ? '' : entry.title);
    setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 60);
  };

  const handleDeleteHistory = async (entry) => {
    const updated = await deleteScanHistoryItem(entry.id);
    setHistory(updated);
    if (activeScan?.id === entry.id) {
      setActiveScan(null);
    }
  };

  const handleClearHistory = () => {
    Alert.alert(
      'Tarama Geçmişini Temizle',
      'Kayıtlı tüm son taramalar silinsin mi?',
      [
        { text: 'İptal', style: 'cancel' },
        {
          text: 'Temizle',
          style: 'destructive',
          onPress: async () => {
            await clearScanHistory();
            setHistory([]);
            setActiveScan(null);
          },
        },
      ]
    );
  };

  const openAddProductModal = async () => {
    if (!result || addedToProducts) return;
    await saveProductTitle(titleInput);
    const initialName = titleInput.trim() || activeScan?.title || '';
    setProdForm({
      name: initialName,
      category: guessCategory(initialName, result.items),
      status: 'active',
      note: '',
    });
    setProdError('');
    setAddProdVisible(true);
  };

  const handleSaveToProducts = async () => {
    const cleanName = prodForm.name.trim();
    if (!cleanName) {
      setProdError('Lütfen ürün adını gir.');
      return;
    }
    const existing = await getUserProducts();
    const scanSummary = `${result?.overallStatus || 'Analiz'}${
      result?.summary ? ` — ${result.summary}` : ''
    }`;
    const ingredients = (result?.items || []).map((i) => i.name).filter(Boolean);
    const newProduct = {
      id: `prod_${Date.now()}`,
      name: cleanName,
      category: prodForm.category,
      status: prodForm.status,
      note: prodForm.note.trim(),
      // Base64 kesinlikle kaydedilmez; yalnızca canlı fotoğraf seçildiyse yerel dosya URI'si saklanır
      imageUri: activeScan?.isLiveImage && image?.uri ? image.uri : null,
      createdAt: Date.now(),
      scanSummary,
      ingredients,
    };
    await saveUserProducts([newProduct, ...existing]);
    setAddedToProducts(true);
    setAddProdVisible(false);
  };

  const handleAskAi = async () => {
    if (!result) return;
    await saveProductTitle(titleInput);
    const displayTitle = titleInput.trim() || activeScan?.title || '';
    const items = result.items || [];
    const riskyNames = items
      .filter((i) => isRiskyItem(i) || isPoreOrFungalItem(i))
      .map((i) => i.name);
    const firstNames = items.slice(0, 5).map((i) => i.name);
    const highlights = [...new Set([...firstNames, ...riskyNames])].slice(0, 8).join(', ');
    const autoPrompt = `Az önce taradığım ürün (${
      displayTitle || 'bu ürün'
    }) genel durumu '${result.overallStatus}', öne çıkan içerikler: ${
      highlights || 'belirtilmedi'
    }. Bu ürünü mevcut sabah/akşam rutinime hangi gün ve sıraya ekleyebilirim, çakışma olur mu?`;

    navigation?.navigate('Cilt Asistanı', { autoPrompt });
  };

  const status = result
    ? STATUS_STYLE[result.overallStatus] ?? STATUS_STYLE['Dikkatli Kullanılmalı']
    : null;

  const { allItems, riskyItems, poreItems, filteredItems } = useMemo(() => {
    const items = result?.items || [];
    const risky = items.filter(isRiskyItem);
    const pore = items.filter(isPoreOrFungalItem);
    const shown = filter === 'risky' ? risky : filter === 'pore' ? pore : items;
    return { allItems: items, riskyItems: risky, poreItems: pore, filteredItems: shown };
  }, [result, filter]);

  const compatibility = useMemo(
    () => computeRoutineCompatibility(result, routineData.groups, routineData.routines),
    [result, routineData]
  );

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.container}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.selectRow}>
        <TouchableOpacity
          style={[styles.selectBtn, loading && styles.selectBtnDisabled]}
          onPress={pickCamera}
          disabled={loading}
        >
          <Ionicons name="camera-outline" size={22} color={COLORS.primary} />
          <Text style={styles.selectText}>Kamerayla Çek</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.selectBtn, loading && styles.selectBtnDisabled]}
          onPress={pickGallery}
          disabled={loading}
        >
          <Ionicons name="images-outline" size={22} color={COLORS.primary} />
          <Text style={styles.selectText}>Galeriden Seç</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.selectBtn,
            mode === 'text' && styles.selectBtnOn,
            loading && styles.selectBtnDisabled,
          ]}
          onPress={showTextMode}
          disabled={loading}
        >
          <Ionicons name="document-text-outline" size={22} color={COLORS.primary} />
          <Text style={styles.selectText}>Metin / Örnek</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.card}>
        {mode === 'image' && image ? (
          <>
            <Image source={{ uri: image.uri }} style={styles.preview} resizeMode="cover" />
            {!hasApiKey() && (
              <Text style={styles.hint}>
                Görsel analiz için API anahtarı gerekir. Anahtar yoksa metin modunu kullanabilirsin.
              </Text>
            )}
          </>
        ) : (
          <>
            <Text style={styles.cardTitle}>İçerik Listesi</Text>
            <TextInput
              style={styles.textArea}
              multiline
              placeholder="Ürün arkasındaki içerik listesini buraya yapıştır (virgülle ayrılmış)..."
              placeholderTextColor={COLORS.textSecondary}
              value={text}
              onChangeText={setText}
            />
            <TouchableOpacity style={styles.sampleBtn} onPress={() => setText(SAMPLE_INGREDIENTS)}>
              <Text style={styles.sampleText}>Örnek İçerik Listesi Doldur</Text>
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity style={styles.analyzeBtn} onPress={analyze} disabled={loading}>
          {loading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.analyzeText}>Analiz Et</Text>
          )}
        </TouchableOpacity>
        {loading && (
          <Text style={styles.loadingHint}>
            İçerik etiketi analiz ediliyor, fotoğraf taraması birkaç saniye sürebilir...
          </Text>
        )}
      </View>

      {result ? (
        <View style={{ marginTop: 16 }}>
          <View style={styles.resultTopRow}>
            {result.isOffline ? (
              <View style={styles.offlineTag}>
                <Ionicons name="cloud-offline-outline" size={14} color={COLORS.textSecondary} />
                <Text style={styles.offlineText}>Çevrimdışı Sözlük Modu</Text>
              </View>
            ) : (
              <View />
            )}
            <TouchableOpacity style={styles.historyBackBtn} onPress={clearResult}>
              <Ionicons name="time-outline" size={15} color={COLORS.primary} />
              <Text style={styles.historyBackText}>Son Taramalar ({history.length})</Text>
            </TouchableOpacity>
          </View>

          {activeScan && (
            <View style={styles.titleEditRow}>
              <Ionicons name="pricetag-outline" size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.titleInput}
                placeholder="Ürün adı ekle..."
                placeholderTextColor={COLORS.textSecondary}
                value={titleInput}
                onChangeText={setTitleInput}
                onBlur={() => saveProductTitle(titleInput)}
                onSubmitEditing={() => saveProductTitle(titleInput)}
                returnKeyType="done"
                maxLength={60}
              />
            </View>
          )}

          <View style={[styles.statusCard, { backgroundColor: status.bg }]}>
            <View style={styles.statusHeader}>
              <Ionicons name={status.icon} size={24} color={status.fg} />
              <Text style={[styles.statusTitle, { color: status.fg }]}>{result.overallStatus}</Text>
            </View>
            <Text style={styles.summary}>{result.summary}</Text>
          </View>

          {/* Anlık yerel rutin uyum kartı (0 API) + AI köprüsü */}
          <View
            style={[
              styles.compatCard,
              compatibility.hasAnyRoutine &&
                (compatibility.conflicts.length > 0
                  ? styles.compatCardWarn
                  : styles.compatCardSafe),
            ]}
          >
            {compatibility.hasAnyRoutine &&
              (compatibility.conflicts.length > 0 ? (
                <View style={{ marginBottom: 12 }}>
                  {compatibility.conflicts.map((c) => (
                    <Text key={c.key} style={styles.compatWarnText}>
                      ⚠️ Mevcut rutinindeki {c.routineActiveName} ile çakışabilecek aktif (
                      {c.scannedActiveName}) içeriyor.
                    </Text>
                  ))}
                </View>
              ) : (
                <Text style={styles.compatSafeText}>
                  ✓ Mevcut rutinlerinle aktif çakışması görünmüyor.
                </Text>
              ))}

            <TouchableOpacity
              style={[styles.addProdBtn, addedToProducts && styles.addProdBtnDone]}
              onPress={openAddProductModal}
              disabled={addedToProducts}
            >
              <Text style={[styles.addProdText, addedToProducts && styles.addProdTextDone]}>
                {addedToProducts ? '✓ Ürünlerime Eklendi' : '+ Ürünlerime Ekle'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.aiBridgeBtn} onPress={handleAskAi}>
              <Text style={styles.aiBridgeText}>✨ AI'a Sor / Rutine Ekle</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.trapCard}>
            <Text style={styles.trapTitle}>🎯 Pazarlama Tuzağı Analizi</Text>
            <Text style={styles.trapText}>{result.marketingTrap}</Text>
          </View>

          <Text style={styles.sectionTitle}>İçerik Detayları ({allItems.length})</Text>

          {/* 3'lü riskli içerik filtresi */}
          <View style={styles.filterRow}>
            {[
              { id: 'all', label: `Tümü (${allItems.length})` },
              { id: 'risky', label: `Riskliler (${riskyItems.length})` },
              { id: 'pore', label: `Gözenek / Fungal (${poreItems.length})` },
            ].map((tab) => {
              const on = filter === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.filterChip, on && styles.filterChipOn]}
                  onPress={() => setFilter(tab.id)}
                >
                  <Text style={[styles.filterChipText, on && styles.filterChipTextOn]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {filteredItems.length === 0 ? (
            <View style={styles.emptyFilterBox}>
              <Text style={styles.emptyFilterText}>Bu kategoride riskli içerik bulunamadı.</Text>
            </View>
          ) : (
            filteredItems.map((item, idx) => (
              <ItemCard key={`${item.name}-${idx}`} item={item} />
            ))
          )}
        </View>
      ) : (
        history.length > 0 && (
          <View style={{ marginTop: 20 }}>
            <View style={styles.historyHeaderRow}>
              <Text style={styles.historyHeader}>Son Taramalar ({history.length})</Text>
              <TouchableOpacity onPress={handleClearHistory} hitSlop={8}>
                <Text style={styles.historyClearText}>Temizle</Text>
              </TouchableOpacity>
            </View>
            {history.map((entry) => {
              const st =
                STATUS_STYLE[entry.result?.overallStatus] ?? STATUS_STYLE['Dikkatli Kullanılmalı'];
              return (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.historyRow}
                  activeOpacity={0.75}
                  onPress={() => openHistoryItem(entry)}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={styles.historyTitle} numberOfLines={1}>
                      {entry.title}
                    </Text>
                    <View style={styles.historyMetaRow}>
                      <View style={[styles.historyStatusPill, { backgroundColor: st.bg }]}>
                        <Text style={[styles.historyStatusText, { color: st.fg }]}>
                          {entry.result?.overallStatus}
                        </Text>
                      </View>
                      <Text style={styles.historyMeta}>
                        {formatShortDate(entry.createdAt)} • {entry.result?.items?.length || 0} içerik
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDeleteHistory(entry)}
                    hitSlop={10}
                    accessibilityLabel="Taramayı sil"
                  >
                    <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        )
      )}

      {/* Tarama sonucunu Ürünlerim'e ekleme modalı */}
      <Modal
        visible={addProdVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setAddProdVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Ürünlerime Ekle</Text>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <Text style={styles.modalLabel}>Ürün Adı</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Ürün adı"
                placeholderTextColor={COLORS.textSecondary}
                value={prodForm.name}
                onChangeText={(t) => setProdForm((f) => ({ ...f, name: t }))}
                maxLength={80}
              />

              <Text style={styles.modalLabel}>Kategori</Text>
              <View style={styles.modalWrap}>
                {PRODUCT_CATEGORIES.map((cat) => {
                  const on = prodForm.category === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.modalChip, on && styles.modalChipOn]}
                      onPress={() => setProdForm((f) => ({ ...f, category: cat }))}
                    >
                      <Text style={[styles.modalChipText, on && styles.modalChipTextOn]}>
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.modalLabel}>Durum</Text>
              <View style={styles.modalWrap}>
                {[
                  { id: 'active', label: 'Aktif' },
                  { id: 'passive', label: 'Pasif' },
                ].map((opt) => {
                  const on = prodForm.status === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[styles.modalChip, on && styles.modalChipOn]}
                      onPress={() => setProdForm((f) => ({ ...f, status: opt.id }))}
                    >
                      <Text style={[styles.modalChipText, on && styles.modalChipTextOn]}>
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.modalLabel}>Kısa Not (isteğe bağlı)</Text>
              <TextInput
                style={[styles.modalInput, styles.modalNoteInput]}
                placeholder="ör. Akşamları kullanıyorum, hassasiyet yapmadı..."
                placeholderTextColor={COLORS.textSecondary}
                multiline
                maxLength={200}
                value={prodForm.note}
                onChangeText={(t) => setProdForm((f) => ({ ...f, note: t }))}
              />

              {!!prodError && <Text style={styles.modalError}>{prodError}</Text>}
            </ScrollView>

            <View style={styles.modalInfoBadge}>
              <Text style={styles.modalInfoText}>
                ✓ Taranan {result?.items?.length || 0} içerik ve analiz özeti ürünle birlikte
                kaydedilecek.
              </Text>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnGhost]}
                onPress={() => setAddProdVisible(false)}
              >
                <Text style={styles.modalBtnGhostText}>Vazgeç</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.modalBtnPrimary]}
                onPress={handleSaveToProducts}
              >
                <Text style={styles.modalBtnPrimaryText}>Kaydet</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  selectRow: { flexDirection: 'row', marginBottom: 16 },
  selectBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    marginHorizontal: 4,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  selectBtnOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  selectBtnDisabled: { opacity: 0.5 },
  selectText: { fontSize: 12, fontWeight: '600', color: COLORS.text, marginTop: 4 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginBottom: 10 },
  textArea: {
    minHeight: 120,
    textAlignVertical: 'top',
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: COLORS.text,
  },
  sampleBtn: {
    alignSelf: 'flex-start',
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: COLORS.primaryLight,
  },
  sampleText: { color: COLORS.primary, fontWeight: '600', fontSize: 13 },
  preview: { width: '100%', height: 200, borderRadius: 12, backgroundColor: COLORS.background },
  hint: { marginTop: 10, fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 },
  analyzeBtn: {
    marginTop: 16,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  analyzeText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  loadingHint: {
    marginTop: 10,
    textAlign: 'center',
    fontSize: 12,
    color: COLORS.textSecondary,
    lineHeight: 18,
  },
  resultTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  offlineTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  offlineText: { marginLeft: 4, fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  historyBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  historyBackText: { marginLeft: 4, fontSize: 12, fontWeight: '700', color: COLORS.primary },
  titleEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  titleInput: {
    flex: 1,
    paddingVertical: 10,
    marginLeft: 8,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
  },
  statusCard: { borderRadius: 16, padding: 16 },
  statusHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  statusTitle: { marginLeft: 8, fontSize: 18, fontWeight: '800' },
  summary: { fontSize: 14, color: COLORS.text, lineHeight: 20 },
  compatCard: {
    marginTop: 12,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  compatCardWarn: {
    backgroundColor: COLORS.warningLight,
    borderColor: COLORS.warning,
  },
  compatCardSafe: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  compatWarnText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text,
    lineHeight: 19,
    marginBottom: 4,
  },
  compatSafeText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
    marginBottom: 12,
    lineHeight: 19,
  },
  addProdBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 8,
  },
  addProdBtnDone: {
    backgroundColor: COLORS.primaryLight,
    borderColor: COLORS.primary,
  },
  addProdText: { color: COLORS.primary, fontSize: 14, fontWeight: '700' },
  addProdTextDone: { color: COLORS.primary },
  aiBridgeBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  aiBridgeText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  trapCard: {
    marginTop: 12,
    backgroundColor: COLORS.warningLight,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.warning,
    padding: 16,
  },
  trapTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 6 },
  trapText: { fontSize: 13, color: COLORS.text, lineHeight: 19 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, marginTop: 20, marginBottom: 10 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    marginRight: 8,
    marginBottom: 8,
  },
  filterChipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterChipText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  filterChipTextOn: { color: '#FFFFFF', fontWeight: '700' },
  emptyFilterBox: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    alignItems: 'center',
  },
  emptyFilterText: { fontSize: 13, color: COLORS.textSecondary, textAlign: 'center' },
  itemCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 10,
  },
  itemName: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  itemRole: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, marginRight: 6, marginBottom: 4 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  itemWarning: { marginTop: 6, fontSize: 12, color: COLORS.danger, lineHeight: 17 },
  itemBenefit: { marginTop: 6, fontSize: 12, color: COLORS.primary, fontWeight: '500', lineHeight: 17 },
  historyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  historyHeader: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  historyClearText: { fontSize: 13, fontWeight: '700', color: COLORS.danger },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 10,
  },
  historyTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  historyMetaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, flexWrap: 'wrap' },
  historyStatusPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, marginRight: 8 },
  historyStatusText: { fontSize: 11, fontWeight: '700' },
  historyMeta: { fontSize: 12, color: COLORS.textSecondary },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '90%',
  },
  modalTitle: { fontSize: 19, fontWeight: '700', color: COLORS.text, marginBottom: 4 },
  modalLabel: { fontSize: 13, fontWeight: '600', color: COLORS.text, marginTop: 12, marginBottom: 8 },
  modalInput: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: COLORS.text,
  },
  modalNoteInput: { minHeight: 68, textAlignVertical: 'top' },
  modalWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  modalChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.background,
    marginRight: 8,
    marginBottom: 8,
  },
  modalChipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  modalChipText: { fontSize: 13, color: COLORS.text },
  modalChipTextOn: { color: '#FFFFFF', fontWeight: '600' },
  modalError: { marginTop: 10, fontSize: 13, color: COLORS.danger },
  modalInfoBadge: {
    marginTop: 12,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  modalInfoText: { fontSize: 12, fontWeight: '600', color: COLORS.primary, lineHeight: 17 },
  modalActions: { flexDirection: 'row', marginTop: 12 },
  modalBtn: { flex: 1, paddingVertical: 13, borderRadius: 14, alignItems: 'center' },
  modalBtnGhost: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 8,
  },
  modalBtnGhostText: { color: COLORS.textSecondary, fontWeight: '600' },
  modalBtnPrimary: { backgroundColor: COLORS.primary, marginLeft: 8 },
  modalBtnPrimaryText: { color: '#FFFFFF', fontWeight: '700' },
});
