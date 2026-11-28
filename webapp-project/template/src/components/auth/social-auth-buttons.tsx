"use client";

import * as React from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "@/server/auth/client";

export interface SocialProviderOption {
  id: string;
  label: string;
}

export interface SocialAuthButtonsProps {
  providers: readonly SocialProviderOption[];
  /** Where Better Auth should send the user after the OAuth callback. */
  redirectTo?: string;
}

type SocialProviderId = Parameters<typeof authClient.signIn.social>[0]["provider"];

function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
      <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.42c.58.1.79-.25.79-.55v-1.94c-3.2.7-3.88-1.54-3.88-1.54-.53-1.33-1.29-1.69-1.29-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.04 1.77 2.72 1.26 3.38.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a10.9 10.9 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.12 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.7 5.4-5.27 5.69.42.36.79 1.07.79 2.15v3.17c0 .31.21.66.8.55A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.86-.08-1.68-.22-2.47H12v4.68h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.86c2.26-2.08 3.58-5.15 3.58-8.83Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.08 7.95-2.9l-3.88-3.01c-1.08.72-2.46 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.29v3.11A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.28a7.2 7.2 0 0 1 0-4.56V6.61H1.29a12 12 0 0 0 0 10.78l3.98-3.11Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.29 6.61l3.98 3.11C6.22 6.86 8.87 4.75 12 4.75Z"
      />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
      <path d="M16.36 12.68c-.02-2.2 1.8-3.25 1.88-3.3-1.03-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.79.73 1.06 1.6 2.25 2.74 2.2 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.08 2.65-2.15.83-1.22 1.17-2.41 1.19-2.47-.03-.01-2.28-.88-2.3-3.5ZM14.2 6.3c.6-.73 1.01-1.75.9-2.76-.9.04-2 .6-2.63 1.33-.56.65-1.05 1.69-.92 2.68 1.01.08 2.04-.51 2.65-1.25Z" />
    </svg>
  );
}

function DiscordMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4" fill="currentColor">
      <path d="M20.32 4.37A19.8 19.8 0 0 0 15.45 2.9a13.6 13.6 0 0 0-.62 1.28 18.3 18.3 0 0 0-5.65 0A13.6 13.6 0 0 0 8.55 2.9 19.7 19.7 0 0 0 3.68 4.37C.55 9.06-.31 13.63.13 18.13a19.9 19.9 0 0 0 6.03 3.06c.48-.66.9-1.36 1.27-2.09a12.9 12.9 0 0 1-2-.97c.17-.12.33-.25.49-.38a14.2 14.2 0 0 0 12.16 0c.16.13.32.26.49.38-.64.38-1.31.7-2 .97.37.73.79 1.43 1.27 2.09a19.8 19.8 0 0 0 6.03-3.06c.53-5.2-.9-9.73-3.55-13.76ZM8.02 15.4c-1.18 0-2.15-1.09-2.15-2.42 0-1.34.95-2.42 2.15-2.42 1.2 0 2.17 1.09 2.15 2.42 0 1.33-.95 2.42-2.15 2.42Zm7.96 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.34.95-2.42 2.15-2.42 1.2 0 2.17 1.09 2.15 2.42 0 1.33-.95 2.42-2.15 2.42Z" />
    </svg>
  );
}

function GitlabMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
      <path fill="#E24329" d="M23.6 13.06 12 .5 .4 13.06l11.6 10.44 11.6-10.44Z" />
      <path fill="#FC6D26" d="m12 23.5 4.25-11.9H7.75L12 23.5Z" />
      <path fill="#FCA326" d="M23.6 13.06h-7.35L12 23.5l11.6-10.44Z" />
      <path fill="#E24329" d="M.4 13.06h7.35L12 23.5.4 13.06Z" />
    </svg>
  );
}

function FallbackMark({ label }: { label: string }) {
  return (
    <span
      aria-hidden="true"
      className="grid size-4 place-items-center rounded-sm bg-muted text-[10px] font-semibold uppercase text-muted-foreground"
    >
      {label.slice(0, 1)}
    </span>
  );
}

function providerMark(provider: SocialProviderOption) {
  switch (provider.id) {
    case "github":
      return <GithubMark />;
    case "google":
      return <GoogleMark />;
    case "apple":
      return <AppleMark />;
    case "discord":
      return <DiscordMark />;
    case "gitlab":
      return <GitlabMark />;
    default:
      return <FallbackMark label={provider.label} />;
  }
}

function SocialAuthButtons({ providers, redirectTo }: SocialAuthButtonsProps) {
  const [pendingId, setPendingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const isPending = pendingId !== null;

  async function handleSignIn(provider: SocialProviderOption) {
    if (isPending) return;

    setError(null);
    setPendingId(provider.id);

    try {
      const result = await authClient.signIn.social({
        provider: provider.id as SocialProviderId,
        callbackURL: redirectTo ?? "/",
      });

      // On success Better Auth redirects the browser; only surface failures.
      if (result?.error) {
        setError(result.error.message ?? `Could not continue with ${provider.label}.`);
        setPendingId(null);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : `Could not continue with ${provider.label}.`,
      );
      setPendingId(null);
    }
  }

  if (providers.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        No social providers are configured. Continue with your email and password.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-slot="social-auth-buttons">
      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {providers.map((provider) => (
        <Button
          key={provider.id}
          type="button"
          variant="outline"
          className="w-full justify-center gap-2"
          onClick={() => void handleSignIn(provider)}
          disabled={isPending}
          isLoading={pendingId === provider.id}
        >
          {pendingId === provider.id ? null : providerMark(provider)}
          <span>Continue with {provider.label}</span>
        </Button>
      ))}
    </div>
  );
}

export { SocialAuthButtons };
