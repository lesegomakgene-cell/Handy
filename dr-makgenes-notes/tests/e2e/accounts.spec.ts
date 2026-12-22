import { expect, test } from "@playwright/test";
import { mockClaude } from "./mockClaude";

/**
 * With doctor accounts on, a doctor enters the practice's access code once;
 * the website counts each consultation and stops at the monthly limit.
 */
test.use({ serviceWorkers: "block" });

const CODE = "ABCDE-12345-FGHIJ-67890";

test("a doctor signs in with an access code; each request carries it and the consultation", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: { claude: true, google: false, azure: false, accounts: true },
    }),
  );
  await page.route("**/api/account", async (route) => {
    const { code } = route.request().postDataJSON();
    await route.fulfill({
      json:
        code === CODE
          ? { ok: true, name: "Dr N. Dlamini", used: 3, cap: 40 }
          : { ok: false, reason: "unknown" },
    });
  });
  await mockClaude(page);
  const sent: { code: string | null; consult: string | null }[] = [];
  await page.route("**/api/anthropic/**", async (route) => {
    const h = route.request().headers();
    sent.push({
      code: h["x-dmn-code"] ?? null,
      consult: h["x-dmn-consult"] ?? null,
    });
    await route.fallback();
  });

  await page.goto("/");
  await page.getByLabel("Your name as you sign").fill("Dr N. Dlamini");
  await page.getByLabel(/example consultation/).uncheck();
  await page.getByLabel("Access code from your practice").fill("wrong");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("alert")).toContainText("not recognised");
  await page.getByLabel("Access code from your practice").fill(CODE);
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByTestId("welcome")).toHaveCount(0);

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

  expect(sent.length).toBeGreaterThan(0);
  for (const s of sent) {
    expect(s.code).toBe(CODE);
    expect(s.consult).toBeTruthy();
  }

  // Settings shows this month's use.
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Save and check" }).click();
  await expect(page.getByTestId("access-status")).toHaveText(
    "Dr N. Dlamini: 3 of 40 consultations used this month.",
  );
});

test("at the monthly limit the doctor is told why the AI stopped", async ({
  page,
}) => {
  await page.route("**/api/config", (route) =>
    route.fulfill({
      json: { claude: true, google: false, azure: false, accounts: true },
    }),
  );
  await page.route("**/api/account", (route) =>
    route.fulfill({ json: { ok: true, name: "Dr A", used: 40, cap: 40 } }),
  );
  await page.route("**/api/anthropic/**", (route) =>
    route.fulfill({
      status: 402,
      json: {
        error: {
          type: "cap",
          message:
            "You have used this month's 40 consultations. Ask the practice to raise your limit.",
        },
      },
    }),
  );

  await page.goto("/");
  await page.getByLabel("Your name as you sign").fill("Dr A");
  await page.getByLabel(/example consultation/).uncheck();
  await page.getByLabel("Access code from your practice").fill(CODE);
  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("radio", { name: /isiZulu/ }).click();
  await page.getByTestId("start-consult").click();
  await page.getByRole("radio", { name: "Patient", exact: true }).click();
  await page.getByTestId("typed-input").fill("Sawubona dokotela.");
  await page.getByTestId("typed-input").press("Enter");
  await expect(
    page.getByText(/used this month's 40 consultations/).first(),
  ).toBeVisible();
});

test("the practice admin page adds a doctor and shows the code once", async ({
  page,
}) => {
  const doctors: {
    id: string;
    name: string;
    email: string;
    cap: number;
    active: boolean;
    used: number;
    lastMonth: number;
  }[] = [];
  await page.route("**/api/admin", async (route) => {
    const b = route.request().postDataJSON();
    if (b.password !== "a-long-admin-password")
      return route.fulfill({
        status: 403,
        json: { ok: false, reason: "denied" },
      });
    if (b.op === "add") {
      doctors.push({
        id: "1",
        name: b.name,
        email: b.email,
        cap: b.cap,
        active: true,
        used: 0,
        lastMonth: 0,
      });
      return route.fulfill({ json: { ok: true, id: "1", code: CODE } });
    }
    return route.fulfill({ json: { ok: true, month: "2026-12", doctors } });
  });

  await page.goto("/#admin");
  await page.getByLabel("Admin password").fill("guess");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("not right");
  await page.getByLabel("Admin password").fill("a-long-admin-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Doctor's name").fill("Dr M. Makgene");
  await page.getByLabel("Consultations a month").fill("150");
  await page.getByRole("button", { name: "Add doctor" }).click();
  await expect(page.getByTestId("new-code")).toContainText(CODE);
  await expect(page.getByTestId("doctors")).toContainText("Dr M. Makgene");
  await expect(page.getByTestId("doctors")).toContainText("0 of 150");
});
