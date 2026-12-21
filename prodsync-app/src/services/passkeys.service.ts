import {
  browserSupportsWebAuthn,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { apiBaseUrl, apiFetch, readApiJson } from '@/lib/api'
import { getPasskeyDeviceName } from '@/utils/passkeyDeviceName'

export interface LinkedPasskey {
  id: string
  deviceName: string
  transports: string[]
  createdAt: string
  lastUsedAt: string | null
}

export interface PasskeyListResponse {
  passkeys: LinkedPasskey[]
  hasFallbackSignIn: boolean
  canDeleteSinglePasskey: boolean
  linkedProviders: {
    emailPassword: boolean
    google: boolean
  }
}

export interface PasskeyLoginResult {
  session: {
    access_token: string
    refresh_token: string
    expires_in?: number
    expires_at?: number | null
    token_type?: string
  }
  passkeyId: string
  deviceName: string
}

export const LAST_AUTH_METHOD_KEY = 'prodsync_last_auth_method'
export type LastAuthMethod = 'password' | 'google' | 'passkey'

export function getLastAuthMethod(): LastAuthMethod | null {
  if (typeof window === 'undefined') return null
  const val = window.localStorage.getItem(LAST_AUTH_METHOD_KEY)
  if (val === 'password' || val === 'google' || val === 'passkey') return val
  return null
}

export function setLastAuthMethod(method: LastAuthMethod) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(LAST_AUTH_METHOD_KEY, method)
}

export function isWebAuthnSupported(): boolean {
  try {
    return typeof window !== 'undefined' && browserSupportsWebAuthn()
  } catch {
    return false
  }
}

export async function isPlatformPasskeyAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false
  try {
    return await platformAuthenticatorIsAvailable()
  } catch {
    return false
  }
}

export function isWebAuthnCancellation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: unknown }).name
  const msg = (error as { message?: unknown }).message
  if (name === 'NotAllowedError' || name === 'AbortError') return true
  if (typeof msg === 'string' && /timed out|not allowed|cancelled|canceled|aborted/i.test(msg)) {
    return true
  }
  return false
}

export function isWebAuthnDuplicateDevice(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: unknown }).name
  const status = (error as { status?: unknown }).status
  const msg = (error as { message?: unknown }).message
  if (name === 'InvalidStateError' || status === 409) return true
  if (
    typeof msg === 'string' &&
    /previously registered|already registered|already has a passkey|invalidstateerror|authenticator was previously/i.test(msg)
  ) {
    return true
  }
  return false
}

export type PasskeyRegistrationStage = 'waiting' | 'linking'

export interface RegisterPasskeyOptions {
  deviceName?: string
  onStageChange?: (stage: PasskeyRegistrationStage) => void
}

export const passkeysService = {
  async signInWithPasskey(): Promise<PasskeyLoginResult> {
    if (!isWebAuthnSupported()) {
      throw new Error('Passkeys are not supported on this browser.')
    }

    const optRes = await fetch(`${apiBaseUrl}/auth/passkeys/login/options`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    const { options, challengeToken } = await readApiJson<{
      options: PublicKeyCredentialRequestOptionsJSON
      challengeToken: string
    }>(optRes)

    const assertionResponse = await startAuthentication({ optionsJSON: options })

    const verifyRes = await fetch(`${apiBaseUrl}/auth/passkeys/login/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challengeToken,
        response: assertionResponse,
      }),
    })

    return readApiJson<PasskeyLoginResult>(verifyRes)
  },

  async registerPasskey(customDeviceNameOrOptions?: string | RegisterPasskeyOptions): Promise<LinkedPasskey> {
    if (!isWebAuthnSupported()) {
      throw new Error('Passkeys are not supported on this browser.')
    }

    const opts: RegisterPasskeyOptions =
      typeof customDeviceNameOrOptions === 'string'
        ? { deviceName: customDeviceNameOrOptions }
        : (customDeviceNameOrOptions ?? {})

    opts.onStageChange?.('waiting')

    const optRes = await apiFetch('/auth/passkeys/register/options', {
      method: 'POST',
    })
    const { options, challengeToken } = await readApiJson<{
      options: PublicKeyCredentialCreationOptionsJSON
      challengeToken: string
    }>(optRes)

    const attestationResponse = await startRegistration({ optionsJSON: options })

    opts.onStageChange?.('linking')

    const customName = opts.deviceName?.trim()
    const resolvedDeviceName =
      customName ||
      getPasskeyDeviceName({
        transports: attestationResponse.response?.transports ?? [],
      })

    const verifyRes = await apiFetch('/auth/passkeys/register/verify', {
      method: 'POST',
      body: JSON.stringify({
        challengeToken,
        response: attestationResponse,
        deviceName: customName || undefined,
        suggestedDeviceName: resolvedDeviceName,
      }),
    })
    const payload = await readApiJson<{ passkey: LinkedPasskey }>(verifyRes)
    return payload.passkey
  },

  async listPasskeys(): Promise<PasskeyListResponse> {
    const response = await apiFetch('/auth/passkeys')
    return readApiJson<PasskeyListResponse>(response)
  },

  async renamePasskey(id: string, deviceName: string): Promise<LinkedPasskey> {
    const response = await apiFetch(`/auth/passkeys/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ deviceName }),
    })
    const payload = await readApiJson<{ passkey: LinkedPasskey }>(response)
    return payload.passkey
  },

  async deletePasskey(id: string): Promise<void> {
    const response = await apiFetch(`/auth/passkeys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },
}
