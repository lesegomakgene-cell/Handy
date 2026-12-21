import { afterEach, describe, expect, it, vi } from "vitest";
import anthropic from "../../api/anthropic";
import azure from "../../api/azure";
import config from "../../api/config";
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
    const s = withHosted(mine, { claude: true, google: true, azure: false });
    expect(s.anthropicApiKey).toBe(HOSTED);
    expect(s.googleApiKey).toBe("my-google");
    expect(s.azureSpeechKey).toBe("");
    const saved = withoutHosted(s);
    expect(saved.anthropicApiKey).toBe("");
    expect(saved.googleApiKey).toBe("my-google");
  });
});
