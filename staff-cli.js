const { db, provision } = require("./staff");

async function main() {
  const [action, username, role, ...extra] = process.argv.slice(2);
  if (extra.length || !/^[a-z][a-z0-9._-]{2,39}$/.test(username ?? "")) {
    throw Error(
      "Usage: node staff-cli.js add USER [dispatcher] | rotate USER | disable USER",
    );
  }
  if (action === "add" && (role === undefined || role === "dispatcher")) {
    console.log(
      JSON.stringify(await provision(username, role === "dispatcher"), null, 2),
    );
  } else if (action === "rotate" && role === undefined) {
    console.log(
      JSON.stringify(await provision(username, false, true), null, 2),
    );
  } else if (action === "disable" && role === undefined) {
    const result = db
      .prepare("UPDATE staff SET disabled=1 WHERE username=?")
      .run(username);
    if (!result.changes) throw Error("User not found");
    console.log("Account disabled");
  } else {
    throw Error(
      "Usage: node staff-cli.js add USER [dispatcher] | rotate USER | disable USER",
    );
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
