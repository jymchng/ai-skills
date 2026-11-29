import { z } from "zod";

/** The one error envelope every non-2xx response uses, and what OpenAPI documents. */
export const errorResponseSchema = z
  .object({
    error: z.object({
      code: z.string().describe("Stable machine-readable error code."),
      message: z.string().describe("Human-readable summary, safe to display."),
      requestId: z.string().describe("Correlates the response with server logs."),
      details: z
        .array(z.object({ path: z.string(), message: z.string() }))
        .optional()
        .describe("Per-field problems for validation errors."),
    }),
  })
  .describe("Error response");

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
