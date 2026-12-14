import { Anton, Oswald } from 'next/font/google';

// Fonts used only by the share cards (lib/resultCard.ts). Imported from the admin
// console only, so viewers never download them. preload: false = fetched when the
// first card renders, not on every admin page load.
export const anton = Anton({ weight: '400', subsets: ['latin'], display: 'swap', preload: false });
export const oswald = Oswald({ weight: ['500', '600', '700'], subsets: ['latin'], display: 'swap', preload: false });
