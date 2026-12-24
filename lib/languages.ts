/** The languages that a reply can be read aloud in: what the speech service offers. */
export const LANGUAGES = ['en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'] as const;
export type Language = (typeof LANGUAGES)[number];

/** The languages that Genie listens for, all at once, so nobody has to choose one first. Azure takes ten, and Odia is the eleventh. */
export const HEARD = LANGUAGES.filter(l => l !== 'od-IN');
