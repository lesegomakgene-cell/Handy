import { accountMessage, HOSTED, hostedUrl } from "./hosted";
/**
 * Microsoft Azure AI Speech: natural isiZulu, Afrikaans and South African
 * English voices. Instant sign-up, with a free monthly allowance.
 * https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech
 */
import type { LangCode } from "./languages";

export interface AzureVoice {
  ShortName: string;
  Locale: string;
  Gender: string;
  SecondaryLocaleList?: string[];
}

const base = (region: string) =>
  `https://${region.trim().toLowerCase()}.tts.speech.microsoft.com/cognitiveservices`;

function azureError(status: number, text: string): string {
  const account = accountMessage(text);
  if (account) return account;
  if (status === 401 || status === 403)
    return "Microsoft rejected the Speech key. Check the key and its region in Settings.";
  if (status === 429)
    return "Microsoft's free voice allowance is used up for now. Try again shortly.";
  return `Microsoft voice: ${text.slice(0, 160) || status}`;
}

let cache: { id: string; voices: Promise<AzureVoice[]> } | null = null;

/** Microsoft's voices for this key and region, fetched once. */
export function azureVoices(
  key: string,
  region: string,
): Promise<AzureVoice[]> {
  const id = `${region}|${key}`;
  if (cache?.id === id) return cache.voices;
  const voices = (async () => {
    let res: Response;
    try {
      res =
        key === HOSTED
          ? await fetch(hostedUrl("azure?op=voices"))
          : await fetch(`${base(region)}/voices/list`, {
              headers: { "Ocp-Apim-Subscription-Key": key },
            });
    } catch {
      throw new Error(
        `Can't reach Microsoft's voices in region “${region}”. Check the region in Settings and the internet.`,
      );
    }
    if (!res.ok) throw new Error(azureError(res.status, await res.text()));
    return (await res.json()) as AzureVoice[];
  })();
  cache = { id, voices };
  voices.catch(() => {
    if (cache?.voices === voices) cache = null;
  });
  return voices;
}

/** The voice for a language: its South African locale, in the preferred gender. */
export function pickAzureVoice(
  voices: AzureVoice[],
  code: LangCode,
  gender: "female" | "male" = "female",
): AzureVoice | null {
  const locale = `${code}-za`;
  const matching = voices.filter((v) => v.Locale.toLowerCase() === locale);
  return (
    matching.find((v) => v.Gender.toLowerCase() === gender) ??
    matching[0] ??
    null
  );
}

const escapeXml = (s: string) =>
  s.replace(
    /[<>&'"]/g,
    (c) =>
      ({
        "<": "&lt;",
        ">": "&gt;",
        "&": "&amp;",
        "'": "&apos;",
        '"': "&quot;",
      })[c]!,
  );

/** Speaks text with a Microsoft voice; returns the MP3 as a playable address. */
export async function azureSynthesize(
  key: string,
  region: string,
  voice: AzureVoice,
  text: string,
): Promise<string> {
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.Locale}">` +
    `<voice name="${voice.ShortName}"><prosody rate="-8%">${escapeXml(text)}</prosody></voice></speak>`;
  const res = await fetch(
    key === HOSTED ? hostedUrl("azure?op=tts") : `${base(region)}/v1`,
    {
      method: "POST",
      headers: {
        ...(key === HOSTED ? {} : { "Ocp-Apim-Subscription-Key": key }),
        "Content-Type": "application/ssml+xml",
        "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      },
      body: ssml,
    },
  );
  if (!res.ok) throw new Error(azureError(res.status, await res.text()));
  const blob = await res.blob();
  if (!blob.size) throw new Error("Microsoft returned no audio.");
  return URL.createObjectURL(blob);
}
