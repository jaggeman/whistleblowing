# Säkerhet och begränsningar

[English](docs/SECURITY.en.md) · [Kom igång](README.md)

Det här är en prototyp. Den har ingen oberoende säkerhetsgranskning och ger ingen
garanti om anonymitet. Ta inte emot riktiga visselblåsarärenden här.

- Servern hanterar klartext. Ärendets innehåll krypteras med AES-256-GCM i SQLite.
  Slumpmässiga ärende-ID:n, antal, ordning och ungefärlig storlek är synliga.
  Den som har både databas och nyckel kan läsa innehållet. Ingen totalsträckskryptering.
- Rapportören får en slumpmässig kod. Endast en saltad scrypt-hash lagras i ärendet.
  Ingen återställning finns. Båda inloggningsuppgifterna behövs vid återbesök.
- Handläggare använder individuella konton med lösenord och tidsbaserad engångskod.
  En inloggning gäller i högst åtta timmar och sparas i sidans minne. Spärra kontot
  eller byt dess inloggningsuppgifter för att dra in sessionen.
- Rapportinnehåll kräver aktuell tilldelning. Fördelare ser metadata om ärenden
  utan aktiv handläggare. Åtkomstloggen innehåller ärende-ID, kontonamn, åtgärd
  och tid utan rapporttext. Logg och tilldelningar ligger okrypterade i SQLite.
  Loggen är åtkomstskyddad i portalen och kan ändras av någon med direkt databasåtkomst.
- Bilagor lagras krypterade och hämtas som filer. Portalen skannar inte bilagor efter skadlig kod och tar inte bort metadata. Använd en avskild miljö även när du granskar testfiler.
  Krypterade bilagedata har en gemensam gräns på 64 MiB per installation som standard.
- Applikationen skriver inga rapporttexter i normala loggar. Webbläsare, nätverk,
  värd, proxy och säkerhetskopior kan röja identitet eller innehåll.
- Per port finns en enkel gemensam gräns om 90 POST-försök per minut och fyra
  samtidiga anrop. Andra kan förbruka hela kvoten. Varje tråd tillåter 200 meddelanden.
  Fullständig diskkvot saknas; ärenden, text och åtkomstlogg kan fortfarande växa. Driftansvarig väljer [manuell eller schemalagd gallring](HOSTING.md#gallra-ärenden). Återläsning kräver det senaste gallringsregistret.
- Före verklig drift behövs bland annat en hotmodell, integritetsbedömning,
  oberoende granskning, åtkomstkontroll, gallring, skydd mot missbruk, verifierad
  återställning samt en genomgång av organisationens rutiner och tillämpliga krav.

Rapportera säkerhetsproblem privat till förvaltaren. Använd GitHubs privata
säkerhetsrapportering om den är aktiverad. Lägg inte känslig information i publika
ärenden. En verifierad privat kontaktväg behöver finnas före publik lansering.
