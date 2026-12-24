import { expect, test } from 'vitest';
import { roman } from '@/lib/roman';

test.each([
  ['हाँ, कर दो।', 'haan, kar do.'],
  ['यार कुछ तीखा खिला दो 300 के अंदर।', 'yaar kuch teekha khila do 300 ke andar.'],
  ['मुझे दो Masala Dosa चाहिए।', 'mujhe do Masala Dosa chahiye.'],
  ['मैं शाकाहारी हूँ, मूंगफली नहीं', 'main shakahari hoon, moongphali nahin'],
  ['थोड़ा कम तीखा, जल्दी चाहिए', 'thoda kam teekha, jaldi chahiye'],
  ['पनीर बिरयानी और नमकीन लस्सी', 'paneer biryani aur namkeen lassi'],
  ['अच्छा, प्याज़ मत डालना', 'achha, pyaaz mat dalna'],
  ['२ प्लेट इडली सांबर', '2 plet idli sambar'],
  ['ऑर्डर कैंसिल कर दीजिए, मेरे घर में', 'ordar kainsil kar deejiye, mere ghar mein'],
  ['समोसे गरम हैं क्या? न', 'samose garam hain kya? na'],
])('%s is written the way people type it', (heard, typed) => {
  expect(roman(heard)).toBe(typed);
});

test('everything else stays as it is', () => {
  expect(roman('Two dosas, ₹300. எனக்கு இட்லி வேண்டும்')).toBe('Two dosas, ₹300. எனக்கு இட்லி வேண்டும்');
  expect(roman('')).toBe('');
});
