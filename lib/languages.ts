/** The languages that a reply can be read aloud in: what the speech service offers. */
export const LANGUAGES = ['en-IN', 'hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'] as const;
export type Language = (typeof LANGUAGES)[number];
