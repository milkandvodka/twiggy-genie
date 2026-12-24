/** Diet and allergy rules. The only place that decides whether someone may eat a dish. */

export const DIETS = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ['dairy', 'gluten', 'soy', 'peanut', 'tree_nut', 'egg', 'shellfish'] as const;

export interface Eater {
  diet: Diet;
  allergens: string[];
}

export interface DishFacts {
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
}

export interface BlockReason {
  code: 'ALLERGEN_CONFLICT' | 'DIET_CONFLICT';
  text: string;
}

const DIET_ALLOWS: Record<Diet, (dish: DishFacts) => boolean> = {
  veg: d => d.veg_type === 'veg',
  eggetarian: d => d.veg_type === 'veg' || d.veg_type === 'egg',
  jain: d => d.veg_type === 'veg' && d.jain_friendly,
  nonveg: () => true,
};

export const DIET_LABEL: Record<Diet, string> = {
  veg: 'vegetarian', eggetarian: 'eggetarian', jain: 'Jain', nonveg: 'non-vegetarian',
};

/** Why this person can't have this dish. Empty means it is fine. Allergens come first: they matter most. */
export function blockReasons(eater: Eater, dish: DishFacts): BlockReason[] {
  const reasons: BlockReason[] = [];
  const clash = dish.allergens.filter(a => eater.allergens.includes(a));
  if (clash.length) reasons.push({ code: 'ALLERGEN_CONFLICT', text: `contains ${clash.join(', ').replaceAll('_', ' ')}` });
  if (!DIET_ALLOWS[eater.diet](dish)) reasons.push({ code: 'DIET_CONFLICT', text: `not ${DIET_LABEL[eater.diet]}` });
  return reasons;
}

/** Everyday words for the seven allergens the dataset tracks. Keys are singular, lower case, with underscores. */
const ALIASES: Record<string, string[]> = {
  nut: ['peanut', 'tree_nut'], groundnut: ['peanut'], peanut_butter: ['peanut'], treenut: ['tree_nut'],
  almond: ['tree_nut'], cashew: ['tree_nut'], cashew_nut: ['tree_nut'], cashewnut: ['tree_nut'], walnut: ['tree_nut'],
  pistachio: ['tree_nut'], hazelnut: ['tree_nut'], pecan: ['tree_nut'], macadamia: ['tree_nut'],
  milk: ['dairy'], milk_product: ['dairy'], dairy_product: ['dairy'], lactose: ['dairy'], casein: ['dairy'], whey: ['dairy'],
  paneer: ['dairy'], cheese: ['dairy'], ghee: ['dairy'], butter: ['dairy'], curd: ['dairy'], yogurt: ['dairy'], yoghurt: ['dairy'], cream: ['dairy'],
  wheat: ['gluten'], maida: ['gluten'], barley: ['gluten'], rye: ['gluten'],
  soya: ['soy'], soybean: ['soy'], soya_bean: ['soy'], tofu: ['soy'],
  shell_fish: ['shellfish'], prawn: ['shellfish'], shrimp: ['shellfish'], crab: ['shellfish'], lobster: ['shellfish'],
  crustacean: ['shellfish'], seafood: ['shellfish'],
  doodh: ['dairy'], moongfali: ['peanut'], mungfali: ['peanut'], kaju: ['tree_nut'], badam: ['tree_nut'], anda: ['egg'], ande: ['egg'],
  jhinga: ['shellfish'], gehu: ['gluten'],
  दूध: ['dairy'], मूंगफली: ['peanut'], काजू: ['tree_nut'], बादाम: ['tree_nut'], अंडा: ['egg'], अंडे: ['egg'], सोया: ['soy'],
  झींगा: ['shellfish'], गेहूं: ['gluten'], ग्लूटेन: ['gluten'],
};

export function normalizeAllergens(input: string[]): string[] {
  const words = input.map(a => a.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/(?<!u)s$/, '')).filter(Boolean);
  return [...new Set(words.flatMap(w => ALIASES[w] ?? [w]))];
}

/** Allergens we store but can't check, because no dish in the dataset says anything about them. */
export function untrackedAllergens(allergens: string[]): string[] {
  return allergens.filter(a => !(ALLERGENS as readonly string[]).includes(a));
}
