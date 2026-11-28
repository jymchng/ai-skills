import { HttpResponse, http } from "msw";

/**
 * The default network boundary for every unit and component test.
 *
 * WHY a shared `handlers` array: MSW fails the test on an *unhandled* request
 * (see `tests/setup.ts`), so the only way to reach a network call from a test is
 * to declare it here or override it per-test with `server.use(...)`. That turns
 * "this component suddenly started calling a real endpoint" from a flaky green
 * run into an immediate failure.
 *
 * The handlers below cover the two third parties the template calls directly.
 * Stripe is stubbed with the minimum shapes the billing code reads, not a full
 * mock of the API: a webhook event, a checkout session and a billing portal
 * session. Anything a test needs beyond that should be added with
 * `server.use()` inside the test, so the deviation is visible where it matters.
 */

const STRIPE_API = "https://api.stripe.com/v1";

export const handlers = [
  /**
   * Checkout session creation. The billing module only reads `id` and `url`, so
   * that is all the stub returns; a test that needs `customer` or `status`
   * overrides this handler.
   */
  http.post(`${STRIPE_API}/checkout/sessions`, () =>
    HttpResponse.json({
      id: "cs_test_stub",
      object: "checkout.session",
      url: "https://checkout.stripe.test/cs_test_stub",
      mode: "subscription",
      status: "open",
    }),
  ),

  /** Billing portal session for the "manage subscription" button. */
  http.post(`${STRIPE_API}/billing_portal/sessions`, () =>
    HttpResponse.json({
      id: "bps_test_stub",
      object: "billing_portal.session",
      url: "https://billing.stripe.test/bps_test_stub",
    }),
  ),

  /**
   * Retrieving a subscription, used to re-sync state after a checkout returns.
   * `status: "active"` plus a 30-day period keeps the assertions stable without
   * freezing the clock.
   */
  http.get(`${STRIPE_API}/subscriptions/:id`, ({ params }) =>
    HttpResponse.json({
      id: String(params["id"]),
      object: "subscription",
      status: "active",
      cancel_at_period_end: false,
      current_period_start: 1_700_000_000,
      current_period_end: 1_702_592_000,
      items: { object: "list", data: [] },
    }),
  ),

  /** Any other Stripe call is a bug in the test, not something to fake. */
  http.all(`${STRIPE_API}/*`, () =>
    HttpResponse.json(
      { error: { message: "Unhandled Stripe endpoint in tests. Add a handler." } },
      { status: 501 },
    ),
  ),

  /**
   * The template's own REST endpoint for projects, which the dashboard's
   * TanStack Query list reads and mutates. The wildcard prefix lets the same
   * handler answer the browser's relative URL and an absolute one a test builds
   * by hand.
   */
  http.get("*/api/organisations/:orgSlug/projects", ({ params }) =>
    HttpResponse.json({
      items: [
        {
          id: "8f1d0d4e-8d3f-4b1a-9d1f-3b2c4d5e6f70",
          name: "Website redesign",
          description: "Stubbed by the shared MSW handlers.",
          status: "active",
          createdAt: "2024-01-01T00:00:00.000Z",
          updatedAt: "2024-01-02T00:00:00.000Z",
        },
      ],
      page: 1,
      pageSize: 9,
      total: 1,
      totalPages: 1,
      organisation: params["orgSlug"],
    }),
  ),

  http.patch("*/api/organisations/:orgSlug/projects", async ({ request }) => {
    const body = (await request.json()) as { projectId?: string; status?: string };

    if (typeof body.projectId !== "string" || typeof body.status !== "string") {
      return HttpResponse.json({ error: "A project id and status are required." }, { status: 400 });
    }

    return HttpResponse.json({
      id: body.projectId,
      name: "Website redesign",
      description: "Stubbed by the shared MSW handlers.",
      status: body.status,
      createdAt: "2024-01-01T00:00:00.000Z",
      updatedAt: "2024-01-02T00:00:00.000Z",
    });
  }),
] as const;
