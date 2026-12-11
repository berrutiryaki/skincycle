import AsyncStorage from '@react-native-async-storage/async-storage';
import db from '../data/ingredientsDb.json';
import { getSkinProfile } from './storageService';

const STATUSES = ['Güvenli', 'Dikkatli Kullanılmalı', 'Yüksek Risk'];
const SCAN_CACHE_KEY = '@skincycle_scan_cache_v1';

export const SAMPLE_INGREDIENTS =
    'Aqua, Niacinamide, Glycerin, Salicylic Acid, Centella Asiatica Extract, Sodium Hyaluronate, Isopropyl Myristate, Phenoxyethanol, Parfum';

const getApiKeys = () => {
    const rawCombined = [
        process.env.EXPO_PUBLIC_GEMINI_API_KEYS || '',
        process.env.EXPO_PUBLIC_GEMINI_API_KEY || '',
    ].join(',');

    return [
        ...new Set(
            rawCombined
                .split(/[,;\s]+/)
                .map((k) => k.trim())
                .filter(Boolean)
        ),
    ];
};

export const hasApiKey = () => getApiKeys().length > 0;

/* -------------------- Hızlı Yerel Sözlük İndeksi -------------------- */

const normalizeKey = (str) =>
    String(str ?? '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

const DB_MAP = new Map();
for (const entry of db.ingredients) {
    DB_MAP.set(normalizeKey(entry.name), entry);
    if (Array.isArray(entry.aliases)) {
        for (const alias of entry.aliases) {
            DB_MAP.set(normalizeKey(alias), entry);
        }
    }
}

const parseIngredients = (text) =>
    text
        .replace(/^\s*(ingredients|içindekiler|içerik)\s*:/i, '')
        .split(/[,;\n]+/)
        .map((s) => s.replace(/\.$/, '').trim())
        .filter(Boolean);

const findInDb = (rawName) => {
    const full = normalizeKey(rawName);
    if (DB_MAP.has(full)) return DB_MAP.get(full);

    const noPercent = full.replace(/\s*\d+(\.\d+)?\s*%/g, '').trim();
    if (DB_MAP.has(noPercent)) return DB_MAP.get(noPercent);

    const withoutParens = noPercent.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    if (DB_MAP.has(withoutParens)) return DB_MAP.get(withoutParens);

    const parenMatch = noPercent.match(/\(([^)]+)\)/);
    if (parenMatch) {
        const inside = normalizeKey(parenMatch[1]);
        if (DB_MAP.has(inside)) return DB_MAP.get(inside);
    }

    return null;
};

const buildWarning = (e) => {
    const w = [];
    if (e.comedogenic >= 4) w.push('Gözenek tıkama riski yüksek.');
    else if (e.comedogenic === 3) w.push('Komedojenik olabilir.');
    if (!e.fungalSafe) w.push('Mantar aknesi (Malassezia) riski.');
    if (e.safety >= 6) w.push('Hassas ciltlerde tahriş / alerji riski.');
    else if (e.safety >= 4) w.push('Hassas ciltlerde dikkatli kullanılmalı.');
    return w.length ? w.join(' ') : null;
};

const toItemFromDb = (originalName, hit) => {
    const base = {
        name: originalName,
        role: hit.role,
        comedogenic: hit.comedogenic,
        safety: hit.safety,
        fungalSafe: hit.fungalSafe,
    };
    return { ...base, warning: buildWarning(base) };
};

const computeStatus = (items) => {
    const maxSafety = Math.max(0, ...items.map((i) => i.safety));
    const maxCom = Math.max(0, ...items.map((i) => i.comedogenic));
    const fungalBad = items.some((i) => !i.fungalSafe);
    if (maxSafety >= 7 || maxCom >= 5) return STATUSES[2];
    if (maxSafety >= 4 || maxCom >= 3 || fungalBad) return STATUSES[1];
    return STATUSES[0];
};

const buildMarketingTrap = (items) => {
    if (items.length < 4) {
        return 'İçerik listesi oldukça sade; baz ve ana aktifler doğrudan formülün temelini oluşturuyor.';
    }
    const top = items.slice(0, 4).map((i) => i.name).join(', ');
    const irritants = items
        .filter((i) => i.safety >= 5)
        .map((i) => i.name)
        .slice(0, 3);
    const baseNote = irritants.length
        ? ` Formül bazında ${irritants.join(', ')} gibi hassasiyet yaratabilecek bileşenler bulunduğu için nemlendirici desteğiyle birlikte değerlendirilmesi önerilir.`
        : ' Baz ve çözücü yapısı dengeli görünüyor; düşük oranda etkili aktiflerin listenin ortasında veya sonunda yer alması kozmetik kimyası açısından normaldir.';
    return `Formülün taşıyıcı gövdesi ${top} üzerine kurulu.${baseNote}`;
};

/* ------------------------- Cihaz İçi Önbellek ------------------------- */

const getCachedScan = async (cacheId) => {
    try {
        const raw = await AsyncStorage.getItem(SCAN_CACHE_KEY);
        if (!raw) return null;
        const cache = JSON.parse(raw);
        return cache[cacheId] || null;
    } catch {
        return null;
    }
};

const setCachedScan = async (cacheId, result) => {
    try {
        const raw = await AsyncStorage.getItem(SCAN_CACHE_KEY);
        const cache = raw ? JSON.parse(raw) : {};
        const keys = Object.keys(cache);
        if (keys.length >= 30) delete cache[keys[0]];
        cache[cacheId] = result;
        await AsyncStorage.setItem(SCAN_CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Önbellek hatası ana akışı bozmaz
    }
};

/* ------------------------- Çevrimdışı Analiz ------------------------- */

const analyzeOffline = (text) => {
    const names = parseIngredients(text);
    const items = names.map((name) => {
        const hit = findInDb(name);
        if (!hit) {
            return {
                name,
                role: 'Sözlükte bulunamadı',
                comedogenic: 0,
                safety: 1,
                fungalSafe: true,
                warning: null,
            };
        }
        return toItemFromDb(name, hit);
    });

    const overallStatus = computeStatus(items);
    const flagged = items.filter((i) => i.warning).map((i) => i.name);
    const known = items.filter((i) => i.role !== 'Sözlükte bulunamadı').length;
    const summary = `${items.length} içerikten ${known} tanesi yerel sözlükte bulundu. ${flagged.length
            ? `Dikkat edilmesi gerekenler: ${flagged.slice(0, 5).join(', ')}.`
            : 'Sözlükte riskli bir içerik tespit edilmedi.'
        }`;

    return { overallStatus, summary, marketingTrap: buildMarketingTrap(items), items, isOffline: true };
};

/* ---------------- Çoklu Anahtar + Çoklu Model Motoru ---------------- */

const TEXT_MODELS = [
    'models/gemini-3-flash-preview',
    'models/gemini-3.5-flash-lite',
    'models/gemini-3.5-flash',
    'models/gemini-3.7-flash',
    'models/gemma-4-31b-it',
    'models/gemma-4-26b-a4b-it',
];

const VISION_MODELS = [
    'models/gemini-3-flash-preview',
    'models/gemini-3.5-flash-lite',
    'models/gemini-3.5-flash',
    'models/gemini-3.7-flash',
];

let keyRoundRobin = 0;

const extractJsonObject = (rawText) => {
    const cleaned = String(rawText ?? '').replace(/```json|```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    return JSON.parse(match ? match[0] : cleaned);
};

const callGeminiJson = async (parts, isVision = false) => {
    const keys = getApiKeys();
    if (keys.length === 0) throw new Error('API anahtarı bulunamadı');

    const models = isVision ? VISION_MODELS : TEXT_MODELS;
    const startIdx = keyRoundRobin % keys.length;
    keyRoundRobin += 1;

    const orderedKeys = [...keys.slice(startIdx), ...keys.slice(0, startIdx)];
    const requestBody = JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.2 },
    });

    for (const model of models) {
        for (let kIdx = 0; kIdx < orderedKeys.length; kIdx += 1) {
            const apiKey = orderedKeys[kIdx];
            const url =
                'https' + '://generativelanguage.googleapis.com/v1beta/' +
                model +
                ':generateContent?key=' +
                encodeURIComponent(apiKey);

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 30000);
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    signal: controller.signal,
                    headers: { 'Content-Type': 'application/json' },
                    body: requestBody,
                });
                if (!response.ok) {
                    console.log(`Tarayıcı geçiş (${model} | Anahtar #${kIdx + 1}): HTTP ${response.status}`);
                    continue;
                }
                const data = await response.json();
                const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '';
                return extractJsonObject(out);
            } catch (e) {
                console.log(`Tarayıcı geçiş (${model} | Anahtar #${kIdx + 1}): ${e?.message}`);
            } finally {
                clearTimeout(timer);
            }
        }
    }

    throw new Error('Tüm anahtar ve model havuzu tükendi');
};

const clamp = (v, min, max, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

const normalizeItem = (i, fallbackName = '?') => ({
    name: String(i?.name ?? fallbackName),
    role: String(i?.role ?? 'Kozmetik Bileşen'),
    comedogenic: clamp(i?.comedogenic, 0, 5, 0),
    safety: clamp(i?.safety, 1, 10, 1),
    fungalSafe: i?.fungalSafe !== false,
    warning: i?.warning ? String(i.warning) : null,
});

const FORMULATION_LOGIC_RULE = `"marketingTrap" alanı kuralları (Formülasyon Mantığı):
- Ürünün formülasyon mantığını 2 kısa, net Türkçe cümlede değerlendir.
- Su, gliserin veya çözücülerin ilk 5 sırada olmasını ASLA olumsuzluk veya pazarlama tuzağı gibi sunma (tonik, serum ve kremlerde bu tamamen normaldir).
- Düşük oranlarda bile etkili olan veya yasal üst sınırı düşük olan içeriklerin (BHA/Salisilik Asit maks. %2, Retinol %0.1-1, Çay Ağacı Yağı, Peptitler, Hyaluronik Asit, antioksidan stabilizatör olarak eklenen eser miktardaki C/E vitamini) listenin ortasında veya sonunda olmasını normal kabul et; bunlara asla "eser miktarda / tuzak" deme.
- Bunun yerine formülün bazının (kurutucu alkol, parfüm, nemlendirici ve yatıştırıcı desteği) ana aktiflerle uyumlu olup olmadığını değerlendir; yalnızca gerçekten yüksek oran gerektiren bir ana iddia maddesi koruyuculardan veya parfümden sonraya atılmışsa buna kısaca değin.`;

const FULL_IMAGE_PROMPT = `Sen bir kozmetik içerik (INCI) analiz uzmanısın. Verilen ürün etiketindeki tüm içerikleri sırasıyla analiz et.
SADECE saf JSON döndür; markdown, kod bloğu veya ek açıklama ekleme. Şu JSON formatında, Türkçe yanıt ver:
{
  "overallStatus": "Güvenli" | "Dikkatli Kullanılmalı" | "Yüksek Risk",
  "summary": "2 cümlelik net Türkçe özet",
  "marketingTrap": "Formülasyon mantığını 2 kısa Türkçe cümlede değerlendiren yorum",
  "items": [{ "name": string, "role": "kısa rol", "comedogenic": 0-5 tam sayı, "safety": 1-10 tam sayı (10 en riskli), "fungalSafe": boolean, "warning": "yalnızca gerçek risk uyarısı veya null" }]
}
${FORMULATION_LOGIC_RULE}
"warning" alanına YALNIZCA gerçek risk, tahriş, alerji, komedojenik veya kurutma uyarılarını yaz; "Bariyer onarımı için mükemmeldir" veya "Akne karşıtı stabil formdur" gibi olumlu faydaları ASLA "warning" alanına yazma (olumlu açıklamaları "role" veya genel özet içinde belirt, risk yoksa "warning": null bırak).
Listedeki sırayı koru.`;

const buildSkinProfileLine = (profile) => {
    if (!profile) return '';
    const hasType = !!profile.skinType;
    const hasConcerns = Array.isArray(profile.concerns) && profile.concerns.length > 0;
    const hasNotes = !!String(profile.notes ?? '').trim();
    if (!hasType && !hasConcerns && !hasNotes) return '';

    const skinType = profile.skinType || 'Belirtilmedi';
    const concerns = hasConcerns ? profile.concerns.join(', ') : 'Belirtilmedi';
    const notes = hasNotes ? String(profile.notes).trim() : 'Yok';
    return `Kullanıcı profili: Cilt tipi ${skinType}, hassasiyetler: ${concerns}, not: ${notes}. Özet yorumunu bu cilt tipine göre kişiselleştir.`;
};

const analyzeHybridText = async (cleanText) => {
    const names = parseIngredients(cleanText);
    if (names.length === 0) throw new Error('Boş içerik listesi');

    const skinProfile = await getSkinProfile();
    const profileLine = buildSkinProfileLine(skinProfile);
    const cacheId =
        names.map(normalizeKey).join('|') +
        (profileLine ? `::${normalizeKey(profileLine)}` : '') +
        '::fl2';
    const cached = await getCachedScan(cacheId);
    if (cached) {
        console.log('Tarayıcı: Önbellekten 0 ms sürede getirildi.');
        return { ...cached, isOffline: false };
    }

    const mergedItems = new Array(names.length);
    const unknowns = [];

    names.forEach((name, idx) => {
        const hit = findInDb(name);
        if (hit) {
            mergedItems[idx] = toItemFromDb(name, hit);
        } else {
            unknowns.push({ idx, name });
        }
    });

    const unknownNamesList = unknowns.map((u) => u.name);

    const hybridPrompt = `Sen bir kozmetik içerik (INCI) analiz uzmanısın.
Aşağıda bir ürünün TAM içerik listesi (çoktan aza doğru) verilmiştir.
SADECE saf JSON döndür; markdown veya ek açıklama yazma.${profileLine ? `\n${profileLine}` : ''}

TAM LİSTE (Özet ve Formülasyon Mantığı yorumu için tüm sırayı dikkate al):
${names.join(', ')}

${unknownNamesList.length > 0
            ? `DETAYLI PUANLANACAK BİLİNMEYEN MADDELER (SADECE bu listedekileri "unknownItems" dizisine ekle, diğerlerini yazma):
${unknownNamesList.join(', ')}`
            : 'Bilinmeyen madde yok; "unknownItems" dizisini boş [] döndür.'
        }

İstenen JSON formatı (Türkçe):
{
  "overallStatus": "Güvenli" | "Dikkatli Kullanılmalı" | "Yüksek Risk",
  "summary": "2 cümlelik net Türkçe özet",
  "marketingTrap": "Formülasyon mantığını 2 kısa Türkçe cümlede değerlendiren yorum",
  "unknownItems": [{ "name": "orijinal madde adı", "role": "kısa rol", "comedogenic": 0-5, "safety": 1-10 (10 en riskli), "fungalSafe": boolean, "warning": "yalnızca gerçek risk uyarısı veya null" }]
}
${FORMULATION_LOGIC_RULE}
"warning" alanına YALNIZCA gerçek risk, tahriş, alerji, komedojenik veya kurutma uyarılarını yaz; "Bariyer onarımı için mükemmeldir" veya "Akne karşıtı stabil formdur" gibi olumlu faydaları ASLA "warning" alanına yazma (olumlu açıklamaları "role" veya genel özet içinde belirt, risk yoksa "warning": null bırak).`;

    const raw = await callGeminiJson([{ text: hybridPrompt }], false);
    const aiItems = Array.isArray(raw?.unknownItems) ? raw.unknownItems : [];

    const aiMap = new Map();
    aiItems.forEach((item) => {
        if (item?.name) aiMap.set(normalizeKey(item.name), item);
    });

    unknowns.forEach((u, i) => {
        const matched = aiMap.get(normalizeKey(u.name)) || aiItems[i];
        mergedItems[u.idx] = matched
            ? normalizeItem({ ...matched, name: u.name }, u.name)
            : {
                name: u.name,
                role: 'Kozmetik Bileşen',
                comedogenic: 0,
                safety: 1,
                fungalSafe: true,
                warning: null,
            };
    });

    const finalResult = {
        overallStatus: STATUSES.includes(raw?.overallStatus) ? raw.overallStatus : computeStatus(mergedItems),
        summary: String(raw?.summary ?? ''),
        marketingTrap: String(raw?.marketingTrap ?? buildMarketingTrap(mergedItems)),
        items: mergedItems,
        isOffline: false,
    };

    await setCachedScan(cacheId, finalResult);
    return finalResult;
};

const analyzeImageWithGemini = async ({ base64, text }) => {
    const skinProfile = await getSkinProfile();
    const profileLine = buildSkinProfileLine(skinProfile);
    const imagePrompt = profileLine ? `${FULL_IMAGE_PROMPT}\n${profileLine}` : FULL_IMAGE_PROMPT;

    const parts = [{ text: imagePrompt }];
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: base64 } });
    if (text) parts.push({ text: `Ek metin:\n${text}` });

    const raw = await callGeminiJson(parts, true);
    const items = (Array.isArray(raw?.items) ? raw.items : []).map((i) => normalizeItem(i));
    if (items.length === 0) throw new Error('Boş sonuç');

    return {
        overallStatus: STATUSES.includes(raw?.overallStatus) ? raw.overallStatus : computeStatus(items),
        summary: String(raw?.summary ?? ''),
        marketingTrap: String(raw?.marketingTrap ?? buildMarketingTrap(items)),
        items,
        isOffline: false,
    };
};

export const analyzeIngredients = async ({ base64, text } = {}) => {
    const cleanText = (text ?? '').trim();
    if (!base64 && !cleanText) {
        const err = new Error('EMPTY_INPUT');
        err.code = 'EMPTY_INPUT';
        throw err;
    }

    if (hasApiKey()) {
        try {
            if (base64) {
                return await analyzeImageWithGemini({ base64, text: cleanText });
            }
            return await analyzeHybridText(cleanText);
        } catch (e) {
            console.warn('Gemini analizi başarısız, çevrimdışı moda geçiliyor:', e?.message);
        }
    }

    if (cleanText) return analyzeOffline(cleanText);

    const err = new Error('IMAGE_OFFLINE');
    err.code = 'IMAGE_OFFLINE';
    throw err;
};