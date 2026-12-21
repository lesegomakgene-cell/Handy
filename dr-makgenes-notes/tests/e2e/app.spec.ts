import { openApp } from "./helpers";
import { expect, test, type Page } from "@playwright/test";
import { mockClaude, AI_NOTE } from "./mockClaude";

// API calls are mocked per page; keep the service worker out of these tests
// (the offline test below runs with it).
test.use({ serviceWorkers: "block" });

async function setup(page: Page) {
  const log = await mockClaude(page);
  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page.getByLabel("Name as signed").fill("Dr N. Makgene");
  await page.getByLabel("Practice number").fill("0123456");
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  return log;
}

async function startZulu(page: Page, channel: "Phone" | "Video" = "Video") {
  await page
    .getByRole("radio", { name: new RegExp(`^${channel} call`) })
    .click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByLabel("Patient name").fill("Thandi Nkosi");
  await page.getByLabel("SA ID number").fill("8501150123088");
  await page.getByTestId("start-consult").click();
}

async function say(page: Page, who: "Me" | "Patient", text: string) {
  await page.getByRole("radio", { name: who, exact: true }).click();
  await page.getByTestId("typed-input").fill(text);
  await page.getByTestId("typed-input").press("Enter");
}

test("two-way interpreting, live note, AI note, assistant and patient screen", async ({
  page,
  context,
}) => {
  const log = await setup(page);
  await startZulu(page);
  await expect(page.getByText("Thandi Nkosi · 41y · female")).toBeVisible();

  // The patient screen, as shared in the video call.
  const [patientScreen] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("button", { name: /Patient screen/ }).click(),
  ]);
  await patientScreen.waitForLoadState();

  // Patient → English.
  await say(page, "Patient", "Ngiphethwe yikhanda nemfiva kusukela izolo.");
  const patientLine = page.getByTestId("line-patient").first();
  await expect(patientLine.getByTestId("translation")).toHaveText(
    "I have had a headache and a fever since yesterday.",
  );
  await expect(patientLine).toContainText("can mean head or headache");

  // English → isiZulu, shown big on the patient's screen.
  await say(page, "Me", "Do you have chest pain?");
  await expect(
    page.getByTestId("line-doctor").first().getByTestId("translation"),
  ).toHaveText("Ingabe unobuhlungu esifubeni?");
  await expect(
    patientScreen.getByText("Ingabe unobuhlungu esifubeni?"),
  ).toBeVisible();

  await say(page, "Patient", "Ngiyakhwehlela futhi.");
  await say(
    page,
    "Me",
    "Take paracetamol 1g three times a day and come back in 3 days.",
  );
  await expect(
    page.getByTestId("line-doctor").nth(1).getByTestId("translation"),
  ).toContainText("paracetamol");

  // The live draft built itself from the conversation.
  await page.getByRole("tab", { name: "Note" }).click();
  const note = page.getByTestId("note");
  await expect(note.getByLabel("Presenting complaint")).toHaveValue(
    /Headache, fever, cough for 1 day/,
  );
  await expect(note.getByLabel("Follow-up")).toHaveValue("Review in 3 days");

  // The interpreter got the conversation for context but never the patient's identity.
  const sent = JSON.stringify(log.requests);
  expect(sent).not.toContain("Thandi");
  expect(sent).not.toContain("8501150123088");

  // AI note.
  await page.getByTestId("ai-note").click();
  await expect(note.getByLabel(/^Assessment/)).toHaveValue(AI_NOTE.assessment);
  await expect(note.getByText("J06.9")).toBeVisible();
  await expect(note.getByLabel("Instructions (isiZulu)")).toHaveValue(
    AI_NOTE.patientInstructionsTranslated,
  );

  // Assistant writes a sick note; identifiers are filled in on the device.
  await page.getByRole("tab", { name: "Assistant" }).click();
  await page.getByTestId("agent-input").fill("Write a sick note for today");
  await page.getByTestId("agent-input").press("Enter");
  await expect(page.getByText("I saved a sick note for today.")).toBeVisible();
  await page.getByRole("tab", { name: /Documents/ }).click();
  await expect(page.locator("textarea").last()).toHaveValue(/\[patient name\]/);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Thandi Nkosi (ID 8501150123088)");

  // Finish: the consultation is saved and listed.
  await page.getByTestId("end-consult").click();
  await page.getByRole("button", { name: "Back to consultations" }).click();
  await expect(page.getByText("Headache and fever for 1 day")).toBeVisible();
  await page.screenshot({ path: "test-results/home.png" });
});

test("records survive a reload and are encrypted under a PIN", async ({
  page,
}) => {
  await setup(page);
  await startZulu(page);
  await say(page, "Patient", "Ngiyakhwehlela futhi.");
  await expect(
    page.getByTestId("line-patient").getByTestId("translation"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to consultations" }).click();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("New PIN").fill("2468");
  await page.getByLabel("Repeat PIN").fill("2468");
  await page.getByRole("button", { name: "Set PIN" }).click();
  await expect(page.getByText("Encrypted with your PIN")).toBeVisible();

  // Nothing readable is left in storage.
  const raw = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        const req = indexedDB.open("dr-makgenes-notes");
        req.onsuccess = () => {
          const tx = req.result.transaction("consultations", "readonly");
          const all = tx.objectStore("consultations").getAll();
          all.onsuccess = () => resolve(JSON.stringify(all.result));
        };
      }),
  );
  expect(raw).not.toContain("Thandi");
  expect(raw).not.toContain("coughing");

  await page.reload();
  await expect(page.getByLabel("PIN")).toBeVisible();
  await page.getByLabel("PIN").fill("1111");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("That PIN is not right.")).toBeVisible();
  await page.getByLabel("PIN").fill("2468");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("Thandi Nkosi · 41y · female")).toBeVisible();
});

test("phone call: speakerphone hint, no patient screen, WhatsApp and SMS ready to send", async ({
  page,
}) => {
  await setup(page);
  await page.getByLabel("Patient's cellphone").fill("082 123 4567");
  await startZulu(page, "Phone");

  await expect(page.getByTestId("phone-hint")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Patient screen/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Listen to call/ }),
  ).toHaveCount(0);

  await say(page, "Me", "Do you have chest pain?");
  const line = page.getByTestId("line-doctor").first();
  await expect(line.getByTestId("translation")).toHaveText(
    "Ingabe unobuhlungu esifubeni?",
  );
  await expect(line.getByTestId("send-whatsapp")).toHaveAttribute(
    "data-href",
    "https://wa.me/27821234567?text=Ingabe%20unobuhlungu%20esifubeni%3F",
  );
  await expect(line.getByTestId("send-sms")).toHaveAttribute(
    "data-href",
    "sms:+27821234567?body=Ingabe%20unobuhlungu%20esifubeni%3F",
  );
  // Headless Chromium has no isiZulu voice: the doctor is told once to send it instead.
  await expect(page.getByText(/no isiZulu voice/)).toBeVisible();
  await page.screenshot({ path: "test-results/phone-call.png" });
});

test("a new doctor is welcomed and can look around an example consultation", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Your name as you sign").fill("Dr N. Dlamini");
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByText("Sample patient (example)").first().click();
  await expect(
    page.getByText("Sawubona. Yini ekulethe namuhla?"),
  ).toBeVisible();
  await expect(page.getByText(/headache/i).first()).toBeVisible();
  // The doctor's own name is used, never a built-in one.
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByLabel("Name as signed")).toHaveValue("Dr N. Dlamini");
  // The welcome doesn't come back.
  await page.reload();
  await expect(page.getByTestId("welcome")).toHaveCount(0);
});
