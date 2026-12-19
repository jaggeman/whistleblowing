const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const os = require("node:os");
const path = require("node:path");
const wb = require("../core");
const crypto = require("node:crypto");

function authenticatorCode(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = Array.from(secret, (character) =>
    alphabet.indexOf(character).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = crypto.createHmac("sha1", key).update(counter).digest();
  return String(
    (digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}

test("validation and PIN hashing", async () => {
  assert.throws(() => wb.validateCaseTitle(" ".repeat(2)));
  assert.throws(() => wb.validateCaseDescription("x".repeat(5001)));
  assert.throws(() => wb.validateMessageText("x".repeat(3001)));
  const a = await wb.hashAccessPin("ABC"),
    b = await wb.hashAccessPin("ABC");
  assert.notEqual(a.accessPinHash, b.accessPinHash);
  assert.equal((await wb.verifyAccessPin(a, "abc")).match, true);
  assert.equal((await wb.verifyAccessPin(null, "abc")).match, false);
});
test("feedback deadline clamps the day at the end of the target month", () => {
  for (const [from, to] of [
    ["2023-11-30", "2024-02-29"],
    ["2024-11-30", "2025-02-28"],
    ["2025-12-31", "2026-03-31"],
  ]) {
    assert.equal(
      wb.computeFeedbackDeadline(new Date(from)).toISOString(),
      to + "T00:00:00.000Z",
    );
  }
});
test("retention dates are calendar dates with a clamped two-year limit", () => {
  assert.equal(wb.latestRetentionDate("2024-02-29"), "2026-02-28");
  assert.equal(wb.latestRetentionDate("2025-12-31"), "2027-12-31");
  assert.equal(wb.isCalendarDate("2026-02-29"), false);
  assert.equal(wb.isCalendarDate("2028-02-29"), true);
});
test("storage check reports missing files and low free space", () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "wb-storage-"));
  const check = (minimum) =>
    spawnSync(process.execPath, [require.resolve("../check-storage")], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, MIN_FREE_MIB: minimum },
    });
  try {
    assert.equal(check("0").status, 1);
    for (const directory of ["data", "retention", "secrets"])
      fs.mkdirSync(path.join(cwd, directory));
    for (const file of ["data/cases.sqlite", "retention/deletions.sqlite", "secrets/key"])
      fs.writeFileSync(path.join(cwd, file), "test");
    assert.equal(check("0").status, 0);
    const warning = check(String(Number.MAX_SAFE_INTEGER));
    assert.equal(warning.status, 1);
    assert.match(warning.stderr, /less than .* MiB free/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
test("attachment budget rejects an upload without storing it", () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "wb-budget-"));
  try {
    execFileSync(process.execPath, [require.resolve("../setup")], { cwd });
    execFileSync(
      process.execPath,
      [
        "-e",
        `const assert = require("node:assert/strict");
         const workflow = require(process.argv[1]);
         const { db } = require(process.argv[2]);
         const record = (letter) => ({ id: letter.repeat(24), status: "open" });
         const body = { name: "test.txt", data: Buffer.from("x").toString("base64") };
         workflow.upload(record("a"), body, false);
         workflow.upload(record("b"), body, false);
         assert.throws(() => workflow.upload(record("c"), body, false),
           (error) => error.status === 507);
         assert.equal(db.prepare("SELECT COUNT(*) AS count FROM case_files").get().count, 2);
         db.close();`,
        require.resolve("../case-workflow"),
        require.resolve("../staff"),
      ],
      { cwd, env: { ...process.env, ATTACHMENT_BUDGET_BYTES: "75" } },
    );
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
test(
  "submit, isolate, exchange messages, close and restart",
  { timeout: 15000 },
  async (t) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "wb-"));
    const file = (name) => path.join(cwd, name);
    execFileSync(process.execPath, [require.resolve("../setup")], { cwd });
    const manage = (...args) =>
      execFileSync(
        process.execPath,
        [require.resolve("../staff-cli"), ...args],
        { cwd, encoding: "utf8" },
      );
    const eva = JSON.parse(manage("add", "eva", "dispatcher"));
    const kim = JSON.parse(manage("add", "kim"));
    let child, portal, staff;
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode) return;
      const exit = once(child, "exit");
      child.kill();
      await exit;
    }
    t.after(async () => {
      await stop();
      fs.rmSync(cwd, { recursive: true, force: true });
    });
    async function start(retentionHour = "", runCwd = cwd) {
      child = spawn(process.execPath, [require.resolve("../server")], {
        cwd: runCwd,
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PUBLIC_PORT: "0",
          ADMIN_PORT: "0",
          RETENTION_AUTO_UTC_HOUR: retentionHour,
        },
        stdio: ["ignore", "pipe", "inherit"],
      });
      await new Promise((resolve, reject) => {
        let out = "";
        child.on("exit", () => reject(Error("server stopped")));
        child.stdout.on("data", (data) => {
          out += data;
          const ports = out.match(/public (\d+)\s+staff (\d+)/);
          if (ports) {
            [portal, staff] = ports
              .slice(1)
              .map((p) => "http://127.0.0.1:" + p);
            resolve();
          }
        });
      });
    }
    async function post(url, body, status = 200) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, status, url);
      return res.json();
    }
    await start();
    const login = (username, credentials) => ({
      username,
      password: credentials.password,
      code: authenticatorCode(credentials.authenticatorSecret),
    });
    const evaLogin = login("eva", eva);
    await post(staff + "/login", { ...evaLogin, code: "" }, 403);
    const { token } = await post(staff + "/login", evaLogin);
    await post(staff + "/login", evaLogin, 403);
    const kimLogin = login("kim", kim);
    const { token: kimToken } = await post(staff + "/login", kimLogin);
    await post(staff + "/list", { token: "1".repeat(64) }, 403);
    const rotation = JSON.parse(manage("add", "provkonto"));
    const first = await post(staff + "/login", login("provkonto", rotation));
    const rotated = JSON.parse(manage("rotate", "provkonto"));
    await post(staff + "/list", first, 403);
    await post(staff + "/login", login("provkonto", rotation), 403);
    await post(staff + "/login", login("provkonto", rotated));
    assert.equal((await fetch(portal + "/secrets/key")).status, 404);
    await post(portal + "/submit", { title: "x" }, 400);
    const oral = await post(portal + "/submit", {
      title: "meeting",
      type: "oral",
    });
    const oralAdmin = { token, id: oral.id };
    const intake = await post(staff + "/list", { token });
    assert.deepEqual(intake.queue, [{ id: oral.id, previous: null }]);
    assert.deepEqual(
      (await post(staff + "/list", { token: kimToken })).queue,
      [],
    );
    await post(staff + "/case", oralAdmin, 403);
    await post(staff + "/assign", oralAdmin, 400);
    await post(
      staff + "/assign",
      { ...oralAdmin, token: kimToken, recipient: "kim" },
      403,
    );
    await post(staff + "/assign", { ...oralAdmin, recipient: "eva" });
    assert.equal(intake.reminders.unassigned, 1);
    assert.equal(
      (await post(staff + "/list", { token })).reminders.acknowledgement,
      1,
    );
    assert.equal(
      (await post(staff + "/list", { token: kimToken })).reminders.unassigned,
      0,
    );
    const meetingTime = new Date(Date.now() + 86400000);
    meetingTime.setUTCSeconds(0, 0);
    const meeting = await post(staff + "/meeting-propose", {
      ...oralAdmin,
      time: meetingTime.toISOString(),
      revision: "",
      mode: "in-person",
      instructions: "Meet in the test room.",
    });
    const answer = {
      ...oral,
      revision: meeting.meeting.id,
      answer: "accepted",
    };
    await post(staff + "/meeting-answer", { ...answer, token }, 403);
    await post(
      portal + "/meeting-answer",
      { ...answer, revision: "stale" },
      409,
    );
    assert.equal(
      (await post(portal + "/meeting-answer", answer)).meeting.state,
      "accepted",
    );
    const protocol = await post(staff + "/protocol-share", {
      ...oralAdmin,
      revision: "",
      text: "First fictional protocol.",
    });
    const review = { ...oral, revision: protocol.protocol.id };
    await post(portal + "/protocol-review", {
      ...review,
      answer: "correction-requested",
      correction: "Correct test detail.",
    });
    const revised = await post(staff + "/protocol-share", {
      ...oralAdmin,
      revision: protocol.protocol.id,
      text: "Corrected fictional protocol.",
    });
    await post(
      portal + "/protocol-review",
      { ...review, answer: "approved" },
      409,
    );
    const approved = await post(portal + "/protocol-review", {
      ...review,
      revision: revised.protocol.id,
      answer: "approved",
    });
    assert.equal(approved.protocol.state, "approved");
    await post(
      staff + "/protocol-share",
      {
        ...oralAdmin,
        revision: revised.protocol.id,
        text: "Attempt to replace approved text.",
      },
      409,
    );
    const data = Buffer.from("file fixture".repeat(4200)).toString("base64");
    const upload = { ...oral, name: "test.txt", data };
    await post(portal + "/file-upload", { ...upload, name: "test.png" }, 415);
    const withFile = await post(portal + "/file-upload", upload);
    assert.equal(withFile.files.length, 1);
    assert.equal(withFile.files[0].name, "test.txt");
    assert.ok(!JSON.stringify(withFile).includes(data));
    const uploadedFile = withFile.files[0].id;
    const retrieved = await post(staff + "/file-download", {
      ...oralAdmin,
      file: uploadedFile,
    });
    assert.equal(retrieved.data, data);
    await post(
      staff + "/file-download",
      { ...oralAdmin, file, token: kimToken },
      403,
    );
    const waived = await post(staff + "/omit-acknowledgement", {
      ...oralAdmin,
      reason: "declined",
    });
    assert.equal(waived.feedbackDue, null);
    await post(staff + "/acknowledge", oralAdmin, 409);
    const hidden = await post(portal + "/case", oral);
    assert.ok(!("acknowledgementOmission" in hidden));
    const risk = await post(staff + "/omit-acknowledgement", {
      ...oralAdmin,
      reason: "identity-risk",
    });
    assert.equal(
      risk.feedbackDue,
      wb.computeFeedbackDeadline(new Date(risk.ackDue)).toISOString(),
    );
    const auth = await post(portal + "/submit", {
      title: "private-example",
      description: "sample",
    });
    const admin = { token, id: auth.id };
    await post(staff + "/list", {}, 403);
    await post(portal + "/list", { token }, 404);
    await post(portal + "/status", { ...auth, status: "closed" }, 404);
    await post(portal + "/case", { ...auth, pin: "bad" }, 403);
    await post(staff + "/assign", { ...admin, recipient: "eva" });
    assert.equal((await post(staff + "/list", { token })).assigned.length, 2);
    await post(staff + "/case", { token: kimToken, id: auth.id }, 403);
    const r = await post(portal + "/message", {
      ...auth,
      text: "hello",
      staff: "true",
    });
    assert.equal(r.messages[0].staff, false);
    assert.ok(!JSON.stringify(r).includes("accessPin"));
    await post(portal + "/acknowledge", auth, 404);
    await post(portal + "/audit", auth, 404);
    await post(portal + "/feedback", { ...auth, text: "invalid" }, 404);
    const pending = await post(staff + "/case", admin);
    assert.equal(
      pending.feedbackDue,
      wb.computeFeedbackDeadline(new Date(pending.ackDue)).toISOString(),
    );
    const ack = await post(staff + "/acknowledge", admin);
    assert.ok(ack.acknowledgedAt);
    assert.equal(
      ack.feedbackDue,
      wb.computeFeedbackDeadline(new Date(ack.acknowledgedAt)).toISOString(),
    );
    assert.equal(
      (await post(staff + "/acknowledge", admin)).acknowledgedAt,
      ack.acknowledgedAt,
    );
    await post(staff + "/message", { ...admin, text: "received" });
    assert.equal((await post(staff + "/case", admin)).feedbackAt, undefined);
    const feedback = await post(staff + "/feedback", {
      ...admin,
      text: "review complete",
    });
    assert.equal(feedback.messages[2].kind, "feedback");
    assert.equal(feedback.feedbackAt, feedback.messages[2].at);
    await post(staff + "/assign", { ...admin, recipient: "kim" });
    await post(staff + "/case", admin, 403);
    await post(staff + "/audit", admin, 403);
    await post(staff + "/assign", { ...admin, recipient: "eva" }, 403);
    const kimCase = { token: kimToken, id: auth.id };
    await post(staff + "/case", kimCase);
    const events = await post(staff + "/audit", kimCase);
    assert.ok(
      events.some(
        (e) =>
          e.actor === "eva" && e.event === "transfer" && e.recipient === "kim",
      ),
    );
    assert.ok(events.some((e) => e.actor === "kim" && e.event === "case"));
    assert.ok(!JSON.stringify(events).includes("review complete"));
    manage("disable", "kim");
    await post(staff + "/case", kimCase, 403);
    await post(staff + "/login", kimLogin, 403);
    assert.deepEqual((await post(staff + "/list", { token })).queue, [
      { id: auth.id, previous: "kim" },
    ]);
    await post(staff + "/assign", { ...admin, recipient: "eva" });
    const now = new Date().toISOString().slice(0, 10);
    const plan = { ...admin, note: "test closure", purgeOn: now };
    await post(staff + "/status", { ...admin, status: "closed" }, 409);
    await post(staff + "/close", { ...plan, token: kimToken }, 403);
    await post(
      portal + "/close",
      { ...auth, ...{ note: plan.note, purgeOn: now } },
      404,
    );
    await post(staff + "/close", { ...plan, purgeOn: "2026-02-30" }, 400);
    await post(staff + "/close", { ...plan, purgeOn: "9999-12-31" }, 400);
    const closed = await post(staff + "/close", plan);
    assert.deepEqual(closed.closure, {
      closedOn: closed.today,
      handler: "eva",
      note: plan.note,
      purgeOn: now,
      recordedAt: closed.closure.recordedAt,
    });
    const privateRemoval = await post(staff + "/redact", {
      ...admin,
      target: "closure-note",
      version: closed.redactionVersions["closure-note"],
      start: "0",
      end: "4",
    });
    assert.equal(privateRemoval.closure.note, "[Uppgift borttagen] closure");
    const reporterView = await post(portal + "/case", auth);
    assert.equal(reporterView.closure, undefined);
    assert.equal(reporterView.redactionVersions, undefined);
    const listing = await post(staff + "/list", { token });
    assert.equal(listing.assigned.find((r) => r.id === auth.id).purgeOn, now);
    assert.equal((await post(portal + "/case", auth)).closure, undefined);
    await post(staff + "/close", plan, 409);
    await post(staff + "/status", { ...admin, status: "under_investigation" });
    assert.equal(
      (await post(staff + "/list", { token })).assigned.find(
        (r) => r.id === auth.id,
      ).purgeOn,
      undefined,
    );

    // Reproduce a case saved as closed by an older server without closure metadata.
    execFileSync(
      process.execPath,
      [
        "-e",
        `
      const vault = require(process.argv[1]);
      const id = process.argv[2];
      const db = new (require("node:sqlite").DatabaseSync)("data/cases.sqlite");
      const { payload } = db.prepare("SELECT payload FROM cases WHERE id=?").get(id);
      const record = vault.open(id, payload);
      record.created = "2024-01-01T12:00:00.000Z";
      record.status = "closed";
      db.prepare("UPDATE cases SET payload=? WHERE id=?").run(vault.seal(id, record), id);
    `,
        require.resolve("../vault"),
        oral.id,
      ],
      { cwd },
    );
    const old = await post(staff + "/case", oralAdmin);
    assert.equal(old.status, "closed");
    assert.equal(old.closure, undefined);
    await post(
      staff + "/close",
      { ...oralAdmin, note: "legacy", purgeOn: now },
      400,
    );
    const registered = await post(staff + "/close", {
      ...oralAdmin,
      note: "legacy",
      closedOn: "2024-02-29",
      purgeOn: "2026-02-28",
    });
    assert.equal(registered.closure.closedOn, "2024-02-29");
    await post(staff + "/close", plan);
    const retain = (...args) =>
      execFileSync(
        process.execPath,
        [require.resolve("../retention-cli"), ...args],
        { cwd, encoding: "utf8", stdio: "pipe" },
      );
    const rejected = (...args) =>
      assert.throws(() => retain(...args), {
        status: 1,
      });
    const future = await post(portal + "/submit", {
      title: "Future",
      description: "sample",
    });
    await post(portal + "/message", { ...future, text: "Backup fixture" });
    await post(staff + "/assign", { token, id: future.id, recipient: "eva" });
    await post(staff + "/close", {
      token,
      id: future.id,
      note: "Keep until next year",
      purgeOn: wb.latestRetentionDate(now),
    });
    const openCase = await post(portal + "/submit", {
      title: "Open",
      description: "sample",
    });
    const stale = JSON.parse(retain("preview"));
    assert.deepEqual(
      stale.cases.map(({ id }) => id).sort(),
      [auth.id, oral.id].sort(),
    );
    await post(staff + "/status", { ...admin, status: "under_investigation" });
    rejected("apply", stale.approval);
    assert.equal(
      (await post(portal + "/case", auth)).status,
      "under_investigation",
    );
    await post(staff + "/close", plan);
    const audit = await post(staff + "/audit", admin);
    assert.equal(audit.filter((e) => e.event === "close").length, 3);
    assert.ok(!JSON.stringify(audit).includes(plan.note));
    await post(staff + "/logout", { token });
    await post(staff + "/case", admin, 403);
    await stop();
    const bytes = fs.readFileSync(file("data/cases.sqlite"));
    for (const s of ["private-example", auth.pin, "received"])
      assert.ok(!bytes.includes(s));
    await start();
    const after = await post(portal + "/case", auth);
    assert.equal(after.status, "closed");
    assert.equal(after.closure, undefined);
    assert.equal(after.messages[1].text, "received");
    assert.equal(after.messages[2].text, "review complete");
    assert.ok(after.acknowledgedAt);
    await post(portal + "/message", { ...auth, text: "late" }, 409);
    await stop();
    const backup = fs.readFileSync(file("data/cases.sqlite"));
    await start();
    const preview = JSON.parse(retain("preview"));
    rejected("init");
    assert.equal(JSON.parse(retain("apply", preview.approval)).deleted, 2);
    rejected("apply", preview.approval);
    assert.equal(JSON.parse(retain("preview")).count, 0);
    await post(portal + "/case", auth, 403);
    await post(portal + "/case", openCase);
    await stop();
    const register = fs.readFileSync(file("retention/deletions.sqlite"));
    assert.ok(!register.includes(auth.id));
    assert.ok(!register.includes(oral.id));

    // Restore the database, current deletion register and original key into a fresh installation.
    const restoredDir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-restore-"));
    try {
      for (const directory of ["data", "retention", "secrets"])
        fs.mkdirSync(path.join(restoredDir, directory));
      for (const name of [
        "data/cases.sqlite",
        "retention/deletions.sqlite",
        "secrets/key",
      ])
        fs.copyFileSync(file(name), path.join(restoredDir, name));
      await start("", restoredDir);
      await post(portal + "/case", auth, 403);
      await post(portal + "/case", oral, 403);
      const restored = await post(portal + "/case", future);
      assert.equal(restored.status, "closed");
      assert.equal(restored.messages[0].text, "Backup fixture");
      assert.equal((await post(portal + "/case", openCase)).status, "open");
    } finally {
      await stop();
      fs.rmSync(restoredDir, { recursive: true, force: true });
    }

    // Restore only the old case database, leaving the current deletion register in place.
    fs.writeFileSync(file("data/cases.sqlite"), backup);
    const registerPath = file("retention/deletions.sqlite");
    fs.renameSync(registerPath, registerPath + ".saved");
    assert.throws(
      () =>
        execFileSync(process.execPath, [require.resolve("../server")], {
          cwd,
          encoding: "utf8",
          stdio: "pipe",
        }),
      /Deletion register missing/,
    );
    fs.renameSync(registerPath + ".saved", registerPath);
    await start();
    await post(portal + "/case", auth, 403);
    await post(portal + "/case", oral, 403);
    assert.equal((await post(portal + "/case", future)).status, "closed");
    assert.equal((await post(portal + "/case", openCase)).status, "open");
    await stop();
    const counts = execFileSync(
      process.execPath,
      [
        "-e",
        `
      const db = new (require("node:sqlite").DatabaseSync)("data/cases.sqlite");
      const [a, b] = process.argv.slice(1);
      console.log(JSON.stringify(["cases", "assignments", "case_audit", "case_files"].map((table) =>
        db.prepare("SELECT COUNT(*) AS count FROM " + table +
          " WHERE " + (table === "cases" ? "id" : "case_id") + " IN (?, ?)").get(a,b).count
      )));
    `,
        auth.id,
        oral.id,
      ],
      { cwd, encoding: "utf8" },
    );
    assert.deepEqual(JSON.parse(counts), [0, 0, 0, 0]);

    // Back up case data before targeted removals. Store no original text in the register.
    const msg =
      "Raden sparas.\r\n🙂 Hemlig uppgift X. Andra uppgiften Y. Slut.";
    await start();
    await post(portal + "/message", { ...openCase, text: msg });
    await stop();
    const beforeRedactions = fs.readFileSync(file("data/cases.sqlite"));
    const editor = JSON.parse(manage("add", "redactor", "dispatcher"));
    const other = JSON.parse(manage("add", "observer"));
    await start();
    const editorToken = (
      await post(staff + "/login", login("redactor", editor))
    ).token;
    const otherToken = (await post(staff + "/login", login("observer", other)))
      .token;
    await post(staff + "/assign", {
      token: editorToken,
      id: openCase.id,
      recipient: "redactor",
    });
    const owned = { token: editorToken, id: openCase.id };
    const initial = await post(staff + "/case", owned);
    const target = "message:0";
    const version = initial.redactionVersions[target];
    const remove = (value, text, secret) => ({
      ...owned,
      target,
      version: value,
      start: String(text.indexOf(secret)),
      end: String(text.indexOf(secret) + secret.length),
    });
    const firstRedaction = remove(version, msg, "Hemlig uppgift X");
    await post(portal + "/redact", { ...firstRedaction, ...openCase }, 404);
    await post(
      staff + "/redact",
      { ...firstRedaction, token: otherToken },
      403,
    );
    await post(
      staff + "/redact",
      { ...firstRedaction, target: "message:99" },
      400,
    );
    await post(
      staff + "/redact",
      {
        ...firstRedaction,
        start: String(msg.indexOf("🙂")),
        end: String(msg.indexOf("🙂") + 1),
      },
      400,
    );
    const partial = await post(staff + "/redact", firstRedaction);
    assert.equal(
      partial.messages[0].text,
      msg.replace("Hemlig uppgift X", "[Uppgift borttagen]"),
    );
    await post(staff + "/redact", firstRedaction, 409);
    const complete = await post(
      staff + "/redact",
      remove(
        partial.redactionVersions[target],
        partial.messages[0].text,
        "Andra uppgiften Y",
      ),
    );
    const expected = msg
      .replace("Hemlig uppgift X", "[Uppgift borttagen]")
      .replace("Andra uppgiften Y", "[Uppgift borttagen]");
    assert.equal(complete.messages[0].text, expected);
    await post(staff + "/redact", {
      ...owned,
      target: "title",
      version: complete.redactionVersions.title,
      start: "0",
      end: "4",
    });
    const cleaned = await post(portal + "/case", openCase);
    assert.equal(cleaned.title, "[Uppgift borttagen]");
    assert.equal(cleaned.messages[0].text, expected);
    assert.equal(cleaned.redactionVersions, undefined);
    const history = await post(staff + "/audit", owned);
    assert.equal(history.filter((evt) => evt.event === "redact").length, 3);
    assert.ok(!JSON.stringify(history).includes("Hemlig uppgift X"));
    await stop();
    const redactionRegister = fs.readFileSync(
      file("retention/deletions.sqlite"),
    );
    assert.ok(!redactionRegister.includes("Hemlig uppgift X"));
    assert.ok(!redactionRegister.includes("Andra uppgiften Y"));
    fs.writeFileSync(file("data/cases.sqlite"), beforeRedactions);
    await start();
    const recovered = await post(portal + "/case", openCase);
    assert.equal(recovered.title, cleaned.title);
    assert.equal(recovered.messages[0].text, expected);
    await stop();

    // Move the future test case's deletion date forward in the fixture.
    const makeDue = (id) =>
      execFileSync(
        process.execPath,
        [
          "-e",
          `
        const vault = require(process.argv[1]);
        const id = process.argv[2];
        const db = new (require("node:sqlite").DatabaseSync)("data/cases.sqlite");
        const row = db.prepare("SELECT payload FROM cases WHERE id=?").get(id);
        const record = vault.open(id, row.payload);
        record.status = "closed";
        record.closure = { purgeOn: process.argv[3], recordedAt: new Date().toISOString() };
        db.prepare("UPDATE cases SET payload=? WHERE id=?").run(vault.seal(id, record), id);
      `,
          require.resolve("../vault"),
          id,
          now,
        ],
        { cwd, stdio: "pipe" },
      );
    const runScheduleAt = (hour, time) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [
            "-e",
            `
        const retention = require(process.argv[1]);
        retention.connect();
        console.log(JSON.stringify(retention.runScheduled(Number(process.argv[2]), new Date(process.argv[3]))));
      `,
            require.resolve("../retention"),
            String(hour),
            time,
          ],
          { cwd, encoding: "utf8", stdio: "pipe" },
        ),
      );

    makeDue(future.id);
    assert.equal(runScheduleAt(3, now + "T02:59:59Z"), null);
    assert.equal(JSON.parse(retain("preview")).count, 1);
    await start("00");
    await post(portal + "/case", future, 403);
    await post(portal + "/case", openCase);
    await stop();

    // A restart in the same UTC day must not delete a newly eligible case.
    makeDue(openCase.id);
    await start("00");
    assert.equal((await post(portal + "/case", openCase)).status, "closed");
    await stop();
    const tomorrow = new Date(Date.parse(now) + 86_400_000)
      .toISOString()
      .slice(0, 10);
    assert.deepEqual(runScheduleAt(3, tomorrow + "T03:00:00Z"), {
      cutoff: tomorrow,
      deleted: 1,
    });
    assert.equal(runScheduleAt(3, tomorrow + "T18:00:00Z"), null);
    const remaining = execFileSync(
      process.execPath,
      [
        "-e",
        `
      const db = new (require("node:sqlite").DatabaseSync)("retention/deletions.sqlite");
      console.log(db.prepare("SELECT COUNT(*) AS count FROM redactions").get().count);
    `,
      ],
      { cwd, encoding: "utf8" },
    );
    assert.equal(Number(remaining), 0);
  },
);
