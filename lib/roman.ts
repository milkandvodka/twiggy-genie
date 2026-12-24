/**
 * Hindi in Latin letters, the way people type it: "यार कुछ तीखा खिला दो" becomes "yaar kuch teekha khila do".
 * It only changes how speech is written down. What it means is still for the model to work out.
 */
const CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'ch', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
  त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v', श: 'sh', ष: 'sh', स: 's', ह: 'h',
};
const VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const WITH_DOT: Record<string, string> = { ज: 'z', फ: 'f' };
const [DOT, JOINER, NASALS] = ['़', '्', 'ंँ'];
const isHindi = (c: string) => c >= '\u0900' && c <= '\u0963';

interface Sound {
  /** Consonants before the vowel; none when a word or syllable starts with a vowel. */
  before: string;
  /** null is the unwritten "a", which is often not spoken. */
  vowel: string | null;
  nasal: boolean;
}

function word(letters: string): string {
  const sounds: Sound[] = [];
  let joined = false;
  for (const [i, c] of [...letters].entries()) {
    const last = sounds.at(-1);
    if (CONSONANTS[c]) {
      const latin = (letters[i + 1] === DOT && WITH_DOT[c]) || CONSONANTS[c];
      // च्छ is written "chh", not "chch".
      if (joined && last) last.before += c === 'छ' && last.before.endsWith('ch') ? 'h' : latin;
      else sounds.push({ before: latin, vowel: null, nasal: false });
      joined = false;
    } else if (c === JOINER) joined = true;
    else if (NASALS.includes(c)) last && (last.nasal = true);
    else if (VOWELS[c]) {
      const isSign = c >= '\u093e';
      if (isSign && last) last.vowel = VOWELS[c];
      else sounds.push({ before: '', vowel: VOWELS[c], nasal: false });
    }
  }

  // The unwritten "a" is silent at the end of a word, and between a spoken vowel and another one: बिरयानी is biryani.
  sounds.forEach((s, i) => {
    if (i === 0 || s.vowel !== null || s.nasal) return;
    const next = sounds[i + 1];
    const nextIsSpoken = next?.before && (next.vowel !== null || i + 2 < sounds.length);
    if (!next || (sounds[i - 1].vowel !== '' && nextIsSpoken)) s.vowel = '';
  });
  const oneVowel = sounds.filter(s => s.vowel !== '').length === 1;

  return sounds.map((s, i) => {
    const [next, end] = [sounds[i + 1], i === sounds.length - 1];
    let v = s.vowel ?? 'a';
    if (v === 'aa' && !(oneVowel && (!end || s.nasal))) v = 'a'; // yaar and haan, but masala
    if (v === 'ee' && end) v = 'i';
    if (v === 'oo' && end && !s.nasal) v = 'u';
    if (v === 'e' && end && s.nasal) v = 'ei'; // mein, karein
    if (v === 'e' && !s.before && ['i', 'ee'].includes(sounds[i - 1]?.vowel ?? '')) v = 'ye'; // chahiye
    const n = !s.nasal ? '' : next && 'pbm'.includes(next.before[0] ?? '-') ? 'm' : 'n';
    return s.before + v + n;
  }).join('');
}

export function roman(text: string): string {
  let [out, letters] = ['', ''];
  const flush = () => ((out += word(letters)), (letters = ''));
  for (const c of text.normalize('NFD')) {
    if (isHindi(c)) {
      letters += c;
      continue;
    }
    flush();
    out += c === '।' || c === '॥' ? '.' : c >= '०' && c <= '९' ? String(c.charCodeAt(0) - 0x966) : c;
  }
  flush();
  return out.normalize('NFC');
}
