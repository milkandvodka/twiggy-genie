import type { Metadata, Viewport } from 'next';
import { Baloo_2, Mukta } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

// Both families were drawn in India and include Devanagari, so Hindi replies look at home.
const baloo = Baloo_2({ subsets: ['latin', 'devanagari'], weight: ['600', '700', '800'], variable: '--font-baloo' });
const mukta = Mukta({ subsets: ['latin', 'devanagari'], weight: ['400', '600', '700'], variable: '--font-mukta' });

export const metadata: Metadata = {
  title: { default: 'Twiggy Genie', template: '%s | Twiggy Genie' },
  description: 'Say what you feel like eating. Genie finds it, checks it against your diet and allergies, and orders when you say yes.',
};
export const viewport: Viewport = { themeColor: '#ffb31a' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={`${baloo.variable} ${mukta.variable}`}>
      <body>{children}</body>
    </html>
  );
}
