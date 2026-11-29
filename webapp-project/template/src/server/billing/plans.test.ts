import { describe, expect, it } from "vitest";
import {
  getPlan,
  isPaidPlanId,
  isPlanId,
  paidPlanIds,
  planForPriceId,
  planIds,
  plans,
  priceIdForPlan,
} from "./plans";

describe("planIds", () => {
  it("lists free before paid plans", () => {
    expect(planIds).toEqual(["free", "pro", "enterprise"]);
    expect(paidPlanIds).toEqual(["pro", "enterprise"]);
  });
});

describe("getPlan", () => {
  it("returns the catalogue entry for each plan id", () => {
    for (const id of planIds) {
      expect(getPlan(id)).toBe(plans[id]);
      expect(getPlan(id).id).toBe(id);
    }
  });

  it("marks the free plan as unpriced and unlimited enterprise seats", () => {
    expect(getPlan("free").monthlyPrice).toBe(0);
    expect(getPlan("pro").monthlyPrice).toBeGreaterThan(0);
    expect(getPlan("enterprise").seatLimit).toBeNull();
  });
});

describe("isPlanId", () => {
  it("accepts known ids and rejects everything else", () => {
    expect(isPlanId("pro")).toBe(true);
    expect(isPlanId("enterprise")).toBe(true);
    expect(isPlanId("FREE")).toBe(false);
    expect(isPlanId("")).toBe(false);
    expect(isPlanId(undefined)).toBe(false);
    expect(isPlanId(7)).toBe(false);
  });
});

describe("isPaidPlanId", () => {
  it("excludes the free plan", () => {
    expect(isPaidPlanId("pro")).toBe(true);
    expect(isPaidPlanId("enterprise")).toBe(true);
    expect(isPaidPlanId("free")).toBe(false);
    expect(isPaidPlanId(null)).toBe(false);
  });
});

describe("priceIdForPlan", () => {
  it("returns the configured price id for a paid plan", () => {
    expect(priceIdForPlan("pro", { pro: "price_pro" })).toBe("price_pro");
    expect(priceIdForPlan("enterprise", { pro: "price_pro", enterprise: "price_ent" })).toBe(
      "price_ent",
    );
  });

  it("returns null when the plan has no configured price", () => {
    expect(priceIdForPlan("pro", {})).toBeNull();
    expect(priceIdForPlan("pro", { pro: "" })).toBeNull();
    expect(priceIdForPlan("enterprise", { pro: "price_pro" })).toBeNull();
  });
});

describe("planForPriceId", () => {
  const prices = { pro: "price_pro", enterprise: "price_ent" };

  it("maps a known price id back to its plan", () => {
    expect(planForPriceId("price_pro", prices)).toBe("pro");
    expect(planForPriceId("price_ent", prices)).toBe("enterprise");
  });

  it("returns null for unknown price ids", () => {
    expect(planForPriceId("price_other", prices)).toBeNull();
    expect(planForPriceId("", prices)).toBeNull();
  });
});
