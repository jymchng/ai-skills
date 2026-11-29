import { OAuthError } from "@modelcontextprotocol/server";
import { SignJWT } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createJwtVerifier } from "../../src/server/auth/jwt-verifier";
import {
  createForeignKey,
  createTestIssuer,
  ISSUER,
  RESOURCE,
  type TestIssuer,
} from "../helpers/tokens";

let issuer: TestIssuer;
let verify: (token: string) => Promise<unknown>;

beforeAll(async () => {
  issuer = await createTestIssuer();
  const verifier = createJwtVerifier({ key: issuer.publicKey, issuer: ISSUER, audience: RESOURCE });
  verify = (token) => verifier.verifyAccessToken(token);
});

async function rejects(token: string): Promise<void> {
  await expect(verify(token)).rejects.toBeInstanceOf(OAuthError);
}

describe("createJwtVerifier", () => {
  it("maps a valid token onto AuthInfo", async () => {
    const token = await issuer.sign({ scope: "mcp notes:write", subject: "user-9" });
    const info = (await verify(token)) as {
      token: string;
      clientId: string;
      scopes: string[];
      expiresAt: number;
      resource: URL;
    };
    expect(info.token).toBe(token);
    expect(info.clientId).toBe("test-client");
    expect(info.scopes).toEqual(["mcp", "notes:write"]);
    expect(info.resource.href).toBe(RESOURCE);
    expect(info.expiresAt).toBeGreaterThan(Date.now() / 1000);
  });

  it("reads scopes from an array `scp` claim", async () => {
    const info = (await verify(await issuer.sign({ scp: ["mcp", "notes:read"] }))) as {
      scopes: string[];
    };
    expect(info.scopes).toEqual(["mcp", "notes:read"]);
  });

  it("yields no scopes when the token carries none", async () => {
    const info = (await verify(await issuer.sign())) as { scopes: string[] };
    expect(info.scopes).toEqual([]);
  });

  it("falls back from client_id to azp to sub", async () => {
    const viaAzp = (await verify(
      await issuer.sign({ claims: { client_id: undefined, azp: "app-1" } }),
    )) as {
      clientId: string;
    };
    expect(viaAzp.clientId).toBe("app-1");
    const viaSub = (await verify(
      await issuer.sign({ subject: "user-7", claims: { client_id: undefined } }),
    )) as { clientId: string };
    expect(viaSub.clientId).toBe("user-7");
  });

  it("accepts an audience list that contains this resource", async () => {
    await expect(
      verify(await issuer.sign({ audience: ["https://other.test", RESOURCE] })),
    ).resolves.toBeTruthy();
  });

  it("refuses an expired token", async () => {
    await rejects(await issuer.sign({ expiresInSeconds: -3600 }));
  });

  it("refuses a token with no expiry", async () => {
    await rejects(await issuer.sign({ omitExpiry: true }));
  });

  it("refuses a token issued for a different audience (token passthrough)", async () => {
    await rejects(await issuer.sign({ audience: "https://another-service.test/api" }));
  });

  it("refuses a token from a different issuer", async () => {
    await rejects(await issuer.sign({ issuer: "https://evil.test" }));
  });

  it("refuses a token signed by an unrelated key", async () => {
    await rejects(await issuer.sign({ signWith: await createForeignKey() }));
  });

  it("refuses garbage and the empty string", async () => {
    await rejects("not.a.jwt");
    await rejects("");
  });

  it("refuses an HMAC-signed token, so a public key can never double as a secret", async () => {
    const forged = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(ISSUER)
      .setAudience(RESOURCE)
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode("a-shared-secret-of-sufficient-length-0123"));
    await rejects(forged);
  });

  it("gives every failure the same generic message", async () => {
    const messages = await Promise.all(
      [
        await issuer.sign({ expiresInSeconds: -3600 }),
        await issuer.sign({ issuer: "https://evil.test" }),
        "junk",
      ].map(async (token) => {
        try {
          await verify(token);
          return "accepted";
        } catch (error) {
          return (error as Error).message;
        }
      }),
    );
    expect(new Set(messages).size).toBe(1);
  });

  it("evaluates expiry against the injected clock", async () => {
    const future = new Date(Date.now() + 3_600_000);
    const verifier = createJwtVerifier({
      key: issuer.publicKey,
      issuer: ISSUER,
      audience: RESOURCE,
      currentDate: future,
      clockToleranceSeconds: 0,
    });
    await expect(
      verifier.verifyAccessToken(await issuer.sign({ expiresInSeconds: 60 })),
    ).rejects.toBeInstanceOf(OAuthError);
  });

  it("accepts a key resolver function, as createRemoteJWKSet returns", async () => {
    const verifier = createJwtVerifier({
      key: () => Promise.resolve(issuer.publicKey),
      issuer: ISSUER,
      audience: RESOURCE,
    });
    await expect(verifier.verifyAccessToken(await issuer.sign())).resolves.toBeTruthy();
  });
});
