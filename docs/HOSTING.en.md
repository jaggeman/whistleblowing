# Hosting an isolated test instance

[Quick start](../README.en.md) · [Security](SECURITY.en.md) · [Svenska](../HOSTING.md)

Follow the Docker instructions in the quick start on a dedicated test host with local storage. Use a regular user with Docker access. Run commands from the repository root. Use fictional data only.

## Configuration

The one-time command `sh init.sh` creates `data/`, `secrets/` and `.env.local`. Keep the generated UID and GID lines. To customize the name or choose free host ports, append settings like these to `.env.local`.

```dotenv
ORGANIZATION="Example Ltd"
PUBLIC_PORT=8080
ADMIN_PORT=8081
```

Apply changes with `docker compose --env-file .env.local up -d --build`. Use the selected host ports in the instructions below.

If Docker reports “all predefined address pools have been fully subnetted”, copy `compose.subnet.example.yaml` to `compose.override.yaml`. Choose an unused subnet that does not overlap your host, Docker networks or VPN. Edit the subnet and retry. Leave other projects' networks intact.

## Remote access

Both published ports bind to the host's loopback interface. Keep other services off the container network. For remote testing, run the following command on your computer with the correct SSH username and hostname.

```sh
ssh -N -L 8080:127.0.0.1:8080 -L 8081:127.0.0.1:8081 operator@testserver
```

Leave the tunnel open and use the local addresses in the quick start. Keep port 8081 private. To test HTTPS on a restricted network, a Caddy instance on the host can use this Caddyfile with an internal DNS name.

```caddyfile
report.test {
    tls internal
    reverse_proxy 127.0.0.1:8080
}
```

Restrict access to the test network with a firewall. Clients must trust the test certificate authority. Disable request body capture, IP logging and tracking throughout the stack. Never expose the handler interface through the proxy.

## Checks and maintenance

```sh
docker compose --env-file .env.local ps
curl -fsS http://127.0.0.1:8080/config
curl -fsS http://127.0.0.1:8081/config
```

Look for `"staff":false` on the first port and `"staff":true` on the second. Try a report and a reply. For permission errors, check that UID and GID match the owner of the data and keys. Keep the directories private.

- **Back up.** Stop with `docker compose --env-file .env.local down`. Copy the whole `data/` directory to encrypted storage. Store `secrets/key` separately in a restricted vault. Record the Git revision and settings. Restart the service. Losing the original encryption key makes existing cases unreadable.
- **Test a restore.** Check out the same revision on a separate isolated host. Run `sh init.sh` in the empty installation. Before starting, replace the new encryption key with the saved one and restore the data. Check ownership and permissions (700 for directories, 600 for files). Start the service and verify a known fictional case and its messages. Review accounts, suspensions and assignments after restoring. Older backups can reinstate access.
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
- **Upgrade from a shared key.** Back up the database and `secrets/key` first. Rebuild and start with the existing database and encryption key. Create a dispatcher. Assign existing cases from the queue before attempting to open them. Existing reporter numbers and codes still work. The server no longer reads `secrets/admin`.


## Closure and retention plan

The assigned handler sets a planned deletion date based on how long the information needs to be kept. The portal uses UTC calendar dates and accepts up to two calendar years after the follow-up ends. Where applicable, two years is an upper limit under the Swedish Whistleblowing Act. See [chapters 7 and 8](https://data.riksdagen.se/dokument/sfs-2021-890.html).

Legacy closed cases lack a reliable closure date in the portal. In **Gallringsöversikt**, enter the actual closure date for each such case. A past deletion date can be entered for these cases and is marked as due. This version displays the plan. Case deletion, selective removal of personal data and preventing restoration of previously deleted cases are pending.
