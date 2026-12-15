const crypto = require("node:crypto");
const fs = require("node:fs");
const { db } = require("./staff");
const vault = require("./vault");
const { isCalendarDate } = require("./core");

const ledgerPath = "retention/deletions.sqlite";

function initialize() {
  const hasBinding = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='retention_binding'",
    )
    .get();
  if (hasBinding || fs.existsSync(ledgerPath)) {
    throw Error(
      "A deletion register already exists or was previously configured. Restore the current register.",
    );
  }
  fs.mkdirSync("retention", { recursive: true, mode: 0o700 });
  fs.closeSync(fs.openSync(ledgerPath, "wx", 0o600));
  attach();
  transaction(() => {
    db.exec(`
      CREATE TABLE deletion_register.identity (id TEXT NOT NULL, instance_key TEXT NOT NULL);
      CREATE TABLE deletion_register.removed (case_hash TEXT PRIMARY KEY, removed_on TEXT NOT NULL);
    `);
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO deletion_register.identity VALUES (?, ?)").run(
      id,
      instanceKey(),
    );
    bind(id);
  });
}

function attach() {
  if (!fs.statSync(ledgerPath, { throwIfNoEntry: false })?.isFile()) {
    throw Error(
      "Deletion register missing. Use the existing register for restores, or initialize it for a new installation.",
    );
  }
  db.prepare("ATTACH DATABASE ? AS deletion_register").run(ledgerPath);
  // Rollback journals and persistent databases are required for an atomic
  // commit across both databases. Keep both directories on local storage.
  for (const schema of ["main", "deletion_register"]) {
    if (
      db.prepare(`PRAGMA ${schema}.journal_mode = DELETE`).get()
        .journal_mode !== "delete"
    ) {
      throw Error("Deletion requires SQLite rollback journals");
    }
    db.exec(`PRAGMA ${schema}.synchronous = FULL`);
  }
  db.exec("PRAGMA main.secure_delete = ON");
}

function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const instanceKey = () => vault.retentionHash("instance");
const caseHash = (id) => vault.retentionHash("case:" + id);

function bind(registerId) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS retention_binding (slot INTEGER PRIMARY KEY CHECK(slot=1), register_id TEXT NOT NULL)",
  );
  const existing = db
    .prepare("SELECT register_id FROM retention_binding WHERE slot=1")
    .get();
  if (existing && existing.register_id !== registerId) {
    throw Error("This case database belongs to another deletion register");
  }
  if (!existing)
    db.prepare("INSERT INTO retention_binding VALUES (1, ?)").run(registerId);
}

function connect() {
  attach();
  const identity = db
    .prepare("SELECT id, instance_key FROM deletion_register.identity")
    .get();
  if (!identity || identity.instance_key !== instanceKey()) {
    throw Error("Deletion register does not match the installation key");
  }
  transaction(() => {
    bind(identity.id);
    db.exec(`
      CREATE TABLE IF NOT EXISTS deletion_register.schedule (
        slot INTEGER PRIMARY KEY CHECK(slot=1), completed_on TEXT NOT NULL
      )
    `);
  });
}

function removeCase(id) {
  db.prepare("DELETE FROM case_audit WHERE case_id=?").run(id);
  db.prepare("DELETE FROM assignments WHERE case_id=?").run(id);
  db.prepare("DELETE FROM cases WHERE id=?").run(id);
}

function reconcile() {
  return transaction(() => {
    const found = db.prepare(
      "SELECT 1 FROM deletion_register.removed WHERE case_hash=?",
    );
    const cases = db.prepare("SELECT id FROM cases").all();
    let removed = 0;
    for (const { id } of cases) {
      if (!found.get(caseHash(id))) continue;
      removeCase(id);
      removed++;
    }
    return removed;
  });
}

function plan(cutoff) {
  const cases = [];
  for (const row of db
    .prepare("SELECT id, payload FROM cases ORDER BY id")
    .iterate()) {
    const record = vault.open(row.id, row.payload);
    if (record.status !== "closed" || !record.closure) continue;
    const { purgeOn, recordedAt } = record.closure;
    if (!isCalendarDate(purgeOn)) throw Error("Invalid saved deletion date");
    if (purgeOn <= cutoff) cases.push({ id: row.id, purgeOn, recordedAt });
  }
  const registerId = db
    .prepare("SELECT register_id FROM retention_binding WHERE slot=1")
    .get().register_id;
  const approval = crypto
    .createHash("sha256")
    .update(JSON.stringify({ registerId, cutoff, cases }))
    .digest("hex");
  return { cutoff, approval, cases };
}

const today = () => new Date().toISOString().slice(0, 10);

function preview() {
  const { cutoff, approval, cases } = plan(today());
  return {
    cutoff,
    approval,
    count: cases.length,
    cases: cases.map(({ id, purgeOn }) => ({ id, purgeOn })),
  };
}

function deletePlanned({ cutoff, cases }) {
  const mark = db.prepare(
    "INSERT OR IGNORE INTO deletion_register.removed VALUES (?, ?)",
  );
  for (const { id } of cases) {
    mark.run(caseHash(id), cutoff);
    removeCase(id);
  }
  return { cutoff, deleted: cases.length };
}

function apply(expected) {
  return transaction(() => {
    const current = plan(today());
    if (expected !== current.approval)
      throw Error("The deletion plan has changed. Run preview again.");
    return deletePlanned(current);
  });
}

function runScheduled(hour, now) {
  if (now.getUTCHours() < hour) return null;
  const cutoff = now.toISOString().slice(0, 10);
  return transaction(() => {
    const last = db
      .prepare(
        "SELECT completed_on FROM deletion_register.schedule WHERE slot=1",
      )
      .get();
    if (last && last.completed_on >= cutoff) return null;
    const result = deletePlanned(plan(cutoff));
    db.prepare(
      `
      INSERT INTO deletion_register.schedule VALUES (1, ?)
      ON CONFLICT(slot) DO UPDATE SET completed_on=excluded.completed_on
    `,
    ).run(cutoff);
    return result;
  });
}

function startSchedule(value) {
  if (value === undefined || value === "") return;
  if (!/^(?:[01][0-9]|2[0-3])$/.test(value)) {
    throw Error(
      "RETENTION_AUTO_UTC_HOUR must be empty or a two-digit UTC hour (00–23)",
    );
  }
  const hour = Number(value);
  let completedOn;
  function tick() {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (completedOn === day || now.getUTCHours() < hour) return;
    try {
      const result = runScheduled(hour, now);
      completedOn = day;
      if (result) console.log("Scheduled retention:", JSON.stringify(result));
    } catch {
      console.error("Scheduled retention failed. Retrying in one minute.");
    }
  }
  tick();
  setInterval(tick, 60_000).unref();
}

module.exports = {
  apply,
  connect,
  initialize,
  preview,
  reconcile,
  runScheduled,
  startSchedule,
};
