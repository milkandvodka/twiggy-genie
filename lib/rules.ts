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

/** Allergens we store but can't check, because no dish in the dataset says anything about them. */
export function untrackedAllergens(allergens: string[]): string[] {
  return allergens.filter(a => !(ALLERGENS as readonly string[]).includes(a));
}
