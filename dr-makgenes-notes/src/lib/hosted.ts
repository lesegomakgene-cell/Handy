/**
 * Keys the practice provides on the server, so doctors need none of their own.
 *
 * When the website has a service's key, the app stores this marker instead of
 * a key, and sends that service's requests to the website, which adds the key.
 * A doctor's own key, entered in Settings, always wins.
 */
export const HOSTED = "hosted";

export interface HostedServices {
  claude: boolean;
  google: boolean;
  azure: boolean;
}

export const NO_HOSTED: HostedServices = {
  claude: false,
  google: false,
  azure: false,
};

const CACHE_KEY = "dmn-hosted";

/** What the website provides; remembered for opening offline. */
export async function fetchHosted(timeoutMs = 3000): Promise<HostedServices> {
  const remembered = (): HostedServices => {
    try {
      return {
        ...NO_HOSTED,
        ...JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}"),
      };
    } catch {
      return NO_HOSTED;
    }
  };
  if (typeof fetch === "undefined" || typeof location === "undefined")
    return NO_HOSTED;
  try {
    const res = await fetch("./api/config", {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    // A copy of the app run from files, or a host without the services.
    if (!res.ok || !res.headers.get("content-type")?.includes("json"))
      return NO_HOSTED;
    const got = { ...NO_HOSTED, ...(await res.json()) } as HostedServices;
    localStorage.setItem(CACHE_KEY, JSON.stringify(got));
    return got;
  } catch {
    return remembered();
  }
}

/** The website's address for a hosted service. */
export function hostedUrl(path: string): string {
  return new URL(`./api/${path}`, location.href).toString();
}

type GoogleOp = "translate" | "speech" | "voices" | "tts";
const GOOGLE: Record<GoogleOp, string> = {
  translate: "https://translation.googleapis.com/language/translate/v2",
  speech: "https://speech.googleapis.com/v1/speech:recognize",
  voices: "https://texttospeech.googleapis.com/v1/voices",
  tts: "https://texttospeech.googleapis.com/v1/text:synthesize",
};

/** A Google endpoint with the doctor's key, or the website's hosted copy. */
export function googleUrl(op: GoogleOp, key: string): string {
  return key === HOSTED
    ? hostedUrl(`google?op=${op}`)
    : `${GOOGLE[op]}?key=${encodeURIComponent(key)}`;
}
