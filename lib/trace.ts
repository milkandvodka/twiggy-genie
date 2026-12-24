import type { UIMessage } from 'ai';

/** Turns a tool call into a sentence for the person watching. */

const rupees = (n: number) => `₹${n?.toLocaleString('en-IN')}`;

function searchTerms(i: any): string {
  const terms = [
    i.restaurant_name, i.dish, i.cuisine,
    i.jain_only ? 'Jain' : i.veg_only && 'vegetarian',
    i.min_spice >= 3 && 'spicy', i.max_spice !== undefined && i.max_spice <= 2 && 'mild',
    i.exclude_allergens?.length && `no ${i.exclude_allergens.join(' or ').replaceAll('_', ' ')}`,
    i.max_price && `under ${rupees(i.max_price)}`,
    i.max_eta_minutes && `within ${i.max_eta_minutes} min`,
    i.min_rating && `rated ${i.min_rating} or more`,
  ];
  return terms.filter(Boolean).join(', ') || 'anything nearby';
}

export function describeTool(name: string, input: any, output?: any): string {
  const i = input ?? {};
  const o = output?.structuredContent;
  if (output?.isError) {
    if (needsSecondYes(output)) return 'Not placed yet. This one needs a second yes';
    let message = output.content?.[0]?.text ?? 'that didn’t work';
    try {
      message = JSON.parse(message).error.message;
    } catch {
      // Already plain text.
    }
    return `Not allowed: ${message}`;
  }
  switch (name) {
    case 'search_restaurants': {
      if (!o) return `Looking for ${searchTerms(i)}`;
      const n = o.total_restaurants;
      return `Looked for ${searchTerms(i)}. ${n ? `${n} ${n === 1 ? 'place matches' : 'places match'}` : 'Nothing matches'}`;
    }
    case 'get_menu':
      return o ? `Read the menu of ${o.restaurant.name}. ${o.dishes.filter((d: any) => d.allowed).length} of ${o.dishes.length} dishes suit you` : 'Reading the menu';
    case 'add_to_cart': {
      if (!o) return 'Changing the cart';
      const item = o.items.find((x: any) => x.dish_id === i.dish_id);
      return item ? `Put ${item.quantity} × ${item.name} in the cart` : 'Took a dish out of the cart';
    }
    case 'view_cart':
      return o ? 'Checked the cart' : 'Checking the cart';
    case 'preview_order':
      return o ? `Prepared the preview, ${rupees(o.total)}` : 'Preparing the preview';
    case 'place_order':
      return o ? `Placed order ${o.order_id}` : 'Placing the order';
    case 'track_order':
      return o ? `Checked the order: ${o.status.replaceAll('_', ' ').toLowerCase()}` : 'Checking the order';
    case 'cancel_order':
      return o ? `Cancelled order ${o.order_id}` : 'Cancelling the order';
    default:
      return name.replaceAll('_', ' ');
  }
}

const needsSecondYes = (output: any): boolean => Boolean(output?.isError && output.content?.[0]?.text?.includes('ACKNOWLEDGEMENT_REQUIRED'));

/** Whether a reply ended by asking for a yes, so that the chat can offer buttons for it. */
export function awaitsYes(message: UIMessage | undefined): boolean {
  const tool: any = message?.role === 'assistant' ? message.parts.findLast(p => p.type === 'dynamic-tool') : null;
  if (tool?.state !== 'output-available') return false;
  if (tool.toolName === 'preview_order') return !tool.output.isError;
  return tool.toolName === 'place_order' && needsSecondYes(tool.output);
}

export const textOf = (parts: UIMessage['parts']) => parts.map(p => (p.type === 'text' ? p.text : '')).filter(Boolean).join('\n');

/** The part of a reply to read aloud: what came of the tools, not the "let me look" before them. */
export function worthSaying(message: UIMessage): string {
  const firstTool = message.parts.findIndex(p => p.type === 'dynamic-tool');
  return textOf(message.parts.slice(firstTool + 1)) || textOf(message.parts);
}
