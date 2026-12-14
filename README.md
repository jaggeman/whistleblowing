# Visselblåsning

En fristående svensk rapporteringsportal för en organisation och en handläggare.
Kör på en egen server med Node.js och SQLite. Inga externa npm-paket, molnkonton
eller externa webbresurser behövs för att köra applikationen.

**Tidigt testbygge. Använd enbart fiktiva uppgifter i en avskild miljö.**
Läs [säkerhet och begränsningar](SECURITY.md) innan du installerar.

## Starta med Docker Compose

Du behöver Git, Docker med Compose v2, ett Unix-skal och OpenSSL.
Kör som den användare som ska äga filerna. Kör initieringen en gång.

```sh
git clone https://github.com/jaggeman/whistleblowing.git
cd whistleblowing
sh init.sh
docker compose --env-file .env.local up -d --build
```

[Driftguiden](HOSTING.md) beskriver hur du väljer organisation, byter portar,
kör på en egen server och hanterar säkerhetskopior.

## Prova hela flödet

1. Öppna [portalen](http://127.0.0.1:8080) och lämna en påhittad rapport eller begär ett samtal.
2. Spara ärendenumret och koden. Koden visas en gång. Avsluta och välj **Följ upp ett ärende**.
3. Öppna [handläggarvyn](http://127.0.0.1:8081) i ett annat fönster. Läs nyckeln lokalt med `cat secrets/admin` i en privat terminal. Använd aldrig filen `secrets/key` för inloggning.
4. Välj ärendet, svara i tråden och ändra status. Rapportören väljer **Hämta senaste svar**. Stängda ärenden kan läsas och öppnas igen av handläggaren.
5. Stoppa med `docker compose --env-file .env.local down`. Data ligger kvar på värden.

## Utveckla utan Docker

Använd Node.js 24 LTS eller senare. Kör i en ny arbetskopia.

```sh
npm run setup
npm test
npm start
```

Testerna använder temporära kataloger och egna lokala portar.
Kör bara en serverprocess per databas. Blanda inte Docker och lokal körning på samma data.

## Vad ingår?

Kärnan i `core.js` kommer från Paygaps `functions/whistleblowing.js`
(revision `10756533d11414f54ecc4fa97c297052294317c3`). Den omfattar validering,
rapporttyper, statusvärden, datumfunktioner och scrypt för åtkomstkoder.
Stöd för äldre klartextkoder har tagits bort. Server, lagring och gränssnitt är nya.
Ingen migrering av befintliga ärenden ingår.

Portalen har en kanal och en gemensam tråd per ärende. Samtalsbegäran hanteras manuellt
i tråden. Inga samtal eller mejl skickas automatiskt. Handläggarens planeringsdatum
räknas från mottagandet med 7 dagar respektive 3 månader i UTC. Månadsskiften kan
ge överrullning med JavaScripts datumräkning. Kontrollera tidsfrister manuellt.

Återstår från den större lösningen

- Flera kanaler, individuella handläggare, behörigheter och delegering
- Bilagor, metadatahantering och bevismaterial
- Notifieringar, påminnelser, granskningslogg och automatisk gallring
- Fler språk, anpassad portal och administrationsinställningar

## Bidra

Kör `npm test` och prova båda vyerna med fiktiva data. Beskriv ändringen och hur
du testade den i din pull request. Lägg aldrig med data, nycklar eller riktiga rapporter.

[MIT-licens](LICENSE)
