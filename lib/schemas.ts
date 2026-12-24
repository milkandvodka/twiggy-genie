/**
 * Input and output shapes of the eight MCP tools. The domain code takes its types from here, so what the tools
 * advertise and what the code returns can't drift apart. The descriptions are what a model reads.
 */
import * as z from 'zod';

// ---------------------------------------------------------------- shared pieces

const dish = z.object({
  id: z.string().describe('Dish id, e.g. D0001. Use this with add_to_cart; names repeat, ids do not'),
  name: z.string(),
  price: z.number().int().describe('Rupees for one'),
  veg_type: z.enum(['veg', 'egg', 'nonveg']),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().describe('0 (none) to 5 (very hot)'),
  allergens: z.array(z.string()),
  rating: z.number(),
  prep_minutes: z.number().int(),
  eta_minutes: z.number().int().describe('Preparation plus travel to this user'),
});

const restaurant = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  price_band: z.number().int(),
  open_hours: z.string(),
  is_open: z.boolean().describe('Whether it is taking orders now'),
  travel_minutes: z.number().int(),
});

const unverifiable = z
  .array(z.string())
  .describe('Allergies on the profile that Twiggy has no data for. Tell the user these cannot be checked');

// ---------------------------------------------------------------- search_restaurants

export const searchInput = z.object({
  dish: z.string().max(80).optional().describe('Words in the dish name, e.g. "paneer biryani". Not for tastes like "spicy"'),
  cuisine: z.string().max(40).optional().describe('Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian or Street Food'),
  restaurant_name: z.string().max(80).optional(),
  veg_only: z.boolean().optional().describe('Only vegetarian dishes, even if the profile allows more'),
  jain_only: z.boolean().optional().describe('Only Jain-friendly dishes'),
  exclude_allergens: z.array(z.string().max(40)).max(20).optional().describe('Allergens to avoid as well as those on the profile'),
  max_price: z.number().positive().optional().describe('Highest price for one dish, in rupees'),
  min_rating: z.number().min(0).max(5).optional().describe('Lowest restaurant rating'),
  max_eta_minutes: z.number().positive().optional().describe('Longest delivery time, in minutes'),
  min_spice: z.number().int().min(0).max(5).optional().describe('Use 3 or more for "spicy"'),
  max_spice: z.number().int().min(0).max(5).optional().describe('Use 1 or less for "mild"'),
  include_closed: z.boolean().default(false).describe('Also show restaurants that are closed and cannot take orders'),
  sort: z.enum(['rating', 'price', 'eta']).default('rating').describe('Best rated, cheapest or fastest first'),
  limit: z.number().int().min(1).max(20).default(6).describe('Most restaurants to return'),
  dishes_per_restaurant: z.number().int().min(1).max(25).default(4),
});
export type SearchFilters = z.input<typeof searchInput>;

export const searchOutput = z.object({
  city: z.string(),
  total_restaurants: z.number().int().describe('Restaurants that matched, including any beyond the limit'),
  restaurants: z.array(
    restaurant.extend({ matching_dish_count: z.number().int(), matching_dishes: z.array(dish) }),
  ),
  blocked_matches: z
    .object({ count: z.number().int(), reasons: z.array(z.string()) })
    .describe('Dishes that matched but were left out because of the diet or allergies, and why'),
  closed_restaurants: z.array(z.string()).describe('Restaurants that match restaurant_name but are closed and can’t take orders. They exist; say that they are closed'),
  available_cuisines: z.array(z.string()).describe('Cuisines with an open restaurant in this city'),
  unverifiable_allergens: unverifiable,
});
export type SearchResult = z.output<typeof searchOutput>;

// ---------------------------------------------------------------- get_menu

export const menuInput = z.object({
  restaurant_id: z.string().max(20).describe('e.g. R001'),
  only_allowed: z.boolean().default(false).describe('Leave out dishes this user cannot have'),
});

export const menuOutput = z.object({
  restaurant: restaurant.extend({ delivers_to_you: z.boolean() }),
  dishes: z.array(
    dish.extend({
      allowed: z.boolean().describe('False when the dish breaks this user’s diet or allergies; add_to_cart will refuse it'),
      blocked_because: z.array(z.string()),
    }),
  ),
  unverifiable_allergens: unverifiable,
});
export type Menu = z.output<typeof menuOutput>;
export type Dish = z.output<typeof dish>;

// ---------------------------------------------------------------- add_to_cart, view_cart

export const MAX_PER_DISH = 50;

export const addInput = z
  .object({
    dish_id: z.string().max(20).describe('e.g. D0001'),
    quantity: z.number().int().min(0).max(MAX_PER_DISH).default(1),
    mode: z.enum(['add', 'set']).default('add')
      .describe('"add" puts this many more in the cart; "set" makes this the exact quantity, and 0 removes the dish'),
    replace_cart: z.boolean().default(false)
      .describe('Empty the cart first. Needed to switch restaurant; only when the user wants that'),
    exclude_allergens: z.array(z.string().max(40)).max(20).optional()
      .describe('Allergies the user mentioned that may not be on their profile. The dish is refused if it contains one'),
  })
  .refine(i => i.mode === 'set' || i.quantity > 0, { path: ['quantity'], message: 'Add at least 1, or use mode "set" with 0 to remove' });
export const emptyInput = z.object({});
export type AddInput = z.input<typeof addInput>;

export const cartOutput = z.object({
  restaurant: restaurant.nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number().int(),
      price: z.number().int(),
      line_total: z.number().int(),
      veg_type: z.enum(['veg', 'egg', 'nonveg']),
      spice_level: z.number().int(),
      allergens: z.array(z.string()),
      added_by: z.array(z.string()).describe('Friends who added this through a group link'),
    }),
  ),
  total: z.number().int().describe('Rupees. The sum of the items; there are no other charges'),
  eta_minutes: z.number().int().nullable(),
  budget: z.number().int().nullable(),
  over_budget: z.boolean(),
  warnings: z.array(z.string()).describe('Tell the user about each of these'),
});
export type Cart = z.output<typeof cartOutput>;

// ---------------------------------------------------------------- preview_order, place_order

export const ACKNOWLEDGEMENTS = ['over_budget', 'high_value'] as const;
export type Acknowledgement = (typeof ACKNOWLEDGEMENTS)[number];

export const previewInput = z.object({
  max_total: z.number().positive().optional().describe('The most the user said they want to spend on this order, if they said so'),
});

export const previewOutput = cartOutput.extend({
  confirmation_id: z.string().describe('Pass to place_order after the user says yes to this exact preview'),
  expires_at: z.string(),
  address: z.string().describe('Delivery address, from the profile'),
  required_acknowledgements: z.array(z.enum(ACKNOWLEDGEMENTS))
    .describe('Extra things the user must agree to before place_order will work'),
});
export type Preview = z.output<typeof previewOutput>;

export const placeInput = z.object({
  confirmation_id: z.string().max(100).describe('From preview_order'),
  acknowledge: z.array(z.enum(ACKNOWLEDGEMENTS)).default([])
    .describe('Entries from required_acknowledgements that the user has explicitly agreed to. Ask them first'),
});
export type PlaceInput = z.input<typeof placeInput>;

// ---------------------------------------------------------------- track_order, cancel_order

export const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

export const trackInput = z.object({
  order_id: z.string().max(40).optional().describe('Leave out for the latest order'),
});
export const cancelInput = z.object({ order_id: z.string().max(40) });

export const orderOutput = z.object({
  order_id: z.string(),
  status: z.enum([...STAGES, 'CANCELLED']),
  restaurant: z.object({ id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number().int(), price: z.number().int(), added_by: z.array(z.string()) })),
  total: z.number().int(),
  address: z.string(),
  eta_minutes: z.number().int().describe('Promised delivery time when ordered'),
  arrives_in_minutes: z.number().int().nullable().describe('Minutes left, or null if cancelled'),
  can_cancel: z.boolean().describe('True until the order is out for delivery'),
  placed_at: z.string(),
  timeline: z.array(z.object({ status: z.enum(STAGES), at: z.string(), done: z.boolean() })),
});
export type Order = z.output<typeof orderOutput>;
