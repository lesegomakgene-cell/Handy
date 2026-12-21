import { expect, type Page } from "@playwright/test";

/** Opens the app on a fresh device and gets past the first-run welcome. */
export async function openApp(page: Page, doctorName = "Dr Test") {
  await page.goto("/");
  const welcome = page.getByTestId("welcome");
  await expect(welcome).toBeVisible();
  await page.getByLabel("Your name as you sign").fill(doctorName);
  await page.getByLabel(/example consultation/).uncheck();
  await page.getByRole("button", { name: "Start" }).click();
  await expect(welcome).toHaveCount(0);
}

/** On a phone the conversation is its own tab; on a laptop it is always shown. */
export async function showConversation(page: Page) {
  const tab = page.getByRole("tab", { name: "Conversation" });
  if (await tab.isVisible()) await tab.click();
}
