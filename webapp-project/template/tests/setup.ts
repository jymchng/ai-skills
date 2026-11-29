import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import { server } from "../src/test/msw/server";

/**
 * Shared test environment. MSW is the default network boundary: tests never
 * reach the internet, and an unhandled request fails loudly instead of quietly
 * hitting a real service.
 */
vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");
vi.stubEnv("SKIP_ENV_VALIDATION", "true");

/**
 * jsdom implements the DOM, not the browser APIs that Radix and next-themes
 * assume. Without these stubs a component test fails on a missing method that
 * has nothing to do with the component, and every file ends up writing the same
 * workaround. They are deliberately minimal: enough to render, not enough to
 * pretend the behaviour exists.
 */
if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });

  globalThis.ResizeObserver ??= class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };

  globalThis.IntersectionObserver ??= class IntersectionObserver {
    readonly root = null;
    readonly rootMargin = "";
    readonly thresholds: ReadonlyArray<number> = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  };

  // Radix's Select and DropdownMenu call these two during pointer interaction.
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
}

beforeAll(() => {
  // MSW 3 names the option `onUnhandledFrame` (it covers WebSocket frames too);
  // "error" turns an undeclared fetch into a test failure, so a new outbound call
  // cannot slip in unnoticed behind the shared handlers.
  server.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

afterAll(() => {
  server.close();
});
