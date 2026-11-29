import { describe, expect, it } from "vitest";

import { buildMetadata } from "@/lib/seo";

describe("buildMetadata", () => {
  const meta = buildMetadata({ title: "Contact", description: "Write to us.", path: "/contact" });

  it("sets title, description and an absolute canonical", () => {
    expect(meta.title).toBe("Contact");
    expect(meta.description).toBe("Write to us.");
    expect(meta.alternates?.canonical).toBe("http://localhost:3000/contact");
  });

  it("emits every Open Graph field with absolute URLs", () => {
    const og = meta.openGraph as Record<string, unknown>;
    expect(og["title"]).toBe("Contact · Acme");
    expect(og["description"]).toBe("Write to us.");
    expect(og["url"]).toBe("http://localhost:3000/contact");
    expect(og["siteName"]).toBe("Acme");
    expect(og["type"]).toBe("website");
    expect(og["locale"]).toBe("en_US");
    const images = og["images"] as { url: string }[];
    expect(images).toHaveLength(1);
    expect(images[0]?.url).toBe("http://localhost:3000/opengraph-image");
  });

  it("emits a summary_large_image Twitter card with an image", () => {
    const tw = meta.twitter as Record<string, unknown>;
    expect(tw["card"]).toBe("summary_large_image");
    expect(tw["title"]).toBe("Contact · Acme");
    expect(tw["description"]).toBe("Write to us.");
    expect(tw["images"]).toEqual(["http://localhost:3000/opengraph-image"]);
  });

  it("is indexable by default and noindex on request", () => {
    expect(meta.robots).toBeUndefined();
    const hidden = buildMetadata({ title: "x", description: "y", path: "/sign-in", noIndex: true });
    expect(hidden.robots).toEqual({ index: false, follow: false });
  });
});
