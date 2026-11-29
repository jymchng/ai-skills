import { generateKeyPair, SignJWT, type CryptoKey } from "jose";

export const ISSUER = "https://auth.example.test";
export const RESOURCE = "https://mcp.example.test/mcp";

export interface TestIssuer {
  readonly publicKey: CryptoKey;
  sign(options?: TokenOptions): Promise<string>;
}

export interface TokenOptions {
  readonly issuer?: string;
  readonly audience?: string | string[];
  readonly subject?: string;
  readonly scope?: string;
  readonly scp?: string[];
  /** Seconds from now; negative produces an already expired token. Default 300. */
  readonly expiresInSeconds?: number;
  readonly omitExpiry?: boolean;
  readonly claims?: Record<string, unknown>;
  /** Sign with a different key to produce a token whose signature does not verify. */
  readonly signWith?: CryptoKey;
}

/** An in-memory authorization server key pair; nothing leaves the process. */
export async function createTestIssuer(): Promise<TestIssuer> {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  return {
    publicKey,
    async sign(options = {}) {
      const jwt = new SignJWT({
        ...(options.scope === undefined ? {} : { scope: options.scope }),
        ...(options.scp === undefined ? {} : { scp: options.scp }),
        client_id: "test-client",
        ...options.claims,
      })
        .setProtectedHeader({ alg: "ES256" })
        .setIssuer(options.issuer ?? ISSUER)
        .setAudience(options.audience ?? RESOURCE)
        .setSubject(options.subject ?? "user-1")
        .setIssuedAt();
      if (options.omitExpiry !== true) {
        jwt.setExpirationTime(Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? 300));
      }
      return jwt.sign(options.signWith ?? privateKey);
    },
  };
}

/** A private key unrelated to the issuer's public key. */
export async function createForeignKey(): Promise<CryptoKey> {
  return (await generateKeyPair("ES256")).privateKey;
}
