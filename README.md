# Byggflöde

Byggflöde hjälper byggföretag att hålla ihop sina bygglovsärenden, från första ritningen till kommunens beslut. Företaget samlar handlingarna, slutkunden signerar en fullmakt, underlaget granskas och en intern granskare skickar ansökan. Kommunens svar läses av och blir uppgifter med tidsfrister.

> **Det här är en demoversion.** AI-granskningen av ritningar, BankID och e-post är simulerade. Inget lämnar datorn. Kommunernas kanaler, adresser och krav är påhittade och får inte användas för en verklig ansökan.

## Kom igång

Du behöver [Node.js](https://nodejs.org) 22 eller senare. Ingen databas, inget konto och inga nycklar behövs.

```bash
npm install
npm run dev
```

Öppna <http://localhost:3000> och välj roll. Exempeldatan skapas första gången, vilket tar några sekunder.

Inställningarna i `.env.example` har fungerande standardvärden. Kopiera filen till `.env.local` bara om du vill ändra något.

## Demokonton

Inget lösenord behövs. Välj konto på inloggningssidan, eller byt roll med knappen i sidomenyn.

| Konto | Roll |
|---|---|
| Anna Lindberg, Exempelhus Sverige AB | Ägare i byggföretaget |
| Erik Sandström, Exempelhus Sverige AB | Projektledare |
| Maja, Exempelhus Sverige AB | Läsbehörighet |
| Johan, Demohem Väst | Ägare i ett annat företag |
| Petra, Nordisk Villademo AB | Ägare i ett tredje företag |
| Lina Berg, Byggflöde | Intern granskare |

[DEMO.md](DEMO.md) är ett manus för en visning på fem minuter.

## Återställa demodatan

Välj **Återställ demodata** i sidomenyn, eller stoppa appen och kör `npm run demo:reset`. Alla ändringar och uppladdade filer försvinner.

## Vad är på riktigt?

| Fungerar på riktigt | Simulerat |
|---|---|
| Ärenden, handlingar, versioner och tidslinje | Inloggning (val av demokonto, utan lösenord) |
| Uppladdning, kontroll av filinnehåll och visning av PDF | AI-analys av ritningens innehåll, som styrs av filnamnet |
| Kontroll av saknade handlingar, fastighet och skala i PDF-text | BankID-signering |
| Tolkning och matchning av kommunmejl med regler | Att mejl skickas och tas emot |
| Spärrar mot dubbla inskick och ofullständigt underlag | Kommunernas krav och kontaktvägar |
| Åtskillnad mellan företag, kontrollerad i servern | |

[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md) jämför bygget med specifikationen, punkt för punkt.

## Teknik

Next.js (App Router), React, TypeScript i strikt läge, Tailwind CSS, Zod, Vitest och Playwright. Demon använder PGlite, som är Postgres i samma process. Därför kan schemat i `supabase/migrations` återanvändas i Supabase. [ARCHITECTURE.md](ARCHITECTURE.md) beskriver uppbyggnaden.

## Köra demon på Vercel

1. Importera repot. `vercel.json` väljer Next.js och kör i Frankfurt.
2. Sätt miljövariabeln `DEMO_MODE` till `true`.
3. Skapa en Postgres-databas under **Storage** i projektet, till exempel Neon i Frankfurt, och anslut den. Då sätts `DATABASE_URL`.
4. Driftsätt igen. Tabeller och exempeldata skapas vid första besöket.

Utan databas startar appen ändå. Exempelärendena fungerar, men varje serverinstans har sina egna data i minnet, så ett ärende du skapar kan saknas redan på nästa sida. `DEMO_TEMPORARY=true` ger samma läge lokalt. Behåll Vercels inloggningsskydd (Deployment Protection), eftersom vem som helst med adressen annars kan välja demokonto. Filer får vara högst 4 MB på Vercel.

## Tester

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e   # kräver att npm run build har körts
```

Webbläsartesterna behöver Chromium, som installeras med `npx playwright install chromium`. Har du Chrome kan du i stället sätta `PLAYWRIGHT_CHANNEL=chrome`. De använder en egen databas i `.data-e2e` och rör inte din demodata.

## Från demo till skarp drift

Inget av det här är byggt än. Avsnitten visar var varje del ska kopplas in.

**Supabase och migrationer.** Kör `supabase link` och `supabase db push` för att skapa schemat. Appen kan redan använda en vanlig Postgres genom `DATABASE_URL`, men skapar då tabellerna i ett eget schema, `byggflode`. Radnivåsäkerhet (RLS) är påslagen utan policyer, så anonyma och inloggade klienter nekas allt. Servern sköter behörigheten. Migrationerna är körda i PGlite och Postgres 16, men inte i Supabase.

**Inloggning.** Byt ut demovalet i `src/lib/session.ts` mot Supabase Auth.

**Fillagring.** Filerna sparas i databasen av `src/lib/storage.ts`. Det räcker för en demo. Skapa en privat bucket och byt ut funktionerna där innan mängden filer växer. Filer ska även i fortsättningen hämtas genom `/api/documents/[id]`, som kontrollerar behörighet.

**AI-granskning.** Implementera `ReviewProvider` i `src/providers/review.ts`. Svaret valideras mot `drawingCheckSchema` innan det sparas.

**Utgående e-post.** Implementera `EmailProvider` i `src/providers/email.ts`. Använd en verifierad domän och skicka med idempotensnyckeln. Tidigare simulerade fullmakter får inte användas för riktiga utskick.

**Inkommande e-post.** Bygg en webhook som verifierar leverantörens signatur och anropar `processInbound` i `src/services/inbound.ts`. Samma meddelande-id behandlas bara en gång.

**Signering.** Anslut en leverantör av BankID-signering i `src/services/authorizations.ts`. Fullmaktstexten måste granskas av en jurist.

**Bakgrundsjobb.** Granskningen körs med `after()` i samma process och avbryts om servern stängs av. Använd en jobbkö i drift.

**CSV-import och CRM-webhook.** Inte byggda. Båda bör anropa `createCase` i `src/services/cases.ts`.

**Driftsättning.** Demon går att köra på Vercel, se nedan. I produktionsläge kräver appen `DEMO_MODE=true` för att demokontona ska fungera. Lägg aldrig ut den öppet med riktiga uppgifter, eftersom vem som helst då kan välja konto.

## Kända begränsningar

- Kommunkraven är exempel. Verkliga krav måste samlas in, källhänvisas och hållas aktuella för varje kommun.
- Systemet avgör inte om en åtgärd kräver bygglov. Reglerna ändrades den 1 december 2025, se [Boverket](https://www.boverket.se/sv/PBL-kunskapsbanken/nyheter-pa-pbl-kunskapsbanken/nu-galler-nytt-regelverk-for-bygglov/).
- Kontrollen av text i ritningar kräver att PDF:en har ett textlager. Skannade ritningar måste ses över av en människa.
- Mejltolkningen är regelbaserad och testad på påhittade mejl, inte på verkliga kommunmejl.
- Alla interna granskare ser alla företags ärenden.
- Personnummer samlas inte in.
- Gallring, radering och registerutdrag enligt GDPR saknas.

### Tillfällig demo och svarstider

Vid byggning skapas två lokala PGlite-mallar. Den förifyllda mallen innehåller bara syntetiska ärenden och handlingar från byggtillfället. Den används för den tillfälliga demon utan beständig databas. Datum i mallen utgår från byggdagen. En manuell återställning skapar nya exempel med aktuella datum och tar bort ändringar i den berörda demodatabasen.

För en sammanhängande visning mellan olika serverinstanser krävs delad Postgres enligt Vercel-avsnittet ovan. En förifylld mall kortar startarbetet men synkroniserar inte ändringar mellan instanser. Använd inga riktiga kunduppgifter i demon. Välj en separat databas för varje testmiljö.
