# Visselblåsning på egen server

**Svenska** · [English](README.en.md) · [Driftguide](HOSTING.md) · [Säkerhet](SECURITY.md) · [MIT-licens](LICENSE)

Här kan en organisation prova hur det fungerar att ta emot och följa upp rapporter om missförhållanden. Rapportören behöver inget konto eller någon e-postadress. Ett ärendenummer och en kod gör det möjligt att återkomma, läsa svar och lämna fler uppgifter.

> [!WARNING]
> **Testversion för fiktiva uppgifter.** Använd en avskild testmiljö. Portalen är inte oberoende säkerhetsgranskad och kan inte garantera anonymitet. Ta inte emot riktiga ärenden.

## Vad kan jag göra?

| Roll | Funktioner i dagens version |
| --- | --- |
| Rapportör | Skriv en rapport, bifoga underlag eller begär ett samtal. Svara på mötesförslag och granska protokoll i ärendet. |
| Handläggare | Hantera ärenden, se påminnelser, föreslå möten och dela protokoll för granskning. |
| Driftansvarig | Kör portalen på egen dator eller server, välj organisationsnamn och säkerhetskopiera den lokala SQLite-databasen och nyckeln separat. |

Varje installation har **en organisation, en kanal och individuella handläggarkonton**. Gränssnittet är på svenska. Inget molnkonto krävs för att köra portalen.

**Välj guide efter hur du vill prova portalen.** [Lokalt med Docker](#kom-igång-på-din-dator) går snabbast när du vill prova båda vyerna. På en testserver börjar du med [driftguiden](HOSTING.md#innan-du-startar-på-en-testserver) och [säkerhetsgränserna](SECURITY.md). Handläggarvyn ska bara nås privat.

| Rapportören skickar en rapport | Handläggaren följer upp |
| --- | --- |
| [![Rapportformulär med ett påhittat inköpsärende](docs/images/rapport.png)](docs/images/rapport.png) | [![Samma ärende med status Utreds, mottagningsbekräftelse och återkoppling](docs/images/handlaggning.png)](docs/images/handlaggning.png) |

Klicka på en bild för att se den i full storlek.

## Kom igång på din dator

Har någon redan installerat portalen åt dig? Be om adressen till testmiljön och gå direkt till [Prova ett ärende](#4-prova-ett-ärende).

### 1. Hämta projektet

Du behöver Git, Docker med Compose v2, OpenSSL och en terminal med Unix-skal. Docker kör portalen i en container och Compose startar den med projektets inställningar. På macOS och Linux kan du använda din vanliga terminal. På Windows använder du WSL; kör kommandona där, inte i PowerShell. Starta Docker innan du fortsätter. Repot är publikt och kan hämtas utan GitHub-inloggning.

Öppna terminalen och kör följande kommandon. Om du redan har laddat ned projektet räcker det att öppna terminalen i projektmappen.

```sh
git clone https://github.com/jaggeman/whistleblowing.git
cd whistleblowing
```

### 2. Skapa nycklar och starta

Kör detta i projektmappen vid första installationen, som den användare som ska äga filerna.

```sh
sh init.sh
docker compose --env-file .env.local build
docker compose --env-file .env.local run --rm --no-deps portal node retention-cli.js init
docker compose --env-file .env.local up -d
docker compose --env-file .env.local ps
```

När tjänsten `portal` visar `Up` kan du öppna adresserna nedan på samma dator. Om du använder en annan server, följ [driftguiden för fjärråtkomst](HOSTING.md#åtkomst).

### 3. Skapa ett handläggarkonto

Kör kommandot i projektmappen. Använd en privat terminal och håll det utskrivna lösenordet och den separata autentiseringsnyckeln privata.

```sh
docker compose --env-file .env.local exec portal node staff-cli.js add testledare dispatcher
```

Kommandot skriver ut ett lösenord och `authenticatorSecret`. Lägg till hemligheten manuellt i en autentiseringsapp som stöder tidsbaserade engångskoder (TOTP). Appen visar sedan en ny sexsiffrig kod med jämna mellanrum; den koden och lösenordet används vid inloggning. Förvara både lösenordet och hemligheten privat. Kontot **testledare** har rätt att fördela ärenden som saknar aktiv handläggare. Läs [driftguiden](HOSTING.md#handläggarkonton) för fler konton, spärrning och uppgradering.

### 4. Prova ett ärende

1. **Skicka.** Öppna [rapportörens portal](http://127.0.0.1:8080). Välj **Skriftligt**. Skriv exempelvis *Avvikelse i inköpsrutinen* och *Två testbeställningar saknar ett andra godkännande*. Välj **Skicka rapport**.
2. **Spara båda uppgifterna.** Anteckna ärendenumret och koden på en säker plats innan du väljer **Avsluta**. Koden visas bara en gång.
3. **Byt roll.** Öppna [handläggarvyn](http://127.0.0.1:8081) i ett annat fönster. Logga in som **testledare** med lösenordet och den aktuella koden från autentiseringsappen. Under **Ärenden att fördela**, välj **testledare** för den nya rapporten och välj **Tilldela ärendet**.
4. **Svara.** Öppna rapporten och välj **Bekräfta mottagandet**. Välj **Utreds** och **Spara status**. Skriv *Vi har gått igenom beställningarna och följer upp varför godkännandet saknades* och välj **Lämna återkoppling**.
5. **Kontrollera resultatet.** Gå tillbaka till rapportörens fönster. Välj **Följ upp ett ärende**, fyll i båda uppgifterna och välj **Öppna**. Nu ska du se **Utreds**, mottagningsbekräftelsen och handläggarens återkoppling. Svara och välj **Hämta senaste svar** i handläggarens fönster. Logga sedan ut i båda fönstren.

### 5. Stoppa och starta igen

Stoppa med `docker compose --env-file .env.local down`. Ärendena finns kvar i `data/`. Starta igen med `docker compose --env-file .env.local up -d`. Kör `sh init.sh` och `retention-cli.js init` bara vid första installationen. Vid återläsning används [det aktuella gallringsregistret](HOSTING.md#gallra-ärenden). Dela aldrig innehållet i `secrets/`.

## Vanliga frågor

**Är rapportören anonym?** Inget konto krävs. Uppgifter i texten, webbläsaren, nätverket eller servermiljön kan ändå avslöja vem som rapporterar. Läs [säkerhetsinformationen](SECURITY.md).

**Vad händer om jag tappar koden?** Den går inte att återställa. Handläggaren kan inte ta fram den åt dig.

**Får jag ett mejl eller telefonsamtal?** Inga mejl skickas och inga samtal rings från portalen. Öppna ärendet igen för att läsa svar, hantera föreslagna tider och granska protokollet.

**Vad betyder datumen?** Bekräfta i ärendet inom sju dagar när bekräftelse ska lämnas. Fristen för återkoppling räknas från bekräftelsen. När den uteblir av andra skäl än att rapportören avsagt sig den visas en frist räknad från sju dagar efter mottagandet. Om rapportören avsagt sig bekräftelse behöver handläggaren bedöma tidpunkten manuellt. Använd **Lämna återkoppling** för att dokumentera åtgärder och skäl. Rapportören ser bekräftelse och återkoppling i portalen.

**Hur avslutar jag uppföljningen?** Öppna ditt tilldelade ärende. Kontrollera om återkoppling är registrerad. Skriv en intern avslutsanteckning, välj ett planerat gallringsdatum och välj **Avsluta uppföljningen**. **Gallringsöversikt** visar dina tilldelade ärenden i datumordning och markerar när datumet nåtts. Äldre stängda ärenden visas separat tills du har registrerat det faktiska avslutsdatumet.

**Raderas stängda ärenden?** Nej. Båda kan läsa tråden. Om du återupptar uppföljningen tas den aktuella gallringsplanen och avslutsanteckningen bort. Åtkomstloggen behåller avslutshändelsen fram till gallring. Driftansvarig kan använda [gallringskommandot](HOSTING.md#gallra-ärenden) eller aktivera [daglig gallring](HOSTING.md#schemalagd-gallring).

**Varför öppnas inte sidan?** Kontrollera att Docker körs och att `docker compose --env-file .env.local ps` visar tjänsten. Om porten redan används eller Docker saknar lediga nät, se [konfiguration och felsökning](HOSTING.md#konfiguration).

**Kan en uppgift tas bort ur en rapport?** Ja. Den tilldelade handläggaren kan markera text i rubriken, beskrivningen, ett meddelande eller en intern avslutsanteckning och ta bort just den uppgiften. [Så fungerar riktad borttagning](HOSTING.md#ta-bort-en-uppgift-ur-ett-ärende).

**Vilka bilagor kan jag lägga till?** Högst tre PDF-, PNG-, JPEG- eller TXT-filer per ärende, högst 512 KiB per fil. Det finns också en [gemensam gräns för bilagedata](HOSTING.md#konfiguration). Filnamn och innehåll är tillgängliga för rapportören och den tilldelade handläggaren. Läs om [bilagor och metadata](HOSTING.md#ärendefunktioner).

## Planerad utveckling

Föreslagen ordning för fortsatt arbete. Inga leveransdatum är satta.

1. **Säkerhet** – användarhantering, bättre skydd mot missbruk och oberoende granskning.
2. **Hantering av ärenden** – längre historik för behöriga, flera kanaler, delegering och externa aviseringar.
3. **Rapportering** – bilagekontroll, fler språk och anpassning av portalen.

## Utveckla och bidra

Med Node.js 24 LTS eller senare kan du köra utan Docker. Öppna en ny arbetskopia och kör följande i projektmappen.

```sh
npm run setup
npm test
node staff-cli.js add testledare dispatcher
npm start
```

Skapa kontot i en privat terminal och förvara de utskrivna inloggningsuppgifterna säkert. Använd samma lokala adresser som ovan när servern har startat. Avsluta med Ctrl+C. Kör bara en serverprocess per databas. Testerna använder egna tillfälliga kataloger och portar.

Prova båda vyerna med fiktiva data och beskriv testet i din pull request. Bifoga aldrig egna nycklar eller verkliga rapporter. Läs om [kodens ursprung](docs/ORIGIN.md) och [licensen](LICENSE).
