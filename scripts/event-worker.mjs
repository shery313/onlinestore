import { createClient } from "@supabase/supabase-js";
import { runBatch } from "../src/modules/notifications/worker.ts";

import { incident } from "../src/lib/observability/telemetry.ts";
import { signals, evaluate } from "../src/modules/notifications/signals.ts";
const check = process.argv.includes("--check");
const requestId = crypto.randomUUID();
const log = (record) =>
  console.log(JSON.stringify({ ...record, at: new Date().toISOString() }));
try {
  const url = new URL(process.env.WORKER_SUPABASE_URL ?? "about:blank");
  const key = process.env.WORKER_SUPABASE_KEY;
  if (
    !key ||
    url.origin !== process.env.WORKER_SUPABASE_URL ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw new Error("configuration");
  const client = createClient(url.origin, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { "x-request-id": requestId },
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        }),
    },
  });
  const rpc = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error("worker RPC failed");
    return data;
  };
  if (check) {
    const data = signals.parse(await rpc("check_worker", {}));
    const codes = evaluate(data);
    log({
      action: "worker_check",
      level: codes.length ? "error" : "info",
      requestId,
      alerts: codes.length,
      oldestSeconds: data.oldest_seconds,
    });
    await Promise.all(codes.map((code) => incident("worker", code, requestId)));
    if (codes.length) process.exitCode = 1;
  } else {
    const result = await runBatch({
      log,
      limit: Number(process.env.WORKER_BATCH_SIZE ?? 10),
      rpc,
      run: requestId,
    });
    await rpc("report_worker_run", {
      run_key: result.run,
      error_count: result.errors,
    });
    if (result.errors) {
      await incident("worker", "worker_failed", result.run);
      process.exitCode = 1;
    }
  }
} catch {
  await incident(
    "worker",
    check ? "monitor_unavailable" : "worker_unavailable",
    requestId,
  );
  process.exitCode = 1;
}
