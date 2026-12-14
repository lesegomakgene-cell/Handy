import { afterEach, describe, expect, it, vi } from "vitest";

type Call = { url: string; fields: Record<string, string>; auth?: string };

/** Loads the voice code with no device voices and a fake Botlhale (and Google). */
async function load(opts: {
  botlhaleLangs: string[];
  googleVoices?: { name: string; languageCodes: string[] }[];
}) {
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
  const calls: Call[] = [];
  let tokens = 0;
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const fields: Record<string, string> = {};
    if (init?.body instanceof FormData)
      init.body.forEach((v, k) => (fields[k] = String(v)));
    const auth = (init?.headers as Record<string, string> | undefined)
      ?.Authorization;
    calls.push({ url, fields, auth });
    if (url.endsWith("/auth/login"))
      return fields.password === "right"
        ? json(200, { refresh_token: "refresh-1" })
        : json(401, { error: "Invalid credentials" });
    if (url.endsWith("/auth/generate"))
      return fields.refresh_token === "refresh-1"
        ? json(200, {
            AuthenticationResult: {
              IdToken: `id-${++tokens}`,
              ExpiresIn: 86400,
              TokenType: "Bearer",
            },
          })
        : json(401, { error: "Invalid refresh token" });
    if (url.endsWith("/tts")) {
      if (!auth?.startsWith("Bearer id-"))
        return json(401, { error: "Invalid token" });
      return opts.botlhaleLangs.includes(fields.language_code)
        ? json(200, {
            language_code: fields.language_code,
            speech_responseURL: `https://audio.example/${fields.language_code}.wav`,
          })
        : json(400, { error: "Unsupported language" });
    }
    if (url.includes("texttospeech.googleapis.com/v1/voices"))
      return json(200, { voices: opts.googleVoices ?? [] });
    if (url.includes("text:synthesize"))
      return json(200, { audioContent: "QUJD" });
    return json(404, {});
  });
  const tts = await import("../../src/lib/tts");
  const botlhale = await import("../../src/lib/botlhale");
  return { tts, botlhale, played, calls };
}

const BOTLHALE_TTS = [
  "en-ZA",
  "af-ZA",
  "zu-ZA",
  "xh-ZA",
  "tn-ZA",
  "nso-ZA",
  "vr-ZA",
];
const S = { googleApiKey: "", botlhaleRefreshToken: "refresh-1" };

describe("Botlhale voices", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("logs in, keeps the refresh token, and reads isiZulu with Botlhale", async () => {
    const { tts, botlhale, played, calls } = await load({
      botlhaleLangs: BOTLHALE_TTS,
    });
    await expect(botlhale.botlhaleLogin("dr@x.co.za", "wrong")).rejects.toThrow(
      /Invalid credentials/,
    );
    expect(await botlhale.botlhaleLogin("dr@x.co.za", "right")).toBe(
      "refresh-1",
    );

    const spoken = await tts.speakTranslation("Sawubona", "zu", S);
    expect(spoken).toEqual({ engine: "botlhale", voiceLang: "zu" });
    expect(played).toEqual(["https://audio.example/zu-ZA.wav"]);
    const tts1 = calls.find((c) => c.url.endsWith("/tts"))!;
    expect(tts1.auth).toBe("Bearer id-1");
    expect(tts1.fields).toMatchObject({
      language_code: "zu-ZA",
      text_msg: "Sawubona",
    });
    // The microphone ignores the app's own voice.
    expect(tts.appVoiceHeard(Date.now())).toBe(true);

    // The bearer token is reused, not fetched per sentence.
    await tts.speakTranslation("Molo", "xh", S);
    expect(calls.filter((c) => c.url.endsWith("/auth/generate"))).toHaveLength(
      1,
    );
  });

  it("uses Botlhale's code for Tshivenda", async () => {
    const { tts, played } = await load({ botlhaleLangs: BOTLHALE_TTS });
    await tts.speakTranslation("Ndaa", "ve", S);
    expect(played).toEqual(["https://audio.example/vr-ZA.wav"]);
  });

  it("reads siSwati and isiNdebele with the isiZulu voice, Sesotho with Sepedi", async () => {
    const { tts, played } = await load({ botlhaleLangs: BOTLHALE_TTS });
    expect(await tts.speakTranslation("Sawubona", "ss", S)).toEqual({
      engine: "botlhale",
      voiceLang: "zu",
    });
    expect(await tts.speakTranslation("Lotjhani", "nr", S)).toEqual({
      engine: "botlhale",
      voiceLang: "zu",
    });
    expect(await tts.speakTranslation("Dumela", "st", S)).toEqual({
      engine: "botlhale",
      voiceLang: "nso",
    });
    expect(played).toEqual([
      "https://audio.example/zu-ZA.wav",
      "https://audio.example/zu-ZA.wav",
      "https://audio.example/nso-ZA.wav",
    ]);
  });

  it("uses a language's own Botlhale voice once one exists", async () => {
    const { tts, played } = await load({
      botlhaleLangs: [...BOTLHALE_TTS, "st-ZA"],
    });
    expect(await tts.speakTranslation("Dumela", "st", S)).toEqual({
      engine: "botlhale",
      voiceLang: "st",
    });
    expect(played).toEqual(["https://audio.example/st-ZA.wav"]);
  });

  it("says plainly when nothing can read Xitsonga", async () => {
    const { tts, played } = await load({ botlhaleLangs: BOTLHALE_TTS });
    await expect(tts.speakTranslation("Avuxeni", "ts", S)).rejects.toThrow(
      /No Xitsonga voice could read this/,
    );
    expect(played).toEqual([]);
  });

  it("prefers Botlhale, and uses Google where only Google has the language", async () => {
    const { tts } = await load({
      botlhaleLangs: ["zu-ZA"],
      googleVoices: [{ name: "af-ZA-Standard-A", languageCodes: ["af-ZA"] }],
    });
    const both = { googleApiKey: "g", botlhaleRefreshToken: "refresh-1" };
    expect((await tts.speakTranslation("Hallo", "af", both)).engine).toBe(
      "google",
    );
    expect((await tts.speakTranslation("Sawubona", "zu", both)).engine).toBe(
      "botlhale",
    );
  });

  it("asks to reconnect when the saved connection is no longer accepted", async () => {
    const { tts } = await load({ botlhaleLangs: BOTLHALE_TTS });
    await expect(
      tts.speakTranslation("Sawubona", "zu", {
        googleApiKey: "",
        botlhaleRefreshToken: "revoked",
      }),
    ).rejects.toThrow(/Connect again in Settings/);
  });

  it("finds the audio address wherever the response puts it", async () => {
    const { botlhale } = await load({ botlhaleLangs: [] });
    expect(botlhale.audioUrlOf({ audio_url: "https://s3.example/a.mp3" })).toBe(
      "https://s3.example/a.mp3",
    );
    expect(
      botlhale.audioUrlOf({ data: { file: "https://s3.example/b.wav" } }),
    ).toBe("https://s3.example/b.wav");
    expect(botlhale.audioUrlOf({ text_msg: "hello" })).toBeNull();
  });
});
