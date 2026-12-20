import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { adminClient } from '../../config/supabaseClient'
import { consumeCacheStringOnce, setCacheJson } from '../../services/cache.service'
import type { AuthenticatedUserContext } from '../../services/auth.service'
import { env } from '../../utils/env'
import { HttpError } from '../../utils/httpError'
import { getPasskeyDeviceName } from '../../utils/passkeyDeviceName'

const CHALLENGE_PREFIX = 'webauthn:challenge:'
const CHALLENGE_TTL_SECONDS = 60

interface ChallengeRecord {
  challenge: string
  userId: string | null
  createdAt: number
}

interface PasskeyRow {
  id: string
  user_id: string
  credential_id: string
  public_key: string
  counter: number | string
  transports: string[] | null
  device_name: string
  aaguid: string | null
  last_used_at: string | null
  created_at: string
}

export interface LinkedPasskeySummary {
  id: string
  deviceName: string
  transports: string[]
  createdAt: string
  lastUsedAt: string | null
}

export function assertTrustedWebAuthnOrigin(originHeader: string | undefined) {
  if (!originHeader) {
    return
  }
  const normalized = originHeader.trim().replace(/\/+$/, '')
  if (!env.webauthnOrigins.includes(normalized)) {
    throw new HttpError(403, 'Untrusted origin for WebAuthn passkey ceremony.')
  }
}

async function storeChallenge(challenge: string, userId: string | null): Promise<string> {
  const challengeToken = randomUUID()
  const payload: ChallengeRecord = {
    challenge,
    userId,
    createdAt: Date.now(),
  }
  await setCacheJson(`${CHALLENGE_PREFIX}${challengeToken}`, payload, CHALLENGE_TTL_SECONDS)
  return challengeToken
}

async function consumeChallenge(challengeToken: string): Promise<ChallengeRecord> {
  if (!challengeToken || typeof challengeToken !== 'string' || challengeToken.length > 128) {
    throw new HttpError(400, 'Invalid passkey challenge token.')
  }
  const raw = await consumeCacheStringOnce(`${CHALLENGE_PREFIX}${challengeToken}`)
  if (!raw) {
    throw new HttpError(400, 'Passkey challenge expired or was already used. Please try again.')
  }
  try {
    const parsed = JSON.parse(raw) as ChallengeRecord
    if (!parsed?.challenge) {
      throw new Error('Malformed challenge record')
    }
    return parsed
  } catch {
    throw new HttpError(400, 'Invalid passkey challenge state.')
  }
}

function mapPasskeySummary(row: PasskeyRow): LinkedPasskeySummary {
  return {
    id: String(row.id),
    deviceName: row.device_name,
    transports: Array.isArray(row.transports) ? row.transports : [],
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }
}

export async function resolveLinkedAuthProviders(authUserId: string): Promise<{
  emailPassword: boolean
  google: boolean
  email: string | null
}> {
  const [{ data: authData, error: authError }, { data: publicUser }] = await Promise.all([
    adminClient.auth.admin.getUserById(authUserId),
    adminClient
      .from('users')
      .select('id, email, auth_provider, is_google_linked')
      .or(`id.eq.${authUserId},supabase_user_id.eq.${authUserId}`)
      .maybeSingle(),
  ])

  if (authError || !authData?.user) {
    throw new HttpError(404, 'User account could not be found.')
  }

  const authUser = authData.user
  const identities = Array.isArray(authUser.identities) ? authUser.identities : []
  const appMeta = (authUser.app_metadata ?? {}) as Record<string, unknown>
  const providers = Array.isArray(appMeta.providers)
    ? appMeta.providers.filter((p): p is string => typeof p === 'string')
    : []

  const pubRow = publicUser as {
    email?: string | null
    auth_provider?: string | null
    is_google_linked?: boolean | null
  } | null

  const hasGoogle = Boolean(
    identities.some(i => i.provider === 'google') ||
      providers.includes('google') ||
      pubRow?.is_google_linked ||
      pubRow?.auth_provider === 'google' ||
      pubRow?.auth_provider === 'both',
  )

  const hasEmailPassword = Boolean(
    identities.some(i => i.provider === 'email') ||
      providers.includes('email') ||
      pubRow?.auth_provider === 'email' ||
      pubRow?.auth_provider === 'both',
  )

  return {
    emailPassword: hasEmailPassword,
    google: hasGoogle,
    email: authUser.email ?? pubRow?.email ?? null,
  }
}

export async function startPasskeyRegistration(
  user: AuthenticatedUserContext,
  originHeader?: string,
) {
  assertTrustedWebAuthnOrigin(originHeader)

  const { data: existingRows, error } = await adminClient
    .from('user_passkeys')
    .select('credential_id, transports')
    .eq('user_id', user.authUserId)

  if (error) {
    throw error
  }

  const excludeCredentials = ((existingRows ?? []) as Array<{
    credential_id: string
    transports: string[] | null
  }>).map(row => ({
    id: row.credential_id,
    transports: (Array.isArray(row.transports) ? row.transports : []) as AuthenticatorTransport[],
  }))

  const options = await generateRegistrationOptions({
    rpName: env.webauthnRpName,
    rpID: env.webauthnRpId,
    userID: new TextEncoder().encode(user.authUserId),
    userName: user.email || user.authUserId,
    userDisplayName: user.fullName || user.email || 'ProdSync User',
    attestationType: 'none',
    excludeCredentials,
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
  })

  const challengeToken = await storeChallenge(options.challenge, user.authUserId)
  return { options, challengeToken }
}

export async function verifyPasskeyRegistration(
  user: AuthenticatedUserContext,
  params: {
    challengeToken: string
    response: RegistrationResponseJSON
    deviceName?: string
  },
  userAgent: string,
  originHeader?: string,
): Promise<LinkedPasskeySummary> {
  assertTrustedWebAuthnOrigin(originHeader)

  const challengeRecord = await consumeChallenge(params.challengeToken)
  if (!challengeRecord.userId || challengeRecord.userId !== user.authUserId) {
    throw new HttpError(403, 'Passkey registration challenge does not match the authenticated user.')
  }

  let verification
  try {
    verification = await verifyRegistrationResponse({
      response: params.response,
      expectedChallenge: challengeRecord.challenge,
      expectedOrigin: env.webauthnOrigins,
      expectedRPID: env.webauthnRpId,
      requireUserVerification: false,
    })
  } catch (error) {
    throw new HttpError(
      400,
      error instanceof Error ? `Passkey verification failed: ${error.message}` : 'Passkey verification failed.',
    )
  }

  if (!verification.verified || !verification.registrationInfo) {
    throw new HttpError(400, 'Passkey attestation could not be verified.')
  }

  const { credential, aaguid } = verification.registrationInfo
  const transports = Array.isArray(credential.transports)
    ? credential.transports
    : Array.isArray(params.response.response?.transports)
      ? params.response.response.transports
      : []

  const friendlyName =
    params.deviceName?.trim().slice(0, 80) ||
    getPasskeyDeviceName({
      aaguid,
      userAgent,
      transports,
    })

  const publicKeyBase64Url = Buffer.from(credential.publicKey).toString('base64url')

  const { data, error } = await adminClient
    .from('user_passkeys')
    .insert({
      user_id: user.authUserId,
      credential_id: credential.id,
      public_key: publicKeyBase64Url,
      counter: credential.counter ?? 0,
      transports,
      device_name: friendlyName,
      aaguid: aaguid || null,
    })
    .select('id, user_id, credential_id, counter, transports, device_name, aaguid, last_used_at, created_at')
    .single()

  if (error) {
    if ((error as { code?: string }).code === '23505') {
      throw new HttpError(409, 'This passkey is already registered to an account.')
    }
    throw error
  }

  return mapPasskeySummary(data as PasskeyRow)
}

export async function startPasskeyLogin(originHeader?: string) {
  assertTrustedWebAuthnOrigin(originHeader)

  const options = await generateAuthenticationOptions({
    rpID: env.webauthnRpId,
    userVerification: 'preferred',
  })

  const challengeToken = await storeChallenge(options.challenge, null)
  return { options, challengeToken }
}

async function mintSupabaseSessionForUser(authUserId: string) {
  const { data: userLookup, error: userError } = await adminClient.auth.admin.getUserById(authUserId)
  if (userError || !userLookup?.user?.email) {
    throw new HttpError(401, 'Passkey account email could not be resolved for session minting.')
  }

  const email = userLookup.user.email
  const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })

  const hashedToken = linkData?.properties?.hashed_token
  if (linkError || !hashedToken) {
    throw new HttpError(500, 'Could not mint a secure session for passkey sign-in.')
  }

  // Use a short-lived non-persisting anon client so shared backend clients stay stateless
  const ephemeralAnonClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })

  const { data: verifiedData, error: verifyError } = await ephemeralAnonClient.auth.verifyOtp({
    token_hash: hashedToken,
    type: 'magiclink',
  })

  if (verifyError || !verifiedData.session) {
    throw new HttpError(500, 'Failed to establish authenticated session after passkey verification.')
  }

  return {
    session: {
      access_token: verifiedData.session.access_token,
      refresh_token: verifiedData.session.refresh_token,
      expires_in: verifiedData.session.expires_in,
      expires_at: verifiedData.session.expires_at ?? null,
      token_type: verifiedData.session.token_type,
    },
  }
}

export async function verifyPasskeyLogin(
  params: {
    challengeToken: string
    response: AuthenticationResponseJSON
  },
  originHeader?: string,
) {
  assertTrustedWebAuthnOrigin(originHeader)

  const challengeRecord = await consumeChallenge(params.challengeToken)
  if (challengeRecord.userId !== null) {
    throw new HttpError(400, 'Invalid login challenge state.')
  }

  const credentialId = params.response?.id
  if (!credentialId) {
    throw new HttpError(400, 'Missing passkey credential identifier.')
  }

  const { data: passkeyData, error: lookupError } = await adminClient
    .from('user_passkeys')
    .select('id, user_id, credential_id, public_key, counter, transports, device_name, aaguid, last_used_at, created_at')
    .eq('credential_id', credentialId)
    .maybeSingle()

  if (lookupError) {
    throw lookupError
  }

  if (!passkeyData) {
    throw new HttpError(401, 'Passkey not recognized or has been revoked.')
  }

  const passkeyRow = passkeyData as PasskeyRow
  const storedCounter = Number(passkeyRow.counter ?? 0)
  const publicKeyBytes = Uint8Array.from(Buffer.from(passkeyRow.public_key, 'base64url'))

  let verification
  try {
    verification = await verifyAuthenticationResponse({
      response: params.response,
      expectedChallenge: challengeRecord.challenge,
      expectedOrigin: env.webauthnOrigins,
      expectedRPID: env.webauthnRpId,
      requireUserVerification: false,
      credential: {
        id: passkeyRow.credential_id,
        publicKey: publicKeyBytes,
        counter: storedCounter,
        transports: (Array.isArray(passkeyRow.transports) ? passkeyRow.transports : []) as AuthenticatorTransport[],
      },
    })
  } catch (error) {
    throw new HttpError(
      401,
      error instanceof Error ? `Passkey authentication failed: ${error.message}` : 'Passkey authentication failed.',
    )
  }

  if (!verification.verified) {
    throw new HttpError(401, 'Passkey signature verification failed.')
  }

  const newCounter = Number(verification.authenticationInfo.newCounter ?? 0)
  // Replay / clone protection: whenever either counter is non-zero, counter MUST strictly advance.
  // (Synced cloud passkeys use 0/0 without hardware counters.)
  if ((storedCounter > 0 || newCounter > 0) && newCounter <= storedCounter) {
    throw new HttpError(401, 'Possible cloned authenticator detected. Sign-in blocked for your security.')
  }

  const nowIso = new Date().toISOString()
  const { error: updateError } = await adminClient
    .from('user_passkeys')
    .update({
      counter: newCounter,
      last_used_at: nowIso,
    })
    .eq('id', passkeyRow.id)
    .eq('user_id', passkeyRow.user_id)

  if (updateError) {
    throw updateError
  }

  const minted = await mintSupabaseSessionForUser(passkeyRow.user_id)
  return {
    ...minted,
    passkeyId: passkeyRow.id,
    deviceName: passkeyRow.device_name,
  }
}

export async function listUserPasskeys(user: AuthenticatedUserContext) {
  const [{ data, error }, providers] = await Promise.all([
    adminClient
      .from('user_passkeys')
      .select('id, device_name, transports, last_used_at, created_at')
      .eq('user_id', user.authUserId)
      .order('created_at', { ascending: false }),
    resolveLinkedAuthProviders(user.authUserId),
  ])

  if (error) {
    throw error
  }

  const passkeys = ((data ?? []) as PasskeyRow[]).map(mapPasskeySummary)
  const hasFallbackSignIn = providers.emailPassword || providers.google

  return {
    passkeys,
    hasFallbackSignIn,
    canDeleteSinglePasskey: hasFallbackSignIn || passkeys.length > 1,
    linkedProviders: {
      emailPassword: providers.emailPassword,
      google: providers.google,
    },
  }
}

export async function renameUserPasskey(
  user: AuthenticatedUserContext,
  passkeyId: string,
  deviceName: string,
): Promise<LinkedPasskeySummary> {
  const cleanName = deviceName.trim().slice(0, 80)
  if (!cleanName) {
    throw new HttpError(400, 'Device name cannot be empty.')
  }

  const { data, error } = await adminClient
    .from('user_passkeys')
    .update({ device_name: cleanName })
    .eq('id', passkeyId)
    .eq('user_id', user.authUserId)
    .select('id, device_name, transports, last_used_at, created_at')
    .maybeSingle()

  if (error) {
    throw error
  }
  if (!data) {
    throw new HttpError(404, 'Passkey not found.')
  }

  return mapPasskeySummary(data as PasskeyRow)
}

export async function deleteUserPasskey(
  user: AuthenticatedUserContext,
  passkeyId: string,
): Promise<void> {
  const { data: rows, error: listError } = await adminClient
    .from('user_passkeys')
    .select('id')
    .eq('user_id', user.authUserId)

  if (listError) {
    throw listError
  }

  const allPasskeys = (rows ?? []) as Array<{ id: string }>
  const target = allPasskeys.find(row => row.id === passkeyId)
  if (!target) {
    throw new HttpError(404, 'Passkey not found.')
  }

  if (allPasskeys.length <= 1) {
    const providers = await resolveLinkedAuthProviders(user.authUserId)
    if (!providers.emailPassword && !providers.google) {
      throw new HttpError(
        400,
        'Cannot remove your last remaining sign-in method. Add another passkey or link Google first.',
      )
    }
  }

  const { error: deleteError } = await adminClient
    .from('user_passkeys')
    .delete()
    .eq('id', passkeyId)
    .eq('user_id', user.authUserId)

  if (deleteError) {
    throw deleteError
  }
}
