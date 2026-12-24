/**
 * Allergies and diets that the user mentions in the chat but hasn't saved in their profile. Code reads them, not the
 * model, and the tools then enforce them like the profile itself for the rest of the conversation.
 *
 * It can only add limits, never lift one, so a misreading costs a refused dish and not an unsafe one. "Start over"
 * clears them.
 */
import { ALLERGENS, normalizeAllergens, type Diet, type Eater } from '../rules';

const BY_STRICTNESS: Diet[] = ['nonveg', 'eggetarian', 'veg', 'jain'];
const DIET_WORDS: [RegExp, Diet][] = [
  [/^jain/, 'jain'], [/^(egg)/, 'eggetarian'], [/^(veg|shakahari)/, 'veg'],
];

const JOINERS = new Set([',', '&', 'and', 'or', 'any', 'all', 'also', 'aur', 'ya', 'और', 'या']);
const AFTER_A_LIST = new Set(['.', 'please', 'pls', 'product', 'products', 'ke', 'के']);
const NEGATIONS = new Set(['no', 'not', "isn't", "don't", 'never', 'without', 'nahi']);

type Pick = (word: string) => string[] | null;

/** Any everyday word for an allergen, such as "prawns" or "paneer". For sentences that are clearly about allergies. */
const anyWord: Pick = word => {
  const known = normalizeAllergens([word]);
  return known.length && known.every(a => (ALLERGENS as readonly string[]).includes(a)) ? known : null;
};
/** Only the allergens themselves. "No paneer" is about taste; "no dairy" isn't. */
const plainWord: Pick = word =>
  /^(dairy|milk|doodh|lactose|gluten|soya?|egg|anda|ande|nut|peanut|groundnut|moongfali|tree_nut|shellfish)s?$/.test(word) ? anyWord(word) : null;

function listAfter(words: string[], start: number, pick: Pick): string[] {
  const found: string[] = [];
  let i = start;
  for (; i < words.length; i++) {
    if (JOINERS.has(words[i])) continue;
    const match = pick(words[i]);
    if (!match) break;
    // After a comma the sentence may have moved on: "allergic to soy, paneer tikka please".
    const next = words[i + 1];
    const listGoesOn = !next || JOINERS.has(next) || AFTER_A_LIST.has(next) || pick(next);
    if (words[i - 1] === ',' && !listGoesOn) break;
    found.push(...match);
  }
  return words[i]?.startsWith('allerg') ? [] : found; // "no nut allergy"
}

function listBefore(words: string[], end: number, pick: Pick, pastCommas: boolean): string[] {
  const found: string[] = [];
  let i = end;
  if (['se', 'से', 'ki', 'की'].includes(words[i])) i--;
  for (; i >= 0; i--) {
    if (JOINERS.has(words[i]) && (pastCommas || words[i] !== ',')) continue;
    const match = pick(words[i]);
    if (!match) break;
    found.push(...match);
  }
  return NEGATIONS.has(words[i]) ? [] : found;
}

function allergensIn(text: string): string[] {
  const words = text.match(/[a-z_']+|[\u0900-\u097F]+|[,&.]/g) ?? [];
  return words.flatMap((word, i) => {
    if (word === 'allergic') return NEGATIONS.has(words[i - 1]) ? [] : listAfter(words, words[i + 1] === 'to' ? i + 2 : i + 1, anyWord);
    if (/^(allerg(y|ies)|intoleran(t|ce)|एलर्जी)$/.test(word)) return listBefore(words, i - 1, anyWord, true);
    if (/^(eat|have)$/.test(word) && /^(can't|cannot|don't)$/.test(words[i - 1])) return listAfter(words, i + 1, anyWord);
    if (/^(no|without|avoid|skip|bina)$/.test(word)) return listAfter(words, i + 1, plainWord);
    if (word === 'free') return listBefore(words, i - 1, plainWord, false);
    return [];
  });
}

const SAYS_DIET = [
  /\b(?:i'?m|i am|we'?re|we are) (?:(?:a|an|all|both|pure|strict|strictly) )*(vegetarian|vegan|veg|jain|eggetarian)s?\b/,
  /\b(vegetarian|vegan|veg|jain|eggetarian|shakahari) (?:hoon|hun|hu|hain)\b/,
];

function dietIn(text: string): { diet?: Diet; vegan?: boolean } {
  if (/शाकाहारी/.test(text)) return { diet: 'veg' };
  const word = SAYS_DIET.map(r => r.exec(text)?.[1]).find(Boolean);
  if (word) return { diet: DIET_WORDS.find(([r]) => r.test(word))![1], vegan: word === 'vegan' };
  return /\b(don't|can't) eat (any )?(meat|non-?veg|chicken or fish)\b/.test(text) ? { diet: 'eggetarian' } : {};
}

/** The user, plus every limit they have mentioned in these messages. */
export function withStated<E extends Eater>(user: E, texts: string[]): E {
  let { diet } = user;
  const allergens = [...user.allergens];
  for (const raw of texts) {
    const text = raw.toLowerCase().replaceAll('’', "'").replace(/\b(do|can) not\b/g, (_, v) => (v === 'do' ? "don't" : "can't"))
      .replace(/\b(dont|cant)\b/g, v => `${v.slice(0, -1)}'t`).replace(/\btree nut/g, 'tree_nut').replace(/-free\b/g, ' free');
    const said = dietIn(text);
    if (said.diet && BY_STRICTNESS.indexOf(said.diet) > BY_STRICTNESS.indexOf(diet)) diet = said.diet;
    allergens.push(...(said.vegan ? ['dairy', 'egg'] : []), ...allergensIn(text));
  }
  return { ...user, diet, allergens: [...new Set(allergens)] };
}
