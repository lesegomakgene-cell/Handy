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
