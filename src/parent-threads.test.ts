import { describe, expect, it } from "vitest";
import { parentCandidates } from "./parent-threads";

const thread = (id: string, projectId: string, parentThreadId: string | null = null, isArchived = false) => ({
  id,
  projectId,
  parentThreadId,
  isArchived,
});

describe("parent candidates", () => {
  it("offers threads from other projects", () => {
    const threads = [thread("a", "p1"), thread("b", "p1"), thread("c", "p2")];
    expect(parentCandidates(threads, threads[0]).map((candidate) => candidate.id)).toEqual(["b", "c"]);
  });

  it("excludes descendants across projects", () => {
    const threads = [thread("a", "p1"), thread("b", "p2", "a"), thread("c", "p1", "b"), thread("d", "p2")];
    expect(parentCandidates(threads, threads[0]).map((candidate) => candidate.id)).toEqual(["d"]);
  });

  it("keeps an archived current parent but hides other archived threads", () => {
    const threads = [thread("a", "p1", "b"), thread("b", "p2", null, true), thread("c", "p2", null, true)];
    expect(parentCandidates(threads, threads[0]).map((candidate) => candidate.id)).toEqual(["b"]);
  });
});

it("allows four levels including the moving branch, even across projects", () => {
  const chain = [thread("a", "x"), thread("b", "x", "a"), thread("c", "y", "b"), thread("d", "y", "c")];
  const moving = thread("moving", "z");
  const choices = (...branch: ReturnType<typeof thread>[]) =>
    parentCandidates([...chain, moving, ...branch], moving).map((t) => t.id);
  expect(choices()).toEqual(["a", "b", "c"]);
  expect(choices(thread("child", "z", "moving", true))).toEqual(["a", "b"]);
  expect(choices(thread("child", "z", "moving"), thread("leaf", "z", "child"))).toEqual(["a"]);
  expect(parentCandidates([...chain, moving], chain[0])).toEqual([]);
});
it("keeps orphans selectable but excludes cyclic paths", () => {
  const moving = thread("moving", "z");
  expect(parentCandidates([moving, thread("cycle", "z", "cycle"), thread("orphan", "z", "missing")], moving)).toEqual([
    thread("orphan", "z", "missing"),
  ]);
});
