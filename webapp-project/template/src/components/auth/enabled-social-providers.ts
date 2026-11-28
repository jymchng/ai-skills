import * as webappAuthProviders from "@/server/auth/providers"

export interface SocialProviderOption {
  id: string
  label: string
}

type ProviderModule = Record<string, unknown>

const CANDIDATE_EXPORTS = [
  "getEnabledSocialProviders",
  "enabledSocialProviders",
  "socialProviders",
  "getSocialProviders",
] as const

function titleCase(value: string): string {
  return value
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase())
}

function toProviderOption(value: unknown): SocialProviderOption | null {
  if (typeof value === "string" && value.trim()) {
    return { id: value.trim(), label: titleCase(value.trim()) }
  }

  if (typeof value !== "object" || value === null) return null

  const record = value as Record<string, unknown>
  const id = typeof record.id === "string" ? record.id : null
  if (!id) return null

  const label =
    typeof record.label === "string" && record.label.trim()
      ? record.label
      : titleCase(id)

  return { id, label }
}

function extract(candidate: unknown): SocialProviderOption[] | undefined {
  if (!Array.isArray(candidate)) return undefined

  return candidate
    .map(toProviderOption)
    .filter((option): option is SocialProviderOption => option !== null)
}

/**
 * Reads the enabled OAuth providers from the server auth module.
 *
 * Provider configuration is owned by `@/server/auth/providers`; this helper only
 * normalises whatever shape it exposes into the `{ id, label }` list that the
 * client-side `SocialAuthButtons` component needs, so the auth module can stay
 * the single source of truth without leaking server env into client bundles.
 * Anything unrecognised degrades to an empty list (the UI then simply shows the
 * email/password form).
 */
async function getEnabledSocialProviders(): Promise<SocialProviderOption[]> {
  const authProviders = webappAuthProviders as unknown as ProviderModule

  for (const key of CANDIDATE_EXPORTS) {
    const exported = authProviders[key]
    const resolved =
      typeof exported === "function"
        ? await (exported as () => unknown)()
        : await exported

    const providers = extract(resolved)
    if (providers) return providers
  }

  return []
}

export { getEnabledSocialProviders }
