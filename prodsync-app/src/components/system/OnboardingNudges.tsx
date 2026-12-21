import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import toast from 'react-hot-toast'
import { Fingerprint, Loader2, UserCheck, X } from 'lucide-react'
import { useAuthStore } from '@/features/auth/auth.store'
import { PRODSYNC_EASE } from '@/lib/motion'
import { resolveErrorMessage, showError, showInfo } from '@/lib/toast'
import {
  isPlatformPasskeyAvailable,
  isWebAuthnCancellation,
  isWebAuthnDuplicateDevice,
  passkeysService,
} from '@/services/passkeys.service'
import { profileService, type ProfilePayloadResponse } from '@/services/profile.service'

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

function readFutureTimestamp(key: string): number {
  if (typeof window === 'undefined') return 0
  const raw = window.localStorage.getItem(key)
  const parsed = raw ? Number(raw) : 0
  return Number.isFinite(parsed) ? parsed : 0
}

function isSnoozed(key: string): boolean {
  return readFutureTimestamp(key) > Date.now()
}

function isFlagSet(key: string): boolean {
  if (!key || typeof window === 'undefined') return false
  return window.localStorage.getItem(key) === '1'
}

export function OnboardingNudges() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore(s => s.user)
  const isAuthenticated = useAuthStore(s => s.isAuthenticated)

  const [platformSupported, setPlatformSupported] = useState(false)
  const [dismissedKind, setDismissedKind] = useState<'passkey' | 'profile' | null>(null)
  const [sessionLockedOut, setSessionLockedOut] = useState(false)
  const [passkeyStage, setPasskeyStage] = useState<'idle' | 'waiting' | 'linking'>('idle')

  useEffect(() => {
    let active = true
    void isPlatformPasskeyAvailable().then((available) => {
      if (active) setPlatformSupported(available)
    })
    return () => {
      active = false
    }
  }, [])

  const isOnProfilePage = location.pathname === '/profile'

  const profileQuery = useQuery({
    queryKey: ['user-profile', user?.id],
    queryFn: () => profileService.getProfile(),
    enabled: Boolean(isAuthenticated && user?.id && !isOnProfilePage),
    staleTime: 60_000,
  })

  const userId = user?.id
  const sessionKey = userId ? `prodsync.nudge.session_shown:${userId}` : ''
  const passkeySnoozeKey = userId ? `prodsync.nudge.passkey.snoozeUntil:${userId}` : ''
  const passkeyCompletedKey = userId ? `prodsync.nudge.passkey.completed:${userId}` : ''
  const profileSnoozeKey = userId ? `prodsync.nudge.profile.snoozeUntil:${userId}` : ''

  const alreadyShownThisSession = useMemo(() => {
    if (!sessionKey || typeof window === 'undefined') return false
    return window.sessionStorage.getItem(sessionKey) === '1'
  }, [sessionKey])

  const isPasskeyBusy = passkeyStage !== 'idle'

  const activeNudge = useMemo(() => {
    if (!isAuthenticated || !userId || isOnProfilePage || !profileQuery.data) {
      return null
    }

    if (isPasskeyBusy) {
      return { kind: 'passkey' as const }
    }

    if (sessionLockedOut || alreadyShownThisSession) {
      return null
    }

    const { passkeyCount, completionPercent, missingFields } = profileQuery.data

    // Priority 1: One-time Passkey prompt (when 0 passkeys + device supports platform authenticator)
    if (
      passkeyCount === 0 &&
      platformSupported &&
      dismissedKind !== 'passkey' &&
      !isFlagSet(passkeyCompletedKey) &&
      !isSnoozed(passkeySnoozeKey)
    ) {
      return { kind: 'passkey' as const }
    }

    // Priority 2: Profile Completion nudge (when < 100%, never stacked alongside Passkey prompt)
    if (
      completionPercent < 100 &&
      dismissedKind !== 'profile' &&
      !isSnoozed(profileSnoozeKey)
    ) {
      return {
        kind: 'profile' as const,
        completionPercent,
        missingText:
          missingFields
            .slice(0, 2)
            .map(item => item.label.toLowerCase())
            .join(' & ') || 'details',
      }
    }

    return null
  }, [
    alreadyShownThisSession,
    dismissedKind,
    isAuthenticated,
    isOnProfilePage,
    isPasskeyBusy,
    passkeyCompletedKey,
    passkeySnoozeKey,
    platformSupported,
    profileQuery.data,
    profileSnoozeKey,
    sessionLockedOut,
    userId,
  ])

  const markSessionAndSnooze = (kind: 'passkey' | 'profile', ttlMs?: number) => {
    if (typeof window !== 'undefined') {
      if (sessionKey) window.sessionStorage.setItem(sessionKey, '1')
      if (ttlMs) {
        const key = kind === 'passkey' ? passkeySnoozeKey : profileSnoozeKey
        if (key) window.localStorage.setItem(key, String(Date.now() + ttlMs))
      }
    }
    setDismissedKind(kind)
    setSessionLockedOut(true)
  }

  const dismissPasskeyPermanently = () => {
    if (typeof window !== 'undefined') {
      if (passkeyCompletedKey) window.localStorage.setItem(passkeyCompletedKey, '1')
      if (sessionKey) window.sessionStorage.setItem(sessionKey, '1')
    }
    setDismissedKind('passkey')
    setSessionLockedOut(true)
  }

  const updateCachedPasskeyCount = (minCount: number) => {
    if (!userId) return
    queryClient.setQueryData<ProfilePayloadResponse>(['user-profile', userId], (prev) =>
      prev ? { ...prev, passkeyCount: Math.max(minCount, prev.passkeyCount + 1) } : prev,
    )
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['user-profile', userId] }),
      queryClient.invalidateQueries({ queryKey: ['user-passkeys', userId] }),
    ])
  }

  const handleEnablePasskey = async () => {
    if (isPasskeyBusy) return
    setPasskeyStage('waiting')
    try {
      const created = await passkeysService.registerPasskey({
        onStageChange: (stage) => setPasskeyStage(stage),
      })
      setPasskeyStage('idle')
      dismissPasskeyPermanently()
      updateCachedPasskeyCount(1)

      toast.success(
        (t) => (
          <div className="flex items-center gap-2.5 text-[13px] leading-snug">
            <span className="min-w-0 flex-1">
              Passkey linked ({created.deviceName}). You can now sign in with one tap.
            </span>
            <button
              type="button"
              onClick={() => {
                toast.dismiss(t.id)
                navigate('/profile?tab=security', { state: { from: location.pathname } })
              }}
              className="shrink-0 rounded-md border border-[color:var(--app-border-strong)] px-2 py-0.5 text-[11.5px] font-semibold text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
            >
              Manage
            </button>
          </div>
        ),
        { id: 'passkey-nudge-linked', duration: 6000 },
      )
    } catch (error) {
      setPasskeyStage('idle')
      if (isWebAuthnCancellation(error)) {
        showInfo('Passkey setup cancelled. You can enable it anytime in Profile & Security.', {
          id: 'passkey-nudge-cancelled',
        })
        return
      }
      if (isWebAuthnDuplicateDevice(error)) {
        dismissPasskeyPermanently()
        updateCachedPasskeyCount(1)
        showInfo('This device already has a passkey linked to your account.', {
          id: 'passkey-nudge-duplicate',
        })
        return
      }
      showError(resolveErrorMessage(error, 'Could not link passkey on this device.'), {
        id: 'passkey-nudge-error',
      })
    }
  }

  return (
    <AnimatePresence>
      {activeNudge ? (
        <motion.aside
          key={activeNudge.kind}
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.98 }}
          transition={{ duration: 0.22, ease: PRODSYNC_EASE }}
          aria-live="polite"
          className="fixed bottom-20 right-4 left-4 z-[45] max-w-sm rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] p-3.5 shadow-xl backdrop-blur-md sm:left-auto md:bottom-5 md:right-5"
        >
          {activeNudge.kind === 'passkey' ? (
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]">
                <Fingerprint className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-medium leading-snug text-[color:var(--app-text)]">
                  Faster sign-in available. Link your Fingerprint, Face ID, or Windows Hello in seconds.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isPasskeyBusy}
                    onClick={() => void handleEnablePasskey()}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[color:var(--app-accent)] px-2.5 text-[11.5px] font-semibold text-[color:var(--app-accent-fg)] transition-colors hover:bg-[color:var(--app-accent-strong)] disabled:pointer-events-none disabled:opacity-75"
                  >
                    {isPasskeyBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>
                      {passkeyStage === 'waiting'
                        ? 'Waiting for device...'
                        : passkeyStage === 'linking'
                          ? 'Linking...'
                          : 'Enable Passkey'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isPasskeyBusy}
                    onClick={() => markSessionAndSnooze('passkey', THIRTY_DAYS_MS)}
                    className="inline-flex h-7 items-center rounded-lg border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)] disabled:pointer-events-none disabled:opacity-50"
                  >
                    Not now
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss passkey prompt"
                disabled={isPasskeyBusy}
                onClick={() => markSessionAndSnooze('passkey', THIRTY_DAYS_MS)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)] disabled:pointer-events-none disabled:opacity-40"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-accent)]">
                <UserCheck className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-medium leading-snug text-[color:var(--app-text)]">
                  Your profile is {activeNudge.completionPercent}% complete. Add your{' '}
                  {activeNudge.missingText} for crew call sheets.
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      markSessionAndSnooze('profile')
                      navigate('/profile?tab=identity', { state: { from: location.pathname } })
                    }}
                    className="inline-flex h-7 items-center rounded-lg bg-[color:var(--app-text)] px-2.5 text-[11.5px] font-semibold text-[color:var(--app-bg)] transition-opacity hover:opacity-90"
                  >
                    Complete Profile
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label="Dismiss profile reminder"
                onClick={() => markSessionAndSnooze('profile', SEVEN_DAYS_MS)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </motion.aside>
      ) : null}
    </AnimatePresence>
  )
}
