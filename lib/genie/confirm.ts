/**
 * Decides whether a message is a plain yes. This is what lets money be spent, so it is ordinary code that reads the
 * same way every time, not a model's opinion.
 *
 * The rule: every word must be on a short list, and at least one must actually agree. "yes but make it two" has
 * words that aren't on the list, so it is not a yes. When in doubt it says no, and the user is simply asked again.
 */

/** Any one of these is agreement by itself. */
const AGREE = new Set(
  `yes y yep yeah yea yup ok okay alright sure absolutely definitely confirm confirmed proceed done perfect agree agreed
   haan han ha haa bilkul chalega thik theek pakka sahi kardo krdo
   हाँ हां ठीक पक्का 👍 ✅`.split(/\s+/),
);

/** Agreement made of several words. Each is folded into "yes" before the words are checked. */
const AGREE_PHRASES = new RegExp(
  String.raw`\b(go ahead( and)?|go for it|let'?s do it|do it|place (it|the order|my order|order)|order it|(looks|sounds|all) good` +
  String.raw`|that'?s (fine|right|correct|good)|(that )?works( for me)?|(order )?(kar|laga|mangwa|bhej) (do|dijiye|lo))\b|(ऑर्डर )?कर (दो|दीजिए)`, 'g');

/** Harmless next to a yes, but not a yes on their own. */
const FILLER = new Set(
  `please pls thanks thank you i i'm am it the order my that this now great good cool fine ji bhai hai yaar kardu है जी`.split(/\s+/),
);

export function isPlainYes(text: string): boolean {
  if (text.length > 80 || text.includes('?')) return false;
  const words = text
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(AGREE_PHRASES, ' yes ')
    .split(/[\s,.!;:।"“”]+/)
    .filter(Boolean);
  return words.some(w => AGREE.has(w)) && words.every(w => AGREE.has(w) || FILLER.has(w));
}

export type Language = 'english' | 'hinglish' | 'hindi';

/** Common Hindi words in Latin letters. Leaves out those that are also English, such as do, main, me and to. */
const HINGLISH = new RegExp(String.raw`\b(${`
  haan haa hai hain hoon ho ek teen aur ya ke ki ka ko kar karo kardo krdo karna kuch koi mujhe mera meri mere hum humein apna
  chahiye chaiye chahie khana khane khila khilao dikhao dikha batao mangao manga mangwa mangwao mangwado lao bhejo dedo dena
  theek thik nahi nahin acha accha badhiya bilkul chalega chalo pakka sahi arre yaar bhai ji
  teekha teekhi tikha meetha garam thanda sasta saste sasti mehnga kam zyada jyada thoda wala wali waala andar bina jaldi abhi aaj
  bhook bhookh lagi kya kaisa kaise kitna kitne kitni kahan kab aayega aaya hatao badlo
`.trim().split(/\s+/).join('|')})\b`, 'i');

export function languageOf(text: string): Language {
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  return HINGLISH.test(text) ? 'hinglish' : 'english';
}

/** The language to answer the last of these messages in. "yes" or a tapped button says nothing, so the one before it decides. */
export function conversationLanguage(userTexts: string[]): Language {
  for (const text of userTexts.toReversed()) {
    const language = languageOf(text);
    if (language !== 'english' || text.trim().split(/\s+/).length > 3) return language;
  }
  return 'english';
}
