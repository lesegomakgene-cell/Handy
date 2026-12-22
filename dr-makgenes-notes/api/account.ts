import { accountsOn, json, refuse, rpc } from "./_guard";

export const config = { runtime: "edge" };

/** A doctor checks their access code: POST {code} → name and this month's use. */
export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  const refused = refuse(req, 10_000);
  if (refused) return refused;
  if (!accountsOn()) return json({ ok: false, reason: "off" });
  let code = "";
  try {
    code = String(((await req.json()) as { code?: unknown }).code ?? "");
  } catch {
    return json({ ok: false, reason: "json" }, 400);
  }
  if (!code.trim()) return json({ ok: false, reason: "unknown" });
  try {
    return json(await rpc("dmn_whoami", { p_code: code }));
  } catch {
    return json({ ok: false, reason: "unavailable" }, 503);
  }
}
