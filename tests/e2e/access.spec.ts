import { expect, test } from "@playwright/test";
import { ANNA, failOnPageErrors, LINA, login } from "./helpers";

const uuid = /[0-9a-f]{8}-[0-9a-f-]{27}/;

test("H: ett företag når inte ett annat företags ärende eller handling", async ({ page }) => {
  await login(page, LINA);
  await page.goto("/admin/reviews?visa=alla&q=Nordisk");
  await page.locator("tbody a").first().click();
  await page.waitForURL(/\/admin\/reviews\/[0-9a-f-]{36}/);
  await expect(page.locator("canvas")).toBeVisible();
  const caseId = page.url().match(uuid)![0];
  const documentUrl = (await page.getByRole("link", { name: "Ladda ned" }).getAttribute("href"))!;
  expect((await page.request.get(documentUrl)).status()).toBe(200);

  await login(page, ANNA);
  await page.goto("/cases");
  await expect(page.locator("tbody")).not.toContainText("Rydebäck");
  await page.goto(`/cases/${caseId}`);
  await expect(page.getByText("Rydebäck")).toHaveCount(0);
  await expect(page.locator("h1")).not.toContainText(":");
  expect((await page.request.get(documentUrl)).status()).toBe(404);
  await page.goto(`/admin/reviews/${caseId}`);
  await expect(page).not.toHaveURL(/\/admin/);
  // Omdirigeringen räcker inte. Svaret får inte heller innehålla andra företags uppgifter.
  for (const path of ["/admin", "/admin/inbox", "/admin/email-simulator"]) {
    for (const headers of [{ Accept: "text/html" }, { RSC: "1" }] as Record<string, string>[]) {
      const body = await (await page.request.get(path, { headers, maxRedirects: 0 })).text();
      expect(body, path).not.toMatch(/Rydebäck|Landvetter|boras\.example/);
    }
  }
});

test("I: utloggade, ogiltiga länkar och otillåtna filer stoppas", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/sign/finns-inte");
  await expect(page.getByText("Länken är inte giltig")).toBeVisible();

  await login(page, ANNA);
  await page.goto("/cases?q=Sandared");
  await page.locator("tbody a").first().click();
  await page.getByRole("link", { name: "Handlingar", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Välj filer" }).click();
  await (await chooser).setFiles({ name: "situationsplan.pdf", mimeType: "application/pdf", buffer: Buffer.from("detta är ingen pdf") });
  await expect(page.getByRole("button", { name: "Försök igen" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Uppladdade handlingar (0)" })).toBeVisible();
});

test("I: misslyckat utskick lämnar ärendet redo för ett nytt försök", async ({ page }) => {
  await login(page, LINA);
  await page.goto("/admin/reviews?visa=redo");
  await page.getByRole("link", { name: "Torslanda 5:27" }).first().click();
  await expect(page.getByRole("button", { name: "Godkänn & skicka till kommun" })).toBeDisabled();
  await page.getByRole("button", { name: "Ta granskningen" }).click();
  await page.getByRole("button", { name: "Godkänn & skicka till kommun" }).click();
  await page.getByLabel("Simulera att utskicket misslyckas").check();
  await page.getByRole("button", { name: "Bekräfta simulerat inskick" }).click();
  await expect(page.getByText(/Ansökan är inte skickad/)).toBeVisible();
  await page.reload();
  await expect(page.locator("main").getByText("Redo att skickas", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Godkänn & skicka till kommun" })).toBeEnabled();
});

test("mobil: meny, notiser och inga sidor som sticker ut i sidled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const noErrors = failOnPageErrors(page);
  for (const [email, paths] of [[ANNA, ["/dashboard", "/cases", "/cases/new", "/tasks", "/inbox"]], [LINA, ["/admin", "/admin/reviews", "/admin/inbox", "/admin/municipalities", "/admin/email-simulator"]]] as const) {
    await login(page, email);
    for (const path of paths) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
    }
  }
  await login(page, ANNA);
  await page.getByRole("button", { name: /meny/i }).first().click();
  await page.getByRole("link", { name: "Uppgifter" }).first().click();
  await expect(page).toHaveURL(/\/tasks/);
  noErrors();
});

test("ett klick var som helst på en rad öppnar just det ärendet", async ({ page }) => {
  await login(page, ANNA);
  for (const property of ["Onsala 8:112", "Kullavik 3:71"]) {
    await page.goto("/cases?visa=kommun");
    const row = page.locator("tbody tr", { hasText: property });
    // Länken får inte täcka mer än sin egen cell. I Safari täckte den annars hela tabellen.
    expect(await row.getByRole("link").evaluate((a) => getComputedStyle(a, "::after").position)).not.toBe("absolute");
    await row.locator("td").nth(3).click();
    await expect(page.locator("h1").filter({ hasText: property })).toBeVisible();
  }
});
