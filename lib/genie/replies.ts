/** What Genie says without a model: the preview, the order confirmation, and the reasons an order didn't happen. */
import { rupees } from '../cart';
import type { ErrorCode } from '../errors';
import type { Order, Preview } from '../schemas';

export function previewText(p: Preview, hinglish: boolean): string {
  const lines = p.items.map(i => `- ${i.quantity} × ${i.name}, ${rupees(i.line_total)}`);
  return [
    lines.join('\n'),
    hinglish
      ? `Total **${rupees(p.total)}**, ${p.restaurant!.name} se, lagbhag ${p.eta_minutes} minute mein.`
      : `Total **${rupees(p.total)}** from ${p.restaurant!.name}, arriving in about ${p.eta_minutes} minutes.`,
    ...p.warnings.map(w => `⚠️ ${w}`),
    hinglish ? 'Order kar doon?' : 'Shall I place this order?',
  ].join('\n\n');
}

export function placedText(o: Order, hinglish: boolean): string {
  return hinglish
    ? `Order ho gaya! 🎉 ${o.restaurant.name} se ${rupees(o.total)} ka order (${o.order_id}), lagbhag ${o.eta_minutes} minute mein pahunch jayega.`
    : `Order placed! 🎉 ${rupees(o.total)} from ${o.restaurant.name} (${o.order_id}), arriving in about ${o.eta_minutes} minutes.`;
}

export function secondAskText(total: number, hinglish: boolean): string {
  return hinglish
    ? `Ek baar aur pooch raha hoon: yeh order ${rupees(total)} ka hai, jo ₹2,000 se above hai. Pakka place kar doon?`
    : `Just checking once more, because this order is ${rupees(total)}, which is above ₹2,000. Are you sure you want me to place it?`;
}

/** Shown when the yes came too late for the preview it answered. A new preview follows. */
export const STALE: Partial<Record<ErrorCode, string>> = {
  CART_CHANGED: 'Your cart or profile changed after I showed you the preview, so nothing was ordered. Here is how it looks now:',
  CONFIRMATION_EXPIRED: 'That preview was more than 10 minutes old, so nothing was ordered. Here is a fresh one:',
};

export const MODEL_DOWN =
  'I’m having trouble thinking right now, so I can’t reach the kitchen by chat. Nothing was ordered. You can still browse menus, change your cart and order from the cart panel, or try me again in a minute.';
