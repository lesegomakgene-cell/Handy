/**
 * Reading the doctor's translated words aloud in the patient's language.
 *
 * Two voices: the device's own (works offline, but Macs and most laptops have
 * none for the Nguni and Sotho languages), and Google Cloud Text-to-Speech,
 * using the same Google key as speech recognition. The device voice is used
 * when there is one; otherwise Google, when it has a voice for the language.
 */
import type { LangCode, LangCodeOverrides } from "./languages";
import { engineCode, lang } from "./languages";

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

/** Speaks with Google. Throws a readable error. Resolves once playing starts. */
export async function googleSpeak(
  key: string,
  text: string,
  code: LangCode,
  overrides?: LangCodeOverrides,
): Promise<void> {
  const voice = pickGoogleVoice(await googleVoices(key), code, overrides);
  if (!voice)
    throw new Error(
      `Neither this laptop nor Google has a voice for ${lang(code).name}.`,
    );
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
  stopAudio();
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  const a = new Audio(`data:audio/mpeg;base64,${json.audioContent}`);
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

export type SpokenWith = "device" | "google";

/**
 * Reads text aloud in the patient's language with whichever voice exists.
 * Resolves to how it was spoken; throws a readable error when it can't be.
 */
export async function speakTranslation(
  text: string,
  code: LangCode,
  s: { googleApiKey: string; langOverrides?: LangCodeOverrides },
): Promise<SpokenWith> {
  if (!text) throw new Error("Nothing to read.");
  if (speak(text, code, s.langOverrides)) return "device";
  if (!s.googleApiKey)
    throw new Error(
      `This laptop has no ${lang(code).name} voice. Add a Google key in Settings to use Google's voices.`,
    );
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    throw new Error(
      `This laptop has no ${lang(code).name} voice, and Google's voices need the internet.`,
    );
  await googleSpeak(s.googleApiKey, text, code, s.langOverrides);
  return "google";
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
