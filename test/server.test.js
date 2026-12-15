const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const os = require("node:os");
const path = require("node:path");
const wb = require("../core");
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
test(
  "submit, isolate, exchange messages, close and restart",
  { timeout: 15000 },
  async (t) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "wb-"));
    const file = (name) => path.join(cwd, name);
    execFileSync(process.execPath, [require.resolve("../setup")], { cwd });
    const token = fs.readFileSync(file("secrets/admin"), "utf8").trim();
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
    async function start() {
      child = spawn(process.execPath, [require.resolve("../server")], {
        cwd,
        env: {
          ...process.env,
          HOST: "127.0.0.1",
          PUBLIC_PORT: "0",
          ADMIN_PORT: "0",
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
    assert.equal((await fetch(portal + "/secrets/key")).status, 404);
    await post(portal + "/submit", { title: "x" }, 400);
    const oral = await post(portal + "/submit", {
      title: "meeting",
      type: "oral",
    });
    const oralAdmin = { token, id: oral.id };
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
    assert.equal((await post(staff + "/list", { token })).length, 2);
    const r = await post(portal + "/message", {
      ...auth,
      text: "hello",
      staff: "true",
    });
    assert.equal(r.messages[0].staff, false);
    assert.ok(!JSON.stringify(r).includes("accessPin"));
    await post(portal + "/acknowledge", auth, 404);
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
    await post(staff + "/status", { ...admin, status: "closed" });
    await stop();
    const bytes = fs.readFileSync(file("data/cases.sqlite"));
    for (const s of ["private-example", auth.pin, "received"])
      assert.ok(!bytes.includes(s));
    await start();
    const after = await post(portal + "/case", auth);
    assert.equal(after.status, "closed");
    assert.equal(after.messages[1].text, "received");
    assert.equal(after.messages[2].text, "review complete");
    assert.ok(after.acknowledgedAt);
    await post(portal + "/message", { ...auth, text: "late" }, 409);
  },
);
