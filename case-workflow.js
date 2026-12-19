const crypto = require("node:crypto");
const wb = require("./core");
const { db } = require("./staff");
const vault = require("./vault");

function check(ok, status = 400) {
  if (!ok) throw Object.assign(Error(), { status });
}

const oralPaths = [
  "/meeting-propose",
  "/meeting-answer",
  "/protocol-share",
  "/protocol-review",
];
const publicOralPaths = ["/meeting-answer", "/protocol-review"];
const filePaths = ["/file-upload", "/file-download"];
const fileLimit = 512 * 1024;
const fileBodyLimit = Math.ceil(fileLimit / 3) * 4 + 4096;
const attachmentBudget = Number(process.env.ATTACHMENT_BUDGET_BYTES ?? 64 * 1024 * 1024);
if (!Number.isSafeInteger(attachmentBudget) || attachmentBudget < 1)
  throw Error("ATTACHMENT_BUDGET_BYTES must be a positive integer");

function changeOralReport(path, record, body, staff) {
  check(record.type === "oral" && record.status !== "closed", 409);
  const now = new Date();
  const at = now.toISOString();
  if (path === "/meeting-propose") {
    check(staff, 403);
    check((record.meeting?.id ?? "") === body.revision, 409);
    check(
      typeof body.time === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(body.time),
    );
    const time = new Date(body.time);
    check(time > now && time.toISOString() === body.time);
    check(["in-person", "phone"].includes(body.mode));
    record.meeting = {
      id: crypto.randomUUID(),
      time: body.time,
      mode: body.mode,
      instructions: wb.validateMessageText(body.instructions),
      state: "proposed",
      at,
    };
  }
  if (path === "/meeting-answer") {
    const meeting = record.meeting;
    check(!staff, 403);
    check(
      meeting?.id === body.revision &&
        meeting?.state === "proposed" &&
        new Date(meeting.time) > now,
      409,
    );
    check(["accepted", "alternative"].includes(body.answer));
    meeting.state = body.answer;
    meeting.answeredAt = at;
  }
  if (path === "/protocol-share") {
    check(staff, 403);
    check(
      !record.protocol || record.protocol.state === "correction-requested",
      409,
    );
    check((record.protocol?.id ?? "") === body.revision, 409);
    record.protocol = {
      id: crypto.randomUUID(),
      text: wb.validateCaseDescription(body.text),
      state: "review",
      at,
    };
  }
  if (path === "/protocol-review") {
    const protocol = record.protocol;
    check(!staff, 403);
    check(protocol?.id === body.revision && protocol?.state === "review", 409);
    check(["approved", "correction-requested"].includes(body.answer));
    if (body.answer === "correction-requested") {
      protocol.correction = wb.validateMessageText(body.correction);
    }
    protocol.state = body.answer;
    protocol.reviewedAt = at;
  }
}

function fileList(id) {
  return db
    .prepare(
      "SELECT file_id, metadata FROM case_files WHERE case_id=? ORDER BY rowid",
    )
    .all(id)
    .map(({ file_id, metadata }) => ({
      id: file_id,
      ...vault.open("file-meta:" + id + ":" + file_id, metadata),
    }));
}

function validFile(extension, bytes) {
  if (extension === "pdf")
    return bytes.subarray(0, 5).equals(Buffer.from("%PDF-"));
  if (extension === "png")
    return bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (extension === "jpg" || extension === "jpeg") {
    return bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"));
  }
  if (extension === "txt") {
    try {
      return !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      );
    } catch {
      return false;
    }
  }
  return false;
}

function upload(record, body, staff) {
  check(record.status !== "closed", 409);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  check(
    name.length > 0 &&
      name.length <= 120 &&
      !/[\\/\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name),
  );
  const encoded = body.data;
  check(
    typeof encoded === "string" &&
      encoded.length <= Math.ceil(fileLimit / 3) * 4,
    413,
  );
  const bytes = Buffer.from(encoded, "base64");
  check(bytes.length && bytes.length <= fileLimit, 413);
  check(bytes.toString("base64") === encoded);
  check(validFile(name.split(".").pop().toLowerCase(), bytes), 415);
  const { count } = db
    .prepare("SELECT COUNT(*) AS count FROM case_files WHERE case_id=?")
    .get(record.id);
  check(count < 3, 409);
  const id = crypto.randomUUID();
  const meta = vault.seal("file-meta:" + record.id + ":" + id, {
    name,
    size: bytes.length,
    staff,
    at: new Date().toISOString(),
  });
  const payload = vault.seal("file-data:" + record.id + ":" + id, encoded);
  const { used } = db
    .prepare("SELECT COALESCE(SUM(length(payload)), 0) AS used FROM case_files")
    .get();
  check(used + payload.length <= attachmentBudget, 507);
  db.prepare("INSERT INTO case_files VALUES (?, ?, ?, ?)").run(
    record.id,
    id,
    meta,
    payload,
  );
}

function download(record, id) {
  check(typeof id === "string" && /^[a-f0-9-]{36}$/.test(id));
  const row = db
    .prepare(
      "SELECT metadata, payload FROM case_files WHERE case_id=? AND file_id=?",
    )
    .get(record.id, id);
  check(row, 404);
  const { name } = vault.open(
    "file-meta:" + record.id + ":" + id,
    row.metadata,
  );
  return {
    name,
    data: vault.open("file-data:" + record.id + ":" + id, row.payload),
  };
}

function reminders(owned, unassigned, now = Date.now()) {
  const soon = now + 7 * 86400000;
  let acknowledgement = 0,
    feedback = 0;
  for (const record of owned) {
    if (record.status === "closed") continue;
    const ack = wb.computeAcknowledgementDeadline(new Date(record.created));
    if (
      !record.acknowledgedAt &&
      !record.acknowledgementOmission &&
      ack <= soon
    )
      acknowledgement++;
    if (record.feedbackAt || record.acknowledgementOmission === "declined")
      continue;
    const due = wb.computeFeedbackDeadline(
      record.acknowledgedAt ? new Date(record.acknowledgedAt) : ack,
    );
    if (due <= soon) feedback++;
  }
  return { unassigned, acknowledgement, feedback };
}

module.exports = {
  changeOralReport,
  publicOralPaths,
  oralPaths,
  filePaths,
  fileBodyLimit,
  fileList,
  upload,
  download,
  reminders,
};
