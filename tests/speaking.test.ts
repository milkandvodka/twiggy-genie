import { expect, test } from 'vitest';
import { inTwo } from '@/components/useSpeaking';

test('a reply is split into a short opening and the rest, without the formatting', () => {
  expect(inTwo('Sure! I found **Masala Dosa** for ₹272. It takes 20 minutes.\n- Spicy\n- No peanuts', 'en-IN'))
    .toEqual(['Sure! I found Masala Dosa for ₹272.', 'It takes 20 minutes. Spicy No peanuts']);
});
test('Hindi sentences end with a danda', () => {
  expect(inTwo('मैंने आपके लिए मसाला डोसा चुना है। क्या ऑर्डर कर दूँ?', 'hi-IN')).toEqual(['मैंने आपके लिए मसाला डोसा चुना है।', 'क्या ऑर्डर कर दूँ?']);
});
test('a short reply stays whole', () => {
  expect(inTwo('Done!', 'en-IN')).toEqual(['Done!']);
});
