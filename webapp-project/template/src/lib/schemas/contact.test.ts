import { describe, expect, it } from "vitest";

import { contactSchema } from "@/lib/schemas/contact";

const valid = {
  name: "Ada",
  email: "ada@example.com",
  message: "Hello, I have a question.",
  website: "",
};

describe("contactSchema", () => {
  it("accepts a valid message and trims fields", () => {
    const result = contactSchema.safeParse({ ...valid, name: "  Ada  " });
    expect(result.success).toBe(true);
    expect(result.data?.name).toBe("Ada");
  });

  it("rejects a missing name, bad email and short message", () => {
    expect(contactSchema.safeParse({ ...valid, name: " " }).success).toBe(false);
    expect(contactSchema.safeParse({ ...valid, email: "nope" }).success).toBe(false);
    expect(contactSchema.safeParse({ ...valid, message: "short" }).success).toBe(false);
  });

  it("rejects an over-long message", () => {
    expect(contactSchema.safeParse({ ...valid, message: "x".repeat(2001) }).success).toBe(false);
  });

  it("rejects a filled honeypot", () => {
    expect(contactSchema.safeParse({ ...valid, website: "http://spam.example" }).success).toBe(
      false,
    );
  });
});
