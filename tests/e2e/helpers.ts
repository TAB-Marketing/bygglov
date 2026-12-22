import { expect, type Page } from "@playwright/test";

export const ANNA = "anna@exempelhus.example";
export const LINA = "lina@byggflode.example";

export async function login(page: Page, email: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  const account = page.locator(`button[value="${email}"]`);
  if (!(await account.isVisible())) await page.getByText("Fler demokonton").click();
  await account.click();
  await page.waitForURL(/\/(dashboard|admin)$/);
}

/** Webbläsarfel ska fälla testet även när sidan ser rätt ut. */
export function failOnPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return () => expect(errors).toEqual([]);
}
