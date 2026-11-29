import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  SOCIAL_PROVIDERS,
  SOCIAL_PROVIDER_IDS,
  getSocialProvider,
  isSocialProviderId,
  oauthCallbackPath,
  type SocialProviderId,
  type SocialProviderMeta,
} from "./providers.meta";

/** A provider id as it would arrive from a route param or form value. */
function providerIdFrom(value: string): SocialProviderId {
  return value as SocialProviderId;
}

const EXPECTED_IDS = [
  "google",
  "github",
  "gitlab",
  "microsoft",
  "apple",
  "facebook",
  "twitter",
  "linkedin",
  "discord",
  "slack",
  "twitch",
  "reddit",
  "spotify",
  "notion",
  "dropbox",
  "atlassian",
] as const satisfies readonly SocialProviderId[];

const EXPECTED_LABELS = [
  "Google",
  "GitHub",
  "GitLab",
  "Microsoft",
  "Apple",
  "Facebook",
  "X",
  "LinkedIn",
  "Discord",
  "Slack",
  "Twitch",
  "Reddit",
  "Spotify",
  "Notion",
  "Dropbox",
  "Atlassian",
];

function providerFor(id: SocialProviderId): SocialProviderMeta {
  const provider = SOCIAL_PROVIDERS.find((entry) => entry.id === id);
  if (!provider) throw new Error(`missing provider ${id}`);
  return provider;
}

describe("SOCIAL_PROVIDERS", () => {
  it("lists the sixteen providers the template supports, in menu order", () => {
    expect(SOCIAL_PROVIDERS.map((provider) => provider.id)).toEqual([...EXPECTED_IDS]);
  });

  it("labels each provider for the settings UI", () => {
    expect(SOCIAL_PROVIDERS.map((provider) => provider.label)).toEqual(EXPECTED_LABELS);
  });

  it("never repeats an id", () => {
    expect(new Set(SOCIAL_PROVIDERS.map((provider) => provider.id)).size).toBe(
      SOCIAL_PROVIDERS.length,
    );
  });

  it("never repeats a label", () => {
    expect(new Set(SOCIAL_PROVIDERS.map((provider) => provider.label)).size).toBe(
      SOCIAL_PROVIDERS.length,
    );
  });

  it("carries presentation data only, so no secret can leak to the browser", () => {
    for (const provider of SOCIAL_PROVIDERS) {
      expect(Object.keys(provider).sort()).toEqual(["id", "label", "scopes"]);
    }
  });

  it("holds no credential or environment-variable names at all", () => {
    expect(JSON.stringify(SOCIAL_PROVIDERS)).not.toMatch(
      /CLIENT_SECRET|CLIENT_ID|SECRET|process\.env/,
    );
  });

  it("asks every provider for at least one scope", () => {
    for (const provider of SOCIAL_PROVIDERS) {
      expect(provider.scopes.length).toBeGreaterThan(0);
    }
  });

  it("lists scopes as plain, unique, whitespace-free tokens", () => {
    for (const provider of SOCIAL_PROVIDERS) {
      for (const scope of provider.scopes) {
        expect(scope.trim()).toBe(scope);
        expect(scope).not.toBe("");
        expect(scope).not.toMatch(/\s/);
      }
      expect(new Set(provider.scopes).size).toBe(provider.scopes.length);
    }
  });

  it("requests the OpenID scopes Google and Microsoft need for email sign-in", () => {
    expect(providerFor("google").scopes).toEqual(["openid", "email", "profile"]);
    expect(providerFor("microsoft").scopes).toEqual(["openid", "email", "profile", "User.Read"]);
  });

  it("requests the provider-specific scopes documented for each OAuth app", () => {
    expect(providerFor("github").scopes).toEqual(["read:user", "user:email"]);
    expect(providerFor("apple").scopes).toEqual(["name", "email"]);
    expect(providerFor("discord").scopes).toEqual(["identify", "email"]);
    expect(providerFor("spotify").scopes).toEqual(["user-read-email", "user-read-private"]);
    expect(providerFor("atlassian").scopes).toEqual(["read:me", "read:account"]);
  });
});

describe("SOCIAL_PROVIDER_IDS", () => {
  it("mirrors the catalogue in order", () => {
    expect(SOCIAL_PROVIDER_IDS).toEqual(SOCIAL_PROVIDERS.map((p) => p.id));
  });

  it("contains exactly the supported ids", () => {
    expect([...SOCIAL_PROVIDER_IDS].sort()).toEqual([...EXPECTED_IDS].sort());
  });
});

describe("isSocialProviderId", () => {
  it("accepts every id in the catalogue", () => {
    for (const id of SOCIAL_PROVIDER_IDS) {
      expect(isSocialProviderId(id)).toBe(true);
    }
  });

  it("rejects providers the template does not support", () => {
    expect(isSocialProviderId("myspace")).toBe(false);
    expect(isSocialProviderId("tiktok")).toBe(false);
  });

  it("rejects near misses of supported ids", () => {
    expect(isSocialProviderId("Google")).toBe(false);
    expect(isSocialProviderId(" google")).toBe(false);
    expect(isSocialProviderId("google ")).toBe(false);
    expect(isSocialProviderId("")).toBe(false);
  });

  it("rejects values that are not strings", () => {
    expect(isSocialProviderId(undefined)).toBe(false);
    expect(isSocialProviderId(null)).toBe(false);
    expect(isSocialProviderId(42)).toBe(false);
    expect(isSocialProviderId(true)).toBe(false);
    expect(isSocialProviderId({ id: "google" })).toBe(false);
    expect(isSocialProviderId(["google"])).toBe(false);
  });
});

describe("getSocialProvider", () => {
  it("returns the catalogue entry itself", () => {
    for (const provider of SOCIAL_PROVIDERS) {
      expect(getSocialProvider(provider.id)).toBe(provider);
    }
  });

  it("returns undefined for a provider the template does not support", () => {
    expect(getSocialProvider(providerIdFrom("myspace"))).toBeUndefined();
    expect(getSocialProvider(providerIdFrom(""))).toBeUndefined();
  });
});

describe("oauthCallbackPath", () => {
  it("builds the callback URL every OAuth app must register", () => {
    expect(oauthCallbackPath("google")).toBe("/api/auth/callback/google");
    expect(oauthCallbackPath("atlassian")).toBe("/api/auth/callback/atlassian");
  });

  it("builds a distinct path per provider", () => {
    const paths = SOCIAL_PROVIDER_IDS.map((id) => oauthCallbackPath(id));

    expect(paths).toEqual(SOCIAL_PROVIDER_IDS.map((id) => `/api/auth/callback/${id}`));
    expect(new Set(paths).size).toBe(SOCIAL_PROVIDER_IDS.length);
  });
});

const MODULE_CANDIDATES = [
  resolve(process.cwd(), "src/server/auth/providers.meta.ts"),
  resolve(process.cwd(), "webapp-project/template/src/server/auth/providers.meta.ts"),
];

const MODULE_PATH = MODULE_CANDIDATES.find((candidate) => existsSync(candidate));

describe("the module boundary", () => {
  const source = MODULE_PATH ? readFileSync(MODULE_PATH, "utf8") : "";

  it("stays importable from client components", () => {
    expect(source).not.toMatch(/from\s+"server-only"/);
    expect(source).not.toMatch(/from\s+"@\//);
  });

  it("reads no environment variable", () => {
    expect(source).not.toMatch(/process\.env/);
  });
});
