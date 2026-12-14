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
- **Test a restore.** Check out the same revision on a separate isolated host. Run `sh init.sh` in the empty installation. Before starting, replace the new encryption key with the saved one and restore the data. Keep the new handler key. Check ownership and permissions (700 for directories, 600 for files). Start the service and verify a known fictional case and its messages.
- **Rotate the handler key.** Stop the service, run `(umask 077 && openssl rand -hex 32 > secrets/admin.new && mv secrets/admin.new secrets/admin)` and restart. Never rotate `secrets/key` this way.
- **Update.** Back up, review changes, run `git pull --ff-only`, run the Node tests and rebuild. If necessary, restore the saved revision and matching backup in a separate installation.
