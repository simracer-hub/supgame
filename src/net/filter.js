// Simple bad-word filter for nicknames and chat (class-friendly, not bulletproof).
// Letters are normalised first (0->o, 1->i, 3->e, 4->a, 5->s, @->a, $->s, repeated
// letters squashed) so obvious tricks are caught too. Matches become ****.

// Matched anywhere (long enough not to turn up inside ordinary words).
const WORDS = [
  'fuck', 'shit', 'bitch', 'bastard', 'asshole', 'arsehole', 'dickhead', 'pussy', 'cunt', 'twat',
  'wank', 'bollock', 'bellend', 'slut', 'whore', 'pissoff', 'porn', 'penis', 'vagina', 'retard', 'killyourself',
];
// Only matched as a whole word (short, or would hit names: "Bobby", "skyscraper").
const WHOLE = ['fuk', 'fck', 'fk', 'boob', 'boobs', 'nude', 'nudes', 'spaz', 'nonce', 'kys', 'stfu', 'wtf', 'dick', 'cock', 'tit', 'tits', 'ass', 'arse', 'piss', 'crap', 'damn', 'sex', 'sexy'];

const MAP = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't' };

/** Normalised letters of `text`, plus where each came from (to mask the original). */
function normalise(text) {
  const out = [];
  const idx = [];
  let last = '';
  for (let i = 0; i < text.length; i++) {
    let c = text[i].toLowerCase();
    c = MAP[c] ?? c;
    if (c < 'a' || c > 'z') continue;
    if (c === last) {
      idx[idx.length - 1].push(i);
      continue;
    }
    last = c;
    out.push(c);
    idx.push([i]);
  }
  return { s: out.join(''), idx };
}

const SUB = WORDS.map((w) => normalise(w).s);
// squashed spelling -> how many of each letter the word needs, so "boob" (squashed "bob")
// still catches "booob" but not the name "Bob"
const WHOLE_MAP = new Map();
for (const w of WHOLE) {
  const n = normalise(w);
  const runs = n.idx.map((r) => r.length);
  const prev = WHOLE_MAP.get(n.s);
  // keep the most lenient spelling ("tit" and "tits" both stay; "ass" needs its two s's)
  if (!prev || runs.every((v, i) => v <= prev[i])) WHOLE_MAP.set(n.s, runs);
}
function wholeRude(word) {
  const n = normalise(word);
  const need = WHOLE_MAP.get(n.s);
  return !!need && need.every((v, i) => n.idx[i].length >= v);
}

/** Character ranges [from, to) of each word (letters, digits and look-alikes). */
function words(text) {
  const out = [];
  const re = /[\p{L}\p{N}@$!|+]+/gu;
  let m;
  while ((m = re.exec(text))) out.push([m.index, m.index + m[0].length]);
  return out;
}

/** True if the text contains a blocked word. */
export function isRude(text) {
  const { s } = normalise(text);
  if (SUB.some((w) => s.includes(w))) return true;
  return words(text).some(([a, b]) => wholeRude(text.slice(a, b)));
}

/** Replace blocked words with stars. */
export function clean(text) {
  const { s, idx } = normalise(text);
  const chars = text.split('');
  for (const n of SUB) {
    let at = s.indexOf(n);
    while (at >= 0) {
      for (let k = at; k < at + n.length; k++) for (const i of idx[k]) chars[i] = '*';
      at = s.indexOf(n, at + 1);
    }
  }
  for (const [a, b] of words(text)) if (wholeRude(text.slice(a, b))) for (let i = a; i < b; i++) chars[i] = '*';
  return chars.join('');
}

/** A safe nickname: 12 characters, letters/numbers/spaces, nothing rude. */
export function cleanName(name, fallback = 'Hero') {
  let n = String(name || '').replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 12);
  if (!n || isRude(n)) n = fallback;
  return n;
}

/** A chat line as sent: 80 characters, no control characters. Rude words are starred
 *  on each player's own screen (Settings › Filter rude words), not here. */
export function trimChat(text) {
  return String(text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
}

/** A safe chat line: 80 characters, stars over anything rude. */
export function cleanChat(text) {
  return clean(trimChat(text));
}
