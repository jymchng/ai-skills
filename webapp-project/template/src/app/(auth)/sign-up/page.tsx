import type { Metadata } from "next"

import { SignUpForm } from "@/components/auth/sign-up-form"
import { SocialAuthButtons } from "@/components/auth/social-auth-buttons"
import { getEnabledSocialProviders } from "@/components/auth/enabled-social-providers"
import { PageHeader } from "@/components/layout/page-header"

export const metadata: Metadata = {
  title: "Create account",
  description: "Create your workspace account.",
}

export default async function SignUpPage() {
  const providers = await getEnabledSocialProviders()

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-6 px-4 py-12">
      <PageHeader
        title="Create account"
        description="Start collaborating with your team in a few seconds."
      />

      <SocialAuthButtons providers={providers} redirectTo="/" />

      {providers.length > 0 ? (
        <div className="flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-border" />
          <span className="text-xs text-muted-foreground">or</span>
          <span className="h-px flex-1 bg-border" />
        </div>
      ) : null}

      <SignUpForm redirectTo="/" />
    </main>
  )
}
