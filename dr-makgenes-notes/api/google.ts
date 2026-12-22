import { allowed, env, json, refuse, relay } from "./_guard";

export const config = { runtime: "edge" };

const ENDPOINTS: Record<string, { url: string; method: "GET" | "POST" }> = {
  translate: {
    url: "https://translation.googleapis.com/language/translate/v2",
    method: "POST",
  },
  speech: {
    url: "https://speech.googleapis.com/v1/speech:recognize",
    method: "POST",
  },
  voices: {
    url: "https://texttospeech.googleapis.com/v1/voices",
    method: "GET",
  },
  tts: {
    url: "https://texttospeech.googleapis.com/v1/text:synthesize",
    method: "POST",
  },
};

/** Google speech-to-text, translation and voices: /api/google?op=… */
export default async function handler(req: Request): Promise<Response> {
  const key = env("GOOGLE_API_KEY");
  if (!key)
    return json(
      { error: { message: "The practice has no Google key set up." } },
      503,
    );
  const op = ENDPOINTS[new URL(req.url).searchParams.get("op") ?? ""];
  if (!op) return json({ error: { message: "Unknown service." } }, 404);
  if (req.method !== op.method)
    return json({ error: { message: `Use ${op.method}.` } }, 405);
  const refused = refuse(req, 12_000_000);
  if (refused) return refused;
  const denied = await allowed(req);
  if (denied) return denied;
  const upstream = await fetch(`${op.url}?key=${encodeURIComponent(key)}`, {
    method: op.method,
    headers: { "content-type": "application/json" },
    body: op.method === "POST" ? await req.text() : undefined,
  });
  return relay(upstream);
}
