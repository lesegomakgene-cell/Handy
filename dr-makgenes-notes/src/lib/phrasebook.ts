/**
 * Offline phrasebook: common consultation phrases, usable with no network.
 *
 * The starter translations are DRAFTS. They are marked `verified: false` and
 * shown with a "check" badge until a first-language speaker confirms them in
 * the Phrasebook screen. Any phrase the doctor adds or corrects, and every
 * online translation, is also saved to the on-device translation memory so it
 * works offline next time.
 */
import type { LangCode } from "./languages";

export interface Phrase {
  id: string;
  category:
    | "greeting"
    | "history"
    | "examination"
    | "plan"
    | "safety"
    | "closing";
  en: string;
  /** Translations by language. Missing = no offline translation yet. */
  t: Partial<Record<LangCode, string>>;
  /** Languages whose translation a first-language speaker has confirmed. */
  verified: Partial<Record<LangCode, boolean>>;
  custom?: boolean;
}

const seed = (
  id: string,
  category: Phrase["category"],
  en: string,
  t: Partial<Record<LangCode, string>>,
): Phrase => ({ id, category, en, t, verified: {} });

export const STARTER_PHRASES: Phrase[] = [
  seed("greet", "greeting", "Good day, I am your doctor.", {
    af: "Goeiedag, ek is u dokter.",
    zu: "Sawubona, ngingudokotela wakho.",
    xh: "Molo, ndingugqirha wakho.",
    st: "Dumela, ke ngaka ya hao.",
    tn: "Dumela, ke ngaka ya gago.",
    nso: "Thobela, ke ngaka ya gago.",
    ts: "Avuxeni, hi mina dokodela wa wena.",
    ve: "Ndaa, ndi dokotela wanu.",
    ss: "Sawubona, ngingudokotela wakho.",
    nr: "Lotjhani, ngimdokotela wakho.",
  }),
  seed("help", "greeting", "How can I help you today?", {
    af: "Hoe kan ek u vandag help?",
    zu: "Ngingakusiza ngani namuhla?",
    xh: "Ndingakunceda ngantoni namhlanje?",
    st: "Nka o thusa ka eng kajeno?",
    tn: "Nka go thusa ka eng gompieno?",
    nso: "Nka go thuša ka eng lehono?",
    ts: "Ndzi nga ku pfuna hi yini namuntlha?",
    ve: "Ndi nga ni thusa nga mini ṋamusi?",
    ss: "Ngingakusita ngani lamuhla?",
    nr: "Ngingakusiza ngani namhlanje?",
  }),
  seed("where-pain", "history", "Where is the pain?", {
    af: "Waar is die pyn?",
    zu: "Kubuhlungu kuphi?",
    xh: "Kubuhlungu phi?",
    st: "Ho bohloko kae?",
    tn: "Go botlhoko kae?",
    nso: "Go bohloko kae?",
    ts: "Ku vava kwihi?",
    ve: "Hu khou vhavha ngafhi?",
    ss: "Kubuhlungu kuphi?",
    nr: "Kubuhlungu kuphi?",
  }),
  seed("when-start", "history", "When did this start?", {
    af: "Wanneer het dit begin?",
    zu: "Kuqale nini lokhu?",
    xh: "Kuqale nini oku?",
    st: "Ho qadile neng?",
    tn: "Go simolotse leng?",
    nso: "Go thomile neng?",
    ts: "Swi sungule rini?",
    ve: "Zwo thoma lini?",
    ss: "Kucale nini?",
    nr: "Kuthome nini?",
  }),
  seed("fever", "history", "Do you have a fever?", {
    af: "Het u koors?",
    zu: "Unemfiva?",
    st: "Na o na le feberu?",
    tn: "A o na le fifara?",
    nso: "Na o na le fifara?",
    ts: "Xana u na fivhara?",
    ve: "Ni na fivhara?",
  }),
  seed("meds", "history", "Are you taking any medicine?", {
    af: "Gebruik u enige medisyne?",
    zu: "Ingabe uthatha imithi?",
    xh: "Ingaba usebenzisa naliphi na iyeza?",
    st: "Na o nwa meriana efe kapa efe?",
    tn: "A o nwa melemo epe?",
    nso: "Na o nwa dihlare dife goba dife?",
    ts: "Xana u nwa murhi wihi kumbe wihi?",
    ve: "Ni khou nwa mushonga naho u ufhio?",
  }),
  seed("allergy", "history", "Are you allergic to any medicine?", {
    af: "Is u allergies vir enige medisyne?",
  }),
  seed("repeat", "history", "Please say that again.", {
    af: "Sê dit asseblief weer.",
    zu: "Ngicela uphinde.",
    xh: "Nceda uphinde.",
    st: "Ka kopo pheta.",
    tn: "Tswee-tswee, boeletsa.",
    nso: "Ke kgopela o boeletše.",
    ts: "Ndza kombela u vuyelela.",
    ve: "Ndi humbela ni dovhe.",
    ss: "Ngicela uphindze.",
    nr: "Ngibawa uphinde.",
  }),
  seed("twice-daily", "plan", "Take this medicine twice a day.", {
    af: "Neem hierdie medisyne twee keer per dag.",
    zu: "Phuza lo muthi kabili ngosuku.",
    xh: "Sela eli yeza kabini ngosuku.",
    st: "Nwa moriana ona habedi ka letsatsi.",
    tn: "Nwa molemo o gabedi ka letsatsi.",
    nso: "Nwa sehlare se gabedi ka letšatši.",
    ts: "Nwa murhi lowu kambirhi hi siku.",
    ve: "Nwani mushonga uyu luvhili nga ḓuvha.",
    ss: "Natsa lomutsi kabili ngelilanga.",
    nr: "Sela umuthi lo kabili ngelanga.",
  }),
  seed("go-hospital", "safety", "Please go to the nearest hospital now.", {
    af: "Gaan asseblief nou na die naaste hospitaal.",
    zu: "Ngicela uye esibhedlela esiseduze manje.",
    xh: "Nceda uye esibhedlele esikufutshane ngoku.",
    st: "Ka kopo eya sepetlele se haufi hona jwale.",
    tn: "Tswee-tswee ya kokelong e e gaufi jaanong.",
    nso: "Ke kgopela o ye bookelong bjo bo kgauswi bjale.",
    ts: "Ndza kombela u ya exibedlhele lexi nga ekusuhi sweswi.",
    ve: "Ndi humbela ni ye sibadela tsini zwino.",
    ss: "Ngicela uye esibhedlela lesiseduze nyalo.",
    nr: "Ngibawa uye esibhedlela esiseduze nje.",
  }),
  seed("thanks", "closing", "Thank you. Get well soon.", {
    af: "Dankie. Beterskap.",
    zu: "Ngiyabonga. Ube ngcono masinyane.",
    xh: "Enkosi. Uchache kamsinya.",
    st: "Ke a leboha. O fole kapele.",
    tn: "Ke a leboga. O fole ka bonako.",
    nso: "Ke a leboga. O fole ka pela.",
    ts: "Ndza khensa. U hola hi ku hatlisa.",
    ve: "Ndo livhuwa. Ni fhole nga u ṱavhanya.",
    ss: "Ngiyabonga. Ululame masinyane.",
    nr: "Ngiyathokoza. Uphole msinyana.",
  }),
];

/** Normalises text so the same sentence matches however it was typed or heard. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function memoryKey(from: LangCode, to: LangCode, text: string): string {
  return `${from}>${to}:${normalise(text)}`;
}

function words(s: string): Set<string> {
  return new Set(normalise(s).split(" ").filter(Boolean));
}

/** Dice similarity on word sets, 0..1. */
export function similarity(a: string, b: string): number {
  const wa = words(a);
  const wb = words(b);
  if (!wa.size || !wb.size) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return (2 * shared) / (wa.size + wb.size);
}

export interface PhraseMatch {
  phrase: Phrase;
  score: number;
  text: string;
  verified: boolean;
}

/**
 * Finds the phrase closest to an English sentence that has a translation in
 * `to`. Used offline to suggest a phrase when nothing exact is stored.
 */
export function suggestPhrase(
  english: string,
  to: LangCode,
  phrases: Phrase[],
  min = 0.6,
): PhraseMatch | null {
  let best: PhraseMatch | null = null;
  for (const p of phrases) {
    const text = p.t[to];
    if (!text) continue;
    const score = similarity(english, p.en);
    if (score >= min && (!best || score > best.score))
      best = { phrase: p, score, text, verified: !!p.verified[to] };
  }
  return best;
}

/** Reverse lookup: a patient's sentence that matches a phrase's translation. */
export function phraseToEnglish(
  text: string,
  from: LangCode,
  phrases: Phrase[],
): PhraseMatch | null {
  const n = normalise(text);
  for (const p of phrases) {
    const t = p.t[from];
    if (t && normalise(t) === n)
      return { phrase: p, score: 1, text: p.en, verified: !!p.verified[from] };
  }
  return null;
}
