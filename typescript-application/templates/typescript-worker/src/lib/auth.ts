import { createMiddleware } from "hono/factory";

import { getConfig } from "./config";
import { safeEqual } from "./crypto";
import { AppError } from "./errors";
import type { AppEnv } from "./types";

const BEARER = /^Bearer (\S+)$/;

/**
 * Guards mutating routes with a shared bearer token. This is the smallest honest example of
 * "authenticate at the boundary, on the server". Real products replace it with sessions, OAuth
 * or signed JWTs; keep the shape: parse, compare in constant time, throw a typed error.
 */
export const requireApiToken = createMiddleware<AppEnv>(async (c, next) => {
  const config = getConfig(c.env);
  const presented = BEARER.exec(c.req.header("authorization") ?? "")?.[1];

  if (presented === undefined || !(await safeEqual(presented, config.API_TOKEN))) {
    c.header("www-authenticate", "Bearer");
    throw new AppError("unauthorized", 401, "A valid bearer token is required.");
  }

  await next();
});
