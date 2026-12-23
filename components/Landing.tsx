import { DemoButton } from './AuthForm';
import { Header } from './Header';
import { VegMark } from './marks';

/** The product in one picture: a sentence goes in, a checked bill comes out. */
export function Landing() {
  return (
    <div className="flex min-h-dvh flex-col bg-leaf text-white">
      <Header signedIn={false} />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
        <div>
          <h1 className="text-[clamp(2.4rem,5.2vw,4.25rem)] font-extrabold leading-[1.02] tracking-tight">“Something spicy under ₹300. No peanuts, I’m vegetarian.”</h1>
          <p className="mt-6 max-w-[46ch] text-xl text-white/90">That’s all it takes. Genie finds the dish, checks it against your diet and allergies, and orders when you say yes.</p>
          <div className="mt-8"><DemoButton>Try it now, no sign-up</DemoButton></div>
        </div>
        <div className="unroll mx-auto w-full max-w-sm">
          <section className="bill" aria-label="An example order">
            <h2 className="text-2xl">Sweet Corner 85</h2>
            <p className="pb-3 text-ink-soft">South Indian, arrives in about 20 min</p>
            <p className="bill-rule flex justify-between gap-3 py-3">
              <span><span className="mr-1.5 align-[-2px]"><VegMark type="veg" /></span>Mysore Masala Dosa</span><strong className="tabular-nums">₹272</strong>
            </p>
            <ul className="bill-rule space-y-1 py-3 text-ink-soft"><li>Spicy, 4 out of 5</li><li>No peanuts</li><li>Under ₹300</li></ul>
            <p className="bill-rule flex justify-between pt-3 font-display text-2xl font-bold"><span>Total</span><span className="tabular-nums">₹272</span></p>
            <p className="pt-3">Shall I place this order?</p>
          </section>
        </div>
      </main>
    </div>
  );
}
