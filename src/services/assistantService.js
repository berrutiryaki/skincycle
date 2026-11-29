const TIMEOUT_MS = 25000;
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
Tıbbi teşhis koyma. Ciddi, kalıcı veya şiddetli cilt sorunlarında mutlaka bir dermatoloğa başvurmayı hatırlat.`;

let keyRoundRobin = 0;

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

const toContents = (messages, embedSystemInUser = false) => {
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
      parts: [{ text: `${SYSTEM_PROMPT}\n\nKullanıcı sorusu: ${recent[0].parts[0].text}` }],
    };
  }

  return recent;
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

export const askAssistant = async (messages) => {
  const keys = getApiKeys();
  if (keys.length === 0) {
    return {
      isError: true,
      text: 'Asistanı kullanabilmek için .env dosyasına API anahtarı eklemelisin.',
    };
  }

  const baseContents = toContents(messages, false);
  if (baseContents.length === 0) {
    return { isError: true, text: 'Lütfen önce bir soru yaz.' };
  }

  const lastUserText = baseContents[baseContents.length - 1]?.parts?.[0]?.text || '';

  const startIdx = keyRoundRobin % keys.length;
  keyRoundRobin += 1;
  const orderedKeys = [...keys.slice(startIdx), ...keys.slice(0, startIdx)];

  for (const model of MODELS) {
    const isGemma = model.includes('gemma');
    const contents = isGemma ? toContents(messages, true) : baseContents;

    const payload = {
      contents,
      generationConfig: { temperature: 0.5 },
    };
    if (!isGemma) {
      payload.systemInstruction = { parts: [{ text: SYSTEM_PROMPT }] };
    }

    const bodyStr = JSON.stringify(payload);

    for (let kIdx = 0; kIdx < orderedKeys.length; kIdx += 1) {
      const apiKey = orderedKeys[kIdx];
        const url =
            'https' + '://generativelanguage.googleapis.com/v1beta/' +
            model +
            ':generateContent?key=' +
            encodeURIComponent(apiKey);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

      try {
        const response = await fetch(url, {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: bodyStr,
        });

        if (!response.ok) {
          console.log(`Asistan geçiş (${model} | Anahtar #${kIdx + 1}): HTTP ${response.status}`);
          continue;
        }

        const data = await response.json();
        const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
        const text = cleanText(raw);

        if (!text) continue;
        return { isError: false, text };
      } catch (e) {
        console.log(`Asistan geçiş (${model} | Anahtar #${kIdx + 1}): ${e?.message}`);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const fallback = getOfflineFallback(lastUserText);
  if (fallback) {
    return { isError: false, text: fallback };
  }

  return {
    isError: true,
    text: 'Bağlantı kurulamadı veya servis şu an çok yoğun. Lütfen internetini kontrol edip tekrar dene.',
  };
};