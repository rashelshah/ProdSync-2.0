import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Database,
  Download,
  Fingerprint,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sun,
  Trash2,
  UploadCloud,
  User as UserIcon,
} from 'lucide-react'
import { CachedImage } from '@/components/media/CachedImage'
import { AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_DANGER,
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import { PageLoader } from '@/components/system/SystemStates'
import { useTheme, type AppearancePreference } from '@/components/theme/ThemeProvider'
import { useAuthStore } from '@/features/auth/auth.store'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  isWebAuthnCancellation,
  isWebAuthnSupported,
  passkeysService,
  type LinkedPasskey,
} from '@/services/passkeys.service'
import {
  profileService,
  type ProfilePayloadResponse,
  type UserNotificationPreferences,
  type UserPreferences,
} from '@/services/profile.service'
import { cn, formatDate, timeAgo } from '@/utils'

export type ProfileTabId = 'identity' | 'security' | 'preferences' | 'account'

const DEPARTMENT_OPTIONS = [
  { value: '', label: 'Select department' },
  { value: 'Production', label: 'Production' },
  { value: 'Direction', label: 'Direction' },
  { value: 'Camera & Assets', label: 'Camera & Assets' },
  { value: 'Art Department', label: 'Art Department' },
  { value: 'Locations', label: 'Locations' },
  { value: 'Wardrobe & Makeup', label: 'Wardrobe & Makeup' },
  { value: 'Crew & Wages', label: 'Crew & Wages' },
  { value: 'Actor & Juniors', label: 'Actor & Juniors' },
  { value: 'Transport & Logistics', label: 'Transport & Logistics' },
  { value: 'Accommodation & Travel', label: 'Accommodation & Travel' },
  { value: 'Food & Beverages', label: 'Food & Beverages' },
]

const TIMEZONE_OPTIONS = [
  { value: '', label: 'Select timezone' },
  { value: 'Asia/Kolkata', label: 'IST (Asia/Kolkata · UTC+5:30)' },
  { value: 'America/Los_Angeles', label: 'PT (America/Los_Angeles)' },
  { value: 'America/New_York', label: 'ET (America/New_York)' },
  { value: 'Europe/London', label: 'GMT/BST (Europe/London)' },
  { value: 'Asia/Dubai', label: 'GST (Asia/Dubai)' },
  { value: 'Asia/Singapore', label: 'SGT (Asia/Singapore)' },
  { value: 'Australia/Sydney', label: 'AEST (Australia/Sydney)' },
]

function resolvePasskeyIcon(passkey: LinkedPasskey) {
  const lower = passkey.deviceName.toLowerCase()
  if (/iphone|android|phone|pixel/.test(lower)) return Smartphone
  if (/security key|yubikey/.test(lower)) return KeyRound
  return Laptop
}

function CompletionRing({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent))
  const r = 18
  const c = 2 * Math.PI * r
  const offset = c - (clamped / 100) * c

  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center">
      <svg className="h-11 w-11 -rotate-90" viewBox="0 0 44 44" aria-hidden="true">
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          className="text-black/10 dark:text-white/10"
        />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="text-[color:var(--app-accent)] transition-[stroke-dashoffset] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        />
      </svg>
      <span className="absolute text-[10.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
        {clamped}%
      </span>
    </div>
  )
}

export function ProfileView() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()

  const user = useAuthStore(s => s.user)
  const refreshCurrentUser = useAuthStore(s => s.refreshCurrentUser)
  const logout = useAuthStore(s => s.logout)
  const { setAppearance, setReducedMotion } = useTheme()

  const rawTab = searchParams.get('tab')
  const activeTab: ProfileTabId =
    rawTab === 'security' || rawTab === 'preferences' || rawTab === 'account' ? rawTab : 'identity'

  const setActiveTab = (tabId: ProfileTabId) => {
    const next = new URLSearchParams(searchParams)
    next.set('tab', tabId)
    setSearchParams(next, { replace: true })
  }

  const backWorkspacePath = useMemo(() => {
    const stateFrom = (location.state as { from?: string } | null)?.from
    if (stateFrom && stateFrom !== '/profile') return stateFrom
    if (typeof window !== 'undefined') {
      const saved = window.sessionStorage.getItem('prodsync.last_workspace_path')
      if (saved && saved !== '/profile') return saved
    }
    return '/dashboard'
  }, [location.state])

  const profileQuery = useQuery({
    queryKey: ['user-profile', user?.id],
    queryFn: () => profileService.getProfile(),
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  })

  const passkeysQuery = useQuery({
    queryKey: ['user-passkeys', user?.id],
    queryFn: () => passkeysService.listPasskeys(),
    enabled: Boolean(user?.id),
    staleTime: 30_000,
  })

  const avatarInputRef = useRef<HTMLInputElement | null>(null)
  const [formState, setFormState] = useState({
    fullName: '',
    displayHandle: '',
    phone: '',
    city: '',
    timezone: '',
    primaryDepartment: '',
    roleTitle: '',
    bio: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
  })
  const [dirtyIdentity, setDirtyIdentity] = useState(false)

  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [revokeTarget, setRevokeTarget] = useState<LinkedPasskey | null>(null)
  const [signOutOthersOpen, setSignOutOthersOpen] = useState(false)
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [isAddingPasskey, setIsAddingPasskey] = useState(false)

  const data = profileQuery.data
  const passkeysData = passkeysQuery.data

  useEffect(() => {
    if (!data?.profile || dirtyIdentity) return
    setFormState({
      fullName: data.profile.fullName,
      displayHandle: data.profile.displayHandle,
      phone: data.profile.phone,
      city: data.profile.city,
      timezone: data.profile.timezone,
      primaryDepartment: data.profile.primaryDepartment,
      roleTitle: data.profile.roleTitle,
      bio: data.profile.bio,
      emergencyContactName: data.profile.emergencyContactName,
      emergencyContactPhone: data.profile.emergencyContactPhone,
    })
  }, [data?.profile, dirtyIdentity])

  const updateProfileMutation = useMutation({
    mutationFn: (payload: Parameters<typeof profileService.updateProfile>[0]) =>
      profileService.updateProfile(payload),
    onSuccess: async (updated) => {
      queryClient.setQueryData(['user-profile', user?.id], updated)
      setDirtyIdentity(false)
      await refreshCurrentUser()
      showSuccess('Profile updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not update profile.')),
  })

  const uploadAvatarMutation = useMutation({
    mutationFn: (file: File) => profileService.uploadAvatar(file),
    onSuccess: async (updated) => {
      queryClient.setQueryData(['user-profile', user?.id], updated)
      await refreshCurrentUser()
      showSuccess('Profile photo updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not upload avatar.')),
  })

  const removeAvatarMutation = useMutation({
    mutationFn: () => profileService.removeAvatar(),
    onSuccess: async (updated) => {
      queryClient.setQueryData(['user-profile', user?.id], updated)
      await refreshCurrentUser()
      showSuccess('Profile photo removed.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not remove avatar.')),
  })

  const renamePasskeyMutation = useMutation({
    mutationFn: ({ id, deviceName }: { id: string; deviceName: string }) =>
      passkeysService.renamePasskey(id, deviceName),
    onSuccess: async () => {
      setRenamingId(null)
      await queryClient.invalidateQueries({ queryKey: ['user-passkeys', user?.id] })
      showSuccess('Passkey renamed.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not rename passkey.')),
  })

  const deletePasskeyMutation = useMutation({
    mutationFn: (id: string) => passkeysService.deletePasskey(id),
    onSuccess: async () => {
      setRevokeTarget(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-passkeys', user?.id] }),
        queryClient.invalidateQueries({ queryKey: ['user-profile', user?.id] }),
      ])
      showSuccess('Passkey removed.')
    },
    onError: (err) => {
      setRevokeTarget(null)
      showError(resolveErrorMessage(err, 'Could not revoke passkey.'))
    },
  })

  const signOutOthersMutation = useMutation({
    mutationFn: () => profileService.signOutOtherDevices(),
    onSuccess: () => {
      setSignOutOthersOpen(false)
      showSuccess('Signed out of all other active devices.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not sign out of other devices.')),
  })

  const deleteAccountMutation = useMutation({
    mutationFn: (confirmation: string) => profileService.deleteAccount(confirmation),
    onSuccess: async () => {
      setDeleteAccountOpen(false)
      showSuccess('Your account has been permanently deleted.')
      await logout()
      navigate('/auth', { replace: true })
    },
    onError: (err) => {
      setDeleteError(resolveErrorMessage(err, 'Account deletion could not be completed.'))
    },
  })

  const handleAddPasskey = async () => {
    setIsAddingPasskey(true)
    try {
      const created = await passkeysService.registerPasskey()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['user-passkeys', user?.id] }),
        queryClient.invalidateQueries({ queryKey: ['user-profile', user?.id] }),
      ])
      setRenamingId(created.id)
      setRenameDraft(created.deviceName)
      showSuccess(`Passkey "${created.deviceName}" linked! You can customize its name below.`)
    } catch (err) {
      if (isWebAuthnCancellation(err)) {
        showError('Passkey setup cancelled on device.')
      } else {
        showError(resolveErrorMessage(err, 'Could not register passkey on this device.'))
      }
    } finally {
      setIsAddingPasskey(false)
    }
  }

  const prefSeqRef = useRef(0)
  const prefInFlightRef = useRef(0)
  const prefRollbackRef = useRef<ProfilePayloadResponse | null>(null)

  const commitPreferencesOptimistic = (nextPrefs: UserPreferences, successMessage: string) => {
    const queryKey = ['user-profile', user?.id] as const
    const current = queryClient.getQueryData<ProfilePayloadResponse>(queryKey)
    if (!current) return

    if (prefInFlightRef.current === 0) {
      prefRollbackRef.current = current
    }
    prefInFlightRef.current += 1
    const seq = ++prefSeqRef.current

    setAppearance(nextPrefs.theme as AppearancePreference)
    setReducedMotion(nextPrefs.reduced_motion)

    queryClient.setQueryData<ProfilePayloadResponse>(queryKey, {
      ...current,
      profile: {
        ...current.profile,
        preferences: nextPrefs,
      },
    })

    void profileService
      .updateProfile({ preferences: nextPrefs })
      .then((updated) => {
        if (seq === prefSeqRef.current) {
          queryClient.setQueryData(queryKey, updated)
          prefRollbackRef.current = null
          showSuccess(successMessage, { id: 'profile-pref-save' })
        }
      })
      .catch(() => {
        if (seq === prefSeqRef.current) {
          const rollback = prefRollbackRef.current
          if (rollback) {
            queryClient.setQueryData(queryKey, rollback)
            setAppearance(rollback.profile.preferences.theme as AppearancePreference)
            setReducedMotion(rollback.profile.preferences.reduced_motion)
            prefRollbackRef.current = null
          }
          showError("Couldn't save preference. Please try again.", { id: 'profile-pref-save' })
        }
      })
      .finally(() => {
        prefInFlightRef.current = Math.max(0, prefInFlightRef.current - 1)
      })
  }

  const handlePreferencePatch = (patch: Partial<UserPreferences>) => {
    if (!data?.profile.preferences) return
    const nextPrefs: UserPreferences = {
      ...data.profile.preferences,
      ...patch,
      notifications: {
        ...data.profile.preferences.notifications,
        ...(patch.notifications ?? {}),
      },
    }

    let message = 'Preferences updated.'
    if (patch.theme === 'light') message = 'Theme updated to Light'
    else if (patch.theme === 'dark') message = 'Theme updated to Obsidian Dark'
    else if (patch.theme === 'system') message = 'Theme set to System'
    else if (patch.currency === 'INR') message = 'Currency set to INR (₹)'
    else if (patch.currency === 'USD') message = 'Currency set to USD ($)'
    else if (patch.time_format === '12h') message = 'Time format set to 12-hour'
    else if (patch.time_format === '24h') message = 'Time format set to 24-hour'
    else if (patch.reduced_motion === true) message = 'Reduced motion enabled'
    else if (patch.reduced_motion === false) message = 'Full motion enabled'

    commitPreferencesOptimistic(nextPrefs, message)
  }

  const handleNotificationToggle = (key: keyof UserNotificationPreferences) => {
    if (!data?.profile.preferences) return
    const next = !data.profile.preferences.notifications[key]
    const labels: Record<keyof UserNotificationPreferences, string> = {
      join_requests: 'Crew join requests',
      continuity_uploads: 'Continuity uploads',
      budget_alerts: 'Budget alerts',
      security_alerts: 'Security alerts',
    }
    const nextPrefs: UserPreferences = {
      ...data.profile.preferences,
      notifications: {
        ...data.profile.preferences.notifications,
        [key]: next,
      },
    }
    commitPreferencesOptimistic(
      nextPrefs,
      `${labels[key]} turned ${next ? 'on' : 'off'}`,
    )
  }

  const handleExportData = async () => {
    setIsExporting(true)
    try {
      const blob = await profileService.exportMyData()
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'prodsync-profile-export.json'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      showSuccess('Profile export downloaded.')
    } catch (err) {
      showError(resolveErrorMessage(err, 'Could not export profile data.'))
    } finally {
      setIsExporting(false)
    }
  }

  const tabs: ModuleTabItem<ProfileTabId>[] = [
    { id: 'identity', label: 'Identity & Set Info', icon: UserIcon },
    {
      id: 'security',
      label: 'Sign-In & Security',
      icon: ShieldCheck,
      badge: passkeysData?.passkeys.length ?? data?.passkeyCount ?? 0,
    },
    { id: 'preferences', label: 'Preferences & Toggles', icon: SlidersHorizontal },
    { id: 'account', label: 'Data & Account', icon: Database },
  ]

  if (profileQuery.isLoading && !data) {
    return <PageLoader open message="Loading your profile..." />
  }

  const profile = data?.profile
  const completionPercent = data?.completionPercent ?? 0
  const missingFields = data?.missingFields ?? []
  const prefs = profile?.preferences
  const webAuthnSupported = isWebAuthnSupported()

  const missingSummaryText =
    missingFields.length === 0
      ? 'Your production profile is complete and ready for call sheets.'
      : `Add ${missingFields
          .slice(0, 2)
          .map(f => f.label.toLowerCase())
          .join(' and ')} so producers can recognize you on call sheets.`

  return (
    <div className="page-shell mx-auto max-w-4xl">
      {/* Top Back Navigation */}
      <div className="mb-3 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate(backWorkspacePath)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 text-[12.5px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Back to Workspace</span>
        </button>
      </div>

      {/* Editorial Profile Header Card */}
      <div className="rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-5">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)]">
              {profile?.avatarUrl ? (
                <CachedImage
                  src={profile.avatarUrl}
                  alt={profile.fullName || 'User avatar'}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[color:var(--app-text)] text-xl font-semibold text-[color:var(--app-bg)]">
                  {(profile?.fullName || user?.name || 'U').charAt(0).toUpperCase()}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <p className="text-[10.5px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                Profile & Security
              </p>
              <h1
                className="truncate text-[22px] font-semibold tracking-tight text-[color:var(--app-text)]"
                style={{ fontFamily: '"Newsreader", Georgia, serif' }}
              >
                {profile?.fullName || user?.name || 'ProdSync User'}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[12.5px] text-[color:var(--app-muted)]">
                <span className="truncate">{profile?.email ?? user?.email}</span>
                {profile?.roleTitle || profile?.primaryDepartment ? (
                  <span className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                    {[profile.roleTitle, profile.primaryDepartment].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/heic"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    if (file) uploadAvatarMutation.mutate(file)
                  }}
                />
                <button
                  type="button"
                  disabled={uploadAvatarMutation.isPending}
                  onClick={() => avatarInputRef.current?.click()}
                  className={cn(FORM_BTN_SECONDARY, 'h-7 px-2.5 text-[11.5px]')}
                >
                  {uploadAvatarMutation.isPending ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <UploadCloud className="h-3 w-3" />
                  )}
                  <span>{profile?.hasCustomAvatar ? 'Change photo' : 'Upload photo'}</span>
                </button>
                {profile?.hasCustomAvatar ? (
                  <button
                    type="button"
                    disabled={removeAvatarMutation.isPending}
                    onClick={() => removeAvatarMutation.mutate()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[11.5px] font-medium text-[color:var(--app-muted)] transition-colors hover:text-red-500 disabled:opacity-60"
                  >
                    {removeAvatarMutation.isPending ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : null}
                    <span>{removeAvatarMutation.isPending ? 'Removing...' : 'Remove'}</span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {/* Completion Ring & Missing Guidance */}
          <div className="flex items-center gap-3 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3.5 py-2.5 sm:max-w-[270px]">
            <CompletionRing percent={completionPercent} />
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-[color:var(--app-text)]">
                {completionPercent}% complete
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-[color:var(--app-muted)]">
                {missingSummaryText}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="mt-4">
        <ModuleTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={setActiveTab}
          ariaLabel="Profile sections"
          idPrefix="profile-tab"
        />
      </div>

      {/* Active Tab Content */}
      <div key={activeTab} className="prodsync-tab-panel mt-4">
        {activeTab === 'identity' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!formState.fullName.trim()) {
                showError('Full name is required.')
                return
              }
              updateProfileMutation.mutate(formState)
            }}
            className="space-y-5"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField label="Full Name" required>
                <input
                  type="text"
                  value={formState.fullName}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, fullName: e.target.value }))
                  }}
                  placeholder="Rhea Kapoor"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>

              <FormField label="Display Handle" hint="Shown on quick notes">
                <input
                  type="text"
                  value={formState.displayHandle}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, displayHandle: e.target.value }))
                  }}
                  placeholder="@rhea.k"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>

              <FormField label="Phone">
                <input
                  type="tel"
                  value={formState.phone}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, phone: e.target.value }))
                  }}
                  placeholder="+91 98200 12345"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>

              <FormField label="City">
                <input
                  type="text"
                  value={formState.city}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, city: e.target.value }))
                  }}
                  placeholder="Mumbai"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>

              <FormField label="Primary Department">
                <AppSelect
                  value={formState.primaryDepartment}
                  onChange={(val) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, primaryDepartment: val }))
                  }}
                  options={DEPARTMENT_OPTIONS}
                  ariaLabel="Primary Department"
                />
              </FormField>

              <FormField label="Role Title">
                <input
                  type="text"
                  value={formState.roleTitle}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, roleTitle: e.target.value }))
                  }}
                  placeholder="Costume Supervisor"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>

              <FormField label="Timezone" className="sm:col-span-2">
                <AppSelect
                  value={formState.timezone}
                  onChange={(val) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, timezone: val }))
                  }}
                  options={TIMEZONE_OPTIONS}
                  ariaLabel="Timezone"
                />
              </FormField>

              <FormField label="Short Bio" hint="Credits or gear notes" className="sm:col-span-2">
                <textarea
                  rows={3}
                  value={formState.bio}
                  onChange={(e) => {
                    setDirtyIdentity(true)
                    setFormState(s => ({ ...s, bio: e.target.value }))
                  }}
                  placeholder="Lead production coordinator covering Mumbai & Hyderabad units..."
                  className={FORM_TEXTAREA_CLASS}
                />
              </FormField>
            </div>

            <TaperedDivider />

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">
                    Emergency Contact
                  </h2>
                  <p className="text-[12px] text-[color:var(--app-muted)]">
                    Shared only during critical on-set emergencies.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                  <Lock className="h-3 w-3 text-[color:var(--app-accent)]" aria-hidden="true" />
                  <span>Encrypted at rest, only visible to you</span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <FormField label="Emergency Contact Name">
                  <input
                    type="text"
                    value={formState.emergencyContactName}
                    onChange={(e) => {
                      setDirtyIdentity(true)
                      setFormState(s => ({ ...s, emergencyContactName: e.target.value }))
                    }}
                    placeholder="Contact name"
                    className={FORM_INPUT_CLASS}
                  />
                </FormField>

                <FormField label="Emergency Contact Phone">
                  <input
                    type="tel"
                    value={formState.emergencyContactPhone}
                    onChange={(e) => {
                      setDirtyIdentity(true)
                      setFormState(s => ({ ...s, emergencyContactPhone: e.target.value }))
                    }}
                    placeholder="+91 98200 99887"
                    className={FORM_INPUT_CLASS}
                  />
                </FormField>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              {dirtyIdentity ? (
                <button
                  type="button"
                  onClick={() => setDirtyIdentity(false)}
                  className={FORM_BTN_SECONDARY}
                >
                  Discard
                </button>
              ) : null}
              <button
                type="submit"
                disabled={!dirtyIdentity || updateProfileMutation.isPending}
                className={FORM_BTN_PRIMARY}
              >
                {updateProfileMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>Save Identity</span>
              </button>
            </div>
          </form>
        ) : null}

        {activeTab === 'security' ? (
          <div className="space-y-6">
            {/* Connected Accounts */}
            <div>
              <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">
                Connected Accounts
              </h2>
              <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
                Sign-in methods verified for this account.
              </p>

              <div className="mt-3 divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
                <div className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                      Email & Password
                    </p>
                    <p className="text-[12px] text-[color:var(--app-muted)]">
                      {profile?.email ?? user?.email}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-[11px] font-medium',
                      passkeysData?.linkedProviders.emailPassword ?? data?.linkedProviders.emailPassword
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)]',
                    )}
                  >
                    {(passkeysData?.linkedProviders.emailPassword ?? data?.linkedProviders.emailPassword)
                      ? 'Connected'
                      : 'Not set'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">Google</p>
                    <p className="text-[12px] text-[color:var(--app-muted)]">
                      OAuth sign-in via Google Workspace or personal Gmail
                    </p>
                  </div>
                  <span
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-[11px] font-medium',
                      passkeysData?.linkedProviders.google ?? data?.linkedProviders.google
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)]',
                    )}
                  >
                    {(passkeysData?.linkedProviders.google ?? data?.linkedProviders.google)
                      ? 'Connected'
                      : 'Not linked'}
                  </span>
                </div>
              </div>
            </div>

            <TaperedDivider />

            {/* Passkeys & Biometrics */}
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[color:var(--app-text)]">
                    <Fingerprint className="h-4 w-4 text-[color:var(--app-accent)]" aria-hidden="true" />
                    <span>Passkeys & Biometrics</span>
                  </h2>
                  <p className="mt-1 max-w-xl text-[12.5px] leading-relaxed text-[color:var(--app-muted)]">
                    Sign in faster and safer using your device&apos;s Fingerprint, Face ID, Touch ID,
                    or Windows Hello. Your biometric data never leaves your device.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!webAuthnSupported || isAddingPasskey}
                  onClick={() => void handleAddPasskey()}
                  title={
                    webAuthnSupported
                      ? 'Register a passkey on this device'
                      : "Passkeys aren't supported on this browser"
                  }
                  className={cn(FORM_BTN_PRIMARY, 'shrink-0')}
                >
                  {isAddingPasskey ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>{isAddingPasskey ? 'Waiting for device...' : 'Add Passkey'}</span>
                </button>
              </div>

              {!webAuthnSupported ? (
                <div className="border-l-2 border-amber-500 bg-amber-500/10 px-3.5 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
                  This browser does not support WebAuthn Passkeys. Open ProdSync in Chrome, Safari,
                  Edge, or Firefox on a supported device to enroll biometrics.
                </div>
              ) : null}

              {passkeysQuery.isLoading ? (
                <p className="py-4 text-[13px] text-[color:var(--app-muted)]">Loading linked passkeys...</p>
              ) : !passkeysData?.passkeys.length ? (
                <div className="rounded-xl border border-dashed border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] px-4 py-7 text-center">
                  <Fingerprint
                    className="mx-auto h-7 w-7 text-[color:var(--app-muted)]"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  <p className="mt-2 text-[13.5px] font-medium text-[color:var(--app-text)]">
                    No passkeys linked yet
                  </p>
                  <p className="mt-1 text-[12px] text-[color:var(--app-muted)]">
                    Add your current laptop or phone for passwordless biometric sign-in.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
                  {passkeysData.passkeys.map((pk) => {
                    const Icon = resolvePasskeyIcon(pk)
                    const isRenaming = renamingId === pk.id
                    const disableRevoke = !passkeysData.canDeleteSinglePasskey

                    return (
                      <div
                        key={pk.id}
                        className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text)]">
                            <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                          </div>
                          <div className="min-w-0 flex-1">
                            {isRenaming ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault()
                                  renamePasskeyMutation.mutate({ id: pk.id, deviceName: renameDraft })
                                }}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  maxLength={80}
                                  autoFocus
                                  className={cn(FORM_INPUT_CLASS, 'h-8 max-w-xs text-[13px]')}
                                />
                                <button
                                  type="submit"
                                  disabled={!renameDraft.trim() || renamePasskeyMutation.isPending}
                                  className={cn(FORM_BTN_PRIMARY, 'h-8 px-2.5 text-xs')}
                                >
                                  {renamePasskeyMutation.isPending ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : null}
                                  <span>{renamePasskeyMutation.isPending ? 'Saving...' : 'Save'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                  className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-xs')}
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <>
                                <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                                  {pk.deviceName}
                                </p>
                                <p className="mt-0.5 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                                  Added {formatDate(pk.createdAt)} · Last used{' '}
                                  {pk.lastUsedAt ? timeAgo(pk.lastUsedAt) : 'Never'}
                                </p>
                              </>
                            )}
                          </div>
                        </div>

                        {!isRenaming ? (
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setRenamingId(pk.id)
                                setRenameDraft(pk.deviceName)
                              }}
                              className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-xs')}
                            >
                              <Pencil className="h-3 w-3" />
                              <span>Rename</span>
                            </button>
                            <button
                              type="button"
                              disabled={disableRevoke}
                              title={
                                disableRevoke
                                  ? 'Cannot remove your last remaining sign-in method.'
                                  : `Revoke ${pk.deviceName}`
                              }
                              onClick={() => setRevokeTarget(pk)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-500/25 px-2.5 text-xs font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-45 dark:text-red-400"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Revoke</span>
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <TaperedDivider />

            {/* Active Sessions */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">
                  Active Sessions
                </h2>
                <p className="text-[12.5px] text-[color:var(--app-muted)]">
                  Sign out everywhere else while keeping your current session active.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSignOutOthersOpen(true)}
                className={FORM_BTN_SECONDARY}
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out of all other devices</span>
              </button>
            </div>
          </div>
        ) : null}

        {activeTab === 'preferences' && prefs ? (
          <div className="space-y-6">
            {/* Appearance */}
            <div className="space-y-3">
              <div>
                <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">Appearance</h2>
                <p className="text-[12.5px] text-[color:var(--app-muted)]">
                  Choose Light, Obsidian Dark, or follow your operating system setting.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {(
                  [
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'dark', label: 'Obsidian Dark', icon: Moon },
                    { id: 'system', label: 'System', icon: Monitor },
                  ] as const
                ).map((option) => {
                  const Icon = option.icon
                  const active = prefs.theme === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handlePreferencePatch({ theme: option.id })}
                      className={cn(
                        'flex h-11 items-center gap-2.5 rounded-lg border px-3.5 text-[13px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98]',
                        active
                          ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-text-secondary)] hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      <Icon className="h-4 w-4" strokeWidth={1.75} />
                      <span>{option.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <TaperedDivider />

            {/* Currency, Time & Motion */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[color:var(--app-text-secondary)]">Currency</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['INR', 'USD'] as const).map((curr) => (
                    <button
                      key={curr}
                      type="button"
                      onClick={() => handlePreferencePatch({ currency: curr })}
                      className={cn(
                        'h-9 rounded-lg border text-[12.5px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98]',
                        prefs.currency === curr
                          ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {curr === 'INR' ? 'INR (₹)' : 'USD ($)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[color:var(--app-text-secondary)]">Time Format</p>
                <div className="grid grid-cols-2 gap-2">
                  {(['12h', '24h'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => handlePreferencePatch({ time_format: fmt })}
                      className={cn(
                        'h-9 rounded-lg border text-[12.5px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98]',
                        prefs.time_format === fmt
                          ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {fmt === '12h' ? '12-hour' : '24-hour'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[color:var(--app-text-secondary)]">Motion</p>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: false, label: 'Full' },
                    { value: true, label: 'Reduced' },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => handlePreferencePatch({ reduced_motion: opt.value })}
                      className={cn(
                        'h-9 rounded-lg border text-[12.5px] font-medium transition-[background-color,border-color,color,transform] duration-150 ease-out active:scale-[0.98]',
                        prefs.reduced_motion === opt.value
                          ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                          : 'border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <TaperedDivider />

            {/* Notifications */}
            <div className="space-y-3">
              <div>
                <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">Notifications</h2>
                <p className="text-[12.5px] text-[color:var(--app-muted)]">
                  Choose which workspace events and security notices notify you.
                </p>
              </div>
              <div className="overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface)] divide-y divide-[color:var(--app-hairline)]">
                {(
                  [
                    {
                      key: 'join_requests',
                      title: 'Crew join requests',
                      desc: 'Alert when new crew members request access via project code or link.',
                    },
                    {
                      key: 'continuity_uploads',
                      title: 'Continuity uploads',
                      desc: 'Updates when wardrobe or scouting photo sets are logged on set.',
                    },
                    {
                      key: 'budget_alerts',
                      title: 'Budget alerts',
                      desc: 'Over-allocation warnings and executive budget approvals.',
                    },
                    {
                      key: 'security_alerts',
                      title: 'Security alerts',
                      desc: 'Notices for new passkey links or sign-ins from unfamiliar devices.',
                    },
                  ] as const
                ).map((item) => {
                  const enabled = prefs.notifications[item.key]
                  return (
                    <div key={item.key} className="flex items-center justify-between gap-4 px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                          {item.title}
                        </p>
                        <p className="text-[12px] text-[color:var(--app-muted)]">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => handleNotificationToggle(item.key)}
                        className={cn(
                          'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-[background-color,border-color] duration-150 ease-out',
                          enabled
                            ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent)]'
                            : 'border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)]',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-block h-4 w-4 rounded-full transition-transform duration-150 ease-out',
                            enabled
                              ? 'translate-x-5 bg-[color:var(--app-accent-fg)]'
                              : 'translate-x-1 bg-[color:var(--app-muted)]',
                          )}
                        />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === 'account' ? (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-[14.5px] font-semibold text-[color:var(--app-text)]">
                  Export Your Data
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[color:var(--app-muted)]">
                  Download a portable JSON copy of your profile, linked devices metadata, and preferences.
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleExportData()}
                className={cn(FORM_BTN_SECONDARY, 'shrink-0')}
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Export my data (JSON)</span>
              </button>
            </div>

            <TaperedDivider />

            <div className="border-l-2 border-red-500 bg-red-500/[0.06] px-4 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span>Danger Zone: Delete Account</span>
                  </h2>
                  <p className="mt-1 max-w-xl text-[12.5px] text-[color:var(--app-text-secondary)]">
                    Permanently remove your profile, passkeys, and personal access. Requires recent
                    sign-in verification (within the last 15 minutes).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmText('')
                    setDeleteError(null)
                    setDeleteAccountOpen(true)
                  }}
                  className={cn(FORM_BTN_DANGER, 'shrink-0')}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Account</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {/* Confirm Revoke Passkey */}
      <ConfirmAppModal
        open={Boolean(revokeTarget)}
        title="Revoke Passkey"
        message={`Remove "${revokeTarget?.deviceName ?? ''}" from your account? That device will no longer be able to sign in with biometrics until re-added.`}
        confirmLabel="Revoke Passkey"
        tone="danger"
        isSubmitting={deletePasskeyMutation.isPending}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) deletePasskeyMutation.mutate(revokeTarget.id)
        }}
      />

      {/* Confirm Sign Out Other Devices */}
      <ConfirmAppModal
        open={signOutOthersOpen}
        title="Sign Out Other Devices"
        message="End all active ProdSync sessions on your other phones, tablets, and computers? Your current session will stay signed in."
        confirmLabel="Sign out others"
        tone="primary"
        isSubmitting={signOutOthersMutation.isPending}
        onClose={() => setSignOutOthersOpen(false)}
        onConfirm={() => signOutOthersMutation.mutate()}
      />

      {/* Confirm Delete Account (requires typed DELETE confirmation) */}
      <AppModal
        open={deleteAccountOpen}
        onClose={() => !deleteAccountMutation.isPending && setDeleteAccountOpen(false)}
        kicker="Danger Zone"
        title="Delete ProdSync Account"
        subtitle="This permanently deletes your profile, preferences, and linked passkeys."
        maxWidthClassName="max-w-md"
        isSubmitting={deleteAccountMutation.isPending}
        footer={
          <>
            <button
              type="button"
              disabled={deleteAccountMutation.isPending}
              onClick={() => setDeleteAccountOpen(false)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteAccountMutation.isPending}
              onClick={() => {
                if (deleteConfirmText.trim() !== 'DELETE') {
                  setDeleteError('Please type DELETE in all caps to confirm.')
                  return
                }
                setDeleteError(null)
                deleteAccountMutation.mutate(deleteConfirmText)
              }}
              className={FORM_BTN_DANGER}
            >
              {deleteAccountMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>{deleteAccountMutation.isPending ? 'Deleting...' : 'Permanently Delete'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
            If you own any active production projects, archive or delete them first. Account
            deletion also requires recent authentication (signed in within the last 15 minutes).
          </p>
          <FormField label='Type "DELETE" to confirm' required error={deleteError}>
            <input
              type="text"
              value={deleteConfirmText}
              disabled={deleteAccountMutation.isPending}
              onChange={(e) => {
                setDeleteError(null)
                setDeleteConfirmText(e.target.value)
              }}
              placeholder="DELETE"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>
      </AppModal>
    </div>
  )
}
