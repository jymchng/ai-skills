import { SignUpForm } from "@/components/auth/sign-up-form";
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons";
import { PageHeader } from "@/components/layout/page-header";
import { buildMetadata } from "@/lib/seo";
import { enabledSocialProviders } from "@/server/auth/providers";
import { SOCIAL_PROVIDERS } from "@/server/auth/providers.meta";

/** Same reason as `/sign-in`: the provider list is environment-dependent. */
export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Create account",
  description: "Create your workspace account.",
  path: "/sign-up",
  noIndex: true,
});

export default function SignUpPage() {
  const enabled = enabledSocialProviders();
  const providers = SOCIAL_PROVIDERS.filter((provider) => enabled.includes(provider.id)).map(
    (provider) => ({ id: provider.id, label: provider.label }),
  );

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-12">
      <PageHeader
        title="Create account"
        description="Start collaborating with your team in a few seconds."
      />

      <SocialAuthButtons providers={providers} redirectTo="/dashboard" />

      {providers.length > 0 ? (
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}

      <SignUpForm redirectTo="/dashboard" />
    </main>
  );
}
