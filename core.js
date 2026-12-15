const crypto = require("crypto");
const MAX_CASE_TITLE_LEN = 200;
const MAX_CASE_DESCRIPTION_LEN = 5000;

function validateCaseTitle(raw) {
  const title = String(raw == null ? "" : raw).trim();
  if (!title) throw badArg("Title is required.");
  if (title.length > MAX_CASE_TITLE_LEN) {
    throw badArg(`Title is too long (max ${MAX_CASE_TITLE_LEN} characters).`);
  }
  return title;
}

function validateCaseDescription(raw, optional) {
  const description = String(raw == null ? "" : raw).trim();
  if (!optional && !description) throw badArg("Description is required.");
  if (description.length > MAX_CASE_DESCRIPTION_LEN) {
    throw badArg(
      `Description is too long (max ${MAX_CASE_DESCRIPTION_LEN} characters).`,
    );
  }
  return description;
}
const REPORT_TYPES = ["written", "oral"];
function validateReportType(raw) {
  const rt = String(raw || "written").trim();
  return REPORT_TYPES.includes(rt) ? rt : "written";
}
const FEEDBACK_DEADLINE_MONTHS = 3;
function computeFeedbackDeadline(referenceDate) {
  if (!referenceDate || isNaN(referenceDate.getTime())) return null;
  const d = new Date(referenceDate.getTime());
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + FEEDBACK_DEADLINE_MONTHS + 1, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return d;
}
function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function latestRetentionDate(closedOn) {
  const end = new Date(closedOn);
  const day = end.getUTCDate();
  end.setUTCFullYear(end.getUTCFullYear() + 2, end.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, end.getUTCDate()));
  return end.toISOString().slice(0, 10);
}

const ACKNOWLEDGEMENT_DEADLINE_DAYS = 7;
function computeAcknowledgementDeadline(createdAtDate) {
  if (!createdAtDate || isNaN(createdAtDate.getTime())) return null;
  const d = new Date(createdAtDate.getTime());
  d.setUTCDate(d.getUTCDate() + ACKNOWLEDGEMENT_DEADLINE_DAYS);
  return d;
}
function badArg(message) {
  const e = new Error(message);
  e.code = "invalid-argument";
  return e;
}
function normalizeAccessPin(raw) {
  return String(raw == null ? "" : raw)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}
const ACCESS_PIN_KDF = "scrypt-n16384-r8-p1";
const ACCESS_PIN_SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const ACCESS_PIN_HASH_BYTES = 32;
const ACCESS_PIN_SALT_BYTES = 16;
// Salt for the dummy evaluation on a document with no usable credential (or
// no document at all), so "unknown case" and "wrong PIN" cost the same.
const DUMMY_PIN_SALT = Buffer.alloc(ACCESS_PIN_SALT_BYTES, 0x5a);

function scryptPin(pin, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      pin,
      salt,
      ACCESS_PIN_HASH_BYTES,
      ACCESS_PIN_SCRYPT,
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

// hashAccessPin — the fields to store for a PIN. Always a fresh salt.
async function hashAccessPin(pin) {
  const salt = crypto.randomBytes(ACCESS_PIN_SALT_BYTES);
  const key = await scryptPin(normalizeAccessPin(pin), salt);
  return {
    accessPinHash: key.toString("hex"),
    accessPinSalt: salt.toString("hex"),
    accessPinKdf: ACCESS_PIN_KDF,
  };
}

function hasPinHash(stored) {
  return !!(
    stored &&
    (stored.accessPinHash || stored.accessPinSalt || stored.accessPinKdf)
  );
}

// verifyAccessPin — THE check for every pin-gated path. `stored` is the case
// document's data (or null). Returns { match, needsMigration }; never throws
// for bad input.
async function verifyAccessPin(stored, candidatePin) {
  const candidate = normalizeAccessPin(candidatePin);
  const rec = stored || {};
  if (hasPinHash(rec)) {
    const hashHex = String(rec.accessPinHash || "");
    const saltHex = String(rec.accessPinSalt || "");
    const wellFormed =
      rec.accessPinKdf === ACCESS_PIN_KDF &&
      /^[0-9a-f]{64}$/.test(hashHex) &&
      /^[0-9a-f]{32}$/.test(saltHex);
    const salt = wellFormed ? Buffer.from(saltHex, "hex") : DUMMY_PIN_SALT;
    const derived = await scryptPin(candidate, salt);
    const expected = wellFormed
      ? Buffer.from(hashHex, "hex")
      : Buffer.alloc(ACCESS_PIN_HASH_BYTES);
    const equal = crypto.timingSafeEqual(derived, expected);
    return { match: equal && wellFormed && candidate.length > 0 };
  }
  await scryptPin(candidate, DUMMY_PIN_SALT);
  return { match: false };
}
const MAX_MESSAGE_TEXT_LEN = 3000;
function validateMessageText(raw) {
  const text = String(raw == null ? "" : raw).trim();
  if (!text) throw badArg("Message text is required.");
  if (text.length > MAX_MESSAGE_TEXT_LEN) {
    throw badArg(
      `Message is too long (max ${MAX_MESSAGE_TEXT_LEN} characters).`,
    );
  }
  return text;
}
const CASE_STATUSES = ["open", "under_investigation", "resolved", "closed"];
module.exports = {
  validateCaseTitle,
  validateCaseDescription,
  validateReportType,
  computeFeedbackDeadline,
  isCalendarDate,
  latestRetentionDate,
  computeAcknowledgementDeadline,
  hashAccessPin,
  verifyAccessPin,
  validateMessageText,
  CASE_STATUSES,
};
