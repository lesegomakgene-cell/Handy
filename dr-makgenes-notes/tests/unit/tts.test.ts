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
