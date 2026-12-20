import { adminClient } from '../../config/supabaseClient'
import { invalidateAuthContextByUserId, type AuthenticatedUserContext } from '../../services/auth.service'
import { env } from '../../utils/env'
import { removeFile, signedFileUrls, storeFile } from '../../utils/fileStorage'
import { assertValidUploadedFiles } from '../../utils/fileValidation'
import { HttpError } from '../../utils/httpError'
import { listUserPasskeys, resolveLinkedAuthProviders } from '../auth/passkeys.service'

export interface UserNotificationPreferences {
  join_requests: boolean
  continuity_uploads: boolean
  budget_alerts: boolean
  security_alerts: boolean
}

export interface UserPreferences {
  theme: 'light' | 'dark' | 'system'
  currency: 'INR' | 'USD'
  time_format: '12h' | '24h'
  reduced_motion: boolean
  notifications: UserNotificationPreferences
}

export interface ProfileMissingField {
  key: string
  label: string
}

export interface ProfileResponsePayload {
  profile: {
    userId: string
    email: string | null
    fullName: string
    displayHandle: string
    phone: string
    city: string
    timezone: string
    primaryDepartment: string
    roleTitle: string
    bio: string
    emergencyContactName: string
    emergencyContactPhone: string
    avatarUrl: string | null
    hasCustomAvatar: boolean
    preferences: UserPreferences
    updatedAt: string | null
  }
  completionPercent: number
  missingFields: ProfileMissingField[]
  linkedProviders: {
    emailPassword: boolean
    google: boolean
  }
  passkeyCount: number
}

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  currency: 'INR',
  time_format: '12h',
  reduced_motion: false,
  notifications: {
    join_requests: true,
    continuity_uploads: true,
    budget_alerts: true,
    security_alerts: true,
  },
}

function normalizePreferences(raw: unknown): UserPreferences {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const notifObj =
    obj.notifications && typeof obj.notifications === 'object' && !Array.isArray(obj.notifications)
      ? (obj.notifications as Record<string, unknown>)
      : {}

  const theme = obj.theme === 'light' || obj.theme === 'dark' || obj.theme === 'system' ? obj.theme : 'system'
  const currency = obj.currency === 'USD' || obj.currency === 'INR' ? obj.currency : 'INR'
  const timeFormat = obj.time_format === '24h' || obj.time_format === '12h' ? obj.time_format : '12h'

  return {
    theme,
    currency,
    time_format: timeFormat,
    reduced_motion: Boolean(obj.reduced_motion),
    notifications: {
      join_requests: notifObj.join_requests !== false,
      continuity_uploads: notifObj.continuity_uploads !== false,
      budget_alerts: notifObj.budget_alerts !== false,
      security_alerts: notifObj.security_alerts !== false,
    },
  }
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function computeProfileCompletion(profile: {
  fullName: string
  phone: string
  primaryDepartment: string
  roleTitle: string
  city: string
  timezone: string
  bio: string
  emergencyContactName: string
  emergencyContactPhone: string
}): { completionPercent: number; missingFields: ProfileMissingField[] } {
  const checks: Array<{ key: string; label: string; weight: number; filled: boolean }> = [
    { key: 'full_name', label: 'Full name', weight: 15, filled: Boolean(profile.fullName) },
    { key: 'phone', label: 'Phone number', weight: 20, filled: Boolean(profile.phone) },
    { key: 'primary_department', label: 'Primary department', weight: 20, filled: Boolean(profile.primaryDepartment) },
    { key: 'role_title', label: 'Role title', weight: 15, filled: Boolean(profile.roleTitle) },
    { key: 'city', label: 'City', weight: 10, filled: Boolean(profile.city) },
    { key: 'timezone', label: 'Timezone', weight: 10, filled: Boolean(profile.timezone) },
    {
      key: 'emergency_contact',
      label: 'Emergency contact',
      weight: 5,
      filled: Boolean(profile.emergencyContactName && profile.emergencyContactPhone),
    },
    { key: 'bio', label: 'Short bio', weight: 5, filled: Boolean(profile.bio) },
  ]

  const earned = checks.reduce((sum, item) => sum + (item.filled ? item.weight : 0), 0)
  const missingFields = checks
    .filter(item => !item.filled)
    .map(item => ({ key: item.key, label: item.label }))

  return {
    completionPercent: Math.min(100, Math.max(0, earned)),
    missingFields,
  }
}

export async function getUserProfile(user: AuthenticatedUserContext): Promise<ProfileResponsePayload> {
  const [profileRes, userRes, providers, passkeyList] = await Promise.all([
    adminClient.from('user_profiles').select('*').eq('user_id', user.authUserId).maybeSingle(),
    adminClient.from('users').select('id, full_name, email, phone, avatar_url').eq('id', user.id).maybeSingle(),
    resolveLinkedAuthProviders(user.authUserId),
    adminClient
      .from('user_passkeys')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.authUserId),
  ])

  if (profileRes.error) {
    throw profileRes.error
  }
  if (userRes.error) {
    throw userRes.error
  }

  const row = (profileRes.data ?? {}) as Record<string, unknown>
  const userRow = (userRes.data ?? {}) as Record<string, unknown>

  const avatarStoragePath = cleanText(row.avatar_storage_path) || null
  let signedAvatarUrl: string | null = null
  if (avatarStoragePath) {
    const signedMap = await signedFileUrls([avatarStoragePath])
    signedAvatarUrl = signedMap.get(avatarStoragePath) ?? null
  }

  const fallbackAvatarUrl = cleanText(userRow.avatar_url) || user.avatarUrl || null
  const metaPhone = typeof user.userMetadata.phone === 'string' ? user.userMetadata.phone : ''

  const mergedProfile = {
    userId: user.authUserId,
    email: user.email ?? (cleanText(userRow.email) || providers.email || null),
    fullName: cleanText(row.full_name) || cleanText(userRow.full_name) || user.fullName || '',
    displayHandle: cleanText(row.display_handle),
    phone: cleanText(row.phone) || cleanText(userRow.phone) || cleanText(metaPhone),
    city: cleanText(row.city),
    timezone: cleanText(row.timezone),
    primaryDepartment: cleanText(row.primary_department),
    roleTitle: cleanText(row.role_title),
    bio: cleanText(row.bio),
    emergencyContactName: cleanText(row.emergency_contact_name),
    emergencyContactPhone: cleanText(row.emergency_contact_phone),
    avatarUrl: signedAvatarUrl ?? fallbackAvatarUrl,
    hasCustomAvatar: Boolean(avatarStoragePath && signedAvatarUrl),
    preferences: normalizePreferences(row.preferences),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }

  const { completionPercent, missingFields } = computeProfileCompletion(mergedProfile)

  return {
    profile: mergedProfile,
    completionPercent,
    missingFields,
    linkedProviders: {
      emailPassword: providers.emailPassword,
      google: providers.google,
    },
    passkeyCount: passkeyList.count ?? 0,
  }
}

export interface UpdateUserProfileInput {
  fullName?: string
  displayHandle?: string
  phone?: string
  city?: string
  timezone?: string
  primaryDepartment?: string
  roleTitle?: string
  bio?: string
  emergencyContactName?: string
  emergencyContactPhone?: string
  preferences?: Partial<{
    theme: 'light' | 'dark' | 'system'
    currency: 'INR' | 'USD'
    time_format: '12h' | '24h'
    reduced_motion: boolean
    notifications: Partial<UserNotificationPreferences>
  }>
}

export async function updateUserProfile(
  user: AuthenticatedUserContext,
  input: UpdateUserProfileInput,
): Promise<ProfileResponsePayload> {
  const { data: existingRow, error: fetchError } = await adminClient
    .from('user_profiles')
    .select('*')
    .eq('user_id', user.authUserId)
    .maybeSingle()

  if (fetchError) {
    throw fetchError
  }

  const current = (existingRow ?? {}) as Record<string, unknown>
  const currentPrefs = normalizePreferences(current.preferences)
  const mergedPrefs: UserPreferences = input.preferences
    ? normalizePreferences({
        ...currentPrefs,
        ...input.preferences,
        notifications: {
          ...currentPrefs.notifications,
          ...(input.preferences.notifications ?? {}),
        },
      })
    : currentPrefs

  const nextFullName = input.fullName !== undefined ? input.fullName.trim() : cleanText(current.full_name) || user.fullName || ''
  if (input.fullName !== undefined && !nextFullName) {
    throw new HttpError(400, 'Full name is required.')
  }

  const upsertPayload: Record<string, unknown> = {
    user_id: user.authUserId,
    full_name: nextFullName,
    display_handle: input.displayHandle !== undefined ? input.displayHandle.trim() || null : current.display_handle ?? null,
    phone: input.phone !== undefined ? input.phone.trim() || null : current.phone ?? null,
    city: input.city !== undefined ? input.city.trim() || null : current.city ?? null,
    timezone: input.timezone !== undefined ? input.timezone.trim() || null : current.timezone ?? null,
    primary_department:
      input.primaryDepartment !== undefined ? input.primaryDepartment.trim() || null : current.primary_department ?? null,
    role_title: input.roleTitle !== undefined ? input.roleTitle.trim() || null : current.role_title ?? null,
    bio: input.bio !== undefined ? input.bio.trim() || null : current.bio ?? null,
    emergency_contact_name:
      input.emergencyContactName !== undefined
        ? input.emergencyContactName.trim() || null
        : current.emergency_contact_name ?? null,
    emergency_contact_phone:
      input.emergencyContactPhone !== undefined
        ? input.emergencyContactPhone.trim() || null
        : current.emergency_contact_phone ?? null,
    preferences: mergedPrefs,
    updated_at: new Date().toISOString(),
  }

  const { error: upsertError } = await adminClient
    .from('user_profiles')
    .upsert(upsertPayload, { onConflict: 'user_id' })

  if (upsertError) {
    throw upsertError
  }

  if (input.fullName !== undefined) {
    await adminClient.from('users').update({ full_name: nextFullName }).eq('id', user.id)
    await adminClient.auth.admin
      .updateUserById(user.authUserId, {
        user_metadata: {
          ...user.userMetadata,
          full_name: nextFullName,
        },
      })
      .catch(() => undefined)
    invalidateAuthContextByUserId(user.authUserId)
  }

  return getUserProfile({
    ...user,
    fullName: nextFullName || user.fullName,
  })
}

export async function uploadProfileAvatar(
  user: AuthenticatedUserContext,
  file?: Express.Multer.File,
): Promise<ProfileResponsePayload> {
  if (!file) {
    throw new HttpError(400, 'Please select an image file for your avatar.')
  }

  assertValidUploadedFiles([file], {
    allowedKinds: ['jpeg', 'png', 'webp', 'heic'],
    maxImageBytes: 5 * 1024 * 1024,
  })

  const { data: existingRow } = await adminClient
    .from('user_profiles')
    .select('avatar_storage_path')
    .eq('user_id', user.authUserId)
    .maybeSingle()

  const previousPath = cleanText((existingRow as Record<string, unknown> | null)?.avatar_storage_path) || null
  const stored = await storeFile(user.authUserId, 'avatars', file)

  const { error: upsertError } = await adminClient
    .from('user_profiles')
    .upsert(
      {
        user_id: user.authUserId,
        avatar_storage_path: stored.storagePath,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )

  if (upsertError) {
    await removeFile(stored.storagePath)
    throw upsertError
  }

  if (previousPath) {
    await removeFile(previousPath)
  }

  invalidateAuthContextByUserId(user.authUserId)
  return getUserProfile(user)
}

export async function removeProfileAvatar(user: AuthenticatedUserContext): Promise<ProfileResponsePayload> {
  const { data: existingRow } = await adminClient
    .from('user_profiles')
    .select('avatar_storage_path')
    .eq('user_id', user.authUserId)
    .maybeSingle()

  const previousPath = cleanText((existingRow as Record<string, unknown> | null)?.avatar_storage_path) || null

  const { error } = await adminClient
    .from('user_profiles')
    .upsert(
      {
        user_id: user.authUserId,
        avatar_storage_path: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )

  if (error) {
    throw error
  }

  if (previousPath) {
    await removeFile(previousPath)
  }

  invalidateAuthContextByUserId(user.authUserId)
  return getUserProfile(user)
}

export async function exportUserProfileData(user: AuthenticatedUserContext) {
  const [profilePayload, passkeyData] = await Promise.all([
    getUserProfile(user),
    listUserPasskeys(user),
  ])

  return {
    exportedAt: new Date().toISOString(),
    service: env.webauthnRpName,
    account: {
      userId: user.authUserId,
      email: profilePayload.profile.email,
      linkedProviders: profilePayload.linkedProviders,
    },
    profile: profilePayload.profile,
    completionPercent: profilePayload.completionPercent,
    passkeys: passkeyData.passkeys,
  }
}

function decodeJwtIssuedAtSeconds(token: string): number | null {
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8')
    const parsed = JSON.parse(payloadJson) as { iat?: unknown }
    return typeof parsed.iat === 'number' && Number.isFinite(parsed.iat) ? parsed.iat : null
  } catch {
    return null
  }
}

export async function deleteUserAccount(
  user: AuthenticatedUserContext,
  accessToken: string,
  confirmation: string,
) {
  if (confirmation.trim() !== 'DELETE') {
    throw new HttpError(400, 'Type DELETE to confirm permanent account deletion.')
  }

  const iatSeconds = decodeJwtIssuedAtSeconds(accessToken)
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (!iatSeconds || nowSeconds - iatSeconds > 15 * 60) {
    throw new HttpError(
      403,
      'Recent authentication required. Please sign in again (or use your Passkey) before deleting your account.',
    )
  }

  const { data: ownedProjects, error: projectsError } = await adminClient
    .from('projects')
    .select('id, name')
    .eq('owner_id', user.id)
    .eq('is_archived', false)
    .limit(5)

  if (projectsError) {
    throw projectsError
  }

  if ((ownedProjects ?? []).length > 0) {
    throw new HttpError(
      409,
      'You still own active production projects. Archive or delete those projects before deleting your account.',
    )
  }

  const { data: profileRow } = await adminClient
    .from('user_profiles')
    .select('avatar_storage_path')
    .eq('user_id', user.authUserId)
    .maybeSingle()

  const avatarPath = cleanText((profileRow as Record<string, unknown> | null)?.avatar_storage_path) || null
  if (avatarPath) {
    await removeFile(avatarPath)
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user.authUserId)
  if (deleteError) {
    throw deleteError
  }

  invalidateAuthContextByUserId(user.authUserId)
}
