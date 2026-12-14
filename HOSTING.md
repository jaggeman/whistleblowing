# Drift på egen server för utvärdering

[English](docs/HOSTING.en.md) · [Kom igång](README.md)

Kör en instans på en separat testvärd med lokal disk. Använd en vanlig användare
med Docker-åtkomst. Följ [installationen](README.md) på värden. Kör kommandona
från repots rot. Använd bara testdata.

## Konfiguration

`sh init.sh` skapar katalogerna `data/` och `secrets/` samt filen `.env.local`
med användarens UID och GID. Behåll dessa rader. Följande inställningar kan
läggas på egna rader i samma fil.

```dotenv
ORGANIZATION="Exempel AB"
PUBLIC_PORT=8080
ADMIN_PORT=8081
```

Ändra med `docker compose --env-file .env.local up -d --build`.
Om Docker rapporterar "all predefined address pools have been fully subnetted",
välj ett ledigt subnät som inte överlappar nät på värden, i Docker eller i VPN.
Kopiera `compose.subnet.example.yaml` till `compose.override.yaml`, anpassa
subnätet och kör startkommandot igen. Ta inte bort andra projekts nätverk.

## Åtkomst

Båda publicerade portarna binds till värdens loopback. Koppla inga andra tjänster
till containerns nät. För ett fjärrtest öppnar du en SSH-tunnel från din dator.
Ersätt användare och värdnamn.

```sh
ssh -N -L 8080:127.0.0.1:8080 -L 8081:127.0.0.1:8081 drift@testserver
```

Öppna adresserna i README lokalt. Behåll handläggarporten 8081 privat.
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
och spårning genom hela kedjan. Exponera aldrig handläggarvyn via proxyn.

## Kontroll och underhåll

```sh
docker compose --env-file .env.local ps
curl -fsS http://127.0.0.1:8080/config
curl -fsS http://127.0.0.1:8081/config
```

Första svaret ska ha `staff=false` och andra `staff=true`. Prova sedan
rapportering och svar enligt README. Vid skrivfel, kontrollera att UID/GID
i filen matchar ägaren av data och nycklar. Gör inte katalogerna publika.

- **Backup**. Stoppa först med `docker compose --env-file .env.local down`.
  Säkerhetskopiera hela `data/` till krypterad lagring. Förvara `secrets/key`
  separat i ett åtkomstskyddat nyckelvalv. Dokumentera Git-revision och inställningar.
  Starta igen med samma startkommando. Utan ursprungsnyckeln går ärenden förlorade.
- **Återläsning**. Använd samma revision på en isolerad testvärd. Kör `sh init.sh`
  i den tomma installationen, ersätt den nya nyckelfilen med den sparade nyckeln
  innan första start, återställ data och kontrollera ägare och filrättigheter
  (700 för katalogerna och 600 för filerna). Behåll den nya handläggarnyckeln.
  Kontrollera ett känt testärende och svarstråden.
- **Byt handläggarnyckel**. Stoppa tjänsten. Kör
  `(umask 077 && openssl rand -hex 32 > secrets/admin.new && mv secrets/admin.new secrets/admin)`
  och starta igen. Ändra aldrig `secrets/key` på detta sätt.
- **Uppdatering**. Ta backup, läs ändringarna, kör `git pull --ff-only`,
  kör testerna med Node och bygg om. Vid problem återställ sparad revision och
  matchande backup i en separat installation.
