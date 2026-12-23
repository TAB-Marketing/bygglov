# Status mot specifikationen

Uppdaterad 2026-12-23. **Klar** betyder byggd och testad i demoläge.

| Område | Status | Kommentar |
|---|---|---|
| Dashboard, ärendelista, nytt ärende | Klar | Alla siffror räknas fram ur databasen |
| Dokument och versioner | Klar | Filtypen avgörs av innehållet, inte filändelsen |
| Demohandlingar | Klar | Elva handlingstyper ritas som PDF. Alla ritningar i ett ärende visar samma påhittade hus. Kan hämtas som ZIP |
| Fullmakt | Klar, simulerad | Engångslänk som går ut, PDF skapas. Ingen riktig BankID |
| Granskning före inskick | Delvis simulerad | Regler och PDF-text är på riktigt. Ritningsanalysen styrs av filnamnet |
| Intern granskning och inskick | Klar, simulerat utskick | E-post och manuell registrering för e-tjänst |
| Kommunens mejl | Klar, simulerad mottagning | Regelbaserad tolkning. Oklara mejl tolkas av granskaren, och beslut verifieras alltid av en människa |
| Kompletteringar, uppgifter, notiser, tidslinje | Klar | Svar i fil eller text. Nya handlingar granskas om automatiskt när uppgifterna är klara |
| Ändra, återkalla och arkivera ärende | Klar | Ändrad fastighet eller åtgärd kräver ny fullmakt. Uppgifterna låses efter inskick |
| Isolering mellan företag | Klar i servern | RLS är inte provad i Supabase |
| Kommuner och krav | Delvis | Går att läsa men inte redigera. Exempeldata |
| Supabase (databas, inloggning, fillagring) | Inte byggt | Appen kan använda en vanlig Postgres. Inloggning och fillagring återstår |
| Riktig AI, e-post och BankID | Inte byggt | Gränssnitt finns för AI och e-post |
| Webhook för inkommande mejl | Inte byggt | Logiken finns i `processInbound` |
| CSV-import och CRM-webhook | Inte byggt | |
| Kanban, dokumentbibliotek, inställningar, byte av organisation | Inte byggt | |

## Avvikelser från specifikationen

- **Utseendet** följer inspirationsbilden (mörkgrön sidomeny, lime) i stället för färgerna i avsnitt 8.2.
- **PGlite i stället för SQLite.** Demon kör Postgres, så samma SQL gäller i Supabase. På Vercel används en ansluten Postgres.
- **RLS utan policyer.** Klienter nekas allt och servern kontrollerar behörighet. Policyer per organisation behövs först om webbläsaren ska läsa direkt från databasen.
- **Personnummer samlas inte in**, eftersom inget i flödet behöver dem.

## Tester

| Kontroll | Omfattning |
|---|---|
| Enhets- och flödestester | 78: demohandlingar, statusregler, krav, filer, mejltolkning, isolering, behörighet, dubbletter, felfall, ändrade och återkallade ärenden, mejl mitt i en komplettering |
| Webbläsartester | 8: kompletteringar först, sökning bland kommuner, rätt ärende vid klick i listan, flöde A–G i följd, isolering (H), felfall (I), misslyckat utskick, mobil bredd |
| Visuell kontroll | De viktigaste sidorna på 1440, 768 och 390 px, utvalda sidor på 1280 px |

Inte testat: Supabase, andra webbläsare än Chrome, skärmläsare, prestanda med många ärenden och verkliga ritningar eller kommunmejl.

## Fem steg till första pilotkunden

1. **Välj en kommun och en åtgärd.** Samla in de verkliga kraven med källa och datum, och låt en bygglovskunnig person godkänna dem.
2. **Pröva ritningsanalysen** på 30–50 verkliga, avidentifierade ansökningar där kommunens kompletteringar är kända. Mät hur många fel den hittar och hur ofta den larmar i onödan.
3. **Koppla in Supabase** för databas, inloggning och filer, och testa isoleringen där.
4. **Koppla in riktig e-post och signering.** Låt en jurist granska fullmakt, ansvar och personuppgiftsbiträdesavtal.
5. **Kör en pilot med ett företag** där en människa kontrollerar varje steg. Jämför antalet kompletteringar och nedlagd tid med hur det var innan.

Börja med steg 2 om du måste välja. Visar det sig att analysen inte hittar felen är produkten ett ärendesystem, och då behöver pris och erbjudande ändras.
