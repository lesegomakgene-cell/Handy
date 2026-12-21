import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./helpers";
import { mockClaude } from "./mockClaude";

/**
 * The doctor taps Patient and Me as they take turns on a speakerphone. Words
 * said just before a tap, and just after it, must never be lost.
 */
test.use({ serviceWorkers: "block" });

/** A stand-in for Chrome's speech recognition that the test drives. */
async function fakeRecognition(page: Page) {
  await page.addInitScript(() => {
    type Rec = {
      lang: string;
      state: "new" | "listening" | "stopped" | "aborted";
      onresult: ((e: unknown) => void) | null;
      onstart: (() => void) | null;
      onend: (() => void) | null;
      onerror: ((e: unknown) => void) | null;
    };
    const all: Rec[] = [];
    class FakeRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      state: Rec["state"] = "new";
      onresult = null;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror = null;
      constructor() {
        all.push(this as unknown as Rec);
      }
      start() {
        this.state = "listening";
        setTimeout(() => this.onstart?.(), 150);
      }
      stop() {
        this.state = "stopped";
        this.onend?.();
      }
      abort() {
        this.state = "aborted";
        this.onend?.();
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.webkitSpeechRecognition = FakeRecognition;
    w.SpeechRecognition = FakeRecognition;
    w.__recs = all;
    /** Words heard so far by the newest recogniser, not yet final. */
    w.__hear = (text: string, final = false) => {
      const r = all.at(-1)!;
      r.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: final, 0: { transcript: text } }],
      });
    };
  });
}

test("keeps the patient's unfinished words when the doctor taps Me", async ({
  page,
}) => {
  await fakeRecognition(page);
  await mockClaude(page);
  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByTestId("start-consult").click();

  await page.getByTestId("speak-patient").click();
  // Speak only once the app says it is listening.
  await expect(page.getByTestId("speak-patient")).toContainText(
    "Starting… one moment",
  );
  await expect(page.getByTestId("speak-patient")).toContainText("Listening");

  // The patient is mid-sentence; Chrome has not finalised the words yet.
  await page.evaluate(() =>
    (window as unknown as { __hear(t: string): void }).__hear(
      "Ngiphethwe yikhanda nemfiva kusukela izolo.",
    ),
  );
  // The doctor taps Me straight away.
  await page.getByTestId("speak-doctor").click();

  // The patient's words were kept, under the patient, and interpreted.
  const line = page.getByTestId("line-patient").first();
  await expect(line).toContainText(
    "Ngiphethwe yikhanda nemfiva kusukela izolo.",
  );
  await expect(line.getByTestId("translation")).toHaveText(
    "I have had a headache and a fever since yesterday.",
  );

  // The doctor's recogniser started at once, in English, and the patient's ended.
  const recs = await page.evaluate(() =>
    (
      window as unknown as { __recs: { lang: string; state: string }[] }
    ).__recs.map((r) => ({ lang: r.lang, state: r.state })),
  );
  expect(recs).toEqual([
    { lang: "zu-ZA", state: "aborted" },
    { lang: "en-ZA", state: "listening" },
  ]);
  await expect(page.getByTestId("speak-doctor")).toContainText("Listening");

  // The doctor's words go to the doctor, not the patient.
  await page.evaluate(() =>
    (window as unknown as { __hear(t: string, f: boolean): void }).__hear(
      "Do you have chest pain?",
      true,
    ),
  );
  await expect(page.getByTestId("line-doctor").first()).toContainText(
    "Do you have chest pain?",
  );
  await expect(page.getByTestId("line-patient")).toHaveCount(1);
});
