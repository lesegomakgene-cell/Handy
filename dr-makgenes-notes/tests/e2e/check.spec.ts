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
  await page.goto("/");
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
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page.locator("#gkey").fill("AIza-test");

  // The Check page says which languages Google can read aloud, and plays one.
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const table = page.getByTestId("lang-table");
  await expect(table.locator("tr", { hasText: "isiZulu" })).toContainText(
    "Google voice",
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

const SILENT_WAV =
  "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
