const retention = require("./retention");

function main() {
  const [action, approval, ...extra] = process.argv.slice(2);
  if (extra.length) throw Error("Unexpected extra arguments");
  if (action === "init" && approval === undefined) {
    retention.initialize();
    console.log("Created deletion register");
  } else if (action === "preview" && approval === undefined) {
    retention.connect();
    console.log(JSON.stringify(retention.preview(), null, 2));
  } else if (action === "apply" && /^[a-f0-9]{64}$/.test(approval)) {
    retention.connect();
    console.log(JSON.stringify(retention.apply(approval)));
  } else {
    throw Error("Usage: node retention-cli.js init | preview | apply APPROVAL");
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
