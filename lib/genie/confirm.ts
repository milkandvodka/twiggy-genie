/**
 * Decides whether a message is a plain yes. This is what lets money be spent, so it is ordinary code that reads the
 * same way every time, not a model's opinion.
 *
 * The rule: every word must be on a short list, and at least one must actually agree. "yes but make it two" has
 * words that aren't on the list, so it is not a yes. When in doubt it says no, and the user is simply asked again.
 */

/** Any one of these is agreement by itself. */
const AGREE = new Set(
  `yes y yep yeah yup ok okay sure confirm confirmed proceed done perfect agree agreed
   haan han ha haa bilkul chalega thik theek
   हाँ हां ठीक 👍 ✅`.split(/\s+/),
);

/** Agreement made of several words. Each is folded into "yes" before the words are checked. */
const AGREE_PHRASES =
  /\b(go ahead|go for it|do it|place (it|the order|my order|order)|order it|(looks|sounds|all) good|that'?s (fine|right|correct|good)|(order )?(kar|laga|mangwa|bhej) do)\b|(ऑर्डर )?कर दो/g;

/** Harmless next to a yes, but not a yes on their own. */
const FILLER = new Set(`please pls thanks thank you i it the order my that this now ji bhai hai yaar है जी`.split(/\s+/));

export function isPlainYes(text: string): boolean {
  if (text.length > 80 || text.includes('?')) return false;
  const words = text
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(AGREE_PHRASES, ' yes ')
    .split(/[\s,.!;:]+/)
    .filter(Boolean);
  return words.some(w => AGREE.has(w)) && words.every(w => AGREE.has(w) || FILLER.has(w));
}

export type Language = 'english' | 'hinglish' | 'hindi';

/** Rough check used only to pick the language of our own fixed replies. */
export function languageOf(text: string): Language {
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  const hinglish = /\b(haan|haa|hai|kar|karo|kuch|mujhe|chahiye|khana|mangwa|theek|thik|nahi|bhai|yaar|acha|accha|bilkul|chalega|ji)\b/i;
  return hinglish.test(text) ? 'hinglish' : 'english';
}
