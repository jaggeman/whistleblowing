# Drift på egen server för utvärdering

[English](docs/HOSTING.en.md) · [Kom igång](README.md)

Kör en instans på en separat testvärd med lokal disk. Använd en vanlig användare
med Docker-åtkomst. Följ [installationen](README.md) på värden. Kör kommandona
från repots rot. Använd bara testdata.

## Innan du startar på en testserver

- Använd en separat testvärd eller virtuell maskin med lokal disk. Ge endast betrodda driftansvariga åtkomst till värden och Docker. Den som styr Docker-daemonen kan få åtkomst till värdfiler och nycklar. [Docker om säkerhet](https://docs.docker.com/engine/security/#docker-daemon-attack-surface)
- Behåll portarna bundna till `127.0.0.1`. Använd SSH-tunneln nedan för fjärrtest. Om du testar HTTPS, koppla proxyn till rapportörsporten och begränsa åtkomst till testnätet. Kontrollera från en annan dator att handläggarporten och rapportörens direkta port inte kan nås. Docker Engine-versioner före 28 har ett känt undantag där andra värdar på samma lokala nät kan nå loopback-publicerade portar. [Docker om portpublicering](https://docs.docker.com/engine/network/port-publishing/)
- Skydda filerna nedan och håll backup på en annan plats. Testa återställning med det senaste gallringsregistret innan testmiljön lämnas över.
- Prova att en handläggare utan tilldelning saknar åtkomst, att överlämning drar in den tidigare handläggarens åtkomst och att gallrade testärenden förblir borta efter återläsning. [Säkerhetsgränser](SECURITY.md)

| Sökväg | Vad den innehåller |
| --- | --- |
| `data/` | Ärenden, bilagor, handläggarkonton, tilldelningar och åtkomstlogg. |
| `retention/` | Registret som används för att tillämpa gallring och riktade borttagningar efter återläsning. Behåll den senaste kopian. |
| `secrets/key` | Installationsnyckeln som krävs för återläsning. Förvara den skild från databasbackuperna. |
| `.env.local` | Inställningar för bland annat ägare, portar och eventuell schemalagd gallring. |

## Konfiguration

`sh init.sh` skapar katalogerna `data/`, `secrets/` och `retention/` samt filen `.env.local`
med användarens UID och GID. Behåll dessa rader. Följande inställningar kan
läggas på egna rader i samma fil.

```dotenv
ORGANIZATION="Exempel AB"
PUBLIC_PORT=8080
ADMIN_PORT=8081
ATTACHMENT_BUDGET_BYTES=67108864
```

Ändra med `docker compose --env-file .env.local up -d --build`.
Bilagegränsen gäller summan av krypterade filinnehåll i databasen (64 MiB som standard).
När gränsen nås avvisas nya bilagor med HTTP 507. Om du sänker gränsen under
befintlig användning kan inga fler bilagor läggas till förrän utrymme frigörs
genom gallring. Detta begränsar inte storleken på ärenden, text eller logg.
Exemplen nedan och adresserna i README använder standardportarna 8080 och 8081.
Om du väljer andra portar, ändra portnumren i SSH-tunneln, Caddy-exemplet,
kontrollkommandona och webbadresserna. I SSH-tunnelns `-L`-rader är porten
efter den sista kolonen porten på testservern.
Om Docker rapporterar "all predefined address pools have been fully subnetted",
välj ett ledigt subnät som inte överlappar nät på värden, i Docker eller i VPN.
Kopiera `compose.subnet.example.yaml` till `compose.override.yaml`, anpassa
subnätet och kör startkommandot igen. Ta inte bort andra projekts nätverk.

## Åtkomst

Båda publicerade portarna binds till värdens loopback. Koppla inga andra tjänster
till containerns nät. För ett fjärrtest öppnar du en SSH-tunnel från din dator.
Ersätt användare och värdnamn.

```sh
ssh -N -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:8080:127.0.0.1:8080 \
  -L 127.0.0.1:8081:127.0.0.1:8081 drift@testserver
```

Öppna adresserna i README lokalt, med dina valda portar. Behåll handläggarporten privat.
För ett separat test av HTTPS i ett avgränsat nät kan en Caddy-instans på
värden använda följande Caddyfile med ett internt DNS-namn.

```caddyfile
rapport.test {
    tls internal
    reverse_proxy 127.0.0.1:8080
}
```

Begränsa åtkomst till testnätet i brandväggen. Klienterna behöver lita på
testmiljöns certifikatutfärdare. Stäng av insamling av HTTP-innehåll, IP-loggar
och spårning genom hela kedjan. För Caddy betyder det bland annat att kontrollera att åtkomstloggning inte aktiveras för webbplatsen via `log` eller en importerad konfiguration. Exponera aldrig handläggarvyn via proxyn. [Caddy om åtkomstloggning](https://caddyserver.com/docs/caddyfile/directives/log)

## Kontroll och underhåll

```sh
docker compose --env-file .env.local ps
curl -fsS http://127.0.0.1:8080/config
curl -fsS http://127.0.0.1:8081/config
docker compose --env-file .env.local exec portal node check-storage.js
```

Första svaret ska ha `staff=false` och andra `staff=true`. Prova sedan
rapportering och svar enligt README. Vid skrivfel, kontrollera att UID/GID
i filen matchar ägaren av data och nycklar. Gör inte katalogerna publika.
Det sista kommandot visar databasernas storlek och ledigt utrymme för båda
datakatalogerna utan att läsa ärendeinnehåll eller nyckeln. Det ger felstatus
om en fil saknas eller om mindre än 1 GiB är ledigt. Kör det regelbundet och
följ upp varningar; det är ingen automatisk övervakning eller diskkvot.

- **Backup**. Stoppa först med `docker compose --env-file .env.local down`.
  Säkerhetskopiera hela `data/` till krypterad lagring. Säkerhetskopiera `retention/` separat och håll den kopian aktuell även mellan ordinarie säkerhetskopior. Förvara `secrets/key`
  separat i ett åtkomstskyddat nyckelvalv. Dokumentera Git-revision och inställningar.
  Starta igen med samma startkommando. Utan ursprungsnyckeln går ärenden förlorade.
- **Återläsning**. Använd samma revision på en isolerad testvärd. Kör `sh init.sh`
  i den tomma installationen, ersätt den nya nyckelfilen med den sparade nyckeln
  innan första start. Återställ ärendedatabasen och lägg det senaste gallringsregistret i `retention/` enligt avsnittet nedan. Kontrollera ägare och filrättigheter
  (700 för katalogerna och 600 för filerna).
  Kontrollera ett känt testärende och svarstråden. Granska konton, spärrningar och tilldelningar efter återställning. En äldre backup kan återinföra tidigare åtkomst.
- **Uppdatering**. Ta backup, läs ändringarna, kör `git pull --ff-only`,
  kör testerna med Node och bygg om. Vid problem återställ sparad revision och
  matchande backup i en separat installation.

## Handläggarkonton

Skapa konton från värden, som driftansvarig. Kör i en privat terminal. Överför lösenordet och TOTP-nyckeln till rätt person via separata skyddade kanaler. Undvik att lägga dem i chattar, ärenden eller loggar. Autentiseringsappen behöver korrekt tid och inställningarna 30 sekunder, 6 siffror och SHA-1.

```sh
docker compose --env-file .env.local exec portal node staff-cli.js add mottagare dispatcher
docker compose --env-file .env.local exec portal node staff-cli.js add reserv
```

Endast konton med `dispatcher` kan fördela ärenden som saknar aktiv handläggare. I kön visas ärendenummer och eventuell tidigare tilldelning. När ett ärende tilldelats kan den nya handläggaren läsa innehållet och lämna över ärendet till ett annat aktivt konto. En överlämning ersätter tidigare åtkomst. Skapa minst två betrodda konton med rätt att fördela så att funktionen har en reserv. Fördela inte ett ärende till dig själv om du är jävig.

- **Spärra ett konto.** Kör `docker compose --env-file .env.local exec portal node staff-cli.js disable reserv`. Befintliga sessioner ger därefter ingen åtkomst. Ärendena hamnar i fördelningskön.
- **Byt inloggningsuppgifter.** Kör `docker compose --env-file .env.local exec portal node staff-cli.js rotate reserv` för ett aktivt konto. Både lösenord och TOTP-nyckel ersätts, och tidigare sessioner spärras.
- **Uppgradera från den gemensamma nyckeln.** Säkerhetskopiera först databasen och `secrets/key`. Behåll samma databas och krypteringsnyckel. Om den gamla installationen aldrig haft ett gallringsregister, följ [engångssteget för en äldre installation](#gallra-ärenden) innan du startar den nya versionen. Skapa därefter ett konto med rätt att fördela. Äldre ärenden visas i fördelningskön och måste tilldelas innan de kan läsas. Rapportörernas ärendenummer och koder fungerar som förut. Den gamla filen `secrets/admin` används inte längre.


## Avslut och gallringsplan

Den tilldelade handläggaren anger ett planerat gallringsdatum. Välj datum utifrån hur länge uppgifterna behöver sparas. Portalen räknar kalenderdatum i UTC och accepterar som mest två kalenderår från uppföljningens avslut. Där lagen är tillämplig är två år en övre gräns. Läs [visselblåsarlagen, 7 kap. 7–8 §§ och 8 kap. 4 §](https://data.riksdagen.se/dokument/sfs-2021-890.html).

Äldre stängda ärenden saknar ett tillförlitligt avslutsdatum i portalen. Registrera det faktiska datumet för varje sådant ärende i **Gallringsöversikt**. Ett datum som redan passerat kan registreras för dessa ärenden. Vyn markerar ärendet som dags att gallra.

## Gallra ärenden

För en befintlig installation utan register, säkerhetskopiera först och stoppa portalen. Skapa katalogen `retention/` med läge 700 som samma användare som äger `data/`. Bygg sedan om bilden och kör `docker compose --env-file .env.local run --rm --no-deps portal node retention-cli.js init` en gång. Starta portalen. Skapa aldrig ett nytt register när ett befintligt ska återläsas.

Förhandsgranska de stängda ärenden vars gallringsdatum har nåtts. Resultatet visar ärendenummer, datum och en bekräftelsekod. Hantera utskriften som intern information.

```sh
docker compose --env-file .env.local exec portal node retention-cli.js preview
```

Kontrollera listan. Ersätt `KOD_FRÅN_FÖRHANDSGRANSKNING` med värdet under `approval`. Kommandot räknar om planen innan det raderar. Om ett avslut ändrats eller UTC-datumet passerat till nästa dag behöver du granska på nytt.

```sh
docker compose --env-file .env.local exec portal node retention-cli.js apply KOD_FRÅN_FÖRHANDSGRANSKNING
```

Raderingen tar bort ärendet, dess tilldelning och dess åtkomstlogg. Registret i `retention/deletions.sqlite` behåller ett nycklat fingeravtryck av ärendenumret och gallringsdatumet. Säkerhetskopiera det uppdaterade registret efter varje gallring och riktad borttagning till separat krypterad lagring. För en konsistent filkopia, stoppa tjänsten och kör inga driftkommandon medan du kopierar. Båda databaserna ska ligga på lokal disk. Gallringen använder SQLite med återställningsjournal och överskrivning av raderade fält. Äldre säkerhetskopior och kopior utanför portalen omfattas av egna rutiner.

### Återläs efter gallring

1. Stoppa portalen. Behåll det senaste registret och samma krypteringsnyckel. Återställ önskad kopia av `data/`. Ersätt aldrig registret med en äldre kopia som hörde till den säkerhetskopian.
2. Starta den här eller en senare version. Portalen rensar redan gallrade ärenden och tillämpar registrerade borttagningar av enstaka textuppgifter innan den tar emot anslutningar. Saknas det aktuella registret, håll den återställda tjänsten avstängd och återställ registret först.
3. Prova att öppna ett gallrat fiktivt ärende och ett annat testärende som ska finnas kvar. Kontrollera också konton, spärrningar och tilldelningar.

## Schemalagd gallring

Schemat är avstängt från början. Kör först den manuella förhandsgranskningen så att du kan kontrollera vilka ärenden som är klara för gallring. Lägg sedan till följande inställning i `.env.local` för att aktivera daglig gallring.

```dotenv
RETENTION_AUTO_UTC_HOUR=03
```

Välj en tvåsiffrig timme mellan `00` och `23` i UTC. Skapa om tjänsten med `docker compose --env-file .env.local up -d --force-recreate` efter ändringen. Jobbet kontrollerar tiden en gång per minut. Om tjänsten startar efter den valda timmen kör jobbet direkt så länge dagens körning inte redan har slutförts. Vid längre avbrott behandlas förfallna ärenden vid nästa körning. Vid fel försöker jobbet igen nästa minut.

Schemat använder sparade gallringsdatum och behöver ingen manuell bekräftelsekod. Loggen visar datum och antal gallrade ärenden utan ärendenummer eller innehåll. Säkerställ att den separata säkerhetskopian av `retention/` uppdateras efter körning. Ta bort inställningen eller lämna den tom och skapa om tjänsten för att pausa schemat. Det manuella kommandot går fortfarande att använda.

## Ta bort en uppgift ur ett ärende

Den tilldelade handläggaren kan välja **Ta bort en uppgift** i ett öppet eller stängt ärende. Välj rubrik, beskrivning eller ett meddelande. Markera uppgiften i texten, kontrollera förhandsgranskningen och välj **Ta bort markerad text**. Både handläggaren och rapportören ser markeringen **[Uppgift borttagen]** där texten stod.

Åtkomstloggen registrerar vem som tog bort en uppgift och när. Det separata gallringsregistret sparar textens position och ett nycklat fingeravtryck av textversionen. Det innehåller ingen borttagen text. Använd det senaste registret även efter en riktad borttagning. Äldre säkerhetskopior kan fortfarande innehålla krypterad originaltext. Håll dem åtkomstskyddade och hantera dem enligt er rutin. En återläsning tar också tillbaka åtkomstloggen från den valda säkerhetskopian.

Funktionen gäller rubrik, beskrivning, meddelanden och interna avslutsanteckningar. Rapportören saknar åtkomst till interna anteckningar. Funktionens textmarkering omfattar inte bilagor eller mötesprotokoll.

## Ärendefunktioner

- **Muntlig rapportering.** I ett ärende med samtalsbegäran kan handläggaren föreslå ett fysiskt möte eller ett telefonsamtal. Den föreslagna tiden visas i respektive webbläsares lokala tid. Rapportören kan bekräfta eller be om en annan tid. Handläggaren delar ett skriftligt protokoll efter samtalet. Rapportören kan begära rättelse eller godkänna den aktuella versionen i portalen. Godkännandet registreras med tid i ärendet. Portalen bokar inga externa kalendrar och spelar inte in samtal. Inloggning med ärendekod ersätter inte en eventuell separat rutin för underskrift.
- **Påminnelser.** Vyn **Mina ärenden** visar antal egna ärenden med förfallna frister eller frister inom sju dagar för mottagningsbekräftelse och återkoppling. Fördelare ser också antalet ärenden som saknar aktiv handläggare. Sammanfattningen visas i portalen vid öppning och uppdatering av vyn. Inga mejl eller externa aviseringar skickas.
- **Bilagor.** Rapportören och tilldelad handläggare kan lägga till högst tre filer per öppet ärende. PDF, PNG, JPEG och UTF-8-kodad text stöds, högst 512 KiB per fil. Portalen kontrollerar format, lagrar fil och filnamn krypterat och levererar filen som en nedladdning. Filer söks inte igenom efter skadlig kod och metadata tas inte bort automatiskt. Be den som laddar upp kontrollera både filnamn och metadata. Bilagorna raderas tillsammans med ärendet och tas bort vid återläsning om ärendet redan gallrats.
