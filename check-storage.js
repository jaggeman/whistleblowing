const fs = require("node:fs");

const minimumMiB = Number(process.env.MIN_FREE_MIB ?? 1024);
if (!Number.isSafeInteger(minimumMiB) || minimumMiB < 0) {
  console.error("MIN_FREE_MIB must be a non-negative integer");
  process.exitCode = 1;
} else {
  const mib = 1024n * 1024n;
  const displayMiB = (bytes) => `${(Number(bytes) / Number(mib)).toFixed(1)} MiB`;
  const minimum = BigInt(minimumMiB) * mib;
  let ok = true;
  for (const [directory, database] of [
    ["data", "data/cases.sqlite"],
    ["retention", "retention/deletions.sqlite"],
  ]) {
    try {
      const size = fs.statSync(database, { bigint: true }).size;
      const disk = fs.statfsSync(directory, { bigint: true });
      const free = disk.bavail * disk.bsize;
      console.log(`${database}: ${displayMiB(size)}; ${directory} free: ${displayMiB(free)}`);
      if (free < minimum) {
        console.error(`${directory}: less than ${minimumMiB} MiB free`);
        ok = false;
      }
    } catch (error) {
      console.error(`${database}: ${error.code || "unavailable"}`);
      ok = false;
    }
  }
  if (!fs.existsSync("secrets/key")) {
    console.error("secrets/key: missing");
    ok = false;
  }
  process.exitCode = ok ? 0 : 1;
}
