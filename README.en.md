# Self-hosted whistleblowing portal

[Svenska](README.md) · **English** · [Hosting](docs/HOSTING.en.md) · [Security](docs/SECURITY.en.md) · [MIT license](LICENSE)

Use this project to evaluate how your organization could receive and follow up on reports of misconduct. Reporters can submit a report without an account or email address. A case number and access code let them return to read replies and provide more information.

> [!WARNING]
> **Prototype for fictional data only.** Use an isolated test environment. The portal has had no independent security review and cannot guarantee anonymity. Do not accept real reports.

## What can I do?

| Role | Available today |
| --- | --- |
| Reporter | Write a report, attach supporting files or request a conversation. Respond to proposed times and review the meeting record. |
| Case handler | Handle assigned cases, see reminders, propose meetings and share written records for review. |
| Operator | Run the portal on your computer or server, set the organization name and back up the local SQLite database and encryption key separately. |

Each installation supports **one organization, one channel and individual handler accounts**. The interface is in Swedish. The steps below use the Swedish labels you will see on screen. Running the portal requires no cloud account.

**Choose where to try the portal.** Use the [local Docker quick start](#get-started-locally) to try both roles on your own machine. For a test server, start with the [hosting checklist](docs/HOSTING.en.md#before-you-start-on-a-test-server) and [security limitations](docs/SECURITY.en.md). Keep the handler interface private.

| Reporter submitting a report | Handler following up |
| --- | --- |
| [![Submission form with a fictional purchasing concern](docs/images/rapport.png)](docs/images/rapport.png) | [![Same case under investigation with acknowledgement and feedback](docs/images/handlaggning.png)](docs/images/handlaggning.png) |

Select either screenshot to enlarge it.

## Get started locally

If someone has already set up a test instance, ask them for its address and go to [Try a case](#4-try-a-case).

### 1. Get the code

You need Git, Docker with Compose v2, OpenSSL and a Unix shell. Docker runs the portal in a container, and Compose starts it with the project's settings. On macOS and Linux, use your usual terminal. On Windows, use WSL and run the commands there, not in PowerShell. Start Docker before continuing. This repository is public, so you can clone it without signing in to GitHub.

Open a terminal and run these commands. If you have already downloaded the project, open the project folder in your terminal instead.

```sh
git clone https://github.com/jaggeman/whistleblowing.git
cd whistleblowing
```

### 2. Create keys and start the portal

Run these commands in the project folder as the user who will own the files on this machine.

```sh
sh init.sh
docker compose --env-file .env.local build
docker compose --env-file .env.local run --rm --no-deps portal node retention-cli.js init
docker compose --env-file .env.local up -d
docker compose --env-file .env.local ps
```

When the `portal` service shows `Up`, open the addresses below on the same computer. For a remote server, see [remote access](docs/HOSTING.en.md#remote-access).

### 3. Create a handler account

Run this in a private terminal in the project folder. Keep the printed password and separate authenticator secret private.

```sh
docker compose --env-file .env.local exec portal node staff-cli.js add testlead dispatcher
```

The command prints a password and `authenticatorSecret`. Manually add the secret to an authenticator app that supports time-based one-time codes (TOTP). The app then shows a new six-digit code at regular intervals; use that code and the password to sign in. Keep both the password and secret private. The **testlead** account can assign cases that have no active handler. See the [hosting guide](docs/HOSTING.en.md#handler-accounts) for account management and upgrades.

### 4. Try a case

1. **Submit a report.** Open the [reporter portal](http://127.0.0.1:8080). Select **Skriftligt** for a written report. Enter *Purchasing procedure* under **Rubrik** and *Two test orders lack a second approval* under **Beskrivning**. Select **Skicka rapport**.
2. **Save both credentials.** Record the case number (**Ärendenummer**) and code (**Kod**) somewhere private before selecting **Avsluta**. The portal shows the code only once.
3. **Switch roles.** Open the [handler inbox](http://127.0.0.1:8081) in another window. Sign in as **testlead** with the password and the current code from your authenticator app. Under **Ärenden att fördela**, select **testlead** for the new report and then **Tilldela ärendet**.
4. **Reply.** Open the report and select **Bekräfta mottagandet** to acknowledge receipt. Choose **Utreds** (under investigation) and select **Spara status**. Enter *We reviewed the orders and are following up on why the approval was missing* and select **Lämna återkoppling** to send feedback.
5. **Verify the exchange.** In the reporter window, select **Följ upp ett ärende**, enter both credentials and select **Öppna**. You should see **Utreds**, the acknowledgement and the feedback. Reply and select **Hämta senaste svar** in the handler window to see the response. Select **Logga ut** in both windows.

### 5. Stop and restart

Run `docker compose --env-file .env.local down` to stop. Cases remain in `data/`. Restart with `docker compose --env-file .env.local up -d`. Run `sh init.sh` and `retention-cli.js init` only when first setting up. When restoring, use [the current deletion register](docs/HOSTING.en.md#delete-due-cases). Never share the contents of `secrets/`.

## Frequently asked questions

**Is reporting anonymous?** The portal requires no account. Text, browser traces, network records or server logs may still identify a reporter. Read the [security notes](docs/SECURITY.en.md).

**Can I recover a lost code?** No. The handler cannot retrieve it either.

**Will I receive an email or a call?** The portal sends no email and places no calls. Return to the case to check for replies, respond to a proposed time or review the record.

**What do the dates mean?** Confirm receipt within seven days when acknowledgement is required. The feedback deadline runs from acknowledgement. If it is omitted for reasons other than the reporter declining it, the displayed deadline runs from seven days after receipt. When the reporter declines, the handler needs to assess timing manually. Use **Lämna återkoppling** to record follow-up actions and reasons. The reporter sees acknowledgement and feedback in the portal.

**How do I close a follow-up?** Open an assigned case and check whether feedback is recorded. Enter an internal closure note and a planned deletion date, then select **Avsluta uppföljningen**. **Gallringsöversikt** lists your assigned cases in date order and flags dates that have arrived. Legacy closed cases appear separately until you record the actual closure date.

**Does closing a case delete it?** No. Both parties can still read the thread. Reopening clears the current deletion plan and closure note. The audit log retains the closure event until deletion. An operator can run the [deletion command](docs/HOSTING.en.md#delete-due-cases) or enable [daily deletion](docs/HOSTING.en.md#schedule-daily-deletion).

**Why won't the portal open?** Check Docker and run `docker compose --env-file .env.local ps`. For port conflicts or exhausted Docker address pools, see [configuration](docs/HOSTING.en.md#configuration).

**Can individual information be removed?** Yes. The assigned handler can select text in the title, description, a message or an internal closure note and remove it. See [targeted removal](docs/HOSTING.en.md#remove-information-from-a-case).

**Which files can I attach?** Up to three PDF, PNG, JPEG or TXT files per case and 512 KiB per file. A [shared attachment budget](docs/HOSTING.en.md#configuration) also applies. The reporter and the assigned handler can access the filenames and contents. See [attachments and metadata](docs/HOSTING.en.md#case-features).

## Roadmap

Suggested priorities with no committed release dates.

1. **Security** – account administration, stronger abuse prevention and independent review.
2. **Case handling** – longer audit history for authorized handlers, multiple channels, delegation and external notifications.
3. **Reporting** – attachment checks, more languages and portal customization.

## Develop and contribute

To run without Docker, use Node.js 24 LTS or later in a fresh checkout.

```sh
npm run setup
npm test
node staff-cli.js add testlead dispatcher
npm start
```

Create the account in a private terminal and keep the printed credentials safe. Open the same local addresses after the server starts. Stop with Ctrl+C. Run one server process per database. Tests use temporary directories and ports.

Try both views with fictional data and describe your checks in your pull request. Never attach credentials or real reports. See [code origin](docs/ORIGIN.md) and [license](LICENSE).
