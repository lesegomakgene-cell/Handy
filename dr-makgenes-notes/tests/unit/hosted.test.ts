import { afterEach, describe, expect, it, vi } from "vitest";
import anthropic from "../../api/anthropic";
import azure from "../../api/azure";
import config from "../../api/config";
import account from "../../api/account";
import admin from "../../api/admin";
import google from "../../api/google";
import { withHosted, withoutHosted } from "../../src/store";
import { DEFAULT_SETTINGS } from "../../src/lib/types";
import { HOSTED } from "../../src/lib/hosted";

const SITE = "https://dr-makgenes-notes.vercel.app";

function post(path: string, body: unknown, origin = SITE): Request {
  return new Request(`${SITE}${path}`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      "anthropic-version": "2023-06-01",
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the practice's hosted services", () => {
  it("says which services have a key, never the key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-secret");
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    vi.stubEnv("GOOGLE_API_KEY", "");
    const res = config();
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      claude: true,
      google: false,
      azure: false,
      accounts: false,
    });
    expect(text).not.toContain("sk-secret");
  });

  it("adds the key to the app's Claude requests and streams the answer back", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-secret");
    const upstream = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response("event: message_stop\n\n", {
          headers: { "content-type": "text/event-stream", "x-internal": "1" },
        }),
    );
    vi.stubGlobal("fetch", upstream);
    const res = await anthropic(
      post("/api/anthropic/v1/messages?beta=true", {
        model: "claude-opus-5-5",
        max_tokens: 1000,
        messages: [],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    expect(res.headers.get("x-internal")).toBeNull();
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages?beta=true");
    const h = new Headers(init.headers);
    expect(h.get("x-api-key")).toBe("sk-secret");
    expect(h.get("anthropic-version")).toBe("2023-06-01");
  });

  it("refuses other websites, other models and oversized requests", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-secret");
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    const ok = { model: "claude-opus-5-5", max_tokens: 1000, messages: [] };
    expect(
      (
        await anthropic(
          post("/api/anthropic/v1/messages", ok, "https://evil.example"),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await anthropic(
          post("/api/anthropic/v1/messages", {
            ...ok,
            model: "claude-mythos-5-2",
          }),
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await anthropic(
          post("/api/anthropic/v1/messages", { ...ok, max_tokens: 500_000 }),
        )
      ).status,
    ).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("says plainly when the practice has not set a key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const res = await anthropic(post("/api/anthropic/v1/messages", {}));
    expect(res.status).toBe(503);
  });

  it("passes Google and Microsoft requests on with the practice's keys", async () => {
    vi.stubEnv("GOOGLE_API_KEY", "g-secret");
    vi.stubEnv("AZURE_SPEECH_KEY", "az-secret");
    vi.stubEnv("AZURE_SPEECH_REGION", "southafricanorth");
    const upstream = vi.fn(
      async (_url: string, _init?: RequestInit) => new Response("{}"),
    );
    vi.stubGlobal("fetch", upstream);

    await google(post("/api/google?op=speech", { config: {} }));
    expect(upstream.mock.calls[0][0]).toBe(
      "https://speech.googleapis.com/v1/speech:recognize?key=g-secret",
    );
    await azure(post("/api/azure?op=tts", "<speak/>"));
    expect(upstream.mock.calls[1][0]).toBe(
      "https://southafricanorth.tts.speech.microsoft.com/cognitiveservices/v1",
    );
    expect(
      new Headers(upstream.mock.calls[1][1]!.headers).get(
        "Ocp-Apim-Subscription-Key",
      ),
    ).toBe("az-secret");
    expect((await google(post("/api/google?op=nope", {}))).status).toBe(404);
  });
});

describe("keys on the device", () => {
  it("uses the practice's keys only where the doctor has none, and never saves the marker", () => {
    const mine = { ...DEFAULT_SETTINGS, googleApiKey: "my-google" };
    const s = withHosted(mine, {
      claude: true,
      google: true,
      azure: false,
      accounts: false,
    });
    expect(s.anthropicApiKey).toBe(HOSTED);
    expect(s.googleApiKey).toBe("my-google");
    expect(s.azureSpeechKey).toBe("");
    const saved = withoutHosted(s);
    expect(saved.anthropicApiKey).toBe("");
    expect(saved.googleApiKey).toBe("my-google");
  });
});

describe("doctor accounts", () => {
  const ALL = { claude: true, google: true, azure: true, accounts: true };

  function withAccounts() {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-secret");
    vi.stubEnv("SUPABASE_URL", "https://db.example.co/");
    vi.stubEnv("SUPABASE_KEY", "sb_publishable_x");
  }

  /** The accounts database, answering each function with `answers[fn]`. */
  function database(answers: Record<string, unknown>) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const fetcher = vi.fn(async (url: string, init: RequestInit) => {
      if (url.startsWith("https://db.example.co/rest/v1/rpc/")) {
        const fn = url.split("/").pop()!;
        expect(new Headers(init.headers).get("apikey")).toBe(
          "sb_publishable_x",
        );
        calls.push({ fn, args: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify(answers[fn] ?? { ok: true }), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("event: message_stop\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    });
    vi.stubGlobal("fetch", fetcher);
    return { calls, fetcher };
  }

  function claude(headers: Record<string, string>) {
    return new Request(`${SITE}/api/anthropic/v1/messages`, {
      method: "POST",
      headers: { origin: SITE, "content-type": "application/json", ...headers },
      body: JSON.stringify({
        model: "claude-opus-5-5",
        max_tokens: 100,
        messages: [],
      }),
    });
  }

  it("needs a code, counts the consultation, and stops at the limit", async () => {
    withAccounts();
    expect(await (await config()).json()).toMatchObject({ accounts: true });

    const db = database({ dmn_check: { ok: true, reason: "ok" } });
    const none = await anthropic(claude({}));
    expect(none.status).toBe(401);
    expect((await none.json()).error.type).toBe("account");

    const ok = await anthropic(
      claude({ "x-dmn-code": "ABCDE-12345", "x-dmn-consult": "c1" }),
    );
    expect(ok.status).toBe(200);
    expect(db.calls[0]).toEqual({
      fn: "dmn_check",
      args: { p_code: "ABCDE-12345", p_consult: "c1" },
    });

    database({ dmn_check: { ok: false, reason: "cap", cap: 40 } });
    const capped = await anthropic(claude({ "x-dmn-code": "ABCDE-12345" }));
    expect(capped.status).toBe(402);
    const body = await capped.json();
    expect(body.error.type).toBe("cap");
    expect(body.error.message).toContain("40 consultations");
  });

  it("pauses and unknown codes are refused, and the AI is never called", async () => {
    withAccounts();
    const db = database({ dmn_check: { ok: false, reason: "inactive" } });
    const res = await anthropic(claude({ "x-dmn-code": "X" }));
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toMatch(/paused/);
    expect(
      db.fetcher.mock.calls.some(([u]) => String(u).includes("anthropic")),
    ).toBe(false);
  });

  it("lets a doctor check their code", async () => {
    withAccounts();
    database({ dmn_whoami: { ok: true, name: "Dr A", used: 3, cap: 40 } });
    const res = await account(post("/api/account", { code: "ABC" }));
    expect(await res.json()).toEqual({
      ok: true,
      name: "Dr A",
      used: 3,
      cap: 40,
    });
  });

  it("admin needs the password from the environment", async () => {
    withAccounts();
    const off = await admin(post("/api/admin", { password: "x", op: "list" }));
    expect((await off.json()).reason).toBe("off");

    vi.stubEnv("DMN_ADMIN_PASSWORD", "a-long-admin-password");
    const db = database({
      dmn_admin_list: { ok: true, month: "2026-12", doctors: [] },
      dmn_admin_add: { ok: true, id: "1", code: "AAAAA-BBBBB" },
    });
    vi.useFakeTimers();
    const wrongP = admin(post("/api/admin", { password: "guess", op: "list" }));
    await vi.advanceTimersByTimeAsync(1000);
    vi.useRealTimers();
    expect((await wrongP).status).toBe(403);
    expect(db.calls).toHaveLength(0);

    const list = await admin(
      post("/api/admin", { password: "a-long-admin-password", op: "list" }),
    );
    expect(await list.json()).toMatchObject({ ok: true, month: "2026-12" });
    const added = await admin(
      post("/api/admin", {
        password: "a-long-admin-password",
        op: "add",
        name: "Dr B",
        cap: 99999,
      }),
    );
    expect((await added.json()).code).toBe("AAAAA-BBBBB");
    const add = db.calls.find((c) => c.fn === "dmn_admin_add")!;
    expect(add.args).toMatchObject({ p_name: "Dr B", p_cap: 10000 });
    expect(db.calls.map((c) => c.fn)).toContain("dmn_admin_setup");
  });

  it("the practice's services wait for a code on the device", () => {
    const none = withHosted(DEFAULT_SETTINGS, ALL);
    expect(none.anthropicApiKey).toBe("");
    const withCode = withHosted({ ...DEFAULT_SETTINGS, accessCode: "C" }, ALL);
    expect(withCode.anthropicApiKey).toBe(HOSTED);
    expect(withCode.azureSpeechKey).toBe(HOSTED);
  });
});
