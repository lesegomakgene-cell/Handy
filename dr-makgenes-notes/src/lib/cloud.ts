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
  const primary = engineCode(code, "googleStt", s.langOverrides)!;
  const res = await fetch(
    `https://speech.googleapis.com/v1/speech:recognize?key=${encodeURIComponent(s.googleApiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config: {
          encoding: "WEBM_OPUS",
          sampleRateHertz: 48000,
          languageCode: primary,
          // South Africans switch between languages mid-sentence: let English through too.
          alternativeLanguageCodes:
            code === "en"
              ? []
              : [engineCode("en", "googleStt", s.langOverrides)],
          enableAutomaticPunctuation: true,
        },
        audio: { content },
      }),
    },
  );
  const json = await res.json();
  if (!res.ok) {
    const msg: string = json?.error?.message ?? res.statusText;
    throw new Error(
      `Google speech (${lang(code).name}, code "${primary}"): ${msg}`,
    );
  }
  const results: { alternatives?: { transcript?: string }[] }[] =
    json?.results ?? [];
  return results
    .map((r) => r.alternatives?.[0]?.transcript ?? "")
    .join(" ")
    .trim();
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
