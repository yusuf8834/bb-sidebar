import { beforeEach, expect, it, vi } from "vitest";
import { deferred } from "./test-fixtures";
import { EMPTY_RECLAIM, type ReclaimSummary } from "./reclaim";
import { confirmShelved } from "./shelved-toast";

const toastMocks = vi.hoisted(() => ({ message: vi.fn(), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMocks }));

const KEPT = { ...EMPTY_RECLAIM, keptTerminals: 2 };
const describeWith = (reminder: string | undefined) => reminder;

beforeEach(() => {
  toastMocks.success.mockReset();
  toastMocks.success.mockReturnValue(7);
});

const options = (call: number) => toastMocks.success.mock.calls[call]![1];

it("says what is known at once in a single toast", async () => {
  await confirmShelved("Thread parked", { describe: describeWith }, KEPT);
  await confirmShelved("Thread parked", { describe: describeWith }, EMPTY_RECLAIM);
  expect(toastMocks.success).toHaveBeenCalledTimes(2);
  expect(options(0)).toMatchObject({ description: "2 terminals left running", duration: 10_000 });
  expect(options(1).description).toBeUndefined();
  expect(options(1).duration).toBeUndefined();
});

it("confirms before the clean-up is done, then adds the reminder to the same toast", async () => {
  const reclaim = deferred<ReclaimSummary>();
  const onClick = vi.fn();
  const done = confirmShelved(
    "Thread settled",
    { describe: describeWith, action: { label: "Undo", onClick } },
    reclaim.promise,
  );
  expect(toastMocks.success).toHaveBeenCalledExactlyOnceWith("Thread settled", expect.anything());
  expect(options(0)).toMatchObject({ description: undefined, action: { label: "Undo" } });
  reclaim.resolve(KEPT);
  await done;
  expect(toastMocks.success).toHaveBeenCalledTimes(2);
  expect(options(1)).toMatchObject({
    id: 7,
    description: "2 terminals left running",
    action: { label: "Undo", onClick },
  });
});

it("lets a bare confirmation go after the usual time once the clean-up had nothing to report", async () => {
  const done = confirmShelved("Thread settled", { describe: describeWith }, Promise.resolve(EMPTY_RECLAIM));
  expect(options(0).duration).toBe(10_000);
  await done;
  expect(options(1)).toMatchObject({ id: 7, description: undefined, duration: undefined });
});

it("does not bring back an expired toast when the clean-up had nothing to report", async () => {
  const done = confirmShelved("Thread settled", { describe: describeWith }, Promise.resolve(EMPTY_RECLAIM));
  options(0).onAutoClose();
  await done;
  expect(toastMocks.success).toHaveBeenCalledTimes(1);
});

it("does not report on a move that a newer one replaced", async () => {
  const reclaim = deferred<ReclaimSummary>();
  const done = confirmShelved("Thread settled", { describe: describeWith, isCurrent: () => false }, reclaim.promise);
  options(0).onAutoClose();
  reclaim.resolve(KEPT);
  await done;
  expect(toastMocks.success).toHaveBeenCalledTimes(1);
});

it.each(["dismissed", "answered with Undo"])("does not bring back a toast that was %s", async (how) => {
  const reclaim = deferred<ReclaimSummary>();
  const onClick = vi.fn();
  const done = confirmShelved(
    "Thread settled",
    { describe: describeWith, action: { label: "Undo", onClick } },
    reclaim.promise,
  );
  if (how === "dismissed") options(0).onDismiss();
  else {
    options(0).action.onClick();
    expect(onClick).toHaveBeenCalledTimes(1);
  }
  reclaim.resolve(KEPT);
  await done;
  expect(toastMocks.success).toHaveBeenCalledTimes(1);
});

it("still shows a late reminder after the first toast timed out", async () => {
  const reclaim = deferred<ReclaimSummary>();
  const done = confirmShelved("Thread settled", { describe: describeWith }, reclaim.promise);
  options(0).onAutoClose();
  reclaim.resolve(KEPT);
  await done;
  expect(options(1)).toMatchObject({ description: "2 terminals left running" });
  expect(options(1)).not.toHaveProperty("id");
});
