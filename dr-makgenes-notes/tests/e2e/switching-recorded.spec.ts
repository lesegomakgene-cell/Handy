import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openApp } from "./helpers";
import { mockClaude } from "./mockClaude";

/**
 * Languages the browser can't recognise (Sesotho here) are recorded and sent
 * to Google. Switching speaker must not reopen the microphone or clip words.
 */

/** A fake microphone that hears someone talking without a pause. */
function voiceWav(): string {
  const rate = 16_000;
  const samples = rate * 4;
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++)
    data.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 9000),
      i * 2,
    );
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  const dir = join(tmpdir(), "dmn-e2e");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "voice.wav");
  writeFileSync(file, Buffer.concat([head, data]));
  return file;
}

test.use({
  serviceWorkers: "block",
  launchOptions: {
    executablePath: process.env.PW_CHROMIUM || undefined,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${voiceWav()}`,
    ],
  },
});

test("switching speaker keeps the microphone open and sends the patient's words", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const md = navigator.mediaDevices;
    const real = md.getUserMedia.bind(md);
    (window as unknown as { __mics: number }).__mics = 0;
    md.getUserMedia = (c) => {
      (window as unknown as { __mics: number }).__mics++;
      return real(c);
    };
  });
  await mockClaude(page);
  const stt: string[] = [];
  await page.route("https://speech.googleapis.com/**", async (route) => {
    const body = route.request().postDataJSON();
    stt.push(body.config.languageCode);
    await route.fulfill({
      json: {
        results: [{ alternatives: [{ transcript: "Ke na le hlogo." }] }],
      },
    });
  });

  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page.locator("#gkey").fill("g-test");
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /Sesotho/ }).click();
  await page.getByTestId("start-consult").click();

  await page.getByTestId("speak-patient").click();
  await expect(page.getByTestId("speak-patient")).toContainText("Listening");
  // The patient talks for a second, and the doctor taps Me while they still are.
  await page.waitForTimeout(1200);
  await page.getByTestId("speak-doctor").click();

  await expect(page.getByTestId("line-patient").first()).toContainText(
    "Ke na le hlogo.",
  );
  expect(stt[0]).toMatch(/^st/);
  // One microphone for both speakers: nothing lost reopening it.
  expect(
    await page.evaluate(() => (window as unknown as { __mics: number }).__mics),
  ).toBe(1);
});
