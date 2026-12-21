import { openApp } from "./helpers";
import { expect, test } from "@playwright/test";
import { mockClaude } from "./mockClaude";

test.use({
  serviceWorkers: "block",
  launchOptions: {
    executablePath: process.env.PW_CHROMIUM || undefined,
    // A fake microphone that plays a tone, and no permission prompt.
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

test("check page runs the AI and the microphone for real and lists each language", async ({
  page,
}) => {
  await mockClaude(page);
  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page.getByRole("button", { name: "Check", exact: true }).click();

  await page.getByTestId("check-ai").click();
  const ai = page.getByTestId("check-1");
  await expect(ai).toHaveAttribute("data-status", "ok");
  await expect(ai).toContainText("English → isiZulu");
  await expect(ai).toContainText("Note written");

  await page
    .getByTestId("check-2")
    .getByRole("button", { name: "Test" })
    .click();
  await expect(page.getByTestId("check-2")).toHaveAttribute(
    "data-status",
    /ok|warn/,
    { timeout: 10_000 },
  );

  const table = page.getByTestId("lang-table");
  await expect(table.locator("tr", { hasText: "isiXhosa" })).toContainText(
    "Browser",
  );

  // With a Google key, the languages Chrome is weak in go to Google.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("#gkey").fill("AIza-test");
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(table.locator("tr", { hasText: "isiXhosa" })).toContainText(
    "Google",
  );
  await expect(table.locator("tr", { hasText: "isiZulu" })).toContainText(
    "Browser",
  );
  await page.screenshot({ path: "test-results/check.png", fullPage: true });
});

test("reads the doctor's words aloud with Google's voice when the laptop has none", async ({
  page,
}) => {
  await mockClaude(page);
  const synth: { voice?: { languageCode: string; name: string } }[] = [];
  await page.route("https://texttospeech.googleapis.com/v1/voices**", (r) =>
    r.fulfill({
      json: {
        voices: [
          { name: "zu-ZA-Standard-A", languageCodes: ["zu-ZA"] },
          { name: "af-ZA-Standard-A", languageCodes: ["af-ZA"] },
        ],
      },
    }),
  );
  await page.route(
    "https://texttospeech.googleapis.com/v1/text:synthesize**",
    (r) => {
      synth.push(r.request().postDataJSON());
      // A short silent WAV, so the browser has something real to play.
      r.fulfill({ json: { audioContent: SILENT_WAV } });
    },
  );
  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page.locator("#gkey").fill("AIza-test");

  // The Check page says which languages Google can read aloud, and plays one.
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const table = page.getByTestId("lang-table");
  await expect(table.locator("tr", { hasText: "isiZulu" })).toContainText(
    "Google: play",
  );
  await expect(table.locator("tr", { hasText: "isiXhosa" })).toContainText(
    "No: use WhatsApp/SMS",
  );
  await page.getByTestId("play-zu").click();
  await expect.poll(() => synth.length).toBe(1);
  expect(synth[0].voice).toEqual({
    languageCode: "zu-ZA",
    name: "zu-ZA-Standard-A",
  });

  // In a phone consultation, each translated line is read to the patient.
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /^Phone call/ }).click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByLabel("Patient name").fill("Thandi Nkosi");
  await page.getByTestId("start-consult").click();
  await page.getByRole("radio", { name: "Me", exact: true }).click();
  await page.getByTestId("typed-input").fill("Do you have chest pain?");
  await page.getByTestId("typed-input").press("Enter");
  await expect.poll(() => synth.length).toBe(2);
  expect(synth[1]).toMatchObject({
    input: { text: "Ingabe unobuhlungu esifubeni?" },
  });
  await expect(page.getByText(/no isiZulu voice/)).toHaveCount(0);
});

test("connects Botlhale and reads every South African language it can", async ({
  page,
}) => {
  await mockClaude(page);
  const ttsCalls: Record<string, string>[] = [];
  const played: string[] = [];
  await page.route("https://api.botlhale.xyz/**", async (r) => {
    const url = r.request().url();
    const body = r.request().postData() ?? "";
    const field = (k: string) =>
      body.match(new RegExp(`name="${k}"\\r\\n\\r\\n([^\\r]*)`))?.[1] ?? "";
    if (url.endsWith("/auth/create_user"))
      return r.fulfill({
        json: {
          message: "Your username is dr@x.co.za and a password was sent.",
        },
      });
    if (url.endsWith("/auth/login"))
      return field("password") === "Temp#123"
        ? r.fulfill({ json: { refresh_token: "refresh-1" } })
        : r.fulfill({ status: 401, json: { error: "Invalid credentials" } });
    if (url.endsWith("/auth/generate"))
      return r.fulfill({
        json: { AuthenticationResult: { IdToken: "id-1", ExpiresIn: 86400 } },
      });
    if (url.endsWith("/tts")) {
      const code = field("language_code");
      ttsCalls.push({ code, text: field("text_msg") });
      return [
        "zu-ZA",
        "xh-ZA",
        "tn-ZA",
        "nso-ZA",
        "vr-ZA",
        "af-ZA",
        "en-ZA",
      ].includes(code)
        ? r.fulfill({
            json: { speech_responseURL: `https://audio.example/${code}.wav` },
          })
        : r.fulfill({ status: 400, json: { error: "Unsupported language" } });
    }
    return r.fulfill({ status: 404, body: "" });
  });
  await page.route("https://audio.example/**", (r) => {
    played.push(r.request().url());
    return r.fulfill({
      contentType: "audio/wav",
      body: Buffer.from(SILENT_WAV, "base64"),
    });
  });

  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  const box = page.getByTestId("botlhale");
  await box.getByLabel("Botlhale email").fill("dr@x.co.za");
  await box.getByRole("button", { name: "Email me a password" }).click();
  await expect(box.getByTestId("botlhale-msg")).toContainText("password");
  await box.getByLabel("Botlhale password").fill("wrong");
  await box.getByRole("button", { name: "Connect" }).click();
  await expect(box.getByTestId("botlhale-msg")).toContainText(
    "Invalid credentials",
  );
  await box.getByLabel("Botlhale password").fill("Temp#123");
  await box.getByRole("button", { name: "Connect" }).click();
  await expect(box).toContainText("connected as dr@x.co.za");

  // The Check page names the voice for each language.
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const row = (name: string) =>
    page
      .getByTestId("lang-table")
      .getByRole("row", { name: new RegExp(`^${name} `) });
  await expect(row("isiZulu")).toContainText("Botlhale: play");
  await expect(row("Tshivenda")).toContainText("Botlhale: play");
  await expect(row("siSwati")).toContainText("Botlhale (isiZulu voice)");
  await expect(row("Sesotho")).toContainText("Botlhale (Sepedi voice)");
  await expect(row("Xitsonga")).toContainText("Botlhale (trying)");
  await page.getByTestId("play-ve").click();
  await expect.poll(() => played).toContain("https://audio.example/vr-ZA.wav");
  await page.screenshot({
    path: "test-results/check-voices.png",
    fullPage: true,
  });

  // In a phone consultation, the doctor's translated line is read in isiZulu.
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /^Phone call/ }).click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByLabel("Patient name").fill("Thandi Nkosi");
  await page.getByTestId("start-consult").click();
  await page.getByRole("radio", { name: "Me", exact: true }).click();
  await page.getByTestId("typed-input").fill("Do you have chest pain?");
  await page.getByTestId("typed-input").press("Enter");
  await expect
    .poll(() => ttsCalls.at(-1))
    .toEqual({ code: "zu-ZA", text: "Ingabe unobuhlungu esifubeni?" });
  await expect
    .poll(() => played.at(-1))
    .toBe("https://audio.example/zu-ZA.wav");
  await expect(page.getByText(/voice/i)).toHaveCount(0);
});

test("reads the doctor's words with Microsoft's South African voices", async ({
  page,
}) => {
  await mockClaude(page);
  const ssml: string[] = [];
  await page.route(
    "https://southafricanorth.tts.speech.microsoft.com/**",
    (r) => {
      const url = r.request().url();
      if (r.request().headers()["ocp-apim-subscription-key"] !== "az-key")
        return r.fulfill({ status: 401, body: "Unauthorized" });
      if (url.endsWith("/voices/list"))
        return r.fulfill({
          json: [
            {
              ShortName: "zu-ZA-ThandoNeural",
              Locale: "zu-ZA",
              Gender: "Female",
            },
            {
              ShortName: "zu-ZA-ThembaNeural",
              Locale: "zu-ZA",
              Gender: "Male",
            },
            {
              ShortName: "af-ZA-AdriNeural",
              Locale: "af-ZA",
              Gender: "Female",
            },
            {
              ShortName: "en-ZA-LeahNeural",
              Locale: "en-ZA",
              Gender: "Female",
            },
          ],
        });
      ssml.push(r.request().postData() ?? "");
      return r.fulfill({
        contentType: "audio/mpeg",
        body: Buffer.from(SILENT_WAV, "base64"),
      });
    },
  );

  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  const box = page.getByTestId("azure");
  await box.getByLabel("Microsoft Speech key").fill("wrong");
  await box.getByRole("button", { name: "Check key" }).click();
  await expect(box.getByTestId("azure-msg")).toContainText(
    "Microsoft rejected the Speech key",
  );
  await box.getByLabel("Microsoft Speech key").fill("az-key");
  await box.getByRole("button", { name: "Check key" }).click();
  await expect(box.getByTestId("azure-msg")).toContainText(
    "Microsoft voices for: English, Afrikaans, isiZulu",
  );

  await page.getByRole("button", { name: "Check", exact: true }).click();
  const row = (name: string) =>
    page
      .getByTestId("lang-table")
      .getByRole("row", { name: new RegExp(`^${name} `) });
  await expect(row("isiZulu")).toContainText("Microsoft: play");
  await expect(row("isiXhosa")).toContainText("Microsoft (isiZulu voice)");
  await expect(row("isiNdebele")).toContainText("Microsoft (isiZulu voice)");
  await expect(row("Sesotho")).toContainText("Microsoft (isiZulu voice)");
  await expect(row("Afrikaans")).toContainText("Microsoft: play");
  await expect(row("Setswana")).toContainText("No: use WhatsApp/SMS");
  await page.getByTestId("play-xh").click();
  await expect.poll(() => ssml.length).toBe(1);
  expect(ssml[0]).toContain('<voice name="zu-ZA-ThandoNeural">');
  await page.screenshot({
    path: "test-results/check-microsoft.png",
    fullPage: true,
  });

  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /^Phone call/ }).click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByLabel("Patient name").fill("Thandi Nkosi");
  await page.getByTestId("start-consult").click();
  await page.getByRole("radio", { name: "Me", exact: true }).click();
  await page.getByTestId("typed-input").fill("Do you have chest pain?");
  await page.getByTestId("typed-input").press("Enter");
  await expect.poll(() => ssml.length).toBe(2);
  expect(ssml[1]).toContain("Ingabe unobuhlungu esifubeni?");
  await expect(page.getByText(/voice/i)).toHaveCount(0);
});

const SILENT_WAV =
  "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
