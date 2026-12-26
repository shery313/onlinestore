import { expect, test, vi } from "vitest";
import { runBatch } from "../../src/modules/notifications/worker";
const event_id = "00000000-0000-4000-8000-000000000011";
const lease = "00000000-0000-4000-8000-000000000012";
const job = {
  status: "leased",
  event_type: "order.created.v1",
  event_id,
  lease,
  attempt: 1,
};
const report = { published: 1, failed: 0, exhausted: 0 };
test("stop at the configured limit and only log safe fields", async () => {
  const log = vi.fn(),
    rpc = vi
      .fn()
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce({ ...job, private: "private input" })
      .mockResolvedValueOnce("completed");
  const result = await runBatch({ rpc, log, limit: 1 });
  expect(result.errors).toBe(0);
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(rpc).toHaveBeenLastCalledWith("finish_event", {
    event_key: event_id,
    lease,
    outcome: "confirmation",
  });
  const logs = JSON.stringify(log.mock.calls);
  expect(logs).toContain(event_id);
  expect(logs).not.toContain(lease);
  expect(logs).not.toContain("private input");
});
test.each([0, 1.5, 51])("reject invalid worker limit %s", async (limit) => {
  const rpc = vi.fn();
  await expect(runBatch({ rpc, log: vi.fn(), limit })).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
});
test("an unavailable dispatcher does not prevent draining earlier jobs", async () => {
  const log = vi.fn(),
    rpc = vi
      .fn()
      .mockRejectedValueOnce(new Error("secret"))
      .mockResolvedValueOnce(job)
      .mockResolvedValueOnce("completed")
      .mockResolvedValueOnce(null);
  expect((await runBatch({ rpc, log })).errors).toBe(1);
  expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  expect(rpc).toHaveBeenCalledTimes(4);
});
test("ambiguous acknowledgement stops the loop and leaves redelivery to the lease", async () => {
  const rpc = vi
    .fn()
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce(job)
    .mockRejectedValueOnce(new Error("lost response"));
  expect((await runBatch({ rpc, log: vi.fn() })).errors).toBe(1);
  expect(rpc).toHaveBeenCalledTimes(3);
});
test("adapter sees the same idempotency key after redelivery", async () => {
  const prepare = vi
    .fn()
    .mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce("confirmation");
  const rpc = vi
    .fn()
    .mockResolvedValueOnce(report)
    .mockResolvedValueOnce(job)
    .mockResolvedValueOnce("retry")
    .mockResolvedValueOnce({ ...job, attempt: 2, lease: crypto.randomUUID() })
    .mockResolvedValueOnce("completed");
  await runBatch({ limit: 2, rpc, log: vi.fn(), adapter: { prepare } });
  expect(prepare.mock.calls[0]).toEqual([
    "order.created.v1",
    "notifications.v1:" + event_id,
  ]);
  expect(prepare.mock.calls[1]).toEqual(prepare.mock.calls[0]);
});
test("quarantined or invalid payloads never invoke the adapter", async () => {
  const prepare = vi.fn(),
    rpc = vi
      .fn()
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce({ status: "quarantined" })
      .mockResolvedValueOnce({ ...job, lease: null });
  expect(
    (await runBatch({ rpc, log: vi.fn(), adapter: { prepare } })).errors,
  ).toBe(2);
  expect(prepare).not.toHaveBeenCalled();
});
