import type { User } from '@supabase/supabase-js'
import { adminClient } from '../config/supabaseClient'
import { signedFileUrls } from '../utils/fileStorage'
import { HttpError } from '../utils/httpError'

export type AuthProvider = 'email' | 'google' | 'both'
export type SessionProvider = 'email' | 'google' | null

interface UserProfileRow {
  id: string
  full_name: string | null
  email: string | null
  avatar_url: string | null
  auth_provider: string | null
  supabase_user_id: string | null
  is_google_linked: boolean | null
  onboarding_completed_at: string | null
  metadata: Record<string, unknown> | null
}

export interface AuthenticatedUserContext {
  id: string
  authUserId: string
  email: string | null
  fullName: string | null
  avatarUrl: string | null
  authProvider: AuthProvider | null
  isGoogleLinked: boolean
  onboardingCompletedAt: string | null
  sessionProvider: SessionProvider
  userMetadata: Record<string, unknown>
  profileMetadata: Record<string, unknown>
}

const AUTH_CONTEXT_CACHE_TTL_MS = 30_000
const authContextCache = new Map<string, { expiresAt: number; value: AuthenticatedUserContext }>()

function asMetadata(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }

  return {}
}

function getSessionProvider(user: User): SessionProvider {
  const appMetadata = asMetadata((user as User & { app_metadata?: Record<string, unknown> }).app_metadata)
  const provider = typeof appMetadata.provider === 'string' ? appMetadata.provider.trim().toLowerCase() : ''

  if (provider === 'google') {
    return 'google'
  }

  if (provider === 'email') {
    return 'email'
  }

  return null
}

function normalizeAuthProvider(rawProvider?: string | null, sessionProvider?: SessionProvider): AuthProvider | null {
  const normalized = rawProvider?.trim().toLowerCase()

  if (normalized === 'email' || normalized === 'google' || normalized === 'both') {
    return normalized
  }

  if (sessionProvider === 'google') {
    return 'google'
  }

  if (sessionProvider === 'email') {
    return 'email'
  }

  return null
}

function mapAuthenticatedUser(authUser: User, row: UserProfileRow): AuthenticatedUserContext {
  const userMetadata = asMetadata(authUser.user_metadata)
  const profileMetadata = asMetadata(row.metadata)
  const sessionProvider = getSessionProvider(authUser)
  const authProvider = normalizeAuthProvider(row.auth_provider, sessionProvider)
  const fullName =
    row.full_name ??
    (typeof userMetadata.full_name === 'string' ? userMetadata.full_name : null) ??
    (typeof userMetadata.name === 'string' ? userMetadata.name : null) ??
    authUser.email ??
    null

  return {
    id: row.id,
    authUserId: authUser.id,
    email: row.email ?? authUser.email ?? null,
    fullName,
    avatarUrl:
      row.avatar_url ??
      (typeof userMetadata.avatar_url === 'string' ? userMetadata.avatar_url : null),
    authProvider,
    isGoogleLinked: Boolean(row.is_google_linked || authProvider === 'google' || authProvider === 'both'),
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
    sessionProvider,
    userMetadata,
    profileMetadata,
  }
}

function mapAuthenticatedUserFromExistingContext(user: AuthenticatedUserContext, row: UserProfileRow): AuthenticatedUserContext {
  const profileMetadata = asMetadata(row.metadata)
  const authProvider = normalizeAuthProvider(row.auth_provider, user.sessionProvider)
  const fullName =
    row.full_name ??
    (typeof user.userMetadata.full_name === 'string' ? user.userMetadata.full_name : null) ??
    (typeof user.userMetadata.name === 'string' ? user.userMetadata.name : null) ??
    user.email ??
    null

  return {
    id: row.id,
    authUserId: user.authUserId,
    email: row.email ?? user.email ?? null,
    fullName,
    avatarUrl:
      row.avatar_url ??
      (typeof user.userMetadata.avatar_url === 'string' ? user.userMetadata.avatar_url : null),
    authProvider,
    isGoogleLinked: Boolean(row.is_google_linked || authProvider === 'google' || authProvider === 'both'),
    onboardingCompletedAt: row.onboarding_completed_at ?? null,
    sessionProvider: user.sessionProvider,
    userMetadata: user.userMetadata,
    profileMetadata,
  }
}

function getCachedAuthContext(accessToken: string) {
  const cached = authContextCache.get(accessToken)
  if (!cached) {
    return null
  }

  if (cached.expiresAt <= Date.now()) {
    authContextCache.delete(accessToken)
    return null
  }

  return cached.value
}

function setCachedAuthContext(accessToken: string, value: AuthenticatedUserContext) {
  authContextCache.set(accessToken, {
    expiresAt: Date.now() + AUTH_CONTEXT_CACHE_TTL_MS,
    value,
  })
}

export function invalidateAuthContextByUserId(authUserId: string) {
  for (const [token, entry] of authContextCache.entries()) {
    if (entry.value.authUserId === authUserId || entry.value.id === authUserId) {
      authContextCache.delete(token)
    }
  }
}

async function getSupabaseUser(accessToken: string) {
  const { data, error } = await adminClient.auth.getUser(accessToken)

  if (error || !data.user) {
    throw new HttpError(401, 'Invalid or expired access token.')
  }

  return data.user
}

async function findUserById(id: string) {
  const { data, error } = await adminClient
    .from('users')
    .select('id, full_name, email, avatar_url, auth_provider, supabase_user_id, is_google_linked, onboarding_completed_at, metadata')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as UserProfileRow | null) ?? null
}

async function findUserBySupabaseUserId(id: string) {
  const { data, error } = await adminClient
    .from('users')
    .select('id, full_name, email, avatar_url, auth_provider, supabase_user_id, is_google_linked, onboarding_completed_at, metadata')
    .eq('supabase_user_id', id)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as UserProfileRow | null) ?? null
}

async function findUserByEmail(email: string) {
  const { data, error } = await adminClient
    .from('users')
    .select('id, full_name, email, avatar_url, auth_provider, supabase_user_id, is_google_linked, onboarding_completed_at, metadata')
    .eq('email', email)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as UserProfileRow | null) ?? null
}

async function findLinkedUser(authUserId: string) {
  const { data, error } = await adminClient
    .from('users')
    .select('id, full_name, email, avatar_url, auth_provider, supabase_user_id, is_google_linked, onboarding_completed_at, metadata')
    .or(`id.eq.${authUserId},supabase_user_id.eq.${authUserId}`)
    .maybeSingle()

  if (error) {
    throw error
  }

  return (data as UserProfileRow | null) ?? null
}

async function findProfileExtras(authUserId: string) {
  // Non-fatal if migration 038 is not yet applied
  const { data } = await adminClient.from('user_profiles').select('full_name, avatar_storage_path').eq('user_id', authUserId).maybeSingle()
  return data as { full_name?: string | null; avatar_storage_path?: string | null } | null
}

const loadProfile = (authUserId: string) => Promise.all([findLinkedUser(authUserId), findProfileExtras(authUserId).catch(() => null)])

/** Who a token says it is for. Unverified: only good for starting a lookup early, never for trusting the answer. */
function claimedUserId(accessToken: string) {
  try {
    const { sub } = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString()) as { sub?: unknown }
    return typeof sub === 'string' && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null
  } catch {
    return null
  }
}

function nextGoogleAuthProvider(currentProvider: AuthProvider | null) {
  if (currentProvider === 'both') {
    return 'both' satisfies AuthProvider
  }

  if (currentProvider === 'email') {
    return 'both' satisfies AuthProvider
  }

  return 'google' satisfies AuthProvider
}

function assertGoogleSession(user: AuthenticatedUserContext) {
  if (user.sessionProvider !== 'google') {
    throw new HttpError(400, 'This endpoint requires an authenticated Google session.')
  }
}

const authLookups = new Map<string, Promise<AuthenticatedUserContext>>()

export async function getUserFromAccessToken(accessToken: string, options?: { forceRefresh?: boolean }) {
  if (options?.forceRefresh) return lookUpUser(accessToken)
  const cached = getCachedAuthContext(accessToken)
  if (cached) return cached

  // A page asks for several things at once; they share one lookup.
  let lookup = authLookups.get(accessToken)
  if (!lookup) {
    lookup = lookUpUser(accessToken).finally(() => authLookups.delete(accessToken))
    authLookups.set(accessToken, lookup)
  }
  return lookup
}

async function lookUpUser(accessToken: string) {
  // The profile is fetched while the token is being verified, and dropped unless both name the same person.
  const claimedId = claimedUserId(accessToken)
  const early = claimedId ? loadProfile(claimedId) : null
  early?.catch(() => {})

  const authUser = await getSupabaseUser(accessToken)
  const [linkedUser, extProfile] = await (early && claimedId === authUser.id ? early : loadProfile(authUser.id))
  const canonicalUser = linkedUser ?? (authUser.email ? await findUserByEmail(authUser.email) : null)

  if (!canonicalUser) {
    throw new HttpError(404, 'Authenticated user profile could not be resolved.')
  }

  const context = mapAuthenticatedUser(authUser, canonicalUser)
  try {
    if (extProfile) {
      if (extProfile.full_name?.trim()) {
        context.fullName = extProfile.full_name.trim()
      }
      if (extProfile.avatar_storage_path) {
        const urls = await signedFileUrls([extProfile.avatar_storage_path])
        const signed = urls.get(extProfile.avatar_storage_path)
        if (signed) {
          context.avatarUrl = signed
        }
      }
    }
  } catch {
    // A missing picture is no reason to refuse someone.
  }

  setCachedAuthContext(accessToken, context)
  return context
}

export async function syncGoogleLogin(user: AuthenticatedUserContext, accessToken?: string) {
  assertGoogleSession(user)

  const metadata = {
    ...user.profileMetadata,
    ...user.userMetadata,
    full_name: user.fullName ?? user.profileMetadata.full_name ?? user.userMetadata.full_name ?? user.userMetadata.name ?? null,
    avatar_url: user.avatarUrl ?? user.profileMetadata.avatar_url ?? user.userMetadata.avatar_url ?? null,
  }

  const { data, error } = await adminClient
    .from('users')
    .update({
      full_name: user.fullName ?? 'ProdSync User',
      avatar_url: user.avatarUrl,
      auth_provider: nextGoogleAuthProvider(user.authProvider),
      supabase_user_id: user.authUserId,
      is_google_linked: true,
      metadata,
    })
    .eq('id', user.id)
    .select('id, full_name, email, avatar_url, auth_provider, supabase_user_id, is_google_linked, onboarding_completed_at, metadata')
    .single()

  if (error) {
    throw error
  }

  const refreshedUser = mapAuthenticatedUserFromExistingContext(user, data as UserProfileRow)
  if (accessToken) {
    setCachedAuthContext(accessToken, refreshedUser)
  }
  return refreshedUser
}
