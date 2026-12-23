import { expect, test } from "@playwright/test";
import { ANNA, LINA, login } from "./helpers";

test("kommunens komplettering öppnas direkt och en väntande signatur visas separat", async ({ page }) => {
  await login(page, ANNA);
  await expect(page.getByRole("heading", { name: "Väntar på underskrift" })).toBeVisible();
  await page.getByRole("link", { name: "Komplettera Onsala 8:112" }).click();
  await expect(page).toHaveURL(/flik=handlingar/);
  await expect(page.getByText("Ansökan inskickad", { exact: false }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Ladda upp", exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "AI-granskning", exact: true }).click();
  await expect(page.getByRole("link", { name: "Visa kompletteringar" })).toBeVisible();
  await expect(page.getByText("Inget som stoppar ansökan")).toHaveCount(0);
});

test("granskaren kan söka kommun och filtrera på inskickskanal", async ({ page }) => {
  await login(page, LINA);
  await page.goto("/admin/municipalities");
  await page.getByLabel("Sök kommun").fill("Malmö");
  await page.getByLabel("Inskickskanal").selectOption("e_service");
  await page.getByRole("button", { name: "Filtrera" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody")).toContainText("Malmö");
});
