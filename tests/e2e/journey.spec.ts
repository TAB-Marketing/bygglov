import { expect, test } from "@playwright/test";
import { drawing } from "@/demo/drawings";
import { ANNA, failOnPageErrors, LINA, login } from "./helpers";

const PROPERTY = "Provtomten 7:21";

// Specifikationens flöden A–G i följd på ett och samma ärende.
test("från nytt ärende till beviljat bygglov", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const noErrors = failOnPageErrors(page);
  // Notismenyn innehåller samma texter men är dold tills den öppnas.
  const seen = (text: string | RegExp, options?: { exact: boolean }) => page.locator("main").getByText(text, options).filter({ visible: true }).first();
  const status = (label: string) => expect(seen(label, { exact: true })).toBeVisible();
  let caseUrl = "";

  await test.step("A: skapa ett ärende", async () => {
    await login(page, ANNA);
    await page.getByRole("link", { name: "Nytt bygglovsärende" }).click();
    await page.getByRole("button", { name: "Fortsätt" }).click();
    await expect(page.getByText("Ange fastighetsbeteckningen.")).toBeVisible();
    await page.getByLabel("Fastighetsbeteckning").fill(PROPERTY);
    await page.getByLabel("Kommun", { exact: true }).selectOption({ label: "Göteborg" });
    await page.getByLabel("Projektnamn").fill("Villa Provtomten");
    await page.getByLabel("Typ av åtgärd").selectOption({ label: "Nybyggnad av enbostadshus" });
    await page.getByText("Adress, husmodell och fler uppgifter", {exact: false}).click();
    await page.getByLabel("Husmodell").fill("Villa Björk");
    await page.getByLabel("Förnamn").fill("Kim");
    await page.getByLabel("Efternamn").fill("Testsson");
    await page.getByLabel("E-postadress").fill("kim@slutkund.example");
    await page.getByRole("button", { name: "Fortsätt" }).click();
    await page.getByRole("button", { name: "Skapa bygglovsärende" }).click();
    await page.waitForURL(/\/cases\/[0-9a-f-]{36}/);
    caseUrl = page.url().split("?")[0]!;
    await page.goto("/cases");
    await expect(page.locator("tbody").getByText(PROPERTY)).toBeVisible();
    await page.reload();
    await expect(page.locator("tbody").getByText(PROPERTY)).toBeVisible();
  });

  await test.step("B: ladda upp, välja typ, visa och ersätta", async () => {
    await page.goto(`${caseUrl}?flik=handlingar`);
    const pdf = async (type: "floor_plan" | "facade_drawing", name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.from((await drawing({ type, property: PROPERTY, project: "Villa Provtomten" })).bytes) });
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Välj filer" }).click();
    await (await chooser).setFiles([await pdf("floor_plan", "planritning.pdf"), await pdf("facade_drawing", "A-40.pdf")]);
    await expect(page.getByRole("heading", { name: "Uppladdade handlingar (2)" })).toBeVisible();
    await page.getByLabel("Dokumenttyp för A-40.pdf").selectOption({ label: "Fasadritning" });
    await expect(page.getByRole("button", { name: "Visa Fasadritning" })).toBeVisible();

    await page.getByRole("button", { name: "Visa Planritning" }).click();
    await expect(page.locator("dialog canvas")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog canvas")).toHaveCount(0);

    const replacement = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Ersätt Planritning med ny version" }).click();
    await (await replacement).setFiles(await pdf("floor_plan", "planritning-ny.pdf"));
    await expect(page.getByText(/planritning-ny\.pdf .* version 2/)).toBeVisible();
    await page.getByRole("button", { name: "Äldre versioner av Planritning" }).click();
    await page.getByRole("button", { name: "Version 1" }).click();
    await expect(page.locator("dialog canvas")).toBeVisible();
    await page.keyboard.press("Escape");

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Hämta demofiler" }).click();
    expect((await download).suggestedFilename()).toMatch(/^Demofiler .*\.zip$/);

    await page.locator("details").filter({ hasText: "Exempel med fel" }).locator("summary").click();
    await page.getByRole("button", { name: "Exempel med fel" }).click();
    await expect(page.getByRole("heading", { name: "Uppladdade handlingar (3)" })).toBeVisible();
    await page.getByRole("button", { name: "Lägg till alla som exempel" }).click();
    await expect(page.getByRole("heading", { name: "Uppladdade handlingar (5)" })).toBeVisible();
  });

  await test.step("C: slutkunden signerar i en egen webbläsare", async () => {
    await page.goto(`${caseUrl}?flik=fullmakt`);
    await page.getByRole("button", { name: "Skicka fullmakt för signering" }).click();
    await page.getByRole("button", { name: "Öppna signering som slutkund" }).click();
    await page.waitForURL(/\/sign\//);
    const link = page.url();
    const customer = await (await browser.newContext()).newPage();
    await customer.goto(link);
    await expect(customer.getByText("Detta är en simulering.")).toBeVisible();
    await customer.getByRole("button", { name: "Simulera signering med BankID" }).click();
    await expect(customer.getByRole("heading", { name: "Tack, fullmakten är signerad" })).toBeVisible();
    await customer.goto(link);
    await expect(customer.getByRole("button", { name: /BankID/ })).toHaveCount(0);
    await customer.context().close();
    await page.goto(`${caseUrl}?flik=handlingar`);
    await expect(page.getByRole("button", { name: "Visa Fullmakt" })).toBeVisible();
    await page.goto(`${caseUrl}?flik=tidslinje`);
    await expect(seen(/fullmakten? .*signera/i)).toBeVisible();
  });

  await test.step("D: granska, rätta och granska igen", async () => {
    await page.goto(`${caseUrl}?flik=granskning`);
    await page.getByRole("button", { name: "Starta granskning" }).click();
    await expect(seen(/norrpil/i)).toBeVisible({ timeout: 30_000 });
    await page.goto(`${caseUrl}?flik=handlingar`);
    await page.getByRole("button", { name: "Ersätt med rättad exempelritning" }).first().click();
    await expect(page.getByRole("button", { name: "Äldre versioner av Situationsplan" })).toBeVisible();
    await page.goto(`${caseUrl}?flik=granskning`);
    await expect(seen(/inaktuell|ändrats/i)).toBeVisible();
    await page.getByRole("button", { name: "Granska igen" }).click();
    await status("Redo att skickas");
  });

  await test.step("E: intern granskning och ett enda inskick trots dubbelklick", async () => {
    await login(page, LINA);
    await page.goto(`/admin/reviews?q=${encodeURIComponent(PROPERTY)}&visa=alla`);
    await page.getByRole("link", { name: PROPERTY }).first().click();
    await page.waitForURL(/\/admin\/reviews\/[0-9a-f-]{36}/);
    await expect(page.locator("canvas")).toBeVisible();
    await page.getByRole("link", { name: "Granskning", exact: true }).click();
    await page.getByText("Norrpil på situationsplan").click();
    await expect(page.getByRole("button", { name: "Underkänn" })).toBeVisible();
    await page.getByRole("link", { name: "Ansökan", exact: true }).click();
    await expect(page.getByText(/BF-\d{4}-\d{4}_01_/)).toBeVisible();
    const message = page.getByLabel("Meddelande", { exact: true });
    await message.fill(`${await message.inputValue()}\n\nRing gärna vid frågor.`);
    await expect(page.getByText("Sparat", { exact: true })).toBeVisible();
    await page.reload();
    await expect(message).toHaveValue(/Ring gärna vid frågor/);
    await page.getByRole("button", { name: "Godkänn & skicka till kommun" }).click();
    await page.getByRole("button", { name: "Bekräfta simulerat inskick" }).dblclick();
    await status("Inskickat");
    await login(page, ANNA);
    await page.goto(`${caseUrl}?flik=kommunikation`);
    await expect(seen(new RegExp(`Bygglovsansökan.*${PROPERTY}`))).toBeVisible();
    expect(await page.locator("ul a, ul button").filter({ hasText: /Bygglovsansökan/ }).count()).toBe(1);
  });

  const simulate = async (scenario: string) => {
    await login(page, LINA);
    await page.goto(`/admin/email-simulator?arende=${caseUrl.split("/").pop()}`);
    await page.getByLabel("Scenario").selectOption({ label: scenario });
    await page.getByRole("button", { name: "Simulera inkommande mejl" }).click();
  };
  await test.step("F: kommunen begär komplettering", async () => {
    await simulate("Diarienummer och komplettering");
    await expect(page.getByText("Ärendet är uppdaterat")).toBeVisible();
    await expect(page.locator("section").getByText("Komplettering krävs", { exact: true })).toBeVisible();
    await login(page, ANNA);
    await page.getByRole("button", { name: /notis/i }).click();
    await expect(seen(`${PROPERTY}: Ladda upp marksektionsritning`)).toBeVisible();
    await page.goto(caseUrl);
    await status("Komplettering krävs");
    await page.goto(`${caseUrl}?flik=tidslinje`);
    await expect(seen(/BYGG \d{4}-\d+/)).toBeVisible();
    await page.goto("/tasks");
    await expect(seen(/marksektionsritning/i)).toBeVisible();
  });

  await test.step("G: komplettera och få beslut", async () => {
    await page.goto(`${caseUrl}?flik=handlingar`);
    await page.getByRole("button", { name: "Använd exempel" }).click();
    await expect(page.getByRole("button", { name: "Visa Marksektionsritning" })).toBeVisible();
    // Den nya handlingen granskas utan att någon behöver starta granskningen.
    await status("Redo att skickas");
    await login(page, LINA);
    await page.goto(caseUrl.replace("/cases/", "/admin/reviews/"));
    await expect(page.getByRole("heading", { name: /^Komplettering, utkast/ })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("Ämne")).toHaveValue(/BYGG \d{4}-\d+/);
    await page.getByRole("button", { name: "Godkänn & skicka till kommun" }).click();
    await page.getByRole("button", { name: "Bekräfta simulerat inskick" }).click();
    await expect(page.getByText("Ansökan är skickad", { exact: false }).first()).toBeVisible();

    await simulate("Beviljat bygglov");
    await expect(page.getByText("Väntar på en människa")).toBeVisible();
    await page.getByRole("link", { name: "Hantera mejlet" }).click();
    await page.getByRole("button", { name: "Verifiera: bygglov beviljat" }).click();
    await expect(page.getByText("Beslutet är registrerat")).toBeVisible();
    await login(page, ANNA);
    await page.goto(`${caseUrl}?flik=tidslinje`);
    await status("Beviljat");
    await expect(page.getByText("Ärendet skapades")).toBeVisible();
  });
  noErrors();
});
