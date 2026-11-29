import AsyncStorage from '@react-native-async-storage/async-storage';
import db from '../data/ingredientsDb.json';

const STATUSES = ['Güvenli', 'Dikkatli Kullanýlmalý', 'Yüksek Risk'];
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

/* -------------------- Hýzlý Yerel Sözlük Ýndeksi -------------------- */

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
    if (e.comedogenic >= 4) w.push('Gözenek týkama riski yüksek.');
    else if (e.comedogenic === 3) w.push('Komedojenik olabilir.');
    if (!e.fungalSafe) w.push('Mantar aknesi (Malassezia) riski.');
    if (e.safety >= 6) w.push('Hassas ciltlerde tahriþ / alerji riski.');
    else if (e.safety >= 4) w.push('Hassas ciltlerde dikkatli kullanýlmalý.');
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
    if (items.length < 6) {
        return 'Liste kýsa olduðu için baþtaki (baz/etkin) ve sondaki (eser miktar) içerikleri karþýlaþtýrmak anlamlý deðil. Etiketlerde içerikler çoktan aza sýralanýr; ilk maddeler formülün asýl gövdesidir.';
    }
    const top = items.slice(0, 5).map((i) => i.name).join(', ');
    const tail = items.slice(-3).map((i) => i.name).join(', ');
    const tailKnown = items.slice(-3).filter((i) => i.role !== 'Sözlükte bulunamadý');
    const tailNote = tailKnown.length
        ? ` Sondaki "${tailKnown.map((i) => i.name).join(', ')}" gibi içerikler eser miktardadýr; ambalajda öne çýkarýlsa bile etkisi sýnýrlý olabilir.`
        : ' Sondaki içerikler eser miktardadýr; ambalajdaki iddialar bu maddelere dayanýyorsa etkisi sýnýrlý olabilir.';
    return `Etiketlerde içerikler çoktan aza sýralanýr. Gerçek baz ve etkin aktifler: ${top}. Eser miktar / pazarlama içerikleri: ${tail}.${tailNote}`;
};

/* ------------------------- Cihaz Ýçi Önbellek ------------------------- */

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
        // Önbellek hatasý ana akýþý bozmaz
    }
};

/* ------------------------- Çevrimdýþý Analiz ------------------------- */

const analyzeOffline = (text) => {
    const names = parseIngredients(text);
    const items = names.map((name) => {
        const hit = findInDb(name);
        if (!hit) {
            return {
                name,
                role: 'Sözlükte bulunamadý',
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
    const known = items.filter((i) => i.role !== 'Sözlükte bulunamadý').length;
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
    if (keys.length === 0) throw new Error('API anahtarý bulunamadý');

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
                    console.log(`Tarayýcý geçiþ (${model} | Anahtar #${kIdx + 1}): HTTP ${response.status}`);
                    continue;
                }
                const data = await response.json();
                const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('') ?? '';
                return extractJsonObject(out);
            } catch (e) {
                console.log(`Tarayýcý geçiþ (${model} | Anahtar #${kIdx + 1}): ${e?.message}`);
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
    role: String(i?.role ?? 'Kozmetik Bileþen'),
    comedogenic: clamp(i?.comedogenic, 0, 5, 0),
    safety: clamp(i?.safety, 1, 10, 1),
    fungalSafe: i?.fungalSafe !== false,
    warning: i?.warning ? String(i.warning) : null,
});

const FULL_IMAGE_PROMPT = `Sen bir kozmetik içerik (INCI) analiz uzmanýsýn. Verilen ürün etiketindeki tüm içerikleri sýrasýyla analiz et.
SADECE saf JSON döndür; markdown, kod bloðu veya ek açýklama ekleme. Þu JSON formatýnda, Türkçe yanýt ver:
{
  "overallStatus": "Güvenli" | "Dikkatli Kullanýlmalý" | "Yüksek Risk",
  "summary": "2 cümlelik net Türkçe özet",
  "marketingTrap": "Ýçerikler çoktan aza sýralanýr. Ýlk 5 maddeyi (Gerçek Baz ve Etkin Aktifler) son sýradaki maddelerle (Eser Miktar / Pazarlama Ýçerikleri) karþýlaþtýran Türkçe yorum",
  "items": [{ "name": string, "role": "kýsa rol", "comedogenic": 0-5 tam sayý, "safety": 1-10 tam sayý (10 en riskli), "fungalSafe": boolean, "warning": "kýsa uyarý veya null" }]
}
Listedeki sýrayý koru.`;

const analyzeHybridText = async (cleanText) => {
    const names = parseIngredients(cleanText);
    if (names.length === 0) throw new Error('Boþ içerik listesi');

    const cacheId = names.map(normalizeKey).join('|');
    const cached = await getCachedScan(cacheId);
    if (cached) {
        console.log('Tarayýcý: Önbellekten 0 ms sürede getirildi.');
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

    const hybridPrompt = `Sen bir kozmetik içerik (INCI) analiz uzmanýsýn.
Aþaðýda bir ürünün TAM içerik listesi (çoktan aza doðru) verilmiþtir.
SADECE saf JSON döndür; markdown veya ek açýklama yazma.

TAM LÝSTE (Özet ve Pazarlama Tuzaðý yorumu için tüm sýrayý dikkate al):
${names.join(', ')}

${unknownNamesList.length > 0
            ? `DETAYLI PUANLANACAK BÝLÝNMEYEN MADDELER (SADECE bu listedekileri "unknownItems" dizisine ekle, diðerlerini yazma):
${unknownNamesList.join(', ')}`
            : 'Bilinmeyen madde yok; "unknownItems" dizisini boþ [] döndür.'
        }

Ýstenen JSON formatý (Türkçe):
{
  "overallStatus": "Güvenli" | "Dikkatli Kullanýlmalý" | "Yüksek Risk",
  "summary": "2 cümlelik net Türkçe özet",
  "marketingTrap": "Ýçerikler çoktan aza sýralanýr. Ýlk 5 madde (Gerçek Baz ve Etkin Aktifler) ile son sýradaki maddeleri (Eser Miktar / Pazarlama Ýçerikleri) karþýlaþtýran keskin Türkçe yorum",
  "unknownItems": [{ "name": "orijinal madde adý", "role": "kýsa rol", "comedogenic": 0-5, "safety": 1-10 (10 en riskli), "fungalSafe": boolean, "warning": "kýsa uyarý veya null" }]
}`;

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
                role: 'Kozmetik Bileþen',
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
    const parts = [{ text: FULL_IMAGE_PROMPT }];
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: base64 } });
    if (text) parts.push({ text: `Ek metin:\n${text}` });

    const raw = await callGeminiJson(parts, true);
    const items = (Array.isArray(raw?.items) ? raw.items : []).map((i) => normalizeItem(i));
    if (items.length === 0) throw new Error('Boþ sonuç');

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
            console.warn('Gemini analizi baþarýsýz, çevrimdýþý moda geçiliyor:', e?.message);
        }
    }

    if (cleanText) return analyzeOffline(cleanText);

    const err = new Error('IMAGE_OFFLINE');
    err.code = 'IMAGE_OFFLINE';
    throw err;
};