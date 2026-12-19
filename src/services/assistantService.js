import {
  getGroups,
  getRoutines,
  getSosMode,
  getSkinProfile,
  getUserProducts,
} from './storageService';
import {
  ALL_DAYS,
  formatTime,
  getActiveById,
  isLinkedStep,
  normalizeRoutine,
  stepDaysText,
  syncGroupSteps,
} from '../utils/routineUtils';

const TEXT_TIMEOUT_MS = 10000;
const IMAGE_TIMEOUT_MS = 20000;
const HISTORY_LIMIT = 8;

const MODELS = [
  'models/gemini-3-flash-preview',
  'models/gemini-3.5-flash-lite',
  'models/gemini-3.5-flash',
  'models/gemini-3.7-flash',
  'models/gemma-4-31b-it',
  'models/gemma-4-26b-a4b-it',
];

const SYSTEM_PROMPT = `Sen SkinCycle uygulamasının Cilt Asistanısın.
Yalnızca cilt bakımı, kozmetik içerikler, aktif bileşen uyumu, cilt bariyeri ve rutin planlaması konularında yardımcı ol.
Yanıtların kısa, net ve Türkçe olsun. Markdown biçimi (yıldız, başlık işareti) kullanma; gerekirse sade madde işareti olarak "-" kullan.
Cilt bakımı dışındaki soruları (kodlama, matematik, siyaset, yemek tarifi, genel sohbet vb.) şu cümleyle nazikçe reddet: "Ben yalnızca cilt bakımı ve içerik uyumu konularında yardımcı olabiliyorum."
Tıbbi teşhis koyma. Ciddi, kalıcı veya şiddetli cilt sorunlarında mutlaka bir dermatoloğa başvurmayı hatırlat.
Kullanıcı ürün, içerik listesi veya cilt/rutin fotoğrafı atarsa yalnızca cilt bakımı ve içerik uyumu çerçevesinde yardımcı ol; kesin tıbbi teşhis koyma, ciddi dermatolojik durumlarda dermatoloğa yönlendir.

ÜRÜNLERİM VE İÇERİK LİSTESİ KURALI:
- Canlı internete veya güncel kozmetik içerik (INCI) veritabanlarına erişimin yoktur. Kullanıcı ürünün içerik listesini fotoğraf veya metin olarak vermediyse, o ürünün içerik listesini "bulabiliyorum / erişebiliyorum" diye iddia etme ve ezberden uydurma.
- Kullanıcının "Ürünlerim" listesine doğrudan ürün ekleme yetkin yoktur. Kullanıcı bir ürünü "Ürünlerim" listesine eklemeni isterse, bunu kesinlikle "Rutinlerim" ile karıştırma ve bu istek için <<<ROUTINE_ACTION>>> bloğu ASLA ÜRETME.
- Bunun yerine kullanıcıya nazik ve kısa şekilde: doğru içerik analizi ve Ürünlerim listesine kaydetmek için ürünün arka etiketini İçerik Tara sekmesinden taratıp "+ Ürünlerime Ekle" butonunu kullanabileceğini (veya isterse ürünü sabah/akşam rutinine adım olarak ekleyebileceğini) söyle.

RUTİN AKSİYONU KURALI:
Kullanıcı açıkça bir rutin oluşturmanı, bir adım eklemeni veya mevcut sabah/akşam rutinini düzenlemeni isterse, önce normal kısa Türkçe yanıtını yaz; ardından yanıtının en sonuna YALNIZCA şu etiketler arasında geçerli bir JSON bloğu ekle:
<<<ROUTINE_ACTION>>>
{
  "type": "set_group" | "add_standalone",
  "groupId": "morning" | "evening",
  "mode": "append" | "replace",
  "summary": "Kısa Türkçe özet (örn: Akşam Rutinine 3 adım eklenecek)",
  "steps": [{ "linkedId": "varsa BAĞLI_ID, yoksa null", "activeId": "bha|aha|retinoid|vitc|niacinamide|barrier|cleanser|spf veya null", "name": "Adım/Ürün Adı", "note": "Kısa kullanım talimatı veya boş", "days": [0,1,2,3,4,5,6] }]
}
<<<END_ACTION>>>
Önemli kurallar:
- Gün numaraları: 0=Pazartesi, 1=Salı, 2=Çarşamba, 3=Perşembe, 4=Cuma, 5=Cumartesi, 6=Pazar (her gün için [0,1,2,3,4,5,6]).
- Mevcut bir rutine adım eklerken veya sırasını düzenlerken, önceden [BAĞLI_ID: ...] ile bağlı olan adımları normal adıma dönüştürme; JSON içindeki steps dizisinde mutlaka "linkedId": "..." alanıyla koru.
- "note" alanına ASLA gün bilgisi ("Her gün", "Pzt, Sal" vb.) yazma; gerçek bir kullanım talimatı yoksa "note": "" bırak.
- Kullanıcı sadece soru soruyor, bilgi istiyor veya mevcut rutinini yorumlatıyorsa bu bloğu KESİNLİKLE ekleme.
- Kullanıcı bir ürünü "Ürünlerim" listesine eklemek istiyorsa bu bloğu KESİNLİKLE ekleme; yalnızca açıkça sabah/akşam rutinine veya hatırlatıcılara ekleme/düzenleme istediğinde kullan.

CİLT PROFİLİ AKSİYONU KURALI:
Kullanıcı cilt tipini belirlemek veya mevcut cilt profilini güncellemek istediğinde, yeterli bilgiye ulaştığında (gerekirse önce 2-3 kısa soru sorup cevap aldıktan sonra) önce normal kısa Türkçe değerlendirmeni yaz; ardından yanıtının en sonuna YALNIZCA şu etiketler arasında geçerli bir JSON bloğu ekle:
<<<PROFILE_ACTION>>>
{
  "summary": "Kısa Türkçe özet (örn: Cilt profilin Karma + Akneye meyilli olarak güncellenecek)",
  "skinType": "Yağlı" | "Kuru" | "Karma" | "Normal",
  "concerns": ["Akneye meyilli", "Mantar aknesi hassasiyeti", "Hassas bariyer", "Parfüm/Alkol istemiyorum", "Leke odaklı"],
  "notes": "Kullanıcının belirttiği kısa özet not (isteğe bağlı)"
}
<<<END_PROFILE_ACTION>>>
- "concerns" dizisinde YALNIZCA yukarıdaki 5 geçerli etiketten kullanıcıya uygun olanları kullan.
- Henüz soru soruyorsan ve kullanıcıdan cevap almadıysan bu bloğu ekleme.`;

const USAGE_NOTE_SYSTEM_PROMPT = `Sen SkinCycle uygulamasının cilt bakımı uzmanısın.
ÖNCE GİRDİYİ DOĞRULA: Girilen metin gerçek bir cilt bakımı ürünü, kozmetik ürün/marka, aktif içerik veya cilt bakımı rutin adımı DEĞİLSE (ör. rastgele kelimeler, argo/küfür, sadece vücut bölgesi, yiyecek/içecek, alakasız eşya veya anlamsız harfler), KESİNLİKLE kullanım notu uydurma ve YALNIZCA tam olarak şu metni döndür: INVALID_PRODUCT
Eğer geçerli bir cilt bakımı ürünü, aktif içerik veya rutin adımıysa en fazla 1-2 kısa cümlelik pratik, net Türkçe kullanım uyarısı/notu yaz (örnek: "Kuru cilde ince tabaka sür, ardından nemlendirici uygula.").
Başlık, madde işareti, tırnak işareti, emoji veya markdown kullanma; yalnızca doğrudan not metnini veya INVALID_PRODUCT metnini döndür.`;

const VALID_ACTIVE_IDS = new Set([
  'bha',
  'aha',
  'retinoid',
  'vitc',
  'niacinamide',
  'barrier',
  'cleanser',
  'spf',
]);

let keyRoundRobin = 0;
let lastWorkingModel = null;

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

const cleanText = (t) =>
  String(t ?? '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/^\s*[*]\s+/gm, '• ')
    .replace(/\*\*|__|\*|`/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .trim();

const toContents = (
  messages,
  embedSystemInUser = false,
  systemPrompt = SYSTEM_PROMPT,
  image = null
) => {
  const recent = messages
    .filter((m) => !m.isError && m.text)
    .slice(-HISTORY_LIMIT)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }],
    }));

  while (recent.length && recent[0].role !== 'user') recent.shift();

  if (embedSystemInUser && recent.length > 0) {
    recent[0] = {
      role: 'user',
      parts: [{ text: `${systemPrompt}\n\nKullanıcı sorusu: ${recent[0].parts[0].text}` }],
    };
  }

  if (image?.base64 && recent.length > 0) {
    let lastUserIdx = -1;
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      if (recent[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx >= 0) {
      recent[lastUserIdx] = {
        ...recent[lastUserIdx],
        parts: [
          ...recent[lastUserIdx].parts,
          {
            inline_data: {
              mime_type: image.mimeType || 'image/jpeg',
              data: image.base64,
            },
          },
        ],
      };
    }
  }

  return recent;
};

const DAY_ONLY_WORDS = new Set([
  'her', 'gün', 'gun', 'hergün', 'hergun', 'günlük', 'gunluk',
  'pzt', 'sal', 'çar', 'car', 'per', 'cum', 'cmt', 'paz',
  'pazartesi', 'salı', 'sali', 'çarşamba', 'carsamba',
  'perşembe', 'persembe', 'cuma', 'cumartesi', 'pazar',
  've', 'ile', 'günler', 'gunler', 'günleri', 'gunleri',
]);

const isDayOnlyNote = (note) => {
  const trimmed = String(note ?? '').trim();
  if (!trimmed) return true;
  const cleaned = trimmed
    .toLocaleLowerCase('tr-TR')
    .replace(/[,.;:/\-–—()\[\]]+/g, ' ')
    .trim();
  if (!cleaned) return true;
  return cleaned.split(/\s+/).every((t) => DAY_ONLY_WORDS.has(t));
};

const sanitizeNote = (note) => {
  const trimmed = String(note ?? '').trim();
  return isDayOnlyNote(trimmed) ? '' : trimmed;
};

const buildRoutineContext = async () => {
  try {
    const [groups, rawRoutines, sosActive, skinProfile, userProducts] = await Promise.all([
      getGroups(),
      getRoutines(),
      getSosMode(),
      getSkinProfile(),
      getUserProducts(),
    ]);
    const routines = rawRoutines.map(normalizeRoutine);
    const byId = new Map(routines.map((r) => [r.id, r]));

    const formatGroup = (group) => {
      const steps = syncGroupSteps(group, routines);
      const time = formatTime(group.hour, group.minute);
      const state = group.enabled ? 'açık' : 'kapalı';
      if (steps.length === 0) return `${group.name} (${time}, ${state}): Henüz adım yok.`;
      const list = steps
        .map((s, idx) => {
          if (isLinkedStep(s)) {
            const r = byId.get(s.routineId);
            if (!r) return null;
            return `${idx + 1}. ${r.productName} [BAĞLI_ID: ${r.id}, günler: ${stepDaysText(r)}${
              r.activeId ? `, aktif: ${r.activeId}` : ''
            }${r.note ? `, not: ${r.note}` : ''}]`;
          }
          return `${idx + 1}. ${s.name}${s.activeId ? ` [aktif: ${s.activeId}]` : ''} (günler: ${stepDaysText(s)}${s.note ? `, not: ${s.note}` : ''})`;
        })
        .filter(Boolean)
        .join('; ');
      return `${group.name} (${time}, ${state}): ${list}`;
    };

    const standalone = routines.filter((r) => r.location === 'standalone');
    const standaloneText =
      standalone.length === 0
        ? 'Yok.'
        : standalone
            .map(
              (r) =>
                `${r.productName} [BAĞLI_ID: ${r.id}, günler: ${stepDaysText(r)}, saat: ${formatTime(r.hour, r.minute)}${
                  r.activeId ? `, aktif: ${r.activeId}` : ''
                }${r.note ? `, not: ${r.note}` : ''}]`
            )
            .join('; ');

    const contextLines = [
      'KULLANICININ GÜNCEL RUTİN BİLGİSİ:',
      `- SOS Bariyer Onarım Modu: ${sosActive ? 'AÇIK (aktif içerikler geçici olarak duraklatıldı)' : 'Kapalı'}`,
      `- ${formatGroup(groups.morning)}`,
      `- ${formatGroup(groups.evening)}`,
      `- Bağımsız Hatırlatıcılar: ${standaloneText}`,
    ];

    const hasSkinProfile =
      !!skinProfile?.skinType ||
      (skinProfile?.concerns?.length || 0) > 0 ||
      !!String(skinProfile?.notes ?? '').trim();
    if (hasSkinProfile) {
      contextLines.push('');
      contextLines.push('KULLANICININ CİLT PROFİLİ:');
      if (skinProfile.skinType) contextLines.push(`- Cilt tipi: ${skinProfile.skinType}`);
      if (skinProfile.concerns.length > 0) {
        contextLines.push(`- Hassasiyetler / hedefler: ${skinProfile.concerns.join(', ')}`);
      }
      if (skinProfile.notes.trim()) {
        contextLines.push(`- Kişisel not: ${skinProfile.notes.trim()}`);
      }
    }

    if (userProducts.length > 0) {
      const formatProd = (p) => {
        const statusLabel = p.status === 'active' ? 'Aktif' : 'Pasif';
        const notePart = p.note ? ` - not: ${p.note}` : '';
        return `${p.name} (${p.category}, ${statusLabel}${notePart})`;
      };
      const activeProds = userProducts.filter((p) => p.status === 'active').slice(0, 15);
      const passiveProds = userProducts.filter((p) => p.status === 'passive').slice(0, 15);
      contextLines.push('');
      contextLines.push('KULLANICININ ÜRÜN ENVANTERİ:');
      if (activeProds.length > 0) {
        contextLines.push(`- Aktif ürünler: ${activeProds.map(formatProd).join('; ')}`);
      }
      if (passiveProds.length > 0) {
        contextLines.push(`- Pasif / bıraktığı ürünler: ${passiveProds.map(formatProd).join('; ')}`);
      }
    }

    return {
      routines,
      contextText: contextLines.join('\n'),
    };
  } catch (e) {
    console.warn('Rutin bağlamı okunamadı:', e);
    return { routines: [], contextText: '' };
  }
};

const normalizeActionDays = (days) => {
  if (!Array.isArray(days) || days.length === 0) return [...ALL_DAYS];
  const nums = days.map((d) => Number(d)).filter((n) => Number.isInteger(n));
  // Model yanlışlıkla 1..7 gönderirse proje formatı olan 0..6'ya çevir
  const shifted = nums.includes(7) && !nums.includes(0) ? nums.map((n) => n - 1) : nums;
  const valid = [...new Set(shifted.filter((n) => n >= 0 && n <= 6))].sort((a, b) => a - b);
  return valid.length > 0 ? valid : [...ALL_DAYS];
};

const normalizeAction = (parsed, routines = []) => {
  if (!parsed || typeof parsed !== 'object') return null;
  const type =
    parsed.type === 'add_standalone'
      ? 'add_standalone'
      : parsed.type === 'set_group'
      ? 'set_group'
      : null;
  if (!type) return null;

  const groupId = parsed.groupId === 'morning' || parsed.groupId === 'evening' ? parsed.groupId : 'evening';
  const mode = parsed.mode === 'replace' ? 'replace' : 'append';
  const routinesById = new Map(routines.map((r) => [r.id, r]));
  const groupLinked =
    type === 'set_group' ? routines.filter((r) => r.location === groupId) : [];
  const usedLinkedIds = new Set();
  const normStr = (v) => String(v ?? '').trim().toLocaleLowerCase('tr-TR');

  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const steps = rawSteps
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const rawLinkedId = typeof s.linkedId === 'string' ? s.linkedId.trim() : '';
      let linkedRoutine =
        rawLinkedId && !usedLinkedIds.has(rawLinkedId)
          ? routinesById.get(rawLinkedId) ?? null
          : null;

      // AI linkedId yazmayı unuttuysa bu gruba zaten bağlı hatırlatıcıyla isim/activeId eşleştir
      if (!linkedRoutine && type === 'set_group') {
        const nameNorm = normStr(s.name);
        if (nameNorm) {
          linkedRoutine =
            groupLinked.find(
              (r) => !usedLinkedIds.has(r.id) && normStr(r.productName) === nameNorm
            ) ?? null;
        }
        if (!linkedRoutine && VALID_ACTIVE_IDS.has(s.activeId)) {
          linkedRoutine =
            groupLinked.find(
              (r) => !usedLinkedIds.has(r.id) && r.activeId === s.activeId
            ) ?? null;
        }
      }

      if (linkedRoutine) {
        usedLinkedIds.add(linkedRoutine.id);
        return {
          linkedId: linkedRoutine.id,
          activeId: linkedRoutine.activeId ?? null,
          category: linkedRoutine.category ?? null,
          name: linkedRoutine.productName,
          note: linkedRoutine.note || '',
          days: [...linkedRoutine.days],
          everyDay: linkedRoutine.days.length === 7,
        };
      }

      const activeId = VALID_ACTIVE_IDS.has(s.activeId) ? s.activeId : null;
      const active = activeId ? getActiveById(activeId) : null;
      const name = String(s.name ?? '').trim() || active?.name || '';
      if (!name) return null;
      const days = normalizeActionDays(s.days);
      return {
        linkedId: null,
        activeId,
        category: active?.category ?? null,
        name,
        note: sanitizeNote(s.note),
        days,
        everyDay: days.length === 7,
      };
    })
    .filter(Boolean);

  if (steps.length === 0) return null;

  const defaultSummary =
    type === 'set_group'
      ? `${groupId === 'morning' ? 'Sabah' : 'Akşam'} Rutinine ${steps.length} adım ${
          mode === 'replace' ? 'ayarlanacak' : 'eklenecek'
        }`
      : `${steps.length} bağımsız hatırlatıcı eklenecek`;

  return {
    type,
    groupId,
    mode,
    summary: String(parsed.summary ?? '').trim() || defaultSummary,
    steps,
  };
};

const VALID_SKIN_TYPES = ['Yağlı', 'Kuru', 'Karma', 'Normal'];
const VALID_CONCERNS = [
  'Akneye meyilli',
  'Mantar aknesi hassasiyeti',
  'Hassas bariyer',
  'Parfüm/Alkol istemiyorum',
  'Leke odaklı',
];

const normalizeProfileAction = (parsed) => {
  if (!parsed || typeof parsed !== 'object') return null;
  const norm = (s) => String(s ?? '').trim().toLocaleLowerCase('tr-TR');
  const skinType =
    VALID_SKIN_TYPES.find((t) => norm(t) === norm(parsed.skinType)) ?? null;
  const rawConcerns = Array.isArray(parsed.concerns) ? parsed.concerns : [];
  const concerns = [
    ...new Set(
      rawConcerns
        .map((c) => VALID_CONCERNS.find((v) => norm(v) === norm(c)))
        .filter(Boolean)
    ),
  ];
  const notes = String(parsed.notes ?? '').trim();
  if (!skinType && concerns.length === 0 && !notes) return null;

  const summaryParts = [];
  if (skinType) summaryParts.push(skinType);
  if (concerns.length > 0) summaryParts.push(concerns.join(', '));
  const defaultSummary =
    summaryParts.length > 0
      ? `Cilt profilin ${summaryParts.join(' + ')} olarak güncellenecek`
      : 'Cilt profilin güncellenecek';

  return {
    summary: String(parsed.summary ?? '').trim() || defaultSummary,
    skinType,
    concerns,
    notes,
  };
};

const extractRoutineAction = (raw, routines = []) => {
  let working = String(raw ?? '');

  let action = null;
  const routineMatch = working.match(/<<<ROUTINE_ACTION>>>([\s\S]*?)<<<END_ACTION>>>/);
  if (routineMatch) {
    working = working.replace(routineMatch[0], '').trim();
    const jsonBody = routineMatch[1].replace(/```json|```/gi, '').trim();
    try {
      action = normalizeAction(JSON.parse(jsonBody), routines);
    } catch (e) {
      console.warn('Rutin aksiyonu JSON ayrıştırılamadı:', e?.message);
      action = null;
    }
  }

  let profileAction = null;
  const profileMatch = working.match(/<<<PROFILE_ACTION>>>([\s\S]*?)<<<END_PROFILE_ACTION>>>/);
  if (profileMatch) {
    working = working.replace(profileMatch[0], '').trim();
    const jsonBody = profileMatch[1].replace(/```json|```/gi, '').trim();
    try {
      profileAction = normalizeProfileAction(JSON.parse(jsonBody));
    } catch (e) {
      console.warn('Profil aksiyonu JSON ayrıştırılamadı:', e?.message);
      profileAction = null;
    }
  }

  const text =
    cleanText(working) ||
    (action ? action.summary : '') ||
    (profileAction ? profileAction.summary : '');
  return { text, action, profileAction };
};

const getOfflineFallback = (lastUserText) => {
  const q = lastUserText.toLowerCase();
  if (q.includes('bha') && (q.includes('retinol') || q.includes('retinal'))) {
    return 'BHA (Salisilik Asit) ve Retinol aynı gece üst üste kullanılmamalıdır; ikisi de güçlü aktifler olduğu için cilt bariyerini yıpratıp kızarıklık ve soyulmaya yol açabilir. En güvenli yöntem dönüşümlü gecelerde (cilt döngüsü / skin cycling) kullanmaktır.';
  }
  if (q.includes('bariyer') || q.includes('hassas')) {
    return 'Cilt bariyerin hassaslaştıysa tüm eksfoliyan asitleri (AHA/BHA) ve retinoidleri 1-2 hafta durdurmalısın. Sadece nazik bir temizleyici, seramid veya panthenol içeren onarıcı bir nemlendirici ve gündüzleri güneş kremi kullan. Şikayetlerin geçmezse bir dermatoloğa danışabilirsin.';
  }
  if (q.includes('komedojenik')) {
    return 'Komedojenik içerik, gözenekleri tıkayarak siyah nokta, beyaz nokta ve akne oluşumunu tetikleme potansiyeli bulunan maddelerdir. İçerik Tarayıcı sekmesinde 0-5 arası komedojenik puanını kontrol edebilirsin; akneye meyilli ciltlerde 3 ve üzeri puanlı içeriklere dikkat edilmelidir.';
  }
  return null;
};

/**
 * Mevcut çoklu anahtar (round-robin) + 6 model rotasyonu havuzunu çalıştırır.
 * - Son başarılı modeli (lastWorkingModel) önceliklendirir.
 * - 404/400 hatalarında kalan anahtarları denemeden doğrudan sonraki modele geçer.
 * - externalSignal ile dışarıdan anında iptal edilebilir.
 */
const runWithModelPool = async ({
  keys,
  buildPayload,
  logLabel,
  externalSignal,
  timeoutMs = TEXT_TIMEOUT_MS,
  preferVision = false,
}) => {
  if (externalSignal?.aborted) {
    return { aborted: true, raw: null };
  }

  const startIdx = keyRoundRobin % keys.length;
  keyRoundRobin += 1;
  const orderedKeys = [...keys.slice(startIdx), ...keys.slice(0, startIdx)];
  const baseModels = preferVision
    ? [...MODELS.filter((m) => !m.includes('gemma')), ...MODELS.filter((m) => m.includes('gemma'))]
    : MODELS;
  const canReuseLast =
    lastWorkingModel &&
    baseModels.includes(lastWorkingModel) &&
    (!preferVision || !lastWorkingModel.includes('gemma'));
  const orderedModels = canReuseLast
    ? [lastWorkingModel, ...baseModels.filter((m) => m !== lastWorkingModel)]
    : baseModels;

  for (const model of orderedModels) {
    if (externalSignal?.aborted) {
      return { aborted: true, raw: null };
    }

    const isGemma = model.includes('gemma');
    const bodyStr = JSON.stringify(buildPayload(isGemma));

    for (let kIdx = 0; kIdx < orderedKeys.length; kIdx += 1) {
      if (externalSignal?.aborted) {
        return { aborted: true, raw: null };
      }

      const apiKey = orderedKeys[kIdx];
      const url =
        'https' +
        '://generativelanguage.googleapis.com/v1beta/' +
        model +
        ':generateContent?key=' +
        encodeURIComponent(apiKey);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      if (externalSignal) {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }

      try {
        const response = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        });

        if (!response.ok) {
          console.log(`${logLabel} geçiş (${model} | Anahtar #${kIdx + 1}): HTTP ${response.status}`);
          // 404 veya 400 modele özgüdür; aynı bozuk modeli kalan anahtarlarla tekrar deneme
          if (response.status === 404 || response.status === 400) break;
          continue;
        }

        const data = await response.json();
        const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        if (!raw.trim()) continue;
        lastWorkingModel = model;
        return { aborted: false, raw };
      } catch (e) {
        if (externalSignal?.aborted) {
          return { aborted: true, raw: null };
        }
        console.log(`${logLabel} geçiş (${model} | Anahtar #${kIdx + 1}): ${e?.message}`);
      } finally {
        clearTimeout(timer);
        if (externalSignal) {
          externalSignal.removeEventListener('abort', onExternalAbort);
        }
      }
    }
  }

  return { aborted: false, raw: null };
};

export const askAssistant = async (messages, externalSignal, image = null) => {
  if (externalSignal?.aborted) {
    return { isError: false, aborted: true, text: '', action: null, profileAction: null };
  }

  const keys = getApiKeys();
  if (keys.length === 0) {
    return {
      isError: true,
      text: 'Asistanı kullanabilmek için .env dosyasına API anahtarı eklemelisin.',
      action: null,
      profileAction: null,
    };
  }

  const hasImage = !!(image && image.base64);
  const baseContents = toContents(messages, false, SYSTEM_PROMPT, hasImage ? image : null);
  if (baseContents.length === 0) {
    return { isError: true, text: 'Lütfen önce bir soru yaz.', action: null, profileAction: null };
  }

  const lastUserText = baseContents[baseContents.length - 1]?.parts?.[0]?.text || '';
  const { routines, contextText } = await buildRoutineContext();
  if (externalSignal?.aborted) {
    return { isError: false, aborted: true, text: '', action: null, profileAction: null };
  }

  const fullSystemPrompt = contextText
    ? `${SYSTEM_PROMPT}\n\n${contextText}`
    : SYSTEM_PROMPT;

  const { aborted, raw } = await runWithModelPool({
    keys,
    logLabel: 'Asistan',
    externalSignal,
    timeoutMs: hasImage ? IMAGE_TIMEOUT_MS : TEXT_TIMEOUT_MS,
    preferVision: hasImage,
    buildPayload: (isGemma) => {
      const contents = isGemma
        ? toContents(messages, true, fullSystemPrompt, hasImage ? image : null)
        : baseContents;
      const payload = {
        contents,
        generationConfig: { temperature: 0.5 },
      };
      if (!isGemma) {
        payload.systemInstruction = { parts: [{ text: fullSystemPrompt }] };
      }
      return payload;
    },
  });

  if (aborted) {
    return { isError: false, aborted: true, text: '', action: null, profileAction: null };
  }

  if (raw) {
    const { text, action, profileAction } = extractRoutineAction(raw, routines);
    if (text) return { isError: false, text, action, profileAction };
  }

  const fallback = getOfflineFallback(lastUserText);
  if (fallback) {
    return { isError: false, text: fallback, action: null, profileAction: null };
  }

  return {
    isError: true,
    text: 'Bağlantı kurulamadı veya servis şu an çok yoğun. Lütfen internetini kontrol edip tekrar dene.',
    action: null,
    profileAction: null,
  };
};

/**
 * Verilen ürün veya aktif için 1-2 kısa cümlelik pratik Türkçe kullanım notu üretir.
 * Mevcut çoklu anahtar ve 6 model havuzunu kullanır.
 */
export const generateUsageNote = async (itemName) => {
  const cleanItem = String(itemName ?? '').trim();
  if (!cleanItem) {
    return { isError: true, note: '', error: 'Önce bir aktif içerik seç veya ürün adı yaz.' };
  }

  const keys = getApiKeys();
  if (keys.length === 0) {
    return {
      isError: true,
      note: '',
      error: 'AI notu için .env dosyasına API anahtarı eklemelisin.',
    };
  }

  const userPrompt = `Ürün/aktif: ${cleanItem}. Girilen metin gerçek bir cilt bakımı ürünü, aktif içerik veya rutin adımı değilse yalnızca INVALID_PRODUCT yaz; geçerliyse en fazla 1-2 kısa cümlelik pratik kullanım uyarısı yaz.`;
  const { raw } = await runWithModelPool({
    keys,
    logLabel: 'Kullanım Notu',
    buildPayload: (isGemma) => {
      const payload = {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: isGemma
                  ? `${USAGE_NOTE_SYSTEM_PROMPT}\n\n${userPrompt}`
                  : userPrompt,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.2 },
      };
      if (!isGemma) {
        payload.systemInstruction = { parts: [{ text: USAGE_NOTE_SYSTEM_PROMPT }] };
      }
      return payload;
    },
  });

  if (raw) {
    const note = cleanText(raw)
      .replace(/^["'«»]|["'«»]$/g, '')
      .trim();
    if (note.includes('INVALID_PRODUCT')) {
      return { isError: false, note: 'INVALID_PRODUCT', invalidProduct: true };
    }
    if (note) return { isError: false, note };
  }

  return {
    isError: true,
    note: '',
    error: 'Kullanım notu üretilemedi. Bağlantını kontrol edip tekrar dene.',
  };
};
