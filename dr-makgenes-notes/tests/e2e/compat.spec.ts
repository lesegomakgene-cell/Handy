import { openApp } from "./helpers";
import { expect, test } from "@playwright/test";
import { AI_NOTE, mockClaude } from "./mockClaude";

test.use({ serviceWorkers: "block" });

// If the live API rejects an optional parameter, the consultation must carry on.
test("keeps interpreting, writing notes and assisting when the API rejects optional parameters", async ({
  page,
}) => {
  const log = await mockClaude(page, {
    reject: (b) =>
      b.fallbacks !== undefined
        ? "fallbacks: Extra inputs are not permitted"
        : b.output_config !== undefined
          ? "output_config: not supported"
          : b.tools?.some((t: { strict?: boolean }) => t.strict)
            ? "tools.0.strict: not supported"
            : null,
  });
  await openApp(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByTestId("anthropic-key").fill("sk-ant-test");
  await page
    .getByRole("button", { name: "Consultations", exact: true })
    .click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByTestId("start-consult").click();

  await page.getByRole("radio", { name: "Me", exact: true }).click();
  await page.getByTestId("typed-input").fill("Do you have chest pain?");
  await page.getByTestId("typed-input").press("Enter");
  await expect(
    page.getByTestId("line-doctor").first().getByTestId("translation"),
  ).toHaveText("Ingabe unobuhlungu esifubeni?");

  await page.getByRole("button", { name: /Write note with AI/ }).click();
  await expect(page.getByLabel("Presenting complaint")).toHaveValue(
    AI_NOTE.chiefComplaint,
  );

  await page.getByRole("tab", { name: "Assistant" }).click();
  await page.getByTestId("agent-input").fill("Write a sick note for today");
  await page.getByTestId("agent-input").press("Enter");
  await expect(page.getByText("I saved a sick note for today.")).toBeVisible();

  // It stepped down once, then stayed at the level that worked.
  const plain = log.requests.filter(
    (r) => r.fallbacks === undefined && r.output_config === undefined,
  );
  const rejected = log.requests.length - plain.length;
  expect(rejected).toBe(2);
  expect(plain.length).toBeGreaterThanOrEqual(3);
});
