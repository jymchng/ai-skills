import { SignInForm } from "@/components/auth/sign-in-form";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { buildMetadata } from "@/lib/seo";
import { enabledSocialProviders } from "@/server/auth/providers";
import { SOCIAL_PROVIDERS } from "@/server/auth/providers.meta";

/**
 * The provider list is computed per request from the environment, so this page
 * must not be prerendered: a build machine without OAuth credentials would bake
 * in an empty button list and the deployed app would silently lose every
 * configured provider.
 */
export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Sign in",
  description: "Sign in to your workspace.",
  path: "/sign-in",
  noIndex: true,
});

export default function SignInPage() {
  const enabled = enabledSocialProviders();
  const providers = SOCIAL_PROVIDERS.filter((provider) => enabled.includes(provider.id)).map(
    (provider) => ({ id: provider.id, label: provider.label }),
  );

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-12">
      <PageHeader
        title="Sign in"
        description="Welcome back. Sign in to continue to your workspace."
      />

      <SocialAuthButtons providers={providers} redirectTo="/dashboard" />

      {providers.length > 0 ? (
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}

      <SignInForm redirectTo="/dashboard" />
    </main>
  );
}
