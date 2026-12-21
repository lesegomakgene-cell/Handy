import { expect, test } from "@playwright/test";
import { mockClaude } from "./mockClaude";

/**
 * On the website the practice's keys are kept on the server: a doctor opens
 * the app and interprets straight away, without any key on their device.
 */
test.use({ serviceWorkers: "block" });

test("a new doctor interprets with the practice's keys, and none is stored on the device", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({ json: { claude: true, google: false, azure: true } }),
  );
  const log = await mockClaude(page);

  await page.goto("/");
  await expect(page.getByTestId("welcome")).toContainText(
    "nothing else to set up",
  );
  await page.getByLabel("Your name as you sign").fill("Dr N. Dlamini");
  await page.getByLabel(/example consultation/).uncheck();
  await page.getByRole("button", { name: "Start" }).click();

  // No "finish setting up the AI" warning.
  await expect(page.getByText("Finish setting up the AI")).toHaveCount(0);

  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByTestId("start-consult").click();
  await page.getByRole("radio", { name: "Patient", exact: true }).click();
  await page
    .getByTestId("typed-input")
    .fill("Ngiphethwe yikhanda nemfiva kusukela izolo.");
  await page.getByTestId("typed-input").press("Enter");
  await expect(
    page.getByTestId("line-patient").first().getByTestId("translation"),
  ).toHaveText("I have had a headache and a fever since yesterday.");

  // The request went to the website, which adds the key; the device has none.
  expect(log.calls.length).toBeGreaterThan(0);
  for (const c of log.calls) {
    expect(new URL(c.url).pathname).toBe("/api/anthropic/v1/messages");
    expect(c.key).toBe("hosted");
  }

  // Settings says so, and offers the doctor's own key instead.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByTestId("provided").first()).toContainText(
    "The AI is provided by the practice",
  );
  await expect(page.getByTestId("anthropic-key")).toHaveCount(0);
  await expect(page.getByTestId("azure")).toContainText(
    "Microsoft's voices is provided by the practice",
  );
});
