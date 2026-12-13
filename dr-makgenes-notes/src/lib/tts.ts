/** Reading the doctor's translated words aloud, when the device has a voice for the language. */
import type { LangCode, LangCodeOverrides } from "./languages";
import { engineCode } from "./languages";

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

/** Returns false when there is no voice for the language on this device. */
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
  speechSynthesis.cancel();
  // Mark the app as speaking from now, before the voice starts, so the
  // microphone ignores it from the first syllable.
  speakingSince = Date.now();
  speakingUntil = Infinity;
  const done = () => {
    speakingUntil = Date.now();
  };
  u.onend = done;
  u.onerror = done;
  speechSynthesis.speak(u);
  return true;
}

let speakingSince = 0;
let speakingUntil = 0;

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
