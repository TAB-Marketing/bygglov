# Arkitektur

## Översikt

```mermaid
flowchart LR
  B[Byggföretag] --> UI
  S[Slutkund, engångslänk] --> UI
  G[Intern granskare] --> UI
  UI[Next.js: sidor, server actions, API] --> SV[src/services: behörighet och transaktioner]
  SV --> D[src/domain: rena regler]
  SV --> DB[(Postgres eller PGlite, med filer)]
  SV --> P[src/providers: AI och e-post, simulerade]
```

| Katalog | Ansvar |
|---|---|
| `src/domain` | Regler utan beroenden: status, krav, mejltolkning, matchning |
| `src/services` | Behörighet, transaktioner och allt som ändrar data |
| `src/providers` | Utbytbara gränssnitt mot AI och e-post |
| `src/app` | Sidor, server actions och API-vägar. Ingen affärslogik |
| `src/demo` | Exempeldata, exempelritningar och testmejl |

## Beslut

- **Status härleds.** Efter varje ändring räknar `syncCase` ut statusen från handlingar, fullmakt, granskning och uppgifter. En status kan därför inte säga emot underlaget.
- **En granskning gäller exakt det underlag den gjordes på.** Den sparar ett fingeravtryck. Ändras en handling blir granskningen inaktuell och ansökan kan inte skickas.
- **Databasen är sista spärren.** Unika index stoppar dubbla inskick per utkast och dubbel behandling av samma mejl. Sammansatta främmande nycklar stoppar kopplingar mellan företag.
- **Osäkerhet går till en människa.** Beslut, motstridiga nummer, okända avsändare och mejl utan träff ändrar aldrig ett ärende automatiskt.
- **PGlite i demon.** Den kräver ingen installation och kör samma SQL som Supabase. Nackdelen är att bara en process kan använda databasen. Med `DATABASE_URL` används därför en vanlig Postgres. `npm run build` skapar en tom databasmall som gör att en ny instans startar snabbare.
- **Varje sida kontrollerar behörigheten själv.** Next kan hämta en sida utan att vänta på layouten, så kontrollen i layouten räcker inte.
- **En ändring i taget.** PGlite kör transaktioner i följd. I Postgres ger ett lås samma ordning, så att spärrarna mot dubbla inskick gäller även med flera serverinstanser.

## Datamodell

```mermaid
erDiagram
  organizations ||--o{ organization_members : har
  profiles ||--o{ organization_members : ar
  organizations ||--o{ customers : har
  organizations ||--o{ cases : ager
  customers ||--o{ cases : galler
  municipalities ||--o{ cases : provar
  municipalities ||--o{ municipal_rule_sets : har
  municipal_rule_sets ||--o{ municipal_requirements : innehaller
  cases ||--o{ documents : har
  cases ||--o{ authorizations : kraver
  cases ||--o{ preflight_runs : granskas
  preflight_runs ||--o{ preflight_results : ger
  cases ||--o{ submission_drafts : har
  submission_drafts ||--o{ submissions : skickas
  submissions ||--o{ submission_documents : innehaller
  cases ||--o{ email_messages : har
  email_messages ||--o| email_parse_results : tolkas
  cases ||--o{ supplementation_requests : far
  supplementation_requests ||--o{ tasks : ger
  cases ||--o{ case_events : loggar
  profiles ||--o{ notifications : far
```

## Ärendets status

Definieras i `src/domain/state-machine.ts`. Diagrammet visar huvudvägarna. Öppna ärenden kan också återkallas och avslutade ärenden arkiveras. Kommunen kan höra av sig medan en komplettering förbereds, så en ny begäran eller ett beslut tas emot även då. Efter en skickad komplettering går ärendet tillbaka till `under_municipal_review` om kommunen redan hade börjat handlägga det.

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> documents_received
  documents_received --> reviewing
  reviewing --> ready_for_submission: komplett och signerat
  reviewing --> customer_action_required: granskare
  customer_action_required --> reviewing
  ready_for_submission --> submitting: granskare godkänner
  submitting --> submitted
  submitting --> ready_for_submission: misslyckades
  submitted --> registered
  submitted --> under_municipal_review
  registered --> under_municipal_review
  submitted --> supplementation_required
  registered --> supplementation_required
  under_municipal_review --> supplementation_required
  supplementation_required --> supplementation_review
  supplementation_review --> ready_for_submission
  under_municipal_review --> approved: granskare verifierar
  under_municipal_review --> rejected: granskare verifierar
  approved --> [*]
  rejected --> [*]
```

## Flöden

### Fullmakt

```mermaid
sequenceDiagram
  participant A as Byggföretag
  participant S as Server
  participant K as Slutkund
  A->>S: Skicka fullmakt
  S->>S: Skapa token, spara bara dess hash
  S-->>K: Länk (simulerat mejl)
  K->>S: Öppna och signera (simulerat)
  S->>S: Lås fullmakten, skapa PDF, förbruka länken
  S-->>A: Notis och ny status
```

### Granskning

```mermaid
sequenceDiagram
  participant A as Byggföretag
  participant S as Server
  participant P as ReviewProvider
  A->>S: Starta granskning
  S-->>A: Körningen är startad
  S->>S: Regler och PDF-text
  S->>P: Handlingar
  P-->>S: Svar, valideras med Zod
  S->>S: Spara resultat och fingeravtryck
  A->>S: Hämta läget
  S-->>A: Resultat
```

### Inskick

```mermaid
sequenceDiagram
  participant G as Granskare
  participant S as Server
  participant D as Databas
  participant E as EmailProvider
  G->>S: Godkänn och skicka
  S->>D: Kontrollera underlaget, skapa inskick (unikt per utkast)
  S->>E: Skicka med idempotensnyckel
  alt accepterat
    S->>D: Inskickat
  else misslyckat
    S->>D: Tillbaka till redo
  else inget svar
    S->>D: Ligger kvar tills en granskare stämt av
  end
```

### Inkommande mejl

```mermaid
sequenceDiagram
  participant K as Kommun (simulerad)
  participant S as Server
  participant G as Granskare
  K->>S: Mejl
  S->>S: Behandlat tidigare? Tolka och matcha
  alt säker träff och inget beslut
    S->>S: Uppdatera ärendet, skapa uppgifter
  else beslut, osäkert eller ingen träff
    S-->>G: Lägg i kön
    G->>S: Verifiera, koppla eller avfärda
  end
```

## Behörighet

| Roll | Får |
|---|---|
| Ägare, projektledare | Se och ändra det egna företagets ärenden |
| Läsbehörighet | Se det egna företagets ärenden |
| Intern granskare | Se alla ärenden, granska, skicka och verifiera beslut |
| Slutkund med länk | Läsa och besvara en fullmakt |

Varje server action och API-väg hämtar användaren och kontrollerar behörighet i `src/services`. Ett ärende i ett annat företag ger samma svar som ett som inte finns.

## Personuppgifter

Systemet lagrar namn, kontaktuppgifter och fastighet för slutkunden, men inte personnummer. Signeringslänkar sparas som hash. Före skarp drift behövs gallring, personuppgiftsbiträdesavtal, åtkomstlogg och beslut om var AI-leverantören behandlar ritningarna.

## När systemet växer

1. Flytta till Supabase, och flytta filerna från databasen till privat fillagring. Dela upp låset per ärende.
2. Flytta granskning och utskick till en jobbkö med omförsök.
3. Ge varje granskare tillgång bara till de kunder som personen ansvarar för.
4. Versionshantera kommunkraven med källa och giltighetsdatum. Tabellerna är förberedda med version.
