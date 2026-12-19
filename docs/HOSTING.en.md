# Hosting an isolated test instance

[Quick start](../README.en.md) · [Security](SECURITY.en.md) · [Svenska](../HOSTING.md)

Follow the Docker instructions in the quick start on a dedicated test host with local storage. Use a regular user with Docker access. Run commands from the repository root. Use fictional data only.

## Before you start on a test server

- Use a separate test host or virtual machine with local storage. Grant host and Docker access only to trusted operators. Control of the Docker daemon can allow access to host files and keys. [Docker Engine security](https://docs.docker.com/engine/security/#docker-daemon-attack-surface)
- Keep the ports bound to `127.0.0.1`. Use the SSH tunnel below for remote testing. If you test HTTPS, proxy the reporter port and restrict access to the test network. Check from another computer that neither direct port is reachable. Docker Engine releases before 28 have an exception that can make loopback-published ports reachable from peers on the same local network. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
- Protect the files below and keep backups separate. Test a restore with the latest deletion register before handing over the test environment.
- Verify that unassigned handlers cannot read a case, a transfer revokes the previous handler’s access and deleted test cases stay deleted after a restore. [Security limitations](SECURITY.en.md)

| Path | Contents |
| --- | --- |
| `data/` | Cases, attachments, handler accounts, assignments and access history. |
| `retention/` | Register used to reapply deletion and targeted removals on restore. Keep the latest copy. |
| `secrets/key` | The installation key required for recovery. Store separately from the database backups. |
| `.env.local` | Settings such as file ownership, ports and optional scheduled deletion. |

## Configuration

The one-time command `sh init.sh` creates `data/`, `secrets/`, `retention/` and `.env.local`. Keep the generated UID and GID lines. To customize the name or choose free host ports, append settings like these to `.env.local`.

```dotenv
ORGANIZATION="Example Ltd"
PUBLIC_PORT=8080
ADMIN_PORT=8081
ATTACHMENT_BUDGET_BYTES=67108864
```

Apply changes with `docker compose --env-file .env.local up -d --build`. The examples below and the quick-start URLs use the default ports 8080 and 8081. If you choose other ports, update the SSH tunnel, Caddy example, check commands and URLs. In each SSH `-L` line, the port after the final colon is the port on the test server.
The attachment budget applies to the combined encrypted file payloads in the database (64 MiB by default). New uploads return HTTP 507 when the budget is reached. If you lower the budget below current usage, uploads remain blocked until deletion frees space. This does not limit case text or audit records.

If Docker reports “all predefined address pools have been fully subnetted”, copy `compose.subnet.example.yaml` to `compose.override.yaml`. Choose an unused subnet that does not overlap your host, Docker networks or VPN. Edit the subnet and retry. Leave other projects' networks intact.

## Remote access

Both published ports bind to the host's loopback interface. Keep other services off the container network. For remote testing, run the following command on your computer with the correct SSH username and hostname.

```sh
ssh -N -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:8080:127.0.0.1:8080 \
  -L 127.0.0.1:8081:127.0.0.1:8081 operator@testserver
```

Leave the tunnel open and use the local addresses in the quick start with your chosen ports. Keep the handler port private. To test HTTPS on a restricted network, a Caddy instance on the host can use this Caddyfile with an internal DNS name.

```caddyfile
report.test {
    tls internal
    reverse_proxy 127.0.0.1:8080
}
```

Restrict access to the test network with a firewall. Clients must trust the test certificate authority. Disable request body capture, IP logging and tracking throughout the stack. For Caddy, check that access logging is not enabled for this site by a `log` directive or an imported configuration. Never expose the handler interface through the proxy. [Caddy access logging](https://caddyserver.com/docs/caddyfile/directives/log)

## Checks and maintenance

```sh
docker compose --env-file .env.local ps
curl -fsS http://127.0.0.1:8080/config
curl -fsS http://127.0.0.1:8081/config
docker compose --env-file .env.local exec portal node check-storage.js
```

Look for `"staff":false` on the first port and `"staff":true` on the second. Try a report and a reply. For permission errors, check that UID and GID match the owner of the data and keys. Keep the directories private.
The final command shows database sizes and free space for both data directories without reading case contents or the encryption key. It exits with an error if a file is missing or less than 1 GiB is free. Run it regularly and investigate warnings; this is not automatic monitoring or a disk quota.

- **Back up.** Stop with `docker compose --env-file .env.local down`. Copy the whole `data/` directory to encrypted storage. Back up `retention/` separately and keep that copy current between regular backups. Store `secrets/key` separately in a restricted vault. Record the Git revision and settings. Restart the service. Losing the original encryption key makes existing cases unreadable.
- **Test a restore.** Check out the same revision on a separate isolated host. Run `sh init.sh` in the empty installation. Before starting, replace the new encryption key with the saved one and restore the case database. Place the latest deletion register in `retention/` as described below. Check ownership and permissions (700 for directories, 600 for files). Start the service and verify a known fictional case and its messages. Review accounts, suspensions and assignments after restoring. Older backups can reinstate access.
- **Update.** Back up, review changes, run `git pull --ff-only`, run the Node tests and rebuild. If necessary, restore the saved revision and matching backup in a separate installation.

## Handler accounts

Provision accounts from the host in a private terminal. Deliver the generated password and TOTP secret to the right person using separate protected channels. Keep them out of chats, cases and logs. The authenticator needs an accurate clock and the standard 30-second, six-digit, SHA-1 settings.

```sh
docker compose --env-file .env.local exec portal node staff-cli.js add intake dispatcher
docker compose --env-file .env.local exec portal node staff-cli.js add backup
```

Only dispatchers can allocate cases without an active handler. The queue displays the case ID and previous assignee where applicable. Once assigned, the handler can view the report and transfer it to another active account. Transfer revokes the previous handler's access. Provision at least two trusted dispatchers for continuity. If you have a conflict of interest, route the case to someone else.

- **Disable.** Run `docker compose --env-file .env.local exec portal node staff-cli.js disable backup`. Existing sessions lose access, and cases return to the dispatch queue.
- **Rotate.** Run `docker compose --env-file .env.local exec portal node staff-cli.js rotate backup` for an active account. Both credentials are replaced and previous sessions are revoked.
- **Upgrade from a shared key.** Back up the database and `secrets/key` first. Keep the existing database and encryption key. If upgrading an installation that never had a deletion register, follow the [one-time initialization step](#delete-due-cases) before starting the new service. Create a dispatcher. Assign existing cases from the queue before attempting to open them. Existing reporter numbers and codes still work. The server no longer reads `secrets/admin`.


## Closure and retention plan

The assigned handler sets a planned deletion date based on how long the information needs to be kept. The portal uses UTC calendar dates and accepts up to two calendar years after the follow-up ends. Where applicable, two years is an upper limit under the Swedish Whistleblowing Act. See [chapters 7 and 8](https://data.riksdagen.se/dokument/sfs-2021-890.html).

Legacy closed cases lack a reliable closure date in the portal. In **Gallringsöversikt**, enter the actual closure date for each such case. A past deletion date can be entered for these cases and is marked as due.

## Delete due cases

To upgrade an installation without a register, back up and stop the portal. Create `retention/` with mode 700 as the owner of `data/`. Rebuild the image, run `docker compose --env-file .env.local run --rm --no-deps portal node retention-cli.js init` once and start the portal. During recovery, use the existing register.

First preview the closed cases whose planned dates have arrived. The output shows case IDs, dates and an approval value. Treat it as internal information.

```sh
docker compose --env-file .env.local exec portal node retention-cli.js preview
```

Review the list and replace `PREVIEW_APPROVAL_VALUE` with the printed `approval`. The command recomputes the plan before deleting. If a closure changed or the UTC date rolled over, review a new preview.

```sh
docker compose --env-file .env.local exec portal node retention-cli.js apply PREVIEW_APPROVAL_VALUE
```

Deletion removes the case, assignment and access history. The register in `retention/deletions.sqlite` retains a keyed case ID digest and the deletion date. Back up the updated register separately to encrypted storage after each deletion run or targeted removal. Stop the service and run no maintenance commands during the file copy. Keep both databases on local storage. SQLite uses rollback journals and overwrites deleted fields. Handle old backups and copies outside the portal according to separate procedures.

### Restore after deletion

1. Stop the portal. Keep the latest register and the original encryption key. Restore the chosen copy of `data/`. Never replace the current register with one from the older backup.
2. Start this or a later version. The portal removes previously deleted cases and reapplies targeted removals before accepting connections. If the current register is unavailable, keep the restored portal offline until it is recovered.
3. Verify that a deleted fictional case remains inaccessible and that a case that should survive still opens. Review accounts, suspensions and assignments.

## Schedule daily deletion

Scheduling starts off. Run a manual preview first to check which cases are due. Then add the following setting to `.env.local` to enable daily deletion.

```dotenv
RETENTION_AUTO_UTC_HOUR=03
```

Use a two-digit UTC hour from `00` to `23`. Recreate the service with `docker compose --env-file .env.local up -d --force-recreate`. The job checks the time once a minute. If the service starts after the selected hour, the job runs immediately unless today's run already completed. After a longer outage, overdue cases are handled on the next run. Failed runs retry the next minute.

Scheduled runs use saved deletion dates and require no manual approval value. Logs contain the date and count without case IDs or contents. Keep the separate backup of `retention/` current after each run. To pause, remove the setting or leave it empty and recreate the service. Manual deletion remains available.

## Remove information from a case

The assigned handler can select **Ta bort en uppgift** in an open or closed case. Choose the title, description or a message. Select the text to remove, check the preview and choose **Ta bort markerad text**. The resulting marker is visible to both the handler and the reporter.

The audit log records who made the change and when. The separate deletion register holds the selection offsets and a keyed fingerprint of the original text version without storing the removed text. Keep the latest register after every removal. Older backups may still hold the encrypted original text. Restrict access to them and manage them under your backup procedures. Restoring case data also restores its audit history from that backup.

Targeted removal covers the title, description, messages and internal closure notes. Closure notes remain private to the assigned handler. This tool does not edit attachments or meeting records.

## Case features

- **Oral reports.** For cases opened as a conversation request, the assigned handler can propose an in-person meeting or phone call. The time is shown in each browser's local time zone. The reporter can accept or ask for another time. After the conversation the handler shares a written record. The reporter can request a correction or approve the current version in the portal. Approval is timestamped. The portal does not schedule an external calendar event or record calls. Case-code approval does not replace a separate signature procedure where one is needed.
- **Reminders.** **Mina ärenden** shows counts for the handler’s assigned cases with acknowledgement or feedback due within seven days or already overdue. Dispatchers also see the number of cases awaiting assignment. Counts appear when the page loads or is refreshed. There are no emails or external notifications.
- **Attachments.** The reporter and the assigned handler can add up to three files to an open case. PDF, PNG, JPEG and UTF-8 text are supported, up to 512 KiB each. The server checks the format, encrypts the filename and file, and delivers a download. It does not scan for malware or strip metadata. Review filenames and metadata before upload. Attachments are deleted with the case and removed from restored data if the case was already deleted.
