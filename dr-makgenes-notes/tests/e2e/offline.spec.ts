import { openApp, showConversation } from "./helpers";
import { expect, test } from "@playwright/test";
import { mockClaude } from "./mockClaude";

test("works offline: loads with no network, phrasebook, queued translation, offline note, catch-up", async ({
  page,
  context,
}) => {
  await mockClaude(page);
  await openApp(page);
  // Let the service worker install and cache the app.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");

  await context.setOffline(true);
  await page.reload(); // served by the service worker
  await expect(page.getByTestId("network-status")).toHaveText("Offline");

  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /Sepedi/ }).click();
  await page.getByTestId("start-consult").click();

  // A phrase from the offline phrasebook: interpreted instantly, no network.
  await page.getByRole("tab", { name: "Phrases" }).click();
  await page.getByRole("button", { name: /Where is the pain\?/ }).click();
  await expect(
    page.getByTestId("line-doctor").getByTestId("translation"),
  ).toHaveText("Go bohloko kae?");

  // The patient's answer waits for the internet; the note keeps building.
  await showConversation(page);
  await page.getByRole("radio", { name: "Patient", exact: true }).click();
  await page
    .getByTestId("typed-input")
    .fill("Ke na le hlogo e bohloko le fifara.");
  await page.getByTestId("typed-input").press("Enter");
  await expect(
    page.getByText("Waiting for internet to interpret."),
  ).toBeVisible();
  await page.getByRole("radio", { name: "Me", exact: true }).click();
  await page.getByTestId("typed-input").fill("Your blood pressure is 150/95.");
  await page.getByTestId("typed-input").press("Enter");
  await page.getByRole("tab", { name: "Note" }).click();
  await expect(
    page.getByTestId("note").getByLabel("Vitals (reported / observed)"),
  ).toHaveValue("BP 150/95 mmHg");
  await expect(page.getByTestId("note")).toContainText(
    "1 patient line(s) wait for translation",
  );
  await page.screenshot({ path: "test-results/offline-consult.png" });

  // Back online: the queued line is interpreted.
  await context.setOffline(false);
  await expect(page.getByTestId("network-status")).toHaveText("Online");
  await expect(
    page.getByTestId("line-patient").getByTestId("translation"),
  ).toHaveText("[translated] Ke na le hlogo e bohloko le fifara.");
});
