const fs = require("node:fs");
const { randomBytes } = require("node:crypto");
fs.mkdirSync("secrets", { recursive: true, mode: 0o700 });
fs.mkdirSync("data", { recursive: true, mode: 0o700 });
if (
  [
    "data/cases.sqlite",
    "secrets/key",
    "secrets/admin",
    "retention/deletions.sqlite",
  ].some((p) => fs.existsSync(p))
)
  throw Error("Existing installation. Refusing to replace secrets.");
fs.writeFileSync("secrets/key", randomBytes(32).toString("hex") + "\n", {
  mode: 0o600,
  flag: "wx",
});
console.log("Created secrets/key. Keep it private and back it up separately.");
require("./retention").initialize();
