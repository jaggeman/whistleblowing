const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const wb = require("./core");
const staffAuth = require("./staff");
const { db } = staffAuth;
const vault = require("./vault");
const retention = require("./retention");
const workflow = require("./case-workflow");
retention.connect();
retention.reconcile();
const open = (row) => (row ? vault.open(row.id, row.payload) : null);
const seal = (record) => vault.seal(record.id, record);
open(db.prepare("SELECT * FROM cases LIMIT 1").get());
const read = (id) => open(db.prepare("SELECT * FROM cases WHERE id=?").get(id));
const save = (r) =>
  db.prepare("UPDATE cases SET payload=? WHERE id=?").run(seal(r), r.id);
function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error(), { status });
}
const date = () => new Date().toISOString();
function visible({ auth, acknowledgementOmission, closure, ...fields }, staff) {
  const files = workflow.fileList(fields.id);
  if (!staff) return { ...fields, files };
  const ackDue = wb.computeAcknowledgementDeadline(new Date(fields.created));
  let feedbackDue = null;
  if (fields.acknowledgedAt) {
    feedbackDue = wb.computeFeedbackDeadline(new Date(fields.acknowledgedAt));
  } else if (acknowledgementOmission !== "declined") {
    feedbackDue = wb.computeFeedbackDeadline(ackDue);
  }
  return {
    ...fields,
    acknowledgementOmission,
    closure,
    redactionVersions: retention.redactableVersions({ ...fields, closure }),
    files,
    ackDue,
    feedbackDue,
    today: date().slice(0, 10),
  };
}
function audit(id, actor, event, recipient = null) {
  db.prepare(
    "INSERT INTO case_audit(case_id, actor, event, recipient, at) VALUES (?, ?, ?, ?, ?)",
  ).run(id, actor, event, recipient, date());
}

function staffAction(path, b, actor) {
  if (path === "/logout") {
    staffAuth.logout(b.token);
    return {};
  }
  if (path === "/list") {
    const owned = db
      .prepare(
        `
      SELECT c.* FROM assignments a JOIN cases c ON c.id=a.case_id
      WHERE a.username=? ORDER BY c.rowid DESC
    `,
      )
      .all(actor.username)
      .map(open);
    const assigned = owned.map(({ id, title, status, created, closure }) => ({
      id,
      title,
      status,
      created,
      purgeOn: closure?.purgeOn,
    }));
    const queue = actor.dispatcher
      ? db
          .prepare(
            `
      SELECT c.id, a.username AS previous
      FROM cases c LEFT JOIN assignments a ON a.case_id=c.id
      LEFT JOIN staff s ON s.username=a.username
      WHERE s.username IS NULL OR s.disabled=1 ORDER BY c.rowid DESC
    `,
          )
          .all()
      : [];
    return {
      assigned,
      queue,
      handlers: staffAuth.directory(),
      reminders: workflow.reminders(owned, queue.length),
      today: date().slice(0, 10),
    };
  }
  check(/^[a-f0-9]{24}$/.test(b.id));
  const assignment = db
    .prepare("SELECT username FROM assignments WHERE case_id=?")
    .get(b.id);
  if (path === "/assign") {
    check(db.prepare("SELECT 1 FROM cases WHERE id=?").get(b.id), 403);
    check(
      assignment?.username === actor.username ||
        (actor.dispatcher &&
          (!assignment || !staffAuth.active(assignment.username))),
      403,
    );
    check(staffAuth.active(b.recipient));
    check(b.recipient !== assignment?.username, 409);
    db.prepare(
      `
      INSERT INTO assignments(case_id, username) VALUES(?, ?)
      ON CONFLICT(case_id) DO UPDATE SET username=excluded.username
    `,
    ).run(b.id, b.recipient);
    audit(
      b.id,
      actor.username,
      assignment ? "transfer" : "assign",
      b.recipient,
    );
    return {};
  }
  check(assignment?.username === actor.username, 403);
  if (path === "/audit") {
    audit(b.id, actor.username, "audit");
    return db
      .prepare(
        `
      SELECT actor, event, recipient, at FROM case_audit WHERE case_id=?
      ORDER BY sequence DESC LIMIT 100
    `,
      )
      .all(b.id);
  }
  if (path === "/redact") {
    const record = read(b.id);
    check(record, 403);
    const status = retention.redact(record, b);
    check(status === 200, status);
    save(record);
    audit(b.id, actor.username, "redact");
    return visible(record, true);
  }
  const record = changeCase(path, b, actor.username);
  audit(b.id, actor.username, path.slice(1));
  return record;
}

function inTransaction(fn) {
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

async function action(path, b, staff) {
  if (staff) {
    if (path === "/login") {
      const session = await staffAuth.login(b.username, b.password, b.code);
      check(session, 403);
      return session;
    }
    return inTransaction(() => {
      const actor = staffAuth.authenticate(b.token);
      check(actor, 403);
      return staffAction(path, b, actor);
    });
  } else if (path === "/submit") {
    const type = wb.validateReportType(b.type);
    const title = wb.validateCaseTitle(b.title),
      description = wb.validateCaseDescription(b.description, type === "oral");
    const id = crypto.randomBytes(12).toString("hex"),
      pin = crypto.randomBytes(16).toString("hex").toUpperCase();
    const auth = await wb.hashAccessPin(pin);
    const record = {
      id,
      auth,
      type,
      title,
      description,
      status: "open",
      created: date(),
      messages: [],
    };
    db.prepare("INSERT INTO cases VALUES (?,?)").run(id, seal(record));
    return { id, pin };
  }
  check(
    [
      "/case",
      "/message",
      ...workflow.publicOralPaths,
      ...workflow.filePaths,
    ].includes(path),
    404,
  );
  check(/^[a-f0-9]{24}$/.test(b.id));
  const result = await wb.verifyAccessPin(read(b.id)?.auth, b.pin);
  check(result.match, 403);
  return inTransaction(() => {
    const response = changeCase(path, b, null);
    if ([...workflow.publicOralPaths, ...workflow.filePaths].includes(path)) {
      audit(b.id, "Rapportör", path.slice(1));
    }
    return response;
  });
}

function changeCase(path, b, handler) {
  const staff = Boolean(handler);
  check(
    [
      "/case",
      "/message",
      "/status",
      "/close",
      "/acknowledge",
      "/omit-acknowledgement",
      "/feedback",
      ...workflow.oralPaths,
      ...workflow.filePaths,
    ].includes(path),
    404,
  );
  // Re-read after asynchronous verification. No awaits during mutation.
  const r = read(b.id);
  check(r, 403);
  if (workflow.oralPaths.includes(path)) {
    workflow.changeOralReport(path, r, b, staff);
    save(r);
  }
  if (path === "/file-upload") workflow.upload(r, b, staff);
  if (path === "/file-download") return workflow.download(r, b.file);
  if (path === "/status") {
    check(wb.CASE_STATUSES.includes(b.status));
    check(b.status !== "closed", 409);
    check(r.status !== "closed" || b.status === "under_investigation", 409);
    delete r.closure;
    r.status = b.status;
    save(r);
  }
  if (path === "/close") {
    check(!r.closure, 409);
    const recordedAt = date();
    const today = recordedAt.slice(0, 10);
    const closedOn = r.status === "closed" ? b.closedOn : today;
    check(
      wb.isCalendarDate(closedOn) &&
        closedOn >= r.created.slice(0, 10) &&
        closedOn <= today &&
        wb.isCalendarDate(b.purgeOn) &&
        b.purgeOn >= closedOn &&
        b.purgeOn <= wb.latestRetentionDate(closedOn),
    );
    r.closure = {
      closedOn,
      recordedAt,
      handler,
      note: wb.validateMessageText(b.note),
      purgeOn: b.purgeOn,
    };
    r.status = "closed";
    save(r);
  }
  if (path === "/acknowledge" && !r.acknowledgedAt) {
    check(r.status !== "closed" && !r.acknowledgementOmission, 409);
    r.acknowledgedAt = date();
    save(r);
  }
  if (path === "/omit-acknowledgement") {
    check(r.status !== "closed" && !r.acknowledgedAt, 409);
    check(["declined", "identity-risk"].includes(b.reason));
    r.acknowledgementOmission = b.reason;
    save(r);
  }
  if (path === "/message" || path === "/feedback") {
    check(r.status !== "closed" && r.messages.length < 200, 409);
    const at = date();
    const isFeedback = path === "/feedback";
    r.messages.push({
      staff,
      ...(isFeedback ? { kind: "feedback" } : {}),
      text: wb.validateMessageText(b.text),
      at,
    });
    if (isFeedback) r.feedbackAt ??= at;
    save(r);
  }
  return visible(r, staff);
}
const assets = {
  "/": ["index.html", "text/html"],
  "/app.js": ["app.js", "text/javascript"],
  "/style.css": ["style.css", "text/css"],
};
function listen(staff, port) {
  let attempts = 0,
    active = 0;
  setInterval(() => {
    attempts = 0;
  }, 60000).unref();
  http
    .createServer({ requestTimeout: 15000 }, async (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
      );
      function send(status, data) {
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
        });
        res.end(JSON.stringify(data));
      }
      let counted = false;
      try {
        if (req.method === "GET") {
          if (req.url === "/config")
            return send(200, {
              staff,
              org: process.env.ORGANIZATION || "Demo",
            });
          check(Object.hasOwn(assets, req.url), 404);
          const [file, mime] = assets[req.url];
          const content = fs.readFileSync(__dirname + "/public/" + file);
          res.writeHead(200, { "Content-Type": mime + "; charset=utf-8" });
          return res.end(content);
        }
        check(
          req.method === "POST" &&
            req.headers["content-type"] === "application/json",
          415,
        );
        check(
          !req.headers["sec-fetch-site"] ||
            req.headers["sec-fetch-site"] === "same-origin",
          403,
        );
        check(++attempts <= 90 && active < 4, 429);
        active++;
        counted = true;
        const bodyLimit =
          req.url === "/file-upload" ? workflow.fileBodyLimit : 40000;
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          check(size <= bodyLimit, 413);
          chunks.push(chunk);
        }
        const b = JSON.parse(Buffer.concat(chunks).toString());
        check(
          b &&
            typeof b === "object" &&
            !Array.isArray(b) &&
            Object.values(b).every((v) => typeof v === "string"),
        );
        send(200, await action(req.url, b, staff));
      } catch (e) {
        const status =
          e.status ||
          (e.code === "invalid-argument" || e instanceof SyntaxError
            ? 400
            : 500);
        if (status === 500) console.error("Request failed internally");
        send(status, { error: status });
      } finally {
        if (counted) active--;
      }
    })
    .listen(port, process.env.HOST || "127.0.0.1", function () {
      console.log((staff ? "staff" : "public") + " " + this.address().port);
    });
}
retention.startSchedule(process.env.RETENTION_AUTO_UTC_HOUR);
listen(false, Number(process.env.PUBLIC_PORT ?? 8080));
listen(true, Number(process.env.ADMIN_PORT ?? 8081));
