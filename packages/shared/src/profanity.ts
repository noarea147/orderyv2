/**
 * Basic profanity filter for reviews (FR / AR / EN / Tunisian Derja incl. arabizi spellings).
 * It is intentionally conservative: whole-word matching after normalization, so "Scunthorpe"-style
 * false positives are avoided. A hit flags the review for moderation; it never silently deletes it.
 */
import { normalizeText } from './text';

const FRENCH = [
  'merde',
  'putain',
  'pute',
  'putes',
  'salope',
  'salopes',
  'connard',
  'connards',
  'connasse',
  'conasse',
  'encule',
  'encules',
  'enculer',
  'batard',
  'batards',
  'niquer',
  'nique',
  'ntm',
  'fdp',
  'pd',
  'tapette',
  'couille',
  'couilles',
  'chier',
  'chiotte',
  'trouduc',
  'salaud',
  'salauds',
  'petasse',
  'poufiasse',
  'branleur',
  'branleurs',
  'foutre',
  'abruti',
  'abrutis',
  'debile',
  'debiles',
  'cretin',
];

const ENGLISH = [
  'fuck',
  'fucking',
  'fucker',
  'fuckers',
  'fucked',
  'motherfucker',
  'shit',
  'shitty',
  'bullshit',
  'bitch',
  'bitches',
  'asshole',
  'assholes',
  'bastard',
  'bastards',
  'dick',
  'dickhead',
  'pussy',
  'cunt',
  'whore',
  'slut',
  'wanker',
  'prick',
  'cock',
  'faggot',
  'retard',
  'retarded',
  'douchebag',
  'jackass',
];

/** Tunisian Derja in Latin script (arabizi: 3 = ع, 7 = ح, 9 = ق, 5 = خ). */
const DERJA_LATIN = [
  'zebi',
  'zebbi',
  'zeb',
  'zab',
  'zabour',
  'zabbour',
  'zebbour',
  '3asba',
  'asba',
  '3asbet',
  'nayek',
  'nik',
  'nikomok',
  'nikommek',
  'nikek',
  'nayka',
  'miboun',
  'mibouna',
  'mibounin',
  '9a7ba',
  'kahba',
  'ka7ba',
  'qahba',
  '9ahba',
  '9a7beb',
  'tahan',
  'ta7an',
  'tahana',
  'ta7ana',
  'tarmtek',
  'termtek',
  'sorm',
  'sormek',
  'sormomok',
  'zokk',
  'zok',
  'zokomok',
  'bhim',
  'bhima',
  'kalb',
  'hmar',
  '7mar',
  'karba',
  'khra',
  '5ra',
  'khara',
  'manyek',
  'manyouk',
  'zamel',
];

const ARABIC = [
  'زبي',
  'زب',
  'زبور',
  'عصبه',
  'نيك',
  'نيكك',
  'نيكمك',
  'منيوك',
  'نايك',
  'ميبون',
  'ميبونه',
  'قحبه',
  'قحاب',
  'كحبه',
  'طحان',
  'طحانه',
  'ترمتك',
  'صرم',
  'صرمك',
  'زك',
  'زكمك',
  'بهيم',
  'بهيمه',
  'حمار',
  'كلب',
  'خرا',
  'خراء',
  'شرموطه',
  'عاهره',
  'زامل',
  'كس',
  'كسمك',
  'منيك',
  'ابن الكلب',
  'ولد القحبه',
];

/** Multi-word expressions checked on the whole normalized text. */
const PHRASES = [
  'nique ta mere',
  'ta mere la pute',
  'fils de pute',
  'ferme ta gueule',
  'ta gueule',
  'va te faire foutre',
  'son of a bitch',
  'piece of shit',
  'go to hell',
  'yal3an',
  'ya3tik 3asba',
  'nik omek',
  'nik ommek',
  'weld el 9a7ba',
  'weld el kahba',
  'ben el kalb',
];

function norm(word: string): string {
  return normalizeText(word);
}

const LATIN_WORDS: ReadonlySet<string> = new Set([...FRENCH, ...ENGLISH, ...DERJA_LATIN].map(norm));
const ARABIC_WORDS: ReadonlySet<string> = new Set(ARABIC.filter((w) => !w.includes(' ')).map(norm));
const ALL_PHRASES: readonly string[] = [...PHRASES, ...ARABIC.filter((w) => w.includes(' '))].map(
  norm,
);

/** Exposed for the admin "word list" screen and tests. */
export const PROFANITY_WORDS: readonly string[] = [...LATIN_WORDS, ...ARABIC_WORDS, ...ALL_PHRASES];

const LEET: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
  '€': 'e',
};

function deLeet(token: string): string {
  let out = '';
  for (const ch of token) out += LEET[ch] ?? ch;
  return out;
}

/** `fuuuuck` → `fuck` (any run of the same letter collapses to one). */
function collapseRepeats(token: string): string {
  return token.replace(/(.)\1+/g, '$1');
}

function rawTokens(text: string): string[] {
  return normalizeText(text)
    .split(/[^a-z0-9@$!€ء-ي]+/)
    .filter((t) => t.length > 0);
}

function variants(token: string): string[] {
  const stripped = token.replace(/[@$!€]+$/g, '');
  const leet = deLeet(token);
  const set = new Set<string>([
    token,
    stripped,
    leet,
    collapseRepeats(token),
    collapseRepeats(stripped),
    collapseRepeats(leet),
    // "f.u.c.k" / "m-e-r-d-e" are handled by the joined pass below
  ]);
  return [...set].filter((v) => v.length > 0);
}

const COLLAPSED_LATIN: ReadonlySet<string> = new Set([...LATIN_WORDS].map(collapseRepeats));
const COLLAPSED_ARABIC: ReadonlySet<string> = new Set([...ARABIC_WORDS].map(collapseRepeats));

function isBadToken(token: string): boolean {
  for (const v of variants(token)) {
    if (
      LATIN_WORDS.has(v) ||
      ARABIC_WORDS.has(v) ||
      COLLAPSED_LATIN.has(v) ||
      COLLAPSED_ARABIC.has(v)
    )
      return true;
  }
  return false;
}

/** Returns the offending words/phrases found (normalized form). Empty when the text is clean. */
export function findProfanity(text: string | null | undefined): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const tokens = rawTokens(text);
  for (const token of tokens) {
    if (isBadToken(token)) found.add(token);
  }
  // Letters separated by punctuation or spaces: "f u c k", "m.e.r.d.e"
  let run: string[] = [];
  const flush = (): void => {
    // Check every contiguous sub-run so a neighbouring one-letter word ("a f u c k") does not hide it.
    const letters = run.slice(0, 40);
    for (let start = 0; start + 3 <= letters.length; start++) {
      for (let end = letters.length; end - start >= 3; end--) {
        const joined = letters.slice(start, end).join('');
        if (isBadToken(joined)) {
          found.add(joined);
          break;
        }
      }
    }
    run = [];
  };
  for (const token of tokens) {
    if (token.length === 1) run.push(token);
    else flush();
  }
  flush();

  const flat = ` ${tokens.join(' ')} `;
  for (const phrase of ALL_PHRASES) {
    if (flat.includes(` ${phrase} `)) found.add(phrase);
  }
  return [...found];
}

export function containsProfanity(text: string | null | undefined): boolean {
  return findProfanity(text).length > 0;
}

/** Masks offending words with asterisks, keeping the first letter: "merde" → "m****". */
export function maskProfanity(text: string): string {
  return text.replace(/[^\s.,;:!?()[\]"«»]+/g, (word) => {
    const tokens = rawTokens(word);
    if (tokens.length === 0 || !tokens.some(isBadToken)) return word;
    const chars = [...word];
    return (chars[0] ?? '') + '*'.repeat(Math.max(0, chars.length - 1));
  });
}
