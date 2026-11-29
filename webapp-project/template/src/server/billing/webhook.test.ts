import { describe, expect, it, vi } from "vitest";
import type { BillingProvider, SubscriptionSnapshot } from "./provider";
import {
  handleBillingWebhook,
  isProcessed,
  processBillingEvent,
  type BillingRepository,
  type OrganisationRecord,
} from "./webhook";

const snapshot = (overrides: Partial<SubscriptionSnapshot> = {}): SubscriptionSnapshot => ({
  subscriptionId: "sub_1",
  customerId: "cus_1",
  priceId: "price_pro",
  status: "active",
  currentPeriodStart: new Date("2024-01-01T00:00:00Z"),
  currentPeriodEnd: new Date("2024-02-01T00:00:00Z"),
  cancelAtPeriodEnd: false,
  organisationId: "org_1",
  ...overrides,
});

const organisation = (overrides: Partial<OrganisationRecord> = {}): OrganisationRecord => ({
  id: "org_1",
  stripeCustomerId: "cus_1",
  ...overrides,
});

const repositoryMock = (overrides: Partial<BillingRepository> = {}) => {
  const repository = {
    findOrganisationById: vi.fn(async (id: string) => organisation({ id })),
    findOrganisationByCustomerId: vi.fn(async () => null),
    setCustomerId: vi.fn(async () => undefined),
    findOrganisationIdBySubscription: vi.fn(async () => null),
    saveSubscription: vi.fn(async () => undefined),
    cancelSubscription: vi.fn(async () => undefined),
    ...overrides,
  } satisfies BillingRepository;
  return repository;
};

describe("processBillingEvent", () => {
  it("prefers organisation metadata when it resolves", async () => {
    const repository = repositoryMock();
    const outcome = await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot({ organisationId: "org_meta" }) },
      { repository },
    );
    expect(outcome).toEqual({ status: "processed", action: "subscription.saved" });
    expect(repository.findOrganisationById).toHaveBeenCalledWith("org_meta");
    expect(repository.findOrganisationByCustomerId).not.toHaveBeenCalled();
    expect(repository.saveSubscription).toHaveBeenCalledWith("org_meta", expect.anything());
  });

  it("falls back to the stripe customer mapping", async () => {
    const repository = repositoryMock({
      findOrganisationById: vi.fn(async () => null),
      findOrganisationByCustomerId: vi.fn(async () => organisation({ id: "org_customer" })),
    });
    await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot({ organisationId: "org_meta" }) },
      { repository },
    );
    expect(repository.findOrganisationByCustomerId).toHaveBeenCalledWith("cus_1");
    expect(repository.findOrganisationIdBySubscription).not.toHaveBeenCalled();
    expect(repository.saveSubscription).toHaveBeenCalledWith("org_customer", expect.anything());
  });

  it("falls back to the stored subscription row", async () => {
    const findOrganisationById = vi.fn(async (id: string) =>
      id === "org_from_row" ? organisation({ id }) : null,
    );
    const repository = repositoryMock({
      findOrganisationById,
      findOrganisationIdBySubscription: vi.fn(async () => "org_from_row"),
    });
    await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot({ organisationId: null }) },
      { repository },
    );
    expect(repository.findOrganisationIdBySubscription).toHaveBeenCalledWith("sub_1");
    expect(repository.saveSubscription).toHaveBeenCalledWith("org_from_row", expect.anything());
  });

  it("ignores a subscription that resolves to no organisation", async () => {
    const repository = repositoryMock({ findOrganisationById: vi.fn(async () => null) });
    const outcome = await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot() },
      { repository },
    );
    expect(outcome.status).toBe("ignored");
    expect(repository.saveSubscription).not.toHaveBeenCalled();
  });

  it("attaches the customer before saving when the mapping is missing", async () => {
    const repository = repositoryMock({
      findOrganisationById: vi.fn(async () => organisation({ stripeCustomerId: null })),
    });
    await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot() },
      { repository },
    );
    expect(repository.setCustomerId).toHaveBeenCalledWith("org_1", "cus_1");
    expect(repository.saveSubscription).toHaveBeenCalled();
  });

  it("does not rewrite an unchanged customer mapping", async () => {
    const repository = repositoryMock();
    await processBillingEvent(
      { kind: "subscription.upsert", subscription: snapshot() },
      { repository },
    );
    expect(repository.setCustomerId).not.toHaveBeenCalled();
  });

  it("cancels rather than saves deleted subscriptions", async () => {
    const repository = repositoryMock();
    const outcome = await processBillingEvent(
      { kind: "subscription.deleted", subscription: snapshot({ status: "canceled" }) },
      { repository },
    );
    expect(outcome).toEqual({ status: "processed", action: "subscription.canceled" });
    expect(repository.cancelSubscription).toHaveBeenCalledWith("org_1", expect.anything());
    expect(repository.saveSubscription).not.toHaveBeenCalled();
  });

  it("ignores a deleted subscription with no organisation", async () => {
    const repository = repositoryMock({ findOrganisationById: vi.fn(async () => null) });
    const outcome = await processBillingEvent(
      { kind: "subscription.deleted", subscription: snapshot() },
      { repository },
    );
    expect(outcome.status).toBe("ignored");
    expect(repository.cancelSubscription).not.toHaveBeenCalled();
  });

  it("attaches the customer for a completed checkout", async () => {
    const repository = repositoryMock({ findOrganisationById: vi.fn(async () => organisation()) });
    const outcome = await processBillingEvent(
      {
        kind: "checkout.completed",
        organisationId: "org_1",
        customerId: "cus_9",
        subscriptionId: "sub_1",
      },
      { repository },
    );
    expect(outcome).toEqual({ status: "processed", action: "customer.attached" });
    expect(repository.setCustomerId).toHaveBeenCalledWith("org_1", "cus_9");
  });

  it("skips the write when the checkout customer is already attached", async () => {
    const repository = repositoryMock();
    await processBillingEvent(
      {
        kind: "checkout.completed",
        organisationId: "org_1",
        customerId: "cus_1",
        subscriptionId: null,
      },
      { repository },
    );
    expect(repository.setCustomerId).not.toHaveBeenCalled();
  });

  it("ignores a checkout without organisation metadata", async () => {
    const repository = repositoryMock();
    const outcome = await processBillingEvent(
      {
        kind: "checkout.completed",
        organisationId: null,
        customerId: "cus_9",
        subscriptionId: null,
      },
      { repository },
    );
    expect(outcome.status).toBe("ignored");
    expect(repository.setCustomerId).not.toHaveBeenCalled();
  });

  it("ignores a checkout for an unknown organisation", async () => {
    const repository = repositoryMock({ findOrganisationById: vi.fn(async () => null) });
    const outcome = await processBillingEvent(
      {
        kind: "checkout.completed",
        organisationId: "org_x",
        customerId: "cus_9",
        subscriptionId: null,
      },
      { repository },
    );
    expect(outcome.status).toBe("ignored");
    expect(repository.setCustomerId).not.toHaveBeenCalled();
  });

  it("reports unhandled event types", async () => {
    const repository = repositoryMock();
    const outcome = await processBillingEvent(
      { kind: "unhandled", eventType: "invoice.paid" },
      { repository },
    );
    expect(outcome).toEqual({ status: "ignored", reason: "unhandled event type: invoice.paid" });
  });
});

describe("handleBillingWebhook", () => {
  const provider = (event: ReturnType<BillingProvider["parseEvent"]>) =>
    ({ parseEvent: vi.fn(() => event) }) as unknown as BillingProvider;

  it("rejects requests without a signature", async () => {
    const parseEvent = vi.fn();
    const repository = repositoryMock();
    for (const signature of [null, ""]) {
      const outcome = await handleBillingWebhook(
        { payload: "{}", signature },
        { provider: { parseEvent } as unknown as BillingProvider, repository },
      );
      expect(outcome.status).toBe("ignored");
    }
    expect(parseEvent).not.toHaveBeenCalled();
  });

  it("verifies the payload then applies the parsed event", async () => {
    const event = { kind: "subscription.upsert", subscription: snapshot() } as const;
    const repository = repositoryMock();
    const outcome = await handleBillingWebhook(
      { payload: '{"id":"evt_1"}', signature: "sig_1" },
      { provider: provider(event), repository },
    );
    expect(outcome).toEqual({ status: "processed", action: "subscription.saved" });
    expect(repository.saveSubscription).toHaveBeenCalledWith("org_1", event.subscription);
  });

  it("propagates signature failures from the provider", async () => {
    const promise = handleBillingWebhook(
      { payload: "{}", signature: "bad" },
      {
        provider: {
          parseEvent: () => {
            throw new Error("invalid signature");
          },
        } as unknown as BillingProvider,
        repository: repositoryMock(),
      },
    );
    await expect(promise).rejects.toThrow("invalid signature");
  });
});

describe("isProcessed", () => {
  it("narrows processed outcomes only", () => {
    expect(isProcessed({ status: "processed", action: "subscription.saved" })).toBe(true);
    expect(isProcessed({ status: "ignored", reason: "x" })).toBe(false);
  });
});
