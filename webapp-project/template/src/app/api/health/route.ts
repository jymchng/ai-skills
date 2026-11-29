import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Liveness probe for load balancers and the first-deploy checklist. No database access. */
export function GET() {
  return NextResponse.json({ status: "ok" });
}
