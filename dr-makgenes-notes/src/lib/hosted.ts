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
  /** Doctors need the practice's access code to use these. */
  accounts: boolean;
}

export const NO_HOSTED: HostedServices = {
  claude: false,
  google: false,
  azure: false,
  accounts: false,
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

let accessCode = "";
let activeConsult = "";

/** The doctor's access code, sent with every request to the website. */
export function setAccessCode(code: string): void {
  accessCode = code.trim();
}

/** The consultation now open: the website counts each one once a month. */
export function setActiveConsult(id: string): void {
  activeConsult = id;
}

/**
 * Adds the access code and the open consultation to this site's own /api/
 * requests, whichever part of the app makes them. Nothing else is touched.
 */
export function installAccountHeaders(): void {
  if (typeof window === "undefined" || typeof fetch === "undefined") return;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    let url: URL;
    try {
      url = new URL(raw, location.href);
    } catch {
      return original(input, init);
    }
    if (
      url.origin !== location.origin ||
      !url.pathname.includes("/api/") ||
      (!accessCode && !activeConsult)
    )
      return original(input, init);
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    if (accessCode) headers.set("x-dmn-code", accessCode);
    if (activeConsult) headers.set("x-dmn-consult", activeConsult);
    return original(input, { ...init, headers });
  };
}

/**
 * The website's own refusal (wrong access code, monthly limit reached), as one
 * line for the doctor; null for any other error.
 */
export function accountMessage(body: unknown): string | null {
  let parsed = body;
  if (typeof body === "string") {
    try {
      parsed = JSON.parse(body);
    } catch {
      return null;
    }
  }
  const err = (parsed as { error?: { type?: string; message?: string } } | null)
    ?.error;
  return err && (err.type === "account" || err.type === "cap") && err.message
    ? err.message
    : null;
}

export interface AccountStatus {
  ok: boolean;
  reason?: string;
  name?: string;
  used?: number;
  cap?: number;
}

/** Checks an access code with the website. */
export async function checkAccessCode(code: string): Promise<AccountStatus> {
  try {
    const res = await fetch(hostedUrl("account"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    });
    return (await res.json()) as AccountStatus;
  } catch {
    return { ok: false, reason: "offline" };
  }
}

/** Why a code was refused, for the doctor. */
export function accountReason(s: AccountStatus): string {
  switch (s.reason) {
    case "inactive":
      return "The practice has paused this access code.";
    case "offline":
    case "unavailable":
      return "Could not reach the practice to check the code. Try again in a moment.";
    case "off":
      return "This website does not use access codes.";
    default:
      return "That access code was not recognised. Check it with the practice.";
  }
}
