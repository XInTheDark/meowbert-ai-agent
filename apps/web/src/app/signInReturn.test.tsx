/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, type InitialEntry } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SignedInRedirect, SignInRedirect } from "./signInReturn";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function renderApp(signedIn: boolean, initialEntry: InitialEntry): void {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/auth" element={signedIn ? <SignedInRedirect home={<p>Home</p>} /> : <p>Sign in</p>} />
          <Route path="/app/tasks/:taskId" element={signedIn ? <p>Task page</p> : <SignInRedirect />} />
        </Routes>
      </MemoryRouter>
    );
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("sign-in return", () => {
  it("returns to the page the session ended on once signed in again", () => {
    // One router throughout: the session ends on a task page, then the user signs back in.
    renderApp(false, "/app/tasks/7?tab=files");
    expect(container.textContent).toBe("Sign in");
    renderApp(true, "/app/tasks/7?tab=files");
    expect(container.textContent).toBe("Task page");
  });

  it("opens home when no page was remembered", () => {
    renderApp(true, "/auth");
    expect(container.textContent).toBe("Home");
  });

  it("ignores a remembered target outside the app", () => {
    renderApp(true, { pathname: "/auth", state: { returnTo: "//elsewhere.test/app" } });
    expect(container.textContent).toBe("Home");
  });
});
