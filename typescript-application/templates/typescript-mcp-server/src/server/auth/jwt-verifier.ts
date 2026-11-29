import {
  OAuthError,
  OAuthErrorCode,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import {
  jwtVerify,
  type CryptoKey,
  type JWK,
  type JWTPayload,
  type JWTVerifyGetKey,
  type KeyObject,
} from "jose";

export type VerificationKey = CryptoKey | KeyObject | JWK | Uint8Array | JWTVerifyGetKey;

export interface JwtVerifierOptions {
  /** Key, or key resolver such as `createRemoteJWKSet(new URL(jwksUri))`. */
  readonly key: VerificationKey;
  /** The authorization server's issuer identifier; the token's `iss` must equal it. */
  readonly issuer: string;
  /**
   * This server's resource identifier (its public MCP URL, RFC 8707). The token's
   * `aud` must contain it: a token issued for another service is refused even if
   * the signature is valid, which is what stops token passthrough.
   */
  readonly audience: string;
  /** Asymmetric algorithms only; a shared-secret `HS*` token would let any holder mint tokens. */
  readonly algorithms?: readonly string[];
  readonly clockToleranceSeconds?: number;
  /** Test seam: the instant used to evaluate `exp` and `nbf`. */
  readonly currentDate?: Date;
}

const DEFAULT_ALGORITHMS = ["RS256", "RS384", "RS512", "PS256", "ES256", "ES384", "EdDSA"];

function scopesOf(payload: JWTPayload): string[] {
  const scope = payload["scope"];
  if (typeof scope === "string") return scope.split(" ").filter((s) => s.length > 0);
  const scp = payload["scp"];
  if (Array.isArray(scp)) return scp.filter((s): s is string => typeof s === "string");
  return [];
}

function clientIdOf(payload: JWTPayload): string {
  for (const claim of ["client_id", "azp", "sub"] as const) {
    const value = payload[claim];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return "unknown";
}

/**
 * Turns a verified JWT into the SDK's `AuthInfo`.
 *
 * The SDK's bearer gate refuses a token whose `expiresAt` is unset, and (with
 * `expectedResource`) one whose `resource` does not equal this server, so both are
 * populated from the token's own claims.
 *
 * Every failure is reported as `invalid_token` with a generic message: the reason
 * (expired, wrong issuer, bad signature) helps an attacker more than a client.
 */
export function createJwtVerifier(options: JwtVerifierOptions): OAuthTokenVerifier {
  const audience = options.audience;
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      let payload: JWTPayload;
      try {
        const verifyOptions = {
          issuer: options.issuer,
          audience,
          algorithms: [...(options.algorithms ?? DEFAULT_ALGORITHMS)],
          requiredClaims: ["exp", "iss", "aud"],
          clockTolerance: options.clockToleranceSeconds ?? 5,
          ...(options.currentDate === undefined ? {} : { currentDate: options.currentDate }),
        };
        const result =
          typeof options.key === "function"
            ? await jwtVerify(token, options.key, verifyOptions)
            : await jwtVerify(token, options.key, verifyOptions);
        payload = result.payload;
      } catch {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "The access token is invalid or expired.",
        );
      }
      if (payload.exp === undefined) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "The access token is invalid or expired.",
        );
      }
      return {
        token,
        clientId: clientIdOf(payload),
        scopes: scopesOf(payload),
        expiresAt: payload.exp,
        resource: new URL(audience),
      };
    },
  };
}
