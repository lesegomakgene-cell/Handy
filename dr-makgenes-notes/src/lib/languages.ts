/**
 * South Africa's 11 official spoken languages.
 *
 * Each engine names a language differently, so every code is kept here and can
 * be overridden in Settings (Settings → Speech → language codes) without a new
 * release, should a provider rename one.
 */
export type LangCode =
  | "en"
  | "af"
  | "zu"
  | "xh"
  | "st"
  | "tn"
  | "nso"
  | "ts"
  | "ve"
  | "ss"
  | "nr";

export interface Language {
  code: LangCode;
  /** English name, as a doctor would say it. */
  name: string;
  /** The language's own name for itself. */
  native: string;
  /** Greeting shown on the patient caption screen. */
  greeting: string;
  /** BCP-47 tag for the browser's speech recognition and voices. */
  webSpeech: string;
  /** Google Cloud Speech-to-Text language code. */
  googleStt: string;
  /** Google Cloud Translation code. */
  googleTranslate: string;
  /** ISO-639-1 code for Whisper-style (OpenAI-compatible) servers, when one exists. */
  whisper?: string;
}

export const LANGUAGES: Language[] = [
  {
    code: "en",
    name: "English",
    native: "English",
    greeting: "Hello",
    webSpeech: "en-ZA",
    googleStt: "en-ZA",
    googleTranslate: "en",
    whisper: "en",
  },
  {
    code: "af",
    name: "Afrikaans",
    native: "Afrikaans",
    greeting: "Goeiedag",
    webSpeech: "af-ZA",
    googleStt: "af-ZA",
    googleTranslate: "af",
    whisper: "af",
  },
  {
    code: "zu",
    name: "isiZulu",
    native: "isiZulu",
    greeting: "Sawubona",
    webSpeech: "zu-ZA",
    googleStt: "zu-ZA",
    googleTranslate: "zu",
  },
  {
    code: "xh",
    name: "isiXhosa",
    native: "isiXhosa",
    greeting: "Molo",
    webSpeech: "xh-ZA",
    googleStt: "xh-ZA",
    googleTranslate: "xh",
  },
  {
    code: "st",
    name: "Sesotho",
    native: "Sesotho",
    greeting: "Dumela",
    webSpeech: "st-ZA",
    googleStt: "st-ZA",
    googleTranslate: "st",
  },
  {
    code: "tn",
    name: "Setswana",
    native: "Setswana",
    greeting: "Dumela",
    webSpeech: "tn-ZA",
    googleStt: "tn-latn-za",
    googleTranslate: "tn",
  },
  {
    code: "nso",
    name: "Sepedi",
    native: "Sesotho sa Leboa",
    greeting: "Thobela",
    webSpeech: "nso-ZA",
    googleStt: "nso-ZA",
    googleTranslate: "nso",
  },
  {
    code: "ts",
    name: "Xitsonga",
    native: "Xitsonga",
    greeting: "Avuxeni",
    webSpeech: "ts-ZA",
    googleStt: "ts-ZA",
    googleTranslate: "ts",
  },
  {
    code: "ve",
    name: "Tshivenda",
    native: "Tshivenḓa",
    greeting: "Ndaa / Aa",
    webSpeech: "ve-ZA",
    googleStt: "ve-ZA",
    googleTranslate: "ve",
  },
  {
    code: "ss",
    name: "siSwati",
    native: "siSwati",
    greeting: "Sawubona",
    webSpeech: "ss-ZA",
    googleStt: "ss-latn-za",
    googleTranslate: "ss",
  },
  {
    code: "nr",
    name: "isiNdebele",
    native: "isiNdebele",
    greeting: "Lotjhani",
    webSpeech: "nr-ZA",
    googleStt: "nr-ZA",
    googleTranslate: "nr",
  },
];

const BY_CODE = new Map(LANGUAGES.map((l) => [l.code, l]));

export function lang(code: LangCode): Language {
  const l = BY_CODE.get(code);
  if (!l) throw new Error(`Unknown language ${code}`);
  return l;
}

export function isLangCode(v: string): v is LangCode {
  return BY_CODE.has(v as LangCode);
}

/** Per-language overrides of engine codes, edited in Settings. */
export type LangCodeOverrides = Partial<
  Record<
    LangCode,
    Partial<
      Pick<Language, "webSpeech" | "googleStt" | "googleTranslate" | "whisper">
    >
  >
>;

export function engineCode(
  code: LangCode,
  engine: "webSpeech" | "googleStt" | "googleTranslate" | "whisper",
  overrides?: LangCodeOverrides,
): string | undefined {
  return overrides?.[code]?.[engine] || lang(code)[engine];
}
