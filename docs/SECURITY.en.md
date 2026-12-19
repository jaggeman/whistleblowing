# Security and limitations

[Quick start](../README.en.md) · [Svenska](../SECURITY.md)

This prototype has had no independent security review. It cannot guarantee anonymity. Use fictional data only.

- The server handles plaintext. Case contents are encrypted in SQLite with AES-256-GCM. Random case IDs, count, order and approximate sizes remain visible. Anyone with the database and encryption key can read the contents. There is no end-to-end encryption.
- Reporters receive a random code. Only a salted scrypt hash of the code is stored in the case. Both the case number and code are needed to return. There is no recovery option.
- Handlers sign in using an individual password and time-based one-time code. The session stays in page memory for up to eight hours. Disable the account or rotate its credentials to revoke access.
- Report contents are restricted to the current assignee. Dispatchers see metadata for cases without an active handler. Audit records include case ID, account, action and time. Assignments and audit records are stored in plaintext in SQLite without report text. The application restricts access to the log. Direct database access can modify it.
- Attachments are encrypted in storage and delivered as downloads. The portal does not scan for malware or remove file metadata. Review test files in an isolated environment. Encrypted attachment payloads share a 64 MiB limit per installation by default.
- Normal application logs omit report text. Browsers, networks, hosts, proxies and backups can still reveal identity or content.
- Each port shares a limit of 90 POST attempts per minute and four concurrent requests. Other users can exhaust the allowance. Threads hold up to 200 messages. There is no complete disk quota; cases, text and audit records can still grow. An operator chooses [manual or scheduled deletion](HOSTING.en.md#delete-due-cases). Recovery requires the latest deletion register.
- Before any real use, address threat modeling, privacy assessment, independent review, access controls, retention, abuse prevention, tested recovery and the organization's procedures and applicable requirements.

Report security problems privately to the maintainer. Use GitHub private vulnerability reporting if enabled. Keep sensitive information out of public issues. Establish a verified private reporting channel before public launch.
