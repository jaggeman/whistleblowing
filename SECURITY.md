# Säkerhet och begränsningar

[English](docs/SECURITY.en.md) · [Kom igång](README.md)

Det här är en prototyp. Den har ingen oberoende säkerhetsgranskning och ger ingen
garanti om anonymitet. Ta inte emot riktiga visselblåsarärenden här.

- Servern hanterar klartext. Ärendets innehåll krypteras med AES-256-GCM i SQLite.
  Slumpmässiga ärende-ID:n, antal, ordning och ungefärlig storlek är synliga.
  Den som har både databas och nyckel kan läsa innehållet. Ingen totalsträckskryptering.
- Rapportören får en slumpmässig kod. Endast en saltad scrypt-hash lagras i ärendet.
  Ingen återställning finns. Båda inloggningsuppgifterna behövs vid återbesök.
- En enda statisk handläggarnyckel ger tillgång till alla ärenden. Individuella konton,
  MFA, sessionsutgång och spårbarhet saknas. Inloggningsuppgifter finns i sidans minne
  och skickas med respektive begäran. Logga ut och stäng fönstret efter användning.
- Applikationen skriver inga rapporttexter i normala loggar. Webbläsare, nätverk,
  värd, proxy och säkerhetskopior kan röja identitet eller innehåll.
- Per port finns en enkel gemensam gräns om 90 POST-försök per minut och fyra
  samtidiga anrop. Andra kan förbruka hela kvoten. Varje tråd tillåter 200 meddelanden.
  Diskkvot och automatisk radering saknas. Stängning raderar inget.
- Före verklig drift behövs bland annat en hotmodell, integritetsbedömning,
  oberoende granskning, åtkomstkontroll, gallring, skydd mot missbruk, verifierad
  återställning samt en genomgång av organisationens rutiner och tillämpliga krav.

Rapportera säkerhetsproblem privat till förvaltaren. Använd GitHubs privata
säkerhetsrapportering om den är aktiverad. Lägg inte känslig information i publika
ärenden. En verifierad privat kontaktväg behöver finnas före publik lansering.
