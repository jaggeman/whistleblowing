const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const wb = require("./core");
process.umask(0o077);
const secret = (name) => {
  const value = fs.readFileSync("secrets/" + name, "utf8").trim();
  if (!/^[a-f0-9]{64}$/.test(value)) throw Error("Invalid secret: " + name);
  return value;
};
const admin = secret("admin"),
  key = Buffer.from(secret("key"), "hex");
if (key.toString("hex") === admin) throw Error("Use separate secrets");
const db = new DatabaseSync("data/cases.sqlite");
db.exec(
  "CREATE TABLE IF NOT EXISTS cases (id TEXT PRIMARY KEY, payload BLOB NOT NULL)",
);
function seal(record) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(record.id));
  const body = Buffer.concat([
    cipher.update(JSON.stringify(record)),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function open(row) {
  if (!row) return null;
  const { id, payload: p } = row;
  const cipher = crypto.createDecipheriv("aes-256-gcm", key, p.slice(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(p.slice(12, 28));
  return JSON.parse(
    Buffer.concat([cipher.update(p.slice(28)), cipher.final()]).toString(),
  );
}
open(db.prepare("SELECT * FROM cases LIMIT 1").get());
const read = (id) => open(db.prepare("SELECT * FROM cases WHERE id=?").get(id));
const save = (r) =>
  db.prepare("UPDATE cases SET payload=? WHERE id=?").run(seal(r), r.id);
function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error(), { status });
}
const date = () => new Date().toISOString();
function visible({ auth, acknowledgementOmission, ...fields }, staff) {
  if (!staff) return fields;
  const ackDue = wb.computeAcknowledgementDeadline(new Date(fields.created));
  let feedbackDue = null;
  if (fields.acknowledgedAt) {
    feedbackDue = wb.computeFeedbackDeadline(new Date(fields.acknowledgedAt));
  } else if (acknowledgementOmission !== "declined") {
    feedbackDue = wb.computeFeedbackDeadline(ackDue);
  }
  return { ...fields, acknowledgementOmission, ackDue, feedbackDue };
}
async function action(path, b, staff) {
  if (staff) {
    check(
      /^[a-f0-9]{64}$/.test(b.token) &&
        crypto.timingSafeEqual(Buffer.from(admin), Buffer.from(b.token)),
      403,
    );
    if (path === "/list")
      return db
        .prepare("SELECT * FROM cases ORDER BY rowid DESC")
        .all()
        .map((row) => {
          const { id, title, status, created } = open(row);
          return { id, title, status, created };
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
    path === "/case" ||
      path === "/message" ||
      (staff &&
        [
          "/status",
          "/acknowledge",
          "/omit-acknowledgement",
          "/feedback",
        ].includes(path)),
    404,
  );
  check(/^[a-f0-9]{24}$/.test(b.id));
  if (!staff) {
    const result = await wb.verifyAccessPin(read(b.id)?.auth, b.pin);
    check(result.match, 403);
  }
  // Re-read after asynchronous verification. No awaits during mutation.
  const r = read(b.id);
  check(r, 403);
  if (path === "/status") {
    check(wb.CASE_STATUSES.includes(b.status));
    r.status = b.status;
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
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          check(size <= 40000, 413);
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
listen(false, Number(process.env.PUBLIC_PORT ?? 8080));
listen(true, Number(process.env.ADMIN_PORT ?? 8081));
