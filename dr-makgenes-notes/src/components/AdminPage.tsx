import { useState } from "react";
import { Copy, KeyRound, Plus, RefreshCw } from "lucide-react";
import { APP_NAME } from "../lib/brand";
import { hostedUrl } from "../lib/hosted";

interface Doctor {
  id: string;
  name: string;
  email: string;
  cap: number;
  active: boolean;
  used: number;
  lastMonth: number;
}

interface Answer {
  ok: boolean;
  reason?: string;
  month?: string;
  doctors?: Doctor[];
  code?: string;
}

const REASONS: Record<string, string> = {
  off: "Doctor accounts are not switched on yet: add DMN_ADMIN_PASSWORD (at least 12 characters) to the website's environment variables in Vercel, then redeploy.",
  denied: "That password is not right.",
  exists:
    "The admin password in Vercel is not the one first used. Put the first one back, or ask for the accounts to be reset.",
  unavailable: "The accounts database did not answer. Try again in a moment.",
};

async function call(body: Record<string, unknown>): Promise<Answer> {
  try {
    const res = await fetch(hostedUrl("admin"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.headers.get("content-type")?.includes("json"))
      return { ok: false, reason: "off" };
    return (await res.json()) as Answer;
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/** For the practice: add doctors, give them codes, set monthly limits. */
export default function AdminPage() {
  const [password, setPassword] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [month, setMonth] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<{ name: string; code: string } | null>(
    null,
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [cap, setCap] = useState(40);

  async function run(body: Record<string, unknown>): Promise<Answer | null> {
    setBusy(true);
    setError("");
    const a = await call({ password, ...body });
    setBusy(false);
    if (!a.ok) {
      setError(REASONS[a.reason ?? ""] ?? "That did not work.");
      return null;
    }
    return a;
  }

  async function refresh() {
    const a = await run({ op: "list" });
    if (!a) return false;
    setDoctors(a.doctors ?? []);
    setMonth(a.month ?? "");
    return true;
  }

  async function update(d: Doctor, patch: { cap?: number; active?: boolean }) {
    if (await run({ op: "update", id: d.id, ...patch })) await refresh();
  }

  async function issueCode(d: Doctor) {
    if (
      !confirm(
        `Give ${d.name} a new access code? The old one stops working at once.`,
      )
    )
      return;
    const a = await run({ op: "new_code", id: d.id });
    if (a?.code) setNewCode({ name: d.name, code: a.code });
  }

  return (
    <div className="h-full overflow-auto bg-paper p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <header className="flex flex-wrap items-center gap-3">
          <img src="./icon.svg" alt="" className="h-9 w-9" />
          <h1 className="flex-1 font-serif text-2xl font-semibold text-brand">
            {APP_NAME}: practice admin
          </h1>
          <a className="btn-ghost text-sm" href="./">
            Open the app
          </a>
        </header>

        {!signedIn ? (
          <form
            className="card max-w-md p-6"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await refresh()) setSignedIn(true);
            }}
          >
            <label className="label" htmlFor="admin-pw">
              Admin password
            </label>
            <input
              id="admin-pw"
              type="password"
              className="input mb-3"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button className="btn-primary" disabled={busy}>
              <KeyRound size={16} /> {busy ? "Checking…" : "Sign in"}
            </button>
            {error && (
              <p className="mt-3 text-sm text-red-700" role="alert">
                {error}
              </p>
            )}
            <p className="mt-4 text-xs text-muted">
              The password is DMN_ADMIN_PASSWORD in the website's settings on
              Vercel. Nothing about patients is kept here: only doctors, their
              codes and how many consultations they ran.
            </p>
          </form>
        ) : (
          <>
            {error && (
              <p className="card p-3 text-sm text-red-700" role="alert">
                {error}
              </p>
            )}

            {newCode && (
              <div
                className="card border-brand bg-brand-soft p-5"
                data-testid="new-code"
              >
                <p className="text-sm">
                  Access code for <strong>{newCode.name}</strong>. Send it to
                  them; it is shown only this once.
                </p>
                <p className="my-3 font-mono text-xl tracking-wider select-all">
                  {newCode.code}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn-ghost text-sm"
                    onClick={() =>
                      void navigator.clipboard?.writeText(newCode.code)
                    }
                  >
                    <Copy size={14} /> Copy
                  </button>
                  <button
                    className="btn-ghost text-sm"
                    onClick={() => setNewCode(null)}
                  >
                    Done
                  </button>
                </div>
              </div>
            )}

            <form
              className="card grid gap-3 p-5 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end"
              onSubmit={async (e) => {
                e.preventDefault();
                const a = await run({ op: "add", name, email, cap });
                if (a?.code) {
                  setNewCode({ name: name.trim(), code: a.code });
                  setName("");
                  setEmail("");
                  await refresh();
                }
              }}
            >
              <div>
                <label className="label" htmlFor="d-name">
                  Doctor's name
                </label>
                <input
                  id="d-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="d-email">
                  Email (optional)
                </label>
                <input
                  id="d-email"
                  type="email"
                  className="input"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div>
                <label className="label" htmlFor="d-cap">
                  Consultations a month
                </label>
                <input
                  id="d-cap"
                  type="number"
                  min={0}
                  className="input"
                  value={cap}
                  onChange={(e) => setCap(Number(e.target.value))}
                />
              </div>
              <button className="btn-primary" disabled={busy}>
                <Plus size={16} /> Add doctor
              </button>
            </form>

            <section className="card overflow-x-auto p-5">
              <div className="mb-3 flex items-center gap-2">
                <h2 className="flex-1 font-serif text-lg font-semibold">
                  Doctors{month && ` · ${month}`}
                </h2>
                <button
                  className="btn-ghost text-sm"
                  onClick={() => void refresh()}
                  disabled={busy}
                >
                  <RefreshCw size={14} /> Refresh
                </button>
              </div>
              {doctors.length === 0 ? (
                <p className="text-sm text-muted">
                  No doctors yet. Add the first one above.
                </p>
              ) : (
                <table className="w-full text-sm" data-testid="doctors">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-2 pr-3">Doctor</th>
                      <th className="pr-3">This month</th>
                      <th className="pr-3">Last month</th>
                      <th className="pr-3">Monthly limit</th>
                      <th className="pr-3">Access</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {doctors.map((d) => (
                      <tr key={d.id} className="border-t border-black/5">
                        <td className="py-2 pr-3">
                          <div className="font-medium">{d.name}</div>
                          {d.email && (
                            <div className="text-xs text-muted">{d.email}</div>
                          )}
                        </td>
                        <td
                          className={`pr-3 ${d.used >= d.cap ? "font-semibold text-red-700" : ""}`}
                        >
                          {d.used} of {d.cap}
                        </td>
                        <td className="pr-3">{d.lastMonth}</td>
                        <td className="pr-3">
                          <input
                            type="number"
                            min={0}
                            className="input w-24"
                            aria-label={`Monthly limit for ${d.name}`}
                            defaultValue={d.cap}
                            onBlur={(e) => {
                              const v = Number(e.target.value);
                              if (v !== d.cap) void update(d, { cap: v });
                            }}
                          />
                        </td>
                        <td className="pr-3">
                          <button
                            className="btn-ghost text-xs"
                            onClick={() =>
                              void update(d, { active: !d.active })
                            }
                          >
                            {d.active ? "Active · pause" : "Paused · resume"}
                          </button>
                        </td>
                        <td>
                          <button
                            className="btn-ghost text-xs"
                            onClick={() => void issueCode(d)}
                          >
                            New code
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-4 text-xs text-muted">
                A consultation counts once, however long it runs. Bill from
                "Last month". A doctor at their limit can still work offline and
                type; the AI and voices stop until you raise it.
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
