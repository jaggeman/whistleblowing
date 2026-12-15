const crypto = require("node:crypto");
const fs = require("node:fs");

const secret = fs.readFileSync("secrets/key", "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(secret)) throw Error("Invalid encryption key");
const key = Buffer.from(secret, "hex");

function seal(id, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

function open(id, payload) {
  const cipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    payload.slice(0, 12),
  );
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(payload.slice(12, 28));
  return JSON.parse(
    Buffer.concat([
      cipher.update(payload.slice(28)),
      cipher.final(),
    ]).toString(),
  );
}

const retentionKey = crypto.hkdfSync(
  "sha256",
  key,
  "",
  "whistleblowing deletion register v1",
  32,
);

function retentionHash(value) {
  return crypto.createHmac("sha256", retentionKey).update(value).digest("hex");
}

module.exports = { seal, open, retentionHash };
