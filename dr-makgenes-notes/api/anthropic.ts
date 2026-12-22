import { allowed, env, json, refuse, relay } from "./_guard";

export const config = { runtime: "edge" };

/** The models the app offers in Settings. */
const MODELS = new Set([
  "claude-opus-5-5",
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
]);
const PASS_HEADERS = [
  "anthropic-version",
  "anthropic-beta",
  "content-type",
  "accept",
];

/** Claude for the app's interpreter, notes and assistant: POST /api/anthropic/v1/messages. */
export default async function handler(req: Request): Promise<Response> {
  const key = env("ANTHROPIC_API_KEY");
  if (!key)
    return json(
      { error: { message: "The practice has no AI key set up." } },
      503,
    );
  if (req.method !== "POST")
    return json({ error: { message: "Use POST." } }, 405);
  const refused = refuse(req);
  if (refused) return refused;
  const denied = await allowed(req);
  if (denied) return denied;

  const text = await req.text();
  let body: { model?: string; max_tokens?: number };
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: { message: "Not JSON." } }, 400);
  }
  if (!body.model || !MODELS.has(body.model))
    return json(
      { error: { type: "permission_error", message: "Model not offered." } },
      403,
    );
  if (!body.max_tokens || body.max_tokens > 32_000)
    return json({ error: { message: "max_tokens out of range." } }, 400);

  const headers = new Headers({ "x-api-key": key });
  for (const h of PASS_HEADERS) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const query = new URL(req.url).search;
  const upstream = await fetch(
    `https://api.anthropic.com/v1/messages${query}`,
    {
      method: "POST",
      headers,
      body: text,
    },
  );
  return relay(upstream);
}
