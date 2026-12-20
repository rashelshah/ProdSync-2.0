import { apiFetch, readApiJson } from '@/lib/api'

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

export interface UserProfileData {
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

export interface ProfilePayloadResponse {
  profile: UserProfileData
  completionPercent: number
  missingFields: Array<{ key: string; label: string }>
  linkedProviders: {
    emailPassword: boolean
    google: boolean
  }
  passkeyCount: number
}

export interface UpdateProfileInput {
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

export const profileService = {
  async getProfile(): Promise<ProfilePayloadResponse> {
    const response = await apiFetch('/profile')
    return readApiJson<ProfilePayloadResponse>(response)
  },

  async updateProfile(input: UpdateProfileInput): Promise<ProfilePayloadResponse> {
    const response = await apiFetch('/profile', {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    return readApiJson<ProfilePayloadResponse>(response)
  },

  async uploadAvatar(file: File): Promise<ProfilePayloadResponse> {
    const formData = new FormData()
    formData.append('avatar', file)
    const response = await apiFetch('/profile/avatar', {
      method: 'POST',
      body: formData,
    })
    return readApiJson<ProfilePayloadResponse>(response)
  },

  async removeAvatar(): Promise<ProfilePayloadResponse> {
    const response = await apiFetch('/profile/avatar', {
      method: 'DELETE',
    })
    return readApiJson<ProfilePayloadResponse>(response)
  },

  async exportMyData(): Promise<Blob> {
    const response = await apiFetch('/profile/export')
    if (!response.ok) {
      throw new Error('Could not export your profile data.')
    }
    return response.blob()
  },

  async signOutOtherDevices(): Promise<void> {
    const response = await apiFetch('/auth/sign-out-others', {
      method: 'POST',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async deleteAccount(confirmation: string): Promise<void> {
    const response = await apiFetch('/profile/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirmation }),
    })
    await readApiJson<{ ok: boolean }>(response)
  },
}
