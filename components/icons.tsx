import type { SVGProps } from 'react';

const icon = (paths: React.ReactNode) =>
  function Icon({ className = 'size-6', ...props }: SVGProps<SVGSVGElement>) {
    return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths}</svg>;
  };

export const Pot = icon(<><path d="M4 12h16c0 5-3 8-8 8s-8-3-8-8Z" /><path d="M7 12c0-1.5.6-2.3 2-2.3h6c1.4 0 2 .8 2 2.3" /><path d="M12 7c-1.6-1.3 1.6-2.5 0-4" /></>);
export const Book = icon(<><path d="M5 4.5h10a4 4 0 0 1 4 4V20H9a4 4 0 0 1-4-4Z" /><path d="M9 9h6M9 13h4" /></>);
export const Scooter = icon(<><circle cx="6" cy="17.5" r="2.5" /><circle cx="18" cy="17.5" r="2.5" /><path d="M8.5 17.5h7l-1.8-10H16M4 13.5c0-2 1.5-3 3.5-3h3l1 7" /></>);
export const Person = icon(<><circle cx="12" cy="8" r="4" /><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6" /></>);
export const Mic = icon(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>);
export const Send = icon(<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />);
export const Stop = icon(<rect x="6.5" y="6.5" width="11" height="11" rx="2.5" fill="currentColor" />);
export const Speaker = icon(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor" /><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></>);
export const Muted = icon(<><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z" fill="currentColor" /><path d="m16 9.5 5 5m0-5-5 5" /></>);
export const Check = icon(<path className="tick" d="m5 12.5 4.5 4.5L19 7.5" />);
export const Cross = icon(<path d="m6.5 6.5 11 11m0-11-11 11" />);
export const Plus = icon(<path d="M12 5.5v13M5.5 12h13" />);
export const Minus = icon(<path d="M5.5 12h13" />);
export const Friends = icon(<><circle cx="9" cy="8.5" r="3.5" /><path d="M2.5 19.5c.8-3.5 3.3-5 6.5-5s5.7 1.5 6.5 5M16 5.5a3.5 3.5 0 0 1 0 6M18.5 14.9c1.7.8 2.7 2.3 3 4.6" /></>);
export const Search = icon(<><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>);
export const Spinner = icon(<path className="spin origin-center" d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5" />);
export const Star = icon(<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8Z" fill="currentColor" />);
export const Clock = icon(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>);
export const Chilli = icon(<><path d="M15 7.5c2.5.5 3.5 2.500 3 5C17 17.500 11 20.500 4 20c5-1.500 7.500-4 8-8.500.2-2 1.200-3.500 3-4Z" fill="currentColor" /><path d="M15 7.500c0-2 .8-3.500 2.500-4" /></>);
export const Shuffle = icon(<path d="M4 7h3c5 0 5 10 10 10h3M4 17h3c1.500 0 2.500-.9 3.300-2.200M14 8.700C14.700 7.700 15.600 7 17 7h3M17.500 4 20.500 7l-3 3M17.500 14l3 3-3 3" />);
