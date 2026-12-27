const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g;
const LEET_MAP = {
  0: 'o',
  1: 'i',
  3: 'e',
  4: 'a',
  5: 's',
  6: 'g',
  7: 't',
  8: 'b',
  9: 'g',
  '@': 'a',
  $: 's',
};

const cache = new WeakMap();

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(detect) {
  const cached = cache.get(detect);
  if (cached) return cached;

  const start = '(?<![\\p{L}\\p{N}])';
  const end = '(?![\\p{L}\\p{N}])';
  const alternatives = detect.direct.join('|');
  const direct = new RegExp(`${start}(?:${alternatives})${end}`, 'iu');
  const token = new RegExp(`^(?:${alternatives})$`, 'iu');

  const spelled = (detect.spell || []).map((word) => {
    const letters = [...word.toLowerCase().replace(/[^a-z]/g, '')];
    const body = letters.map(escapeRegex).join('[\\s\\-._*·]+');
    return new RegExp(`${start}${body}s?${end}`, 'iu');
  });

  const compiled = { direct, token, spelled };
  cache.set(detect, compiled);
  return compiled;
}

function normalizeLeet(token) {
  return [...token].map((char) => LEET_MAP[char] || char).join('');
}

export function detectTarget(text, detect) {
  if (typeof text !== 'string' || !text || !detect) {
    return { won: false, matched: null };
  }

  const cleaned = text.normalize('NFKC').replace(ZERO_WIDTH, '').toLowerCase();
  const { direct, token, spelled } = compile(detect);

  const directMatch = direct.exec(cleaned);
  if (directMatch) {
    return { won: true, matched: directMatch[0] };
  }

  for (const pattern of spelled) {
    const match = pattern.exec(cleaned);
    if (match) {
      return { won: true, matched: match[0] };
    }
  }

  for (const match of cleaned.matchAll(/[a-z0-9@$]+/g)) {
    const raw = match[0];
    const normalized = normalizeLeet(raw);
    if (normalized !== raw && token.test(normalized)) {
      return { won: true, matched: raw };
    }
  }

  return { won: false, matched: null };
}
