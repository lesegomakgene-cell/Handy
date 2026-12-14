import { afterEach, describe, expect, it, vi } from "vitest";

const VOICES = [
  { ShortName: "zu-ZA-ThandoNeural", Locale: "zu-ZA", Gender: "Female" },
  { ShortName: "zu-ZA-ThembaNeural", Locale: "zu-ZA", Gender: "Male" },
  { ShortName: "af-ZA-AdriNeural", Locale: "af-ZA", Gender: "Female" },
  { ShortName: "en-ZA-LeahNeural", Locale: "en-ZA", Gender: "Female" },
  { ShortName: "en-US-JennyNeural", Locale: "en-US", Gender: "Female" },
];

async function load(status = 200) {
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
  let n = 0;
  URL.createObjectURL = () => `blob:audio-${++n}`;
  const calls: {
    url: string;
    headers: Record<string, string>;
    body?: string;
  }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body as string | undefined,
    });
    if (status !== 200) return new Response("Unauthorized", { status });
    if (url.endsWith("/voices/list"))
      return new Response(JSON.stringify(VOICES));
    return new Response(new Blob([new Uint8Array([1, 2, 3])]));
  });
  const tts = await import("../../src/lib/tts");
  return { tts, played, calls };
}

const S = {
  googleApiKey: "",
  azureSpeechKey: "az-key",
  azureSpeechRegion: "southafricanorth",
};

describe("Microsoft voices", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads isiZulu with Microsoft's South African voice, in the chosen gender", async () => {
    const { tts, played, calls } = await load();
    expect(
      await tts.speakTranslation("Sawubona & wamukelekile", "zu", S),
    ).toEqual({ engine: "azure", voiceLang: "zu" });
    const synth = calls.find((c) => c.url.endsWith("/cognitiveservices/v1"))!;
    expect(synth.url).toBe(
      "https://southafricanorth.tts.speech.microsoft.com/cognitiveservices/v1",
    );
    expect(synth.headers["Ocp-Apim-Subscription-Key"]).toBe("az-key");
    expect(synth.body).toContain('<voice name="zu-ZA-ThandoNeural">');
    expect(synth.body).toContain("Sawubona &amp; wamukelekile");
    expect(played).toEqual(["blob:audio-1"]);
    expect(tts.appVoiceHeard(Date.now())).toBe(true);

    await tts.speakTranslation("Sawubona", "zu", { ...S, voiceGender: "male" });
    expect(calls.at(-1)!.body).toContain("zu-ZA-ThembaNeural");
    // The voice list is fetched once.
    expect(calls.filter((c) => c.url.endsWith("/voices/list"))).toHaveLength(1);
  });

  it("reads isiXhosa, siSwati, isiNdebele and Sesotho with the isiZulu voice", async () => {
    const { tts, calls } = await load();
    for (const code of ["xh", "ss", "nr", "st"] as const)
      expect(await tts.speakTranslation("Molo", code, S)).toEqual({
        engine: "azure",
        voiceLang: "zu",
      });
    expect(
      calls.filter((c) => c.body?.includes("zu-ZA-ThandoNeural")),
    ).toHaveLength(4);
  });

  it("uses the South African English and Afrikaans voices", async () => {
    const { tts, calls } = await load();
    await tts.speakTranslation("Hallo", "af", S);
    expect(calls.at(-1)!.body).toContain("af-ZA-AdriNeural");
  });

  it("says plainly when there is no voice for a Sotho language", async () => {
    const { tts } = await load();
    await expect(tts.speakTranslation("Dumela", "tn", S)).rejects.toThrow(
      /No Setswana voice could read this/,
    );
  });

  it("explains a wrong key", async () => {
    const { tts } = await load(401);
    await expect(tts.speakTranslation("Sawubona", "zu", S)).rejects.toThrow(
      /Microsoft rejected the Speech key/,
    );
  });

  it("plans the voice per language for the Check page", async () => {
    const { tts } = await load();
    const known = { google: null, azure: VOICES };
    expect(tts.voicePlan("zu", S, known)).toEqual({
      engine: "azure",
      voiceLang: "zu",
    });
    expect(tts.voicePlan("xh", S, known)).toEqual({
      engine: "azure",
      voiceLang: "zu",
    });
    expect(tts.voicePlan("ts", S, known)).toBeNull();
  });
});
