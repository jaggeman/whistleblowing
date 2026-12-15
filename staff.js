const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { promisify } = require("node:util");
const vault = require("./vault");

process.umask(0o077);
const db = new DatabaseSync("data/cases.sqlite");
db.exec(`
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, payload BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS case_files (
    case_id TEXT NOT NULL, file_id TEXT NOT NULL, metadata BLOB NOT NULL, payload BLOB NOT NULL,
    PRIMARY KEY (case_id, file_id)
  );
  CREATE TABLE IF NOT EXISTS staff (
    username TEXT PRIMARY KEY, dispatcher INTEGER NOT NULL,
    credential BLOB NOT NULL, disabled INTEGER NOT NULL DEFAULT 0,
    last_step INTEGER NOT NULL DEFAULT -1
  );
  CREATE TABLE IF NOT EXISTS assignments (
    case_id TEXT PRIMARY KEY, username TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS assignments_username ON assignments(username);
  CREATE TABLE IF NOT EXISTS case_audit (
    sequence INTEGER PRIMARY KEY, case_id TEXT NOT NULL, actor TEXT NOT NULL,
    event TEXT NOT NULL, recipient TEXT, at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS case_audit_case ON case_audit(case_id, sequence);
`);

const scrypt = promisify(crypto.scrypt);
const usernamePattern = /^[a-z][a-z0-9._-]{2,39}$/;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const dummy = {
  salt: "0".repeat(32),
  digest: "0".repeat(64),
  seed: "0".repeat(40),
};

function base32(bytes) {
  const bits = Array.from(bytes, (byte) =>
    byte.toString(2).padStart(8, "0"),
  ).join("");
  return bits
    .match(/.{1,5}/g)
    .map((part) => alphabet[parseInt(part.padEnd(5, "0"), 2)])
    .join("");
}

function totp(seed, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = crypto
    .createHmac("sha1", Buffer.from(seed, "hex"))
    .update(counter)
    .digest();
  const offset = hash.at(-1) & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}

function active(username) {
  if (typeof username !== "string" || !usernamePattern.test(username))
    return null;
  return db
    .prepare(
      "SELECT username, dispatcher FROM staff WHERE username=? AND disabled=0",
    )
    .get(username);
}
const directory = () =>
  db
    .prepare("SELECT username FROM staff WHERE disabled=0 ORDER BY username")
    .all()
    .map(({ username }) => username);

async function provision(username, dispatcher, rotate = false) {
  if (!usernamePattern.test(username)) throw Error("Invalid username");
  const password = crypto.randomBytes(24).toString("base64url");
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = (await scrypt(password, salt, 32)).toString("hex");
  const seed = crypto.randomBytes(20);
  const credential = vault.seal("staff:" + username, {
    salt,
    digest,
    seed: seed.toString("hex"),
  });
  if (rotate) {
    const result = db
      .prepare(
        "UPDATE staff SET credential=?, last_step=-1 WHERE username=? AND disabled=0",
      )
      .run(credential, username);
    if (!result.changes) throw Error("Active user not found");
  } else {
    db.prepare(
      "INSERT INTO staff(username, dispatcher, credential) VALUES(?, ?, ?)",
    ).run(username, Number(dispatcher), credential);
  }
  return { password, authenticatorSecret: base32(seed) };
}

const sessions = new Map();
const sessionDuration = 8 * 60 * 60 * 1000;
const fingerprint = (token) =>
  crypto.createHash("sha256").update(token).digest("hex");

async function login(username, password, code) {
  if (
    !usernamePattern.test(username) ||
    !/^[\w-]{32}$/.test(password) ||
    !/^\d{6}$/.test(code)
  )
    return null;
  const row = db
    .prepare("SELECT credential FROM staff WHERE username=? AND disabled=0")
    .get(username);
  const credential = row
    ? vault.open("staff:" + username, row.credential)
    : dummy;
  const digest = await scrypt(password, credential.salt, 32);
  if (
    !crypto.timingSafeEqual(digest, Buffer.from(credential.digest, "hex")) ||
    !row
  )
    return null;
  const now = Date.now();
  const step = Math.floor(now / 30000);
  const matchingStep = [step, step - 1, step + 1].find((candidate) =>
    crypto.timingSafeEqual(
      Buffer.from(code),
      Buffer.from(totp(credential.seed, candidate)),
    ),
  );
  if (matchingStep === undefined) return null;
  const consumed = db
    .prepare(
      "UPDATE staff SET last_step=? WHERE username=? AND disabled=0 AND credential=? AND last_step<?",
    )
    .run(matchingStep, username, row.credential, matchingStep);
  if (!consumed.changes) return null;
  const token = crypto.randomBytes(32).toString("hex");
  for (const [hash, session] of sessions) {
    if (session.expires <= now || session.username === username)
      sessions.delete(hash);
  }
  sessions.set(fingerprint(token), {
    username,
    expires: now + sessionDuration,
    credential: fingerprint(row.credential),
  });
  return { token };
}

function authenticate(token) {
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = fingerprint(token);
  const session = sessions.get(hash);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT username, dispatcher, credential FROM staff WHERE username=? AND disabled=0",
    )
    .get(session.username);
  if (
    !row ||
    session.expires <= Date.now() ||
    fingerprint(row.credential) !== session.credential
  ) {
    sessions.delete(hash);
    return null;
  }
  return { username: row.username, dispatcher: Boolean(row.dispatcher) };
}
function logout(token) {
  sessions.delete(fingerprint(token));
}

module.exports = {
  active,
  authenticate,
  db,
  directory,
  login,
  logout,
  provision,
};
