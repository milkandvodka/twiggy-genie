/** What Genie says without a model: the preview, the order confirmation, and the reasons an order didn't happen. */
import { rupees } from '../cart';
import type { ErrorCode } from '../errors';
import type { Order, Preview } from '../schemas';
import type { Language } from './confirm';

export function previewText(p: Preview, language: Language): string {
  const from = p.restaurant!.name;
  const total = `**${rupees(p.total)}**`;
  // Always says where it goes, but not the address itself: this text is part of what the model reads next time.
  const summary = {
    english: `Total ${total} from ${from} to your saved address, arriving in about ${p.eta_minutes} minutes.`,
    hinglish: `Total ${total}, ${from} se aapke saved address par, lagbhag ${p.eta_minutes} minute mein.`,
    hindi: `कुल ${total}, ${from} से आपके सेव किए पते पर, लगभग ${p.eta_minutes} मिनट में।`,
  };
  // The tools write their warnings in English. The budget one is common enough to say in the user's language.
  const [over, budget] = [rupees(p.total), rupees(p.budget ?? 0)];
  const overBudget = { hinglish: `${over} aapke ${budget} ke budget se zyada hai.`, hindi: `${over} आपके ${budget} के बजट से ज़्यादा है।` };
  const warnings = p.over_budget && language !== 'english' ? [overBudget[language], ...p.warnings.slice(1)] : p.warnings;
  const question = { english: 'Shall I place this order?', hinglish: 'Order kar doon?', hindi: 'ऑर्डर कर दूँ?' };
  return [
    p.items.map(i => `- ${i.quantity} × ${i.name}, ${rupees(i.line_total)}`).join('\n'),
    summary[language],
    ...warnings.map(w => `⚠️ ${w}`),
    question[language],
  ].join('\n\n');
}

export function placedText(o: Order, language: Language): string {
  return {
    english: `Order placed! 🎉 ${rupees(o.total)} from ${o.restaurant.name} (${o.order_id}), arriving in about ${o.eta_minutes} minutes.`,
    hinglish: `Order ho gaya! 🎉 ${o.restaurant.name} se ${rupees(o.total)} ka order (${o.order_id}), lagbhag ${o.eta_minutes} minute mein pahunch jayega.`,
    hindi: `ऑर्डर हो गया! 🎉 ${o.restaurant.name} से ${rupees(o.total)} का ऑर्डर (${o.order_id}), लगभग ${o.eta_minutes} मिनट में पहुँच जाएगा।`,
  }[language];
}

export function secondAskText(total: number, language: Language): string {
  return {
    english: `Just checking once more, because this order is ${rupees(total)}, which is above ₹2,000. Are you sure you want me to place it?`,
    hinglish: `Ek baar aur pooch raha hoon: yeh order ${rupees(total)} ka hai, jo ₹2,000 se zyada hai. Pakka place kar doon?`,
    hindi: `एक बार और पूछ रहा हूँ: यह ऑर्डर ${rupees(total)} का है, जो ₹2,000 से ज़्यादा है। पक्का कर दूँ?`,
  }[language];
}

/** Shown when the yes came too late for the preview it answered. A new preview follows. */
export const STALE: Partial<Record<ErrorCode, string>> = {
  CART_CHANGED: 'Your cart or profile changed after I showed you the preview, so nothing was ordered. Here is how it looks now:',
  CONFIRMATION_EXPIRED: 'That preview was more than 10 minutes old, so nothing was ordered. Here is a fresh one:',
};

export const MODEL_DOWN =
  'I’m having trouble thinking right now, so I can’t reach the kitchen by chat. Nothing was ordered. You can still browse menus, change your cart and order from the cart panel, or try me again in a minute.';
