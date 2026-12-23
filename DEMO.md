# Demomanus, cirka fem minuter

**Före mötet:** kör `npm run dev`, öppna <http://localhost:3000> och välj **Återställ demodata**. Ha webbläsaren i helskärm.

**Säg i början:** "Det här är en demo. BankID, AI-granskningen av ritningar och mejlen är simulerade, och kommunernas krav är exempel. Det ni ser är flödet."

## 1. Överblicken (45 sekunder)

1. Välj **Byggföretaget**. Du är nu Anna på Exempelhus.
2. Peka på **Behöver din uppmärksamhet**. Varje rad säger vad som är nästa steg och när det brådskar.

*"Hur vet ni i dag vilka ärenden som står still, och varför?"*

## 2. Ett fel som hittas före kommunen (75 sekunder)

1. Öppna **Bygglovsärenden** och sedan **Sandared 1:77**. Listan visar vad som saknas.
2. Öppna fliken **Handlingar**. Klicka på **Exempel med fel** vid situationsplanen.
3. Klicka på **Lägg till alla som exempel**.
4. Öppna **AI-granskning** och klicka på **Starta granskning**. Norrpilen saknas och systemet säger hur det rättas.
5. Gå till **Handlingar** och klicka på **Ersätt med rättad exempelritning**. Den gamla versionen finns kvar.
6. Gå till **AI-granskning** och klicka på **Granska igen**.

*"Vad kostar det er när kommunen hittar det här efter tre veckor?"*

**Vill du visa uppladdning med egna filer?** Klicka på **Hämta demofiler** under Handlingar före mötet och packa upp ZIP-filen. Den innehåller ritningar för just det ärendet. Mappen *Handlingar med fel* har en situationsplan utan norrpil och en otydlig fasadritning. Behåll filnamnen, eftersom den simulerade granskningen styrs av dem.

## 3. Fullmakten (45 sekunder)

1. Öppna **Fullmakt** och klicka på **Skicka fullmakt för signering**.
2. Klicka på **Öppna signering som slutkund**. Det här ser husköparen, utan att behöva ett konto.
3. Klicka på **Simulera signering med BankID**. Gå tillbaka till ärendet.
4. Statusen är nu **Redo att skickas**.

## 4. Granskning och inskick (60 sekunder)

1. Klicka på **Byt till granskare** i sidomenyn. Öppna **Granskningskö** och sedan **Sandared 1:77**.
2. Visa ritningen, brevet och bilagornas namn bredvid varandra.
3. Klicka på **Godkänn & skicka till kommun** och sedan **Bekräfta simulerat inskick**.

*"En människa godkänner alltid. AI:n skickar aldrig något själv."*

## 5. Kommunen svarar (60 sekunder)

1. Öppna **E-postsimulator**. Välj Sandared 1:77 och klicka på **Simulera inkommande mejl**.
2. Visa att systemet själv hittade ärendet, diarienumret, tidsfristen och vad som saknas. Peka på meningarna som tolkningen bygger på.
3. Klicka på **Byt till byggföretag** och öppna **Uppgifter**. Uppgiften ligger där med tidsfrist.

*"Ingen behövde läsa mejlet och komma ihåg att säga till."*

## Avsluta (15 sekunder)

*"Vilket av de här stegen tar mest tid hos er i dag?"* Skriv ner svaret. Det avgör vad som ska byggas härnäst.

## Frågor du kommer att få

- **Hittar AI:n verkligen felen?** Inte i demon. Saknade handlingar, fel fastighet och saknad skala läses på riktigt. Bedömningen av själva ritningen är simulerad tills den har testats mot verkliga ritningar.
- **Stämmer kraven för vår kommun?** Nej, de är exempel. Vi lägger in verkliga krav, med källa, för de kommuner ni bygger i.
- **Garanterar ni bygglov?** Nej. Systemet minskar risken för kompletteringar. Kommunen beslutar.
- **Är BankID riktigt?** Nej, det är en simulering utan juridisk verkan.

## Om något går fel

Välj **Återställ demodata**. Vill du visa ett beslut direkt kan du köra scenariot **Beviljat bygglov** i simulatorn. Beslutet väntar då på att en granskare verifierar det.
