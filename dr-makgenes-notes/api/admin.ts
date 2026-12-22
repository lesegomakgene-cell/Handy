import { accountsOn, env, json, refuse, rpc } from "./_guard";

export const config = { runtime: "edge" };

/** Compares without stopping at the first difference. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

interface AdminRequest {
  password?: string;
  op?: "list" | "add" | "update" | "new_code";
  name?: string;
  email?: string;
  cap?: number;
  id?: string;
  active?: boolean;
}

/**
 * The practice manages its doctors: POST {password, op, …}.
 * The password is DMN_ADMIN_PASSWORD in the website's environment; the
 * accounts database takes it on first use and checks it on every call.
 */
export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, reason: "method" }, 405);
  const refused = refuse(req, 20_000);
  if (refused) return refused;
  const password = env("DMN_ADMIN_PASSWORD");
  if (!accountsOn() || password.length < 12)
    return json({ ok: false, reason: "off" });

  let body: AdminRequest;
  try {
    body = (await req.json()) as AdminRequest;
  } catch {
    return json({ ok: false, reason: "json" }, 400);
  }
  if (!same(String(body.password ?? ""), password)) {
    // Slows down guessing.
    await new Promise((r) => setTimeout(r, 700));
    return json({ ok: false, reason: "denied" }, 403);
  }

  try {
    await rpc("dmn_admin_setup", { p_secret: password });
    const p_secret = password;
    switch (body.op) {
      case "list":
        return json(await rpc("dmn_admin_list", { p_secret }));
      case "add":
        return json(
          await rpc("dmn_admin_add", {
            p_secret,
            p_name: String(body.name ?? "").slice(0, 120),
            p_email: String(body.email ?? "").slice(0, 200),
            p_cap: Math.max(0, Math.min(10_000, Number(body.cap ?? 40) || 0)),
          }),
        );
      case "update":
        return json(
          await rpc("dmn_admin_update", {
            p_secret,
            p_id: String(body.id ?? ""),
            p_cap:
              body.cap === undefined
                ? null
                : Math.max(0, Math.min(10_000, Number(body.cap) || 0)),
            p_active: typeof body.active === "boolean" ? body.active : null,
          }),
        );
      case "new_code":
        return json(
          await rpc("dmn_admin_new_code", {
            p_secret,
            p_id: String(body.id ?? ""),
          }),
        );
      default:
        return json({ ok: false, reason: "op" }, 400);
    }
  } catch {
    return json({ ok: false, reason: "unavailable" }, 503);
  }
}
