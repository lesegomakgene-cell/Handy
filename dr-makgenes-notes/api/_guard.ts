/**
 * Shared checks for the hosted services. The keys live only in the server's
 * environment; these functions pass the app's requests on with them.
 *
 * They answer only this site's own pages (the browser's Origin header), so
 * other websites can't spend the practice's keys from their visitors'
 * browsers. Set a monthly spend limit with each provider as the backstop.
 */
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
}

/** Null when the request may go on; otherwise the refusal to send back. */
export function refuse(req: Request, maxBytes = 2_000_000): Response | null {
  const host = new URL(req.url).host;
  const origin = req.headers.get("origin") ?? req.headers.get("referer");
  let from = "";
  try {
    from = origin ? new URL(origin).host : "";
  } catch {
    from = "";
  }
  if (from !== host)
    return json(
      { error: { message: "Only this app may use this service." } },
      403,
    );
  const size = Number(req.headers.get("content-length") ?? 0);
  if (size > maxBytes)
    return json({ error: { message: "Request too large." } }, 413);
  return null;
}

export function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

/** Passes an upstream answer back, streaming, without its own headers. */
export function relay(res: Response): Response {
  const headers = new Headers({ "cache-control": "no-store" });
  const type = res.headers.get("content-type");
  if (type) headers.set("content-type", type);
  return new Response(res.body, { status: res.status, headers });
}

/**
 * Doctor accounts: on once the website has the accounts database. Then every
 * hosted request needs the doctor's access code, and each consultation counts
 * once against the doctor's monthly limit. No patient data goes there.
 */
export function accountsOn(): boolean {
  return !!env("SUPABASE_URL") && !!env("SUPABASE_KEY");
}

/** Calls one of the accounts database's functions. */
export async function rpc<T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  const base = env("SUPABASE_URL").replace(/\/+$/, "");
  const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      apikey: env("SUPABASE_KEY"),
      "content-type": "application/json",
    },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`accounts ${res.status}`);
  return (await res.json()) as T;
}

interface Check {
  ok: boolean;
  reason: string;
  used?: number;
  cap?: number;
}

function accountError(
  type: "account" | "cap",
  message: string,
  status: number,
) {
  return json({ error: { type, message } }, status);
}

/** Null when this doctor may use the practice's services now. */
export async function allowed(req: Request): Promise<Response | null> {
  if (!accountsOn()) return null;
  const code = req.headers.get("x-dmn-code") ?? "";
  if (!code)
    return accountError(
      "account",
      "Enter the access code from your practice in Settings.",
      401,
    );
  let r: Check;
  try {
    r = await rpc<Check>("dmn_check", {
      p_code: code,
      p_consult: req.headers.get("x-dmn-consult") ?? "",
    });
  } catch {
    return accountError(
      "account",
      "Could not check your access code. Try again in a moment.",
      503,
    );
  }
  if (r.ok) return null;
  if (r.reason === "cap")
    return accountError(
      "cap",
      `You have used this month's ${r.cap} consultations. Ask the practice to raise your limit.`,
      402,
    );
  return accountError(
    "account",
    r.reason === "inactive"
      ? "The practice has paused your access."
      : "Your access code was not recognised. Check it in Settings.",
    401,
  );
}
