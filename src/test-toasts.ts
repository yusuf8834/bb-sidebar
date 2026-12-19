import { vi } from "vitest";

export const toastMocks = {
  success: vi.fn(),
  error: vi.fn(),
  message: vi.fn(),
  dismiss: vi.fn(),
};
