/**
 * Optional cloud engines: Google Cloud Speech-to-Text and Translation (one API
 * key, both covering all 11 languages), and any OpenAI-compatible
 * transcription server (e.g. a Whisper server on the practice's own network).
 */
import type { LangCode } from "./languages";
import { engineCode, lang } from "./languages";
import type { Settings } from "./types";
import { toB64 } from "./crypto";

export async function googleTranslate(
  s: Settings,
  text: string,
  from: LangCode,
  to: LangCode,
): Promise<string> {
  if (!s.googleApiKey)
    throw new Error(
      "Add a Google Cloud API key in Settings to use Google Translate.",
    );
  const res = await fetch(
    `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(s.googleApiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        q: text,
        source: engineCode(from, "googleTranslate", s.langOverrides),
        target: engineCode(to, "googleTranslate", s.langOverrides),
        format: "text",
      }),
    },
  );
  const json = await res.json();
  if (!res.ok)
    throw new Error(
      `Google Translate: ${json?.error?.message ?? res.statusText}`,
    );
  const out: string | undefined = json?.data?.translations?.[0]?.translatedText;
  if (out === undefined) throw new Error("Google Translate returned nothing.");
  return out;
}

/** Language codes Google accepted, remembered for the session. */
const acceptedSttCode = new Map<LangCode, { code: string; alt: boolean }>();

/** The codes to try for a language: the configured one first, then common alternatives. */
export function sttCandidates(configured: string, code: LangCode): string[] {
  const iso = code;
  return [...new Set([configured, `${iso}-ZA`, `${iso}-Latn-ZA`, iso])];
}

export async function googleTranscribe(
  s: Settings,
  audio: Blob,
  code: LangCode,
): Promise<string> {
  if (!s.googleApiKey)
    throw new Error(
      "Add a Google Cloud API key in Settings to use Google speech recognition.",
    );
  const content = toB64(await audio.arrayBuffer());
  const configured = engineCode(code, "googleStt", s.langOverrides)!;
  const english = engineCode("en", "googleStt", s.langOverrides)!;
  const known = acceptedSttCode.get(code);
  // Tries in order: the code that worked before, the configured code with
  // English allowed too (people switch languages mid-sentence), then each
  // code alone and its alternatives, so one rejected option doesn't stop a call.
  const attempts: { code: string; alt: boolean }[] = known
    ? [known]
    : sttCandidates(configured, code).flatMap((c, i) =>
        code === "en"
          ? [{ code: c, alt: false }]
          : i === 0
            ? [
                { code: c, alt: true },
                { code: c, alt: false },
              ]
            : [{ code: c, alt: false }],
      );
  let lastMsg = "";
  for (const at of attempts) {
    const res = await fetch(
      `https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(s.googleApiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          config: {
            encoding: "WEBM_OPUS",
            sampleRateHertz: 48000,
            languageCode: at.code,
            ...(at.alt ? { alternativeLanguageCodes: [english] } : {}),
            enableAutomaticPunctuation: true,
          },
          audio: { content },
        }),
      },
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      acceptedSttCode.set(code, at);
      const results: { alternatives?: { transcript?: string }[] }[] =
        json?.results ?? [];
      return results
        .map((r) => r.alternatives?.[0]?.transcript ?? "")
        .join(" ")
        .trim();
    }
    lastMsg = json?.error?.message ?? res.statusText;
    // Only a rejected language or option is worth another try; a bad key,
    // quota or network problem is the same for every code.
    const retryable =
      res.status === 400 &&
      !/API key|API_KEY/i.test(lastMsg) &&
      /language|alternative|not supported|invalid/i.test(lastMsg);
    if (!retryable || known) break;
  }
  if (known) acceptedSttCode.delete(code);
  throw new Error(
    `Google speech (${lang(code).name}, code "${configured}"): ${lastMsg}`,
  );
}

export async function openAiCompatibleTranscribe(
  s: Settings,
  audio: Blob,
  code: LangCode,
): Promise<string> {
  if (!s.openaiSttUrl)
    throw new Error("Set the transcription server URL in Settings.");
  const form = new FormData();
  form.append(
    "file",
    audio,
    `speech.${audio.type.includes("ogg") ? "ogg" : audio.type.includes("mp4") ? "m4a" : "webm"}`,
  );
  form.append("model", s.openaiSttModel || "whisper-1");
  const iso = engineCode(code, "whisper", s.langOverrides);
  if (iso) form.append("language", iso);
  const res = await fetch(s.openaiSttUrl, {
    method: "POST",
    headers: s.openaiSttKey
      ? { Authorization: `Bearer ${s.openaiSttKey}` }
      : undefined,
    body: form,
  });
  if (!res.ok)
    throw new Error(
      `Transcription server: ${res.status} ${await res.text().catch(() => "")}`.trim(),
    );
  const json = await res.json();
  return String(json.text ?? "").trim();
}

export async function transcribe(
  s: Settings,
  audio: Blob,
  code: LangCode,
): Promise<string> {
  if (s.sttEngine === "openai-compatible")
    return openAiCompatibleTranscribe(s, audio, code);
  return googleTranscribe(s, audio, code);
}
