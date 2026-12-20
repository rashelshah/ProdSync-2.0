import { create } from 'zustand'
import type { Session, User as SupabaseAuthUser } from '@supabase/supabase-js'
import { apiBaseUrl } from '@/lib/api'
import { isSupabaseConfigured, supabase } from '@/lib/supabase'
import { isWebAuthnCancellation, passkeysService, setLastAuthMethod } from '@/services/passkeys.service'
import type { User } from '@/types'

type SignInResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'not_configured' | 'account_not_found' | 'invalid_password' | 'cancelled' | 'unexpected'; message?: string }

type GoogleSignInResult =
  | { ok: true; redirected: boolean; user?: User }
  | { ok: false; reason: 'not_configured' | 'unexpected'; message?: string }

type GoogleCallbackResult =
  | { ok: true; user: User }
  | { ok: false; reason: 'not_configured' | 'not_authenticated' | 'unexpected'; message?: string }

type RegisterResult =
  | { ok: true; user: User; requiresEmailConfirmation: boolean }
  | { ok: false; reason: 'not_configured' | 'email_exists' | 'phone_exists' | 'unexpected'; message?: string }

interface RegisterAccountInput {
  name: string
  phone: string
  email: string
  password: string
  avatarUrl?: string
}

interface BackendAuthUser {
  id: string
  authUserId: string
  email: string | null
  fullName: string | null
  avatarUrl: string | null
  authProvider: string | null
  isGoogleLinked: boolean
  onboardingCompletedAt: string | null
}

interface BackendAuthStateResponse {
  user: BackendAuthUser
  sessionProvider: string | null
}

interface AuthStore {
  user: User | null
  isAuthenticated: boolean
  isAuthReady: boolean
  sessionExpiresAt: number | null
  sessionProvider: 'email' | 'google' | null
  initializeAuth: () => Promise<void>
  setSession: (session: Session | null) => Promise<void>
  signInWithEmail: (email: string, password: string) => Promise<SignInResult>
  signInWithGoogle: () => Promise<GoogleSignInResult>
  signInWithPasskey: () => Promise<SignInResult>
  finalizeGoogleSignIn: () => Promise<GoogleCallbackResult>
  registerAccount: (account: RegisterAccountInput) => Promise<RegisterResult>
  refreshCurrentUser: () => Promise<void>
  logout: () => Promise<void>
}

let authSubscriptionBound = false

function mapAuthUserToAppUser(authUser: SupabaseAuthUser): User {
  return {
    id: authUser.id,
    name: authUser.user_metadata?.full_name ?? authUser.user_metadata?.name ?? authUser.email ?? 'ProdSync User',
    email: authUser.email ?? undefined,
    avatarUrl: typeof authUser.user_metadata?.avatar_url === 'string' ? authUser.user_metadata.avatar_url : undefined,
  }
}

function mapBackendUserToAppUser(authUser: BackendAuthUser): User {
  return {
    id: authUser.id,
    name: authUser.fullName?.trim() || authUser.email || 'ProdSync User',
    email: authUser.email ?? undefined,
    avatarUrl: authUser.avatarUrl ?? undefined,
  }
}

function sessionExpiresAt(session: Session | null) {
  return session?.expires_at ? session.expires_at * 1000 : null
}

function normalizeSessionProvider(rawProvider?: string | null): 'email' | 'google' | null {
  if (rawProvider === 'email' || rawProvider === 'google') {
    return rawProvider
  }

  return null
}

function clearAuthState() {
  return {
    user: null,
    isAuthenticated: false,
    sessionExpiresAt: null,
    sessionProvider: null,
  }
}

function authDebug(message: string, payload?: Record<string, unknown>) {
  if (import.meta.env.DEV) {
    console.debug(message, payload ?? {})
  }
}

async function readAuthenticatedJson<T>(path: string, accessToken: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)

  headers.set('Authorization', `Bearer ${accessToken}`)

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  authDebug('[auth] verify request started', { path })

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers,
  })

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string; message?: string } | null
    authDebug('[auth] verify request failed', { path, status: response.status })
    throw new Error(payload?.error ?? payload?.message ?? `Request failed with status ${response.status}`)
  }

  authDebug('[auth] verify request completed', { path })
  return response.json() as Promise<T>
}

async function hydrateFromSession(session: Session) {
  const payload = await readAuthenticatedJson<BackendAuthStateResponse>('/auth/me', session.access_token)

  return {
    user: mapBackendUserToAppUser(payload.user),
    isAuthenticated: true,
    sessionExpiresAt: sessionExpiresAt(session),
    sessionProvider: normalizeSessionProvider(payload.sessionProvider),
  }
}

export const useAuthStore = create<AuthStore>()((set, get) => ({
  user: null,
  isAuthenticated: false,
  isAuthReady: false,
  sessionExpiresAt: null,
  sessionProvider: null,

  initializeAuth: async () => {
    if (!isSupabaseConfigured) {
      set({ ...clearAuthState(), isAuthReady: true })
      return
    }

    const isGoogleCallbackRoute = typeof window !== 'undefined' && window.location.pathname === '/auth/callback'

    if (!isGoogleCallbackRoute) {
      const { data } = await supabase.auth.getSession()
      if (data.session) {
        authDebug('[auth] session detected', {
          expiresAt: data.session.expires_at ?? null,
          userId: data.session.user.id,
        })
      }
      await get().setSession(data.session)
    } else {
      set(state => ({ ...state, isAuthReady: true }))
    }

    if (!authSubscriptionBound) {
      authSubscriptionBound = true
      supabase.auth.onAuthStateChange((_event: string, session: Session | null) => {
        void get().setSession(session)
      })
    }
  },

  setSession: async (session) => {
    if (!session?.user) {
      set({
        ...clearAuthState(),
        isAuthReady: true,
      })
      return
    }

    try {
      const hydratedState = await hydrateFromSession(session)
      authDebug('[auth] session hydrated', {
        userId: hydratedState.user.id,
        provider: hydratedState.sessionProvider,
      })
      set({
        ...hydratedState,
        isAuthReady: true,
      })
      return
    } catch (error) {
      authDebug('[auth] session hydration failed', {
        message: error instanceof Error ? error.message : String(error),
      })
      console.error('[authStore] backend auth hydration failed', error)
    }

    set({
      ...clearAuthState(),
      isAuthReady: true,
    })
  },

  signInWithEmail: async (email, password) => {
    if (!isSupabaseConfigured) {
      return { ok: false, reason: 'not_configured', message: 'Supabase environment variables are missing.' }
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (error) {
      const message = error.message.toLowerCase()
      if (message.includes('invalid login credentials')) {
        return { ok: false, reason: 'invalid_password', message: error.message }
      }
      if (message.includes('email not confirmed')) {
        return { ok: false, reason: 'unexpected', message: error.message }
      }

      return { ok: false, reason: 'account_not_found', message: error.message }
    }

    await get().setSession(data.session)
    const nextUser = get().user

    if (!nextUser) {
      return { ok: false, reason: 'unexpected', message: 'Account session could not be verified by the backend.' }
    }

    setLastAuthMethod('password')
    return { ok: true, user: nextUser }
  },

  signInWithPasskey: async () => {
    if (!isSupabaseConfigured) {
      return { ok: false, reason: 'not_configured', message: 'Supabase environment variables are missing.' }
    }

    try {
      const result = await passkeysService.signInWithPasskey()
      const { data: sessionData, error } = await supabase.auth.setSession({
        access_token: result.session.access_token,
        refresh_token: result.session.refresh_token,
      })
      if (error || !sessionData.session) {
        return {
          ok: false,
          reason: 'unexpected',
          message: error?.message || 'Passkey verified, but the session could not be saved.',
        }
      }

      await get().setSession(sessionData.session)
      const nextUser = get().user
      if (!nextUser) {
        return { ok: false, reason: 'unexpected', message: 'Account session could not be verified by the backend.' }
      }

      setLastAuthMethod('passkey')
      return { ok: true, user: nextUser }
    } catch (error) {
      if (isWebAuthnCancellation(error)) {
        return {
          ok: false,
          reason: 'cancelled',
          message: 'Passkey prompt cancelled. Try again or use Google/Email.',
        }
      }
      return {
        ok: false,
        reason: 'unexpected',
        message: error instanceof Error ? error.message : 'Passkey sign-in failed.',
      }
    }
  },

  signInWithGoogle: async () => {
    if (!isSupabaseConfigured) {
      return { ok: false, reason: 'not_configured', message: 'Supabase environment variables are missing.' }
    }

    const redirectTo = `${window.location.origin}/auth/callback`
    console.log('[authStore] signing in with Google, redirecting to:', redirectTo)

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
      },
    })

    if (error) {
      return { ok: false, reason: 'unexpected', message: error.message }
    }

    return { ok: true, redirected: true }
  },

  finalizeGoogleSignIn: async () => {
    if (!isSupabaseConfigured) {
      return { ok: false, reason: 'not_configured', message: 'Supabase environment variables are missing.' }
    }

    const { data } = await supabase.auth.getSession()
    const session = data.session

    if (!session) {
      return { ok: false, reason: 'not_authenticated', message: 'No active Google session was found.' }
    }

    try {
      const payload = await readAuthenticatedJson<BackendAuthStateResponse>(
        '/auth/google-login',
        session.access_token,
        { method: 'POST' },
      )

      const nextUser = mapBackendUserToAppUser(payload.user)
      setLastAuthMethod('google')
      set({
        user: nextUser,
        isAuthenticated: true,
        isAuthReady: true,
        sessionExpiresAt: sessionExpiresAt(session),
        sessionProvider: normalizeSessionProvider(payload.sessionProvider),
      })

      return { ok: true, user: nextUser }
    } catch (error) {
      return {
        ok: false,
        reason: 'unexpected',
        message: error instanceof Error ? error.message : 'Google sign-in could not be completed.',
      }
    }
  },

  registerAccount: async (account) => {
    if (!isSupabaseConfigured) {
      return { ok: false, reason: 'not_configured', message: 'Supabase environment variables are missing.' }
    }

    const { data, error } = await supabase.auth.signUp({
      email: account.email.trim(),
      password: account.password,
      options: {
        data: {
          full_name: account.name.trim(),
          phone: account.phone.trim(),
          avatar_url: account.avatarUrl,
        },
      },
    })

    if (error) {
      const message = error.message.toLowerCase()
      if (message.includes('already registered') || message.includes('already exists')) {
        return { ok: false, reason: 'email_exists', message: error.message }
      }

      return { ok: false, reason: 'unexpected', message: error.message }
    }

    if (!data.user) {
      return { ok: false, reason: 'unexpected', message: 'Account creation did not return a user.' }
    }

    if (data.session) {
      await get().setSession(data.session)
    }

    const nextUser = data.session ? get().user : mapAuthUserToAppUser(data.user)

    if (!nextUser) {
      return { ok: false, reason: 'unexpected', message: 'Account session could not be verified by the backend.' }
    }

    return {
      ok: true,
      user: nextUser,
      requiresEmailConfirmation: !data.session,
    }
  },

  refreshCurrentUser: async () => {
    if (!isSupabaseConfigured) return
    const { data } = await supabase.auth.getSession()
    if (data.session) {
      await get().setSession(data.session)
    }
  },

  logout: async () => {
    if (isSupabaseConfigured) {
      await supabase.auth.signOut()
    }

    set({
      ...clearAuthState(),
      isAuthReady: true,
    })
  },
}))

export function hasActiveSession(state: Pick<AuthStore, 'isAuthenticated' | 'user' | 'sessionExpiresAt'>) {
  return Boolean(state.isAuthenticated && state.user && (!state.sessionExpiresAt || state.sessionExpiresAt > Date.now()))
}
