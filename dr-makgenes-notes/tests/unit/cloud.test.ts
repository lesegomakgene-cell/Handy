import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/lib/types";

const settings = { ...DEFAULT_SETTINGS, googleApiKey: "k" };
const audio = new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" });

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}
const ok = (text: string) =>
  reply(200, { results: [{ alternatives: [{ transcript: text }] }] });
const bad = (message: string) =>
  reply(400, { error: { code: 400, message, status: "INVALID_ARGUMENT" } });

afterEach(() => vi.unstubAllGlobals());

async function fresh() {
  vi.resetModules();
  return import("../../src/lib/cloud");
}
function sentConfigs(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.map(
    (c) => JSON.parse((c[1] as RequestInit).body as string).config,
  );
}

describe("googleTranscribe", () => {
  it("drops the English option when Google rejects it, and remembers what worked", async () => {
    const { googleTranscribe } = await fresh();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() =>
        bad("alternative_language_codes is not supported for this language"),
      )
      .mockImplementation(() => ok("Molo, ndiyagula"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await googleTranscribe(settings, audio, "xh")).toBe(
      "Molo, ndiyagula",
    );
    expect(await googleTranscribe(settings, audio, "xh")).toBe(
      "Molo, ndiyagula",
    );
    const configs = sentConfigs(fetchMock);
    expect(configs).toHaveLength(3);
    expect(configs[0].alternativeLanguageCodes).toEqual(["en-ZA"]);
    expect(configs[1].alternativeLanguageCodes).toBeUndefined();
    expect(configs[2].languageCode).toBe("xh-ZA");
  });

  it("tries other codes for a language Google doesn't know by the configured code", async () => {
    const { googleTranscribe } = await fresh();
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      const c = JSON.parse(init.body as string).config;
      return c.languageCode === "tn-ZA"
        ? ok("Dumela")
        : bad(
            `Invalid recognition 'config': bad language code ${c.languageCode}`,
          );
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(await googleTranscribe(settings, audio, "tn")).toBe("Dumela");
    expect(sentConfigs(fetchMock).map((c) => c.languageCode)).toEqual([
      "tn-latn-za",
      "tn-latn-za",
      "tn-ZA",
    ]);
  });

  it("stops at once on a bad key, with Google's message", async () => {
    const { googleTranscribe } = await fresh();
    const fetchMock = vi.fn(() =>
      bad("API key not valid. Please pass a valid API key."),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(googleTranscribe(settings, audio, "st")).rejects.toThrow(
      /Sesotho.*API key not valid/,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
