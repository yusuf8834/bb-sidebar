import { afterEach, beforeEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { resetProjectFaviconsForTests } from "./ProjectFavicon";
import { resetTitleGenerationForTests } from "./title-generation-state";
import { resetWorkingEmptyLineForTests } from "./working-empty-lines";
import { toastMocks } from "./test-toasts";

vi.mock("sonner", async () => ({ toast: (await import("./test-toasts")).toastMocks }));

function resetAppState() {
  resetProjectFaviconsForTests();
  resetTitleGenerationForTests();
  resetWorkingEmptyLineForTests();
  localStorage.clear();
  sessionStorage.clear();
}

// Setup files run for every file, even when imported helpers are cached.
beforeEach(resetAppState);
afterEach(() => {
  cleanup();
  for (const mock of Object.values(toastMocks)) mock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAppState();
});
