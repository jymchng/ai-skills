import type { StorybookConfig } from "@storybook/nextjs";

/**
 * Storybook renders the same components the app ships, with the same Tailwind
 * tokens and the same providers, so a component cannot look correct in
 * isolation and broken in the product.
 */
const config: StorybookConfig = {
  stories: ["../src/**/*.stories.@(ts|tsx)", "../src/**/*.mdx"],
  addons: ["@storybook/addon-a11y", "@storybook/addon-themes"],
  framework: { name: "@storybook/nextjs", options: {} },
  staticDirs: ["../public"],
  // Storybook 10 dropped `docs.autodocs`; a story opts into a docs page with
  // `tags: ["autodocs"]` (see src/components/ui/button.stories.tsx).
  typescript: { reactDocgen: "react-docgen-typescript" },
};

export default config;
