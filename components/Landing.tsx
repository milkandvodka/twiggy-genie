import Link from 'next/link';
import { DemoButton } from './AuthForm';
import { GenieView } from './GenieView';
import { Header } from './Header';
import { DishImage } from './marks';

const MENU = ['Masala Dosa', 'Pani Puri', 'Butter Chicken', 'Veg Hakka Noodles', 'Gulab Jamun', 'Hyderabadi Chicken Biryani', 'Vada Pav', 'Prawn Curry', 'Idli Sambar', 'Chilli Paneer', 'Bhel Puri', 'Rasmalai'];

/** The product in one picture: someone says what they want, and Genie is all ears. */
export function Landing() {
  return (
    <div className="flex min-h-dvh flex-col overflow-hidden bg-marigold">
      <Header signedIn={false} />
      <main className="mx-auto grid w-full max-w-7xl flex-1 items-center gap-2 px-5 sm:px-8 lg:grid-cols-[1.15fr_1fr]">
        <GenieView className="h-[38dvh] w-full lg:order-2 lg:h-[min(72dvh,44rem)]" />
        <div className="pb-6">
          <h1 className="text-[clamp(2.7rem,6.3vw,5.8rem)] leading-[0.95] tracking-tight">Say what you feel like eating</h1>
          <p className="say relative mt-6 w-fit max-w-[30ch] rounded-3xl rounded-br-md bg-rani px-6 py-3 text-xl text-white">Something spicy under ₹300, no peanuts, I’m vegetarian</p>
          <p className="mt-6 max-w-[44ch] text-xl">Genie finds it, checks it against your diet and allergies, and orders when you say yes. Type it or say it, in any Indian language.</p>
          <div className="mt-7 flex flex-wrap items-center gap-3"><DemoButton className="btn-main min-h-16 px-9 text-2xl">Try it now</DemoButton><Link href="/signup" className="btn-quiet min-h-16">Create an account</Link></div>
          <p className="mt-3">No sign-up needed to try. Nothing real is ordered or charged.</p>
        </div>
      </main>
      <div className="overflow-hidden bg-pista py-2" aria-hidden="true">
        <div className="drift flex w-max">{[...MENU, ...MENU].map((d, i) => <DishImage key={i} name={d} className="mx-4 h-24 w-28 lg:h-28 lg:w-36" />)}</div>
      </div>
    </div>
  );
}
