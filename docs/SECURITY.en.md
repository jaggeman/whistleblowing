# Security and limitations

[Quick start](../README.en.md) · [Svenska](../SECURITY.md)

This prototype has had no independent security review. It cannot guarantee anonymity. Use fictional data only.

- The server handles plaintext. Case contents are encrypted in SQLite with AES-256-GCM. Random case IDs, count, order and approximate sizes remain visible. Anyone with the database and encryption key can read the contents. There is no end-to-end encryption.
- Reporters receive a random code. Only a salted scrypt hash of the code is stored in the case. Both the case number and code are needed to return. There is no recovery option.
- A single static handler key grants access to every case. Individual accounts, MFA, session expiry and audit trails are missing. Credentials stay in page memory and accompany requests. Log out and close the window when done.
- Normal application logs omit report text. Browsers, networks, hosts, proxies and backups can still reveal identity or content.
- Each port shares a limit of 90 POST attempts per minute and four concurrent requests. Other users can exhaust the allowance. Threads hold up to 200 messages. There is no disk quota or automatic deletion. Closing a case does not erase it.
- Before any real use, address threat modeling, privacy assessment, independent review, access controls, retention, abuse prevention, tested recovery and the organization's procedures and applicable requirements.

Report security problems privately to the maintainer. Use GitHub private vulnerability reporting if enabled. Keep sensitive information out of public issues. Establish a verified private reporting channel before public launch.
