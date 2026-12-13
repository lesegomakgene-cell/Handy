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
