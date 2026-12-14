import { afterEach, describe, expect, it, vi } from "vitest";

type Utt = {
  onend?: () => void;
  onerror?: () => void;
  lang?: string;
  voice?: unknown;
};

async function loadWithVoice() {
  vi.resetModules();
  const spoken: Utt[] = [];
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      text: string;
      constructor(t: string) {
        this.text = t;
      }
    },
  );
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => [{ lang: "zu-ZA", name: "isiZulu", localService: true }],
    speak: (u: Utt) => spoken.push(u),
    cancel: () => {},
    addEventListener: () => {},
    onvoiceschanged: null,
  });
  vi.stubGlobal("window", globalThis);
  const tts = await import("../../src/lib/tts");
  return { tts, spoken };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("appVoiceHeard", () => {
  it("is false before anything is read aloud", async () => {
    vi.resetModules();
    const { appVoiceHeard } = await import("../../src/lib/tts");
    expect(appVoiceHeard(Date.now())).toBe(false);
  });

  it("covers speech that overlaps the app reading aloud, plus a short tail", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const { tts, spoken } = await loadWithVoice();
    expect(tts.speak("Sawubona", "zu")).toBe(true);
    // While still speaking, everything overlaps.
    expect(tts.appVoiceHeard(9_000, 20_000)).toBe(true);
    vi.setSystemTime(12_000);
    spoken[0].onend?.();
    expect(tts.appVoiceHeard(11_000, 11_500)).toBe(true); // during
    expect(tts.appVoiceHeard(12_500, 13_000)).toBe(true); // echo tail
    expect(tts.appVoiceHeard(13_000, 14_000)).toBe(false); // patient replies
    expect(tts.appVoiceHeard(5_000, 9_000)).toBe(false); // before
  });
});

describe("Google voices", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const VOICES = [
    { name: "af-ZA-Standard-A", languageCodes: ["af-ZA"] },
    { name: "zu-ZA-Standard-A", languageCodes: ["zu-ZA"] },
    { name: "zu-ZA-Chirp3-HD-Aoede", languageCodes: ["zu-ZA"] },
    { name: "en-ZA-Standard-A", languageCodes: ["en-ZA"] },
  ];

  it("picks the most natural South African voice, and none where Google has none", async () => {
    vi.resetModules();
    const { pickGoogleVoice } = await import("../../src/lib/tts");
    expect(pickGoogleVoice(VOICES, "zu")).toEqual({
      languageCode: "zu-ZA",
      name: "zu-ZA-Chirp3-HD-Aoede",
    });
    expect(pickGoogleVoice(VOICES, "af")?.name).toBe("af-ZA-Standard-A");
    expect(pickGoogleVoice(VOICES, "xh")).toBeNull();
  });

  async function loadNoDeviceVoice(
    fetchImpl: (url: string, init?: RequestInit) => unknown,
  ) {
    vi.resetModules();
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => [],
      speak: () => {},
      cancel: () => {},
    });
    const played: string[] = [];
    vi.stubGlobal(
      "Audio",
      class {
        src: string;
        onended: null | (() => void) = null;
        onerror: null | (() => void) = null;
        constructor(src: string) {
          this.src = src;
        }
        play() {
          played.push(this.src);
          return Promise.resolve();
        }
        pause() {}
      },
    );
    const calls: { url: string; body?: unknown }[] = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      calls.push({
        url,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return fetchImpl(url, init);
    });
    const tts = await import("../../src/lib/tts");
    return { tts, played, calls };
  }

  const ok = (json: unknown) => ({ ok: true, json: async () => json });

  it("speaks with Google when the laptop has no voice, and the microphone ignores it", async () => {
    const { tts, played, calls } = await loadNoDeviceVoice((url) =>
      url.includes("/voices")
        ? ok({ voices: VOICES })
        : ok({ audioContent: "QUJD" }),
    );
    const how = await tts.speakTranslation("Sawubona", "zu", {
      googleApiKey: "k",
    });
    expect(how).toEqual({ engine: "google", voiceLang: "zu" });
    expect(played).toEqual(["data:audio/mpeg;base64,QUJD"]);
    const synth = calls.find((c) => c.url.includes("text:synthesize"));
    expect(synth?.body).toMatchObject({
      input: { text: "Sawubona" },
      voice: { languageCode: "zu-ZA", name: "zu-ZA-Chirp3-HD-Aoede" },
    });
    expect(tts.appVoiceHeard(Date.now())).toBe(true);
  });

  it("explains when Google has no voice, no key, or the API is off", async () => {
    const { tts } = await loadNoDeviceVoice(() => ok({ voices: VOICES }));
    await expect(
      tts.speakTranslation("Molo", "xh", { googleApiKey: "k" }),
    ).rejects.toThrow(
      /No isiXhosa voice.*Google has no isiXhosa voice.*Connect Botlhale/,
    );
    await expect(
      tts.speakTranslation("Molo", "xh", { googleApiKey: "" }),
    ).rejects.toThrow(/Connect Botlhale in Settings/);

    const off = await loadNoDeviceVoice(() => ({
      ok: false,
      statusText: "Forbidden",
      json: async () => ({
        error: {
          status: "PERMISSION_DENIED",
          message:
            "Cloud Text-to-Speech API has not been used in project 1 before or it is disabled.",
        },
      }),
    }));
    await expect(
      off.tts.speakTranslation("Sawubona", "zu", { googleApiKey: "k" }),
    ).rejects.toThrow(/Text-to-Speech API is not turned on/);
  });
});
