/**
 * Botlhale AI (South Africa): voices for South African languages that laptops
 * and Google don't have. https://docs-apis.botlhale.xyz
 *
 * The doctor connects once with an email and password (Botlhale emails the
 * password); the app keeps only the long-lived refresh token and swaps it for
 * a short-lived bearer token when it needs one.
 */
import type { LangCode } from "./languages";

export const BOTLHALE_API = "https://api.botlhale.xyz";

/** Languages Botlhale lists with a text-to-speech voice, and its codes for them. */
export const BOTLHALE_VOICES: Partial<Record<LangCode, string>> = {
  en: "en-ZA",
  af: "af-ZA",
  zu: "zu-ZA",
  xh: "xh-ZA",
  tn: "tn-ZA",
  nso: "nso-ZA",
  ve: "vr-ZA",
};

/**
 * Languages Botlhale lists without a voice (yet): tried with their own code
 * first, in case one has been added since.
 */
export const BOTLHALE_MAYBE: Partial<Record<LangCode, string>> = {
  st: "st-ZA",
  ts: "ts-ZA",
  ss: "ss-ZA",
  nr: "nr-ZA",
};

/**
 * Where a language has no voice of its own, the closest one that reads it
 * understandably: siSwati and isiNdebele are Nguni languages written much like
 * isiZulu; Sesotho is a Sotho-Tswana language like Sepedi and Setswana.
 */
export const RELATED_VOICE: Partial<Record<LangCode, LangCode>> = {
  ss: "zu",
  nr: "zu",
  st: "nso",
};

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return {
      error: text
        .replace(/<[^>]+>/g, " ")
        .trim()
        .slice(0, 200),
    };
  }
}

function errorOf(json: Record<string, unknown>, fallback: string): string {
  const e = json.error ?? json.message ?? json.detail;
  return typeof e === "string" && e ? e : fallback;
}

function form(fields: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

/** Asks Botlhale to create an account; it emails a temporary password. */
export async function botlhaleCreateUser(email: string): Promise<string> {
  const res = await fetch(`${BOTLHALE_API}/auth/create_user`, {
    method: "POST",
    body: form({ email }),
  });
  const json = await readJson(res);
  if (!res.ok)
    throw new Error(`Botlhale: ${errorOf(json, res.statusText || "failed")}`);
  return errorOf(json, "Account created. Check your email for the password.");
}

/** Logs in and returns the long-lived refresh token. */
export async function botlhaleLogin(
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(`${BOTLHALE_API}/auth/login`, {
    method: "POST",
    body: form({ email, password }),
  });
  const json = await readJson(res);
  const token = json.refresh_token ?? json.refreshToken;
  if (!res.ok || typeof token !== "string")
    throw new Error(
      `Botlhale login: ${errorOf(json, res.statusText || "no token returned")}`,
    );
  return token;
}

let bearer: { refresh: string; token: string; until: number } | null = null;

/** A bearer token for API calls, refreshed shortly before it expires. */
export async function botlhaleBearer(
  refresh: string,
  force = false,
): Promise<string> {
  if (!force && bearer?.refresh === refresh && Date.now() < bearer.until)
    return bearer.token;
  const res = await fetch(`${BOTLHALE_API}/auth/generate`, {
    method: "POST",
    body: form({ refresh_token: refresh }),
  });
  const json = await readJson(res);
  const auth = (json.AuthenticationResult ?? {}) as Record<string, unknown>;
  const token = auth.IdToken ?? json.token ?? json.IdToken ?? json.id_token;
  if (!res.ok || typeof token !== "string") {
    bearer = null;
    throw new Error(
      res.status === 401
        ? "Botlhale didn't accept the saved connection. Connect again in Settings."
        : `Botlhale: ${errorOf(json, res.statusText || "no token returned")}`,
    );
  }
  const secs = Number(auth.ExpiresIn ?? json.expires ?? 3600) || 3600;
  bearer = { refresh, token, until: Date.now() + (secs - 120) * 1000 };
  return token;
}

/** The first web address in a response, wherever Botlhale put it. */
export function audioUrlOf(json: unknown): string | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  for (const k of [
    "speech_responseURL",
    "audio_url",
    "SpeechResponseURL",
    "audioUrl",
    "url",
  ])
    if (typeof o[k] === "string" && /^https?:\/\//.test(o[k] as string))
      return o[k] as string;
  for (const v of Object.values(o)) {
    if (typeof v === "string" && /^https?:\/\/\S+$/.test(v)) return v;
    if (v && typeof v === "object") {
      const inner = audioUrlOf(v);
      if (inner) return inner;
    }
  }
  return null;
}

/** Turns text into speech; returns the address of the audio file. */
export async function botlhaleSynthesize(
  refresh: string,
  text: string,
  languageCode: string,
): Promise<string> {
  const call = async (token: string) =>
    fetch(`${BOTLHALE_API}/tts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      // The docs show both field names; send both.
      body: form({ language_code: languageCode, text_msg: text, text }),
    });
  let res = await call(await botlhaleBearer(refresh));
  if (res.status === 401) res = await call(await botlhaleBearer(refresh, true));
  const json = await readJson(res);
  if (!res.ok)
    throw new Error(`Botlhale voice: ${errorOf(json, res.statusText)}`);
  const url = audioUrlOf(json);
  if (!url) throw new Error("Botlhale returned no audio.");
  return url;
}
