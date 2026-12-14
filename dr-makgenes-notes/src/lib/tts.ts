/**
 * Reading the doctor's translated words aloud in the patient's language.
 *
 * Voices, in order: the device's own (works offline, but Macs and most
 * laptops have none for the Nguni and Sotho languages); Microsoft Azure
 * (isiZulu, Afrikaans, English); Botlhale AI (optional, once it grants access:
 * Setswana, Sepedi, Tshivenda and more); Google (Afrikaans, English); and,
 * last, a closely related language's voice.
 */
import type { LangCode, LangCodeOverrides } from "./languages";
import { engineCode, lang } from "./languages";
import {
  BOTLHALE_MAYBE,
  BOTLHALE_VOICES,
  botlhaleSynthesize,
} from "./botlhale";
import {
  azureSynthesize,
  azureVoices,
  pickAzureVoice,
  type AzureVoice,
} from "./azure";

function voicesFor(
  code: LangCode,
  overrides?: LangCodeOverrides,
): SpeechSynthesisVoice[] {
  if (typeof speechSynthesis === "undefined") return [];
  const tag = (engineCode(code, "webSpeech", overrides) ?? code).toLowerCase();
  const prefix = tag.split("-")[0];
  return speechSynthesis.getVoices().filter((v) => {
    const l = v.lang.toLowerCase().replace("_", "-");
    return l === tag || l.split("-")[0] === prefix;
  });
}

export function canSpeak(
  code: LangCode,
  overrides?: LangCodeOverrides,
): boolean {
  return voicesFor(code, overrides).length > 0;
}

/** Device voice only. Returns false when there is no voice for the language on this device. */
export function speak(
  text: string,
  code: LangCode,
  overrides?: LangCodeOverrides,
): boolean {
  const voices = voicesFor(code, overrides);
  if (!voices.length || !text) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.voice =
    voices.find((v) => v.lang.toLowerCase().includes("za")) ?? voices[0];
  u.lang = u.voice.lang;
  u.rate = 0.92;
  u.volume = 1;
  stopAudio();
  speechSynthesis.cancel();
  // Mark the app as speaking from now, before the voice starts, so the
  // microphone ignores it from the first syllable.
  startSpeaking();
  u.onend = endSpeaking;
  u.onerror = endSpeaking;
  speechSynthesis.speak(u);
  return true;
}

// ---- Google Cloud Text-to-Speech ----

export interface GoogleVoice {
  name: string;
  languageCodes: string[];
  ssmlGender?: string;
}

let voiceList: { key: string; voices: Promise<GoogleVoice[]> } | null = null;

/** Google's voices, fetched once per key. Rejects with a readable message. */
export function googleVoices(key: string): Promise<GoogleVoice[]> {
  if (voiceList?.key === key) return voiceList.voices;
  const voices = (async () => {
    const res = await fetch(
      `https://texttospeech.googleapis.com/v1/voices?key=${encodeURIComponent(key)}`,
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(googleTtsError(json, res.statusText));
    return (json.voices ?? []) as GoogleVoice[];
  })();
  voiceList = { key, voices };
  // Don't remember a failure: the doctor may turn the API on and try again.
  voices.catch(() => {
    if (voiceList?.voices === voices) voiceList = null;
  });
  return voices;
}

/** Forget the voice list, e.g. after the key changes. */
export function resetGoogleVoices() {
  voiceList = null;
}

function googleTtsError(json: unknown, fallback: string): string {
  const err = (json as { error?: { message?: string; status?: string } })
    ?.error;
  const msg = err?.message ?? fallback;
  if (/has not been used|is disabled|SERVICE_DISABLED/i.test(msg))
    return "Google's Text-to-Speech API is not turned on for this key. In Google Cloud, open APIs & Services → Library, search “Cloud Text-to-Speech API” and click Enable.";
  if (/API key not valid/i.test(msg))
    return "Google rejected the API key. Check it in Settings.";
  if (/not allowed|restricted|blocked/i.test(msg))
    return "This Google key isn't allowed to use Text-to-Speech. In Google Cloud → Credentials, edit the key and add Cloud Text-to-Speech API to its allowed APIs.";
  return `Google voice: ${msg}`;
}

/** The best Google voice for a language: South African first, then any variant. */
export function pickGoogleVoice(
  voices: GoogleVoice[],
  code: LangCode,
  overrides?: LangCodeOverrides,
): { languageCode: string; name: string } | null {
  const configured = (
    engineCode(code, "googleStt", overrides) ?? `${code}-ZA`
  ).toLowerCase();
  const wanted = [configured, `${code}-za`];
  const score = (v: GoogleVoice, l: string) => {
    const ll = l.toLowerCase();
    let s = wanted.includes(ll) ? 100 : ll.split("-")[0] === code ? 50 : 0;
    if (!s) return 0;
    // Prefer the more natural voice types.
    if (/Chirp3|Chirp-HD/i.test(v.name)) s += 4;
    else if (/Neural2|Wavenet/i.test(v.name)) s += 3;
    else if (/Standard/i.test(v.name)) s += 1;
    return s;
  };
  let best: { languageCode: string; name: string; s: number } | null = null;
  for (const v of voices)
    for (const l of v.languageCodes) {
      const s = score(v, l);
      if (s && (!best || s > best.s))
        best = { languageCode: l, name: v.name, s };
    }
  return best && { languageCode: best.languageCode, name: best.name };
}

/** Whether Google has a voice for this language. Null when the list can't be fetched. */
export async function googleCanSpeak(
  key: string,
  code: LangCode,
  overrides?: LangCodeOverrides,
): Promise<boolean> {
  return !!pickGoogleVoice(await googleVoices(key), code, overrides);
}

let audio: HTMLAudioElement | null = null;

function stopAudio() {
  if (audio) {
    audio.pause();
    audio = null;
    endSpeaking();
  }
}

/** Plays an audio file as the app's voice. Resolves once playing starts. */
async function playAudio(src: string): Promise<void> {
  stopAudio();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  const a = new Audio(src);
  audio = a;
  startSpeaking();
  const finished = () => {
    if (audio === a) audio = null;
    endSpeaking();
  };
  a.onended = finished;
  a.onerror = finished;
  try {
    await a.play();
  } catch (e) {
    if (audio === a) audio = null;
    endSpeaking();
    throw new Error(
      `The laptop couldn't play the voice: ${(e as Error).message}`,
    );
  }
}

/** Speaks with Google. Throws a readable error. Resolves once playing starts. */
export async function googleSpeak(
  key: string,
  text: string,
  code: LangCode,
  overrides?: LangCodeOverrides,
): Promise<void> {
  const voice = pickGoogleVoice(await googleVoices(key), code, overrides);
  if (!voice) throw new Error(`Google has no ${lang(code).name} voice.`);
  const res = await fetch(
    `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { text },
        voice,
        audioConfig: { audioEncoding: "MP3", speakingRate: 0.92 },
      }),
    },
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(googleTtsError(json, res.statusText));
  if (!json.audioContent) throw new Error("Google returned no audio.");
  await playAudio(`data:audio/mpeg;base64,${json.audioContent}`);
}

export interface VoiceSettings {
  googleApiKey: string;
  azureSpeechKey?: string;
  azureSpeechRegion?: string;
  voiceGender?: "female" | "male";
  botlhaleRefreshToken?: string;
  langOverrides?: LangCodeOverrides;
}

export type VoiceEngine = "device" | "azure" | "botlhale" | "google";

export interface Spoken {
  engine: VoiceEngine;
  /** The language whose voice read it: differs where a related voice stood in. */
  voiceLang: LangCode;
}

/**
 * Where a language has no voice of its own, the closest that reads it
 * understandably. isiXhosa, siSwati and isiNdebele are Nguni languages written
 * much like isiZulu (clicks included); Sesotho is a Sotho-Tswana language like
 * Sepedi and Setswana, and falls back to the isiZulu voice when neither of
 * those is available (no service has a Sesotho voice).
 */
export const RELATED_VOICE: Partial<Record<LangCode, LangCode[]>> = {
  xh: ["zu"],
  ss: ["zu"],
  nr: ["zu"],
  st: ["nso", "tn", "zu"],
};

/** Botlhale codes that turned out not to have a voice, so they aren't retried. */
const botlhaleMissing = new Set<string>();

const hasAzure = (s: VoiceSettings) =>
  !!(s.azureSpeechKey && s.azureSpeechRegion);

/**
 * Reads text aloud in the patient's language with the best voice there is:
 * the laptop's own; then a voice for the language itself from Microsoft,
 * Botlhale or Google; then a closely related language's voice. Throws a
 * readable error, naming what was tried, when none can.
 */
export async function speakTranslation(
  text: string,
  code: LangCode,
  s: VoiceSettings,
): Promise<Spoken> {
  if (!text) throw new Error("Nothing to read.");
  const name = lang(code).name;
  if (speak(text, code, s.langOverrides))
    return { engine: "device", voiceLang: code };
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new Error(
      `This laptop has no ${name} voice, and the online voices need the internet.`,
    );
  if (!hasAzure(s) && !s.botlhaleRefreshToken && !s.googleApiKey)
    throw new Error(
      `This laptop has no ${name} voice. Add a Microsoft Speech key in Settings for South African voices.`,
    );

  const problems: string[] = [];
  const attempt = async (f: () => Promise<boolean>) => {
    try {
      return await f();
    } catch (e) {
      problems.push((e as Error).message);
      return false;
    }
  };

  const tryAzure = (voiceLang: LangCode) =>
    attempt(async () => {
      if (!hasAzure(s)) return false;
      const key = s.azureSpeechKey!;
      const region = s.azureSpeechRegion!;
      const voice = pickAzureVoice(
        await azureVoices(key, region),
        voiceLang,
        s.voiceGender,
      );
      if (!voice) return false;
      await playAudio(await azureSynthesize(key, region, voice, text));
      return true;
    });

  const tryBotlhale = (voiceLang: LangCode) =>
    attempt(async () => {
      const bCode = BOTLHALE_VOICES[voiceLang] ?? BOTLHALE_MAYBE[voiceLang];
      if (!s.botlhaleRefreshToken || !bCode || botlhaleMissing.has(bCode))
        return false;
      try {
        await playAudio(
          await botlhaleSynthesize(s.botlhaleRefreshToken, text, bCode),
        );
        return true;
      } catch (e) {
        // An unlisted language comes back as a request error; remember it.
        const msg = (e as Error).message;
        if (!BOTLHALE_VOICES[voiceLang] && !/connect|internet|fetch/i.test(msg))
          botlhaleMissing.add(bCode);
        throw e;
      }
    });

  const tryGoogle = () =>
    attempt(async () => {
      if (!s.googleApiKey) return false;
      const list = await googleVoices(s.googleApiKey);
      if (!pickGoogleVoice(list, code, s.langOverrides)) return false;
      await googleSpeak(s.googleApiKey, text, code, s.langOverrides);
      return true;
    });

  if (await tryAzure(code)) return { engine: "azure", voiceLang: code };
  if (await tryBotlhale(code)) return { engine: "botlhale", voiceLang: code };
  if (await tryGoogle()) return { engine: "google", voiceLang: code };
  for (const rel of RELATED_VOICE[code] ?? []) {
    if (await tryAzure(rel)) return { engine: "azure", voiceLang: rel };
    if (await tryBotlhale(rel)) return { engine: "botlhale", voiceLang: rel };
  }

  if (!hasAzure(s))
    problems.push(
      "Adding a Microsoft Speech key in Settings gives isiZulu, isiXhosa, siSwati, isiNdebele and Sesotho voices.",
    );
  throw new Error(
    `No ${name} voice could read this. ${[...new Set(problems)].join(" ")}`.trim(),
  );
}

/** Voice lists already fetched, for showing the plan without speaking. */
export interface KnownVoices {
  google: GoogleVoice[] | null;
  azure: AzureVoice[] | null;
}

/** What will read each language aloud, as far as can be known without speaking. */
export function voicePlan(
  code: LangCode,
  s: VoiceSettings,
  known: KnownVoices,
): { engine: VoiceEngine; voiceLang: LangCode; unsure?: boolean } | null {
  const azure = (c: LangCode) =>
    !!known.azure && !!pickAzureVoice(known.azure, c, s.voiceGender);
  const botlhale = (c: LangCode) =>
    !!s.botlhaleRefreshToken && !!BOTLHALE_VOICES[c];
  if (canSpeak(code, s.langOverrides))
    return { engine: "device", voiceLang: code };
  if (azure(code)) return { engine: "azure", voiceLang: code };
  if (botlhale(code)) return { engine: "botlhale", voiceLang: code };
  if (known.google && pickGoogleVoice(known.google, code, s.langOverrides))
    return { engine: "google", voiceLang: code };
  for (const rel of RELATED_VOICE[code] ?? []) {
    if (azure(rel)) return { engine: "azure", voiceLang: rel };
    if (botlhale(rel)) return { engine: "botlhale", voiceLang: rel };
  }
  if (s.botlhaleRefreshToken && BOTLHALE_MAYBE[code])
    return { engine: "botlhale", voiceLang: code, unsure: true };
  return null;
}

// ---- Not hearing ourselves ----

let speakingSince = 0;
let speakingUntil = 0;

function startSpeaking() {
  speakingSince = Date.now();
  speakingUntil = Infinity;
}

function endSpeaking() {
  speakingUntil = Date.now();
}

/**
 * True while the app's own voice is playing, and for a moment after.
 *
 * On a speakerphone call the laptop's microphone hears everything, including
 * the translation the app reads out. Anything heard in this window is the app
 * itself, not the doctor or the patient, and is dropped.
 */
export function appVoiceHeard(startedAt: number, endedAt = startedAt): boolean {
  if (!speakingSince) return false;
  const tail = 800;
  return startedAt <= speakingUntil + tail && endedAt >= speakingSince;
}

// Voices load asynchronously in Chrome.
if (typeof speechSynthesis !== "undefined") speechSynthesis.getVoices();
