import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { verifyRaces } from "./races.mjs";

// Run exclusively in the isolated GitHub-hosted database job, after pgTAP.
assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.env.FIXTURE_RUNNER, "github-hosted");
const config = await readFile("supabase/config.toml", "utf8");
const project = config.match(/^project_id\s*=\s*"([a-zA-Z0-9._-]+)"/m)?.[1];
assert.ok(project);
const container = "supabase_db_" + project;
assert.equal(
  execFileSync("docker", ["context", "show"], { encoding: "utf8" }).trim(),
  "default",
);
assert.ok(!process.env.DOCKER_HOST);
function session() {
  const child = spawn(
    "docker",
    [
      "exec",
      "-i",
      container,
      "psql",
      "-X",
      "-qAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { timeout: 35000 },
  );
  let result = "";
  child.stdout.on("data", (chunk) => {
    result += chunk;
  });
  child.stderr.pipe(process.stderr, { end: false });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve(result.trim()) : reject(Error("psql exit " + code)),
    );
  });
  child.stdin.write(
    "set statement_timeout='20s';set idle_in_transaction_session_timeout='25s';\n",
  );
  return { input: child.stdin, done };
}
function query(statement) {
  const s = session();
  s.input.end(statement + "\n");
  return s.done;
}
assert.equal(await query("select count(*) from public.orders;"), "0");
await query(await readFile("supabase/fixtures/catalog.local.sql", "utf8"));
async function until(sql, expected) {
  for (let n = 0; n < 50; n++) {
    if ((await query(sql)) === expected) return;
    await delay(80);
  }
  throw Error("Did not observe concurrent database lock wait");
}
async function pair(a, b) {
  const gate = session();
  gate.done.catch(() => {});
  let pending;
  try {
    gate.input.write(
      "set application_name='fixture_gate';begin;lock table public.stock_balances in exclusive mode;\n",
    );
    await until(
      "select count(*) from pg_stat_activity where application_name='fixture_gate' and state='idle in transaction';",
      "1",
    );
    pending = Promise.all(
      [a, b].map((s) => query("set application_name='fixture_buyer';" + s)),
    );
    pending.catch(() => {});
    // A repeated request can wait on the cart while the first waits on inventory.
    await until(
      "select count(*) from pg_stat_activity where application_name='fixture_buyer' and state='active' and wait_event_type='Lock';",
      "2",
    );
  } finally {
    gate.input.end("rollback;\n");
    await gate.done;
  }
  return pending;
}
await verifyRaces(query, pair);
console.log(
  "PASS native two-session last unit, duplicate COD submission and final coupon use",
);
