import { beforeEach, describe, expect, it, vi } from "vitest";

const headersMock = vi.fn();
const redirectMock = vi.fn((url: string): never => {
  const error = new Error(`NEXT_REDIRECT:${url}`) as Error & { url: string };
  error.url = url;
  throw error;
});

const getSessionApi = vi.fn();
const signOutApi = vi.fn();

vi.mock("next/headers", () => ({ headers: () => headersMock() }));

vi.mock("next/navigation", () => ({ redirect: (url: string) => redirectMock(url) }));

vi.mock("./index", () => ({
  auth: {
    api: {
      getSession: (...args: unknown[]) => getSessionApi(...args),
      signOut: (...args: unknown[]) => signOutApi(...args),
    },
  },
}));

import {
  FRESH_SESSION_AGE_SECONDS,
  NEXT_PARAM,
  SIGN_IN_PATH,
  UnauthenticatedError,
  buildSignInUrl,
  getActiveOrganisationId,
  getCurrentOrganisationId,
  getCurrentSessionUser,
  getCurrentUser,
  getSession,
  getSessionContext,
  getSessionFromHeaders,
  getSessionRecord,
  getSessionUser,
  isAuthenticated,
  isSafeReturnPath,
  isSessionFresh,
  requireOrganisationId,
  requireSession,
  requireSessionOrThrow,
  signOut,
} from "./session";

type Payload = {
  session: Record<string, unknown>;
  user: Record<string, unknown>;
};

function payload(
  overrides: { session?: Record<string, unknown>; user?: Record<string, unknown> } = {},
): Payload {
  return {
    session: {
      id: "session-1",
      userId: "user-1",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt: new Date(),
      activeOrganizationId: "organisation-1",
      ...overrides.session,
    },
    user: {
      id: "user-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      image: null,
      ...overrides.user,
    },
  };
}

const asPayload = (value: Payload | null): never => value as unknown as never;

beforeEach(() => {
  headersMock.mockReset();
  headersMock.mockReturnValue(new Headers({ cookie: "session=abc" }));
  redirectMock.mockClear();
  getSessionApi.mockReset();
  getSessionApi.mockResolvedValue(null);
  signOutApi.mockReset();
  signOutApi.mockResolvedValue({ status: true });
});

describe("constants", () => {
  it("exposes the shared sign-in contract", () => {
    expect(SIGN_IN_PATH).toBe("/sign-in");
    expect(NEXT_PARAM).toBe("next");
    expect(FRESH_SESSION_AGE_SECONDS).toBe(60 * 60);
  });
});

describe("isSafeReturnPath", () => {
  it("accepts same-origin absolute paths", () => {
    expect(isSafeReturnPath("/dashboard")).toBe(true);
    expect(isSafeReturnPath("/organisations/acme/settings?tab=billing")).toBe(true);
    expect(isSafeReturnPath("/")).toBe(true);
  });

  it("rejects relative, protocol-relative, backslash and absolute URLs", () => {
    expect(isSafeReturnPath("dashboard")).toBe(false);
    expect(isSafeReturnPath("")).toBe(false);
    expect(isSafeReturnPath("//evil.example/path")).toBe(false);
    expect(isSafeReturnPath("/\\evil.example")).toBe(false);
    expect(isSafeReturnPath("https://evil.example")).toBe(false);
    expect(isSafeReturnPath("javascript:alert(1)")).toBe(false);
  });
});

describe("buildSignInUrl", () => {
  it("returns the sign-in path when there is nothing to return to", () => {
    expect(buildSignInUrl()).toBe("/sign-in");
    expect(buildSignInUrl(null)).toBe("/sign-in");
    expect(buildSignInUrl("")).toBe("/sign-in");
  });

  it("throws away unsafe return targets", () => {
    expect(buildSignInUrl("//evil.example")).toBe("/sign-in");
    expect(buildSignInUrl("https://evil.example")).toBe("/sign-in");
  });

  it("encodes an approved return target", () => {
    expect(buildSignInUrl("/dashboard?tab=1")).toBe("/sign-in?next=%2Fdashboard%3Ftab%3D1");
  });

  it("honours a custom redirect target and its query string", () => {
    expect(buildSignInUrl("/dashboard", "/login")).toBe("/login?next=%2Fdashboard");
    expect(buildSignInUrl("/dashboard", "/login?tenant=acme")).toBe(
      "/login?tenant=acme&next=%2Fdashboard",
    );
  });
});

describe("getSession", () => {
  it("reads the cookie through next/headers and asks Better Auth", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);

    await expect(getSession()).resolves.toEqual(session);
    expect(headersMock).toHaveBeenCalled();
    expect(getSessionApi).toHaveBeenCalledWith({ headers: expect.any(Headers) });
  });

  it("normalises a missing session to null", async () => {
    getSessionApi.mockResolvedValue(undefined);
    await expect(getSession()).resolves.toBeNull();
  });
});

describe("getSessionFromHeaders", () => {
  it("passes the supplied headers straight through", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    const requestHeaders = new Headers({ cookie: "session=xyz" });

    await expect(getSessionFromHeaders(requestHeaders)).resolves.toEqual(session);
    expect(getSessionApi).toHaveBeenCalledWith({ headers: requestHeaders });
    expect(headersMock).not.toHaveBeenCalled();
  });

  it("returns null when the lookup finds nothing", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(getSessionFromHeaders(new Headers())).resolves.toBeNull();
  });
});

describe("session readers", () => {
  it("unwraps the user and the session record", () => {
    const session = payload();
    expect(getSessionUser(asPayload(session))).toEqual(session.user);
    expect(getSessionRecord(asPayload(session))).toEqual(session.session);
  });

  it("returns null for a missing session", () => {
    expect(getSessionUser(null)).toBeNull();
    expect(getSessionRecord(null)).toBeNull();
  });

  it("getCurrentUser forwards the cached session user", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    await expect(getCurrentUser()).resolves.toEqual(session.user);
  });

  it("getCurrentUser returns null without a session", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(getCurrentUser()).resolves.toBeNull();
  });

  it("getCurrentSessionUser narrows to the public identity", async () => {
    getSessionApi.mockResolvedValue(payload({ user: { image: "https://img.example/a.png" } }));
    await expect(getCurrentSessionUser()).resolves.toEqual({
      id: "user-1",
      name: "Ada Lovelace",
      email: "ada@example.com",
      image: "https://img.example/a.png",
    });
  });

  it("getCurrentSessionUser defaults a missing avatar to null", async () => {
    getSessionApi.mockResolvedValue(payload({ user: { image: undefined } }));
    const user = await getCurrentSessionUser();
    expect(user?.image).toBeNull();
  });

  it("getCurrentSessionUser returns null without a session", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(getCurrentSessionUser()).resolves.toBeNull();
  });

  it("isAuthenticated reflects the session", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(isAuthenticated()).resolves.toBe(false);

    getSessionApi.mockResolvedValue(payload());
    await expect(isAuthenticated()).resolves.toBe(true);
  });
});

describe("isSessionFresh", () => {
  it("is false without a session", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(isSessionFresh()).resolves.toBe(false);
  });

  it("is false when the creation timestamp is unparsable", async () => {
    getSessionApi.mockResolvedValue(payload({ session: { createdAt: "not-a-date" } }));
    await expect(isSessionFresh()).resolves.toBe(false);
  });

  it("is true for a recently created session", async () => {
    getSessionApi.mockResolvedValue(payload({ session: { createdAt: new Date() } }));
    await expect(isSessionFresh()).resolves.toBe(true);
  });

  it("is false for a stale session", async () => {
    getSessionApi.mockResolvedValue(
      payload({ session: { createdAt: new Date(Date.now() - 7_200_000) } }),
    );
    await expect(isSessionFresh()).resolves.toBe(false);
  });

  it("accepts a caller-supplied freshness window", async () => {
    getSessionApi.mockResolvedValue(
      payload({ session: { createdAt: new Date(Date.now() - 120_000) } }),
    );
    await expect(isSessionFresh(60)).resolves.toBe(false);
    await expect(isSessionFresh(600)).resolves.toBe(true);
  });
});

describe("requireSession", () => {
  it("returns the session when one exists", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    await expect(requireSession()).resolves.toEqual(session);
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("redirects to sign-in by default", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(requireSession()).rejects.toMatchObject({ url: "/sign-in" });
    expect(redirectMock).toHaveBeenCalledWith("/sign-in");
  });

  it("preserves the return path and a custom redirect target", async () => {
    getSessionApi.mockResolvedValue(null);
    const promise = requireSession({ returnTo: "/dashboard", redirectTo: "/login" });
    await expect(promise).rejects.toMatchObject({ url: "/login?next=%2Fdashboard" });
    expect(redirectMock).toHaveBeenCalledWith("/login?next=%2Fdashboard");
  });
});

describe("UnauthenticatedError", () => {
  it("is a 401 with a stable code", () => {
    const error = new UnauthenticatedError();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("UnauthenticatedError");
    expect(error.message).toBe("Authentication is required.");
    expect(error.status).toBe(401);
    expect(error.code).toBe("UNAUTHENTICATED");
  });

  it("accepts a custom message", () => {
    expect(new UnauthenticatedError("Sign in first.").message).toBe("Sign in first.");
  });
});

describe("requireSessionOrThrow", () => {
  it("returns the session when one exists", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    await expect(requireSessionOrThrow()).resolves.toEqual(session);
  });

  it("throws UnauthenticatedError instead of redirecting", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(requireSessionOrThrow()).rejects.toBeInstanceOf(UnauthenticatedError);
    expect(redirectMock).not.toHaveBeenCalled();
  });
});

describe("getActiveOrganisationId", () => {
  it("reads the organisation the session is scoped to", () => {
    expect(getActiveOrganisationId(asPayload(payload()))).toBe("organisation-1");
  });

  it("returns null for missing, empty or non-string values", () => {
    expect(getActiveOrganisationId(null)).toBeNull();
    expect(
      getActiveOrganisationId(asPayload(payload({ session: { activeOrganizationId: null } }))),
    ).toBeNull();
    expect(
      getActiveOrganisationId(asPayload(payload({ session: { activeOrganizationId: "" } }))),
    ).toBeNull();
    expect(
      getActiveOrganisationId(asPayload(payload({ session: { activeOrganizationId: 42 } }))),
    ).toBeNull();
    expect(
      getActiveOrganisationId(asPayload(payload({ session: { activeOrganizationId: undefined } }))),
    ).toBeNull();
  });

  it("getCurrentOrganisationId reads it from the cached session", async () => {
    getSessionApi.mockResolvedValue(payload());
    await expect(getCurrentOrganisationId()).resolves.toBe("organisation-1");

    getSessionApi.mockResolvedValue(null);
    await expect(getCurrentOrganisationId()).resolves.toBeNull();
  });
});

describe("requireOrganisationId", () => {
  it("returns the session and its tenant", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    await expect(requireOrganisationId()).resolves.toEqual({
      session,
      organisationId: "organisation-1",
    });
  });

  it("bounces unauthenticated callers to sign-in", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(requireOrganisationId({ returnTo: "/dashboard" })).rejects.toMatchObject({
      url: "/sign-in?next=%2Fdashboard",
    });
  });

  it("sends members without an active tenant to the picker", async () => {
    getSessionApi.mockResolvedValue(payload({ session: { activeOrganizationId: null } }));
    await expect(requireOrganisationId()).rejects.toMatchObject({ url: "/organisations" });

    redirectMock.mockClear();
    getSessionApi.mockResolvedValue(payload({ session: { activeOrganizationId: null } }));
    await expect(
      requireOrganisationId({ returnTo: "/dashboard", selectOrganisationTo: "/organisations" }),
    ).rejects.toMatchObject({ url: "/organisations?next=%2Fdashboard" });
  });
});

describe("getSessionContext", () => {
  it("bundles session, user and tenant", async () => {
    const session = payload();
    getSessionApi.mockResolvedValue(session);
    await expect(getSessionContext()).resolves.toEqual({
      session,
      user: session.user,
      organisationId: "organisation-1",
    });
  });

  it("returns null when nobody is signed in", async () => {
    getSessionApi.mockResolvedValue(null);
    await expect(getSessionContext()).resolves.toBeNull();
  });
});

describe("signOut", () => {
  it("revokes the session through Better Auth and redirects home", async () => {
    await expect(signOut()).rejects.toMatchObject({ url: "/" });
    expect(signOutApi).toHaveBeenCalledWith({ headers: expect.any(Headers) });
  });

  it("redirects to a caller-supplied destination", async () => {
    await expect(signOut({ redirectTo: "/goodbye" })).rejects.toMatchObject({ url: "/goodbye" });
  });
});
