import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clapperboard, Fingerprint, Loader2, Moon, Sun } from 'lucide-react'
import artDark from '@/assets/login-film-set-dark.webp'
import artLight from '@/assets/login-film-set-light.webp'
import { useTheme } from '@/components/theme/ThemeProvider'
import { getDefaultAuthorizedPath } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { getLastAuthMethod, isWebAuthnSupported } from '@/services/passkeys.service'
import { showError, showInfo, showLoading, showSuccess } from '@/lib/toast'
import type { User } from '@/types'
import { ChecklistItem, Field, Notice, PasswordField } from '@/features/auth/components/AuthUI'

type AuthMode = 'signin' | 'signup'
type SignupStep = 'identity' | 'confirmation'

interface PasswordChecks {
  minLength: boolean
  uppercase: boolean
  number: boolean
  special: boolean
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const localStyles = `
.authfx-root{--paper:#fbf9f5;--row:#ffffff;--ink:#17110d;--ink-2:#5d544c;--ink-3:#756b62;--line:rgba(23,17,13,.13);--cta:#17110d;--cta-fg:#fbf9f5;
  display:grid;grid-template-columns:minmax(440px,min(38%,680px)) minmax(0,1fr);min-height:100dvh;background:var(--paper);color:var(--ink)}
.dark .authfx-root{--paper:#0b0a09;--row:#151312;--ink:#f5f0ea;--ink-2:#b0a79e;--ink-3:#8f867d;--line:rgba(255,240,225,.13);--cta:#f5f0ea;--cta-fg:#17110d}
.authfx-root :is(a,button):focus-visible{outline:2px solid var(--ink);outline-offset:3px;border-radius:4px}

.authfx-side{display:flex;flex-direction:column;min-height:100dvh;padding:28px clamp(28px,3.4vw,56px)}
.authfx-head{display:flex;align-items:center;justify-content:space-between;gap:16px}
.authfx-brand{display:inline-flex;align-items:center;gap:8px;font-size:.95rem;font-weight:600;letter-spacing:-.02em;cursor:pointer}
.authfx-brand svg:first-child{color:var(--ink-3);transition:transform .2s ease}
.authfx-brand:hover svg:first-child{transform:translateX(-3px)}
.authfx-nav{display:flex;gap:18px;font-size:.84rem;font-weight:500}
.authfx-nav button{padding:6px 0;color:var(--ink-3);cursor:pointer;border-bottom:1.5px solid transparent;transition:color .15s ease,border-color .15s ease}
.authfx-nav button:hover{color:var(--ink)}
.authfx-nav button[aria-current]{color:var(--ink);border-color:var(--ink)}

.authfx-main{width:100%;margin:auto 0;padding:40px 0;animation:authfx-enter .5s cubic-bezier(.22,1,.36,1) both}
.authfx-title{font-family:"Newsreader",Georgia,serif;font-size:clamp(2.6rem,3.7vw,3.7rem);font-weight:400;line-height:.98;letter-spacing:-.04em;text-wrap:balance}
.authfx-copy{margin-top:16px;max-width:38ch;font-size:.92rem;line-height:1.55;color:var(--ink-2)}
.authfx-form{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-top:32px}

.authfx-rows{border:1px solid var(--line);border-radius:8px;background:var(--row)}
.authfx-row{display:flex;align-items:center;min-height:52px;padding:0 8px 0 16px;border-radius:7px;cursor:text;transition:box-shadow .15s ease}
.authfx-row + .authfx-row{border-top:1px solid var(--line);border-top-left-radius:0;border-top-right-radius:0}
.authfx-row:not(:last-child){border-bottom-left-radius:0;border-bottom-right-radius:0}
.authfx-row:focus-within{box-shadow:inset 0 0 0 1.5px var(--ink)}
.authfx-label{flex:0 0 92px;font-size:.84rem;font-weight:600}
.authfx-row input{flex:1;min-width:0;height:50px;border:0;outline:0;background:transparent;color:var(--ink);font-size:.9rem}
.authfx-row input::placeholder{color:var(--ink-3);opacity:1}
.authfx-row input:-webkit-autofill{-webkit-text-fill-color:var(--ink);box-shadow:inset 0 0 0 99px var(--row)}
.authfx-eye{flex:none;display:grid;place-items:center;width:40px;height:40px;color:var(--ink-3);cursor:pointer}
.authfx-eye:hover{color:var(--ink)}

.authfx-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:50px;width:100%;padding:0 20px;border-radius:8px;font-size:.9rem;font-weight:600;cursor:pointer;transition:background-color .18s ease,border-color .18s ease,color .18s ease}
.authfx-btn:disabled{opacity:.6;cursor:not-allowed}
.authfx-btn.is-cta{background:var(--cta);color:var(--cta-fg)}
.authfx-btn.is-cta:hover:not(:disabled){background:color-mix(in srgb,var(--cta) 84%,var(--cta-fg))}
.authfx-btn.is-cta svg{transition:transform .18s ease}
.authfx-btn.is-cta:hover:not(:disabled) svg{transform:translateX(4px)}
.authfx-btn.is-line{border:1px solid var(--line);background:transparent;color:var(--ink)}
.authfx-btn.is-line:hover:not(:disabled){border-color:var(--ink-3);background:var(--row)}
.authfx-divider{display:flex;align-items:center;gap:12px;margin:2px 0;font-size:.78rem;color:var(--ink-3)}
.authfx-divider::before,.authfx-divider::after{content:"";flex:1;height:1px;background:var(--line)}
.authfx-alt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.authfx-alt-grid .authfx-btn{padding:0 12px;font-size:.84rem;gap:8px;white-space:nowrap}
.authfx-btn-wrap{position:relative}
.authfx-last-pill{position:absolute;top:-9px;right:10px;z-index:2;pointer-events:none;padding:1px 7px;border-radius:999px;border:1px solid var(--line);background:var(--paper);color:var(--ink-2);font-size:10px;font-weight:600;line-height:1.4;letter-spacing:.01em}
.authfx-link{justify-self:end;font-size:.84rem;font-weight:500;color:var(--ink-2);text-decoration:underline;text-decoration-color:var(--line);text-underline-offset:4px;cursor:pointer}
.authfx-link:hover{color:var(--ink);text-decoration-color:currentColor}

.authfx-strength{display:flex;align-items:center;gap:4px;font-size:.8rem;color:var(--ink-2)}
.authfx-strength i{flex:1;height:3px;border-radius:2px;background:var(--line);transition:background-color .2s ease}
.authfx-strength i.is-on{background:var(--ink)}
.authfx-strength span{min-width:52px;text-align:right;font-weight:600}
.authfx-checks{display:flex;flex-wrap:wrap;gap:6px 16px;list-style:none;font-size:.8rem;color:var(--ink-3)}
.authfx-checks li{display:inline-flex;align-items:center;gap:6px}
.authfx-checks li.is-passed{color:var(--ink)}
.authfx-checks li.is-passed svg{color:var(--ink)}
.authfx-notice{padding:12px 14px;border-radius:8px;font-size:.86rem;line-height:1.5}
.authfx-notice.is-error{background:rgba(200,30,30,.09);color:#a81f1f}
.authfx-notice.is-info{background:var(--line);color:var(--ink)}
.dark .authfx-notice.is-error{background:rgba(255,90,90,.13);color:#ff9d9d}

.authfx-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 18px;font-size:.8rem;color:var(--ink-3)}
.authfx-foot nav{display:flex;gap:18px}
.authfx-foot a:hover{color:var(--ink)}

.authfx-art{position:sticky;top:0;height:100dvh;overflow:hidden;border-left:1px solid var(--line)}
.authfx-art img{width:100%;height:100%;object-fit:cover;object-position:46% 72%;animation:authfx-art 1.4s cubic-bezier(.22,1,.36,1) both}
.authfx-theme{position:absolute;top:24px;right:24px;display:grid;place-items:center;width:40px;height:40px;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);cursor:pointer}
.authfx-theme:hover{background:var(--cta);color:var(--cta-fg)}
.authfx-chip{position:absolute;left:24px;bottom:24px;display:inline-flex;align-items:center;gap:8px;padding:9px 13px;border:1px solid var(--line);border-radius:6px;background:var(--paper);font-size:.82rem;font-weight:500}

@media (max-width:899px){
  .authfx-root{display:block;position:relative}
  .authfx-art{display:contents}
  .authfx-art img,.authfx-chip{display:none}
  .authfx-side{padding:18px 20px 24px}
  .authfx-head{min-height:40px;padding-right:48px}
  .authfx-theme{top:18px;right:12px;border:0;background:none;color:var(--ink-2)}
  .authfx-main{max-width:480px;margin:auto;padding:32px 0}
  .authfx-form{margin-top:24px}
  .authfx-row input{font-size:1rem}
}
@media (max-width:359px){.authfx-brand svg{display:none}.authfx-head{padding-right:38px}.authfx-nav{gap:12px;font-size:.8rem;white-space:nowrap}}
@keyframes authfx-enter{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes authfx-art{from{transform:scale(1.06)}to{transform:none}}
@media (prefers-reduced-motion:reduce){.authfx-main,.authfx-art img{animation:none}}
`

function getPasswordChecks(password: string): PasswordChecks {
  return {
    minLength: password.length >= 8,
    uppercase: /[A-Z]/.test(password),
    number: /\d/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  }
}

function getPasswordStrength(password: string) {
  const checks = getPasswordChecks(password)
  const score = Object.values(checks).filter(Boolean).length
  if (score <= 1) return { score, label: 'Weak' }
  if (score === 2) return { score, label: 'Fair' }
  if (score === 3) return { score, label: 'Good' }
  return { score, label: 'Strong' }
}

export function AuthPage() {
  const navigate = useNavigate()
  const { theme, toggleTheme } = useTheme()
  const isDark = theme === 'dark'

  const signInWithEmail = useAuthStore(state => state.signInWithEmail)
  const signInWithGoogle = useAuthStore(state => state.signInWithGoogle)
  const signInWithPasskey = useAuthStore(state => state.signInWithPasskey)
  const registerAccount = useAuthStore(state => state.registerAccount)
  const user = useAuthStore(state => state.user)
  const isAuthenticated = useAuthStore(state => state.isAuthenticated)
  const sessionExpiresAt = useAuthStore(state => state.sessionExpiresAt)

  const [mode, setMode] = useState<AuthMode>('signin')
  const [signupStep, setSignupStep] = useState<SignupStep>('identity')
  const [signInEmail, setSignInEmail] = useState('')
  const [signInPassword, setSignInPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [signInPasswordVisible, setSignInPasswordVisible] = useState(false)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false)
  const [createdUser, setCreatedUser] = useState<User | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [authAction, setAuthAction] = useState<'signin' | 'google' | 'passkey' | 'signup' | 'workspace' | null>(null)
  const lastAuthMethod = useMemo(() => getLastAuthMethod(), [])
  const webAuthnSupported = useMemo(() => isWebAuthnSupported(), [])

  useEffect(() => {
    if (isAuthenticated && user && sessionExpiresAt && sessionExpiresAt > Date.now()) {
      navigate(getDefaultAuthorizedPath(), { replace: true })
    }
  }, [isAuthenticated, navigate, sessionExpiresAt, user])

  const passwordChecks = useMemo(() => getPasswordChecks(password), [password])
  const passwordStrength = useMemo(() => getPasswordStrength(password), [password])
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword
  const stepKey = `${mode}-${signupStep}`

  function resetMessages() {
    setError(null)
    setInfo(null)
  }

  function publishError(message: string) {
    setError(message)
    showError(message, { id: 'auth-error' })
  }

  function openSignIn() {
    resetMessages()
    setAuthAction(null)
    setMode('signin')
    setSignupStep('identity')
  }

  function openSignUp() {
    resetMessages()
    setAuthAction(null)
    setMode('signup')
    setSignupStep('identity')
  }

  async function handleSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    resetMessages()

    if (!signInEmail.trim() || !signInPassword) {
      publishError('Enter your email and password to sign in.')
      return
    }

    setAuthAction('signin')
    showLoading('Signing in...', { id: 'auth-signin' })

    const result = await signInWithEmail(signInEmail, signInPassword)
    if (!result.ok) {
      setAuthAction(null)
      if (result.reason === 'not_configured') {
        publishError('Supabase is not configured yet. Add the frontend environment keys before signing in.')
        return
      }

      const message = result.message ?? (
        result.reason === 'account_not_found'
          ? 'No account was found for this email. Create one to continue.'
          : 'That password does not match this account.'
      )
      publishError(message)
      return
    }

    showSuccess('Welcome back!', { id: 'auth-signin' })
    navigate(getDefaultAuthorizedPath(), { replace: true })
  }

  async function handleGoogleLogin() {
    resetMessages()
    setAuthAction('google')
    showLoading('Starting Google sign-in...', { id: 'auth-google' })

    const result = await signInWithGoogle()
    if (!result.ok) {
      setAuthAction(null)
      publishError(result.reason === 'not_configured' ? 'Supabase is not configured yet. Add the frontend environment keys before using Google sign-in.' : (result.message ?? 'Google sign-in could not be started.'))
      return
    }

    if (!result.redirected) {
      showSuccess('Welcome back!', { id: 'auth-google' })
      navigate(getDefaultAuthorizedPath(), { replace: true })
    }
  }

  async function handlePasskeyLogin() {
    resetMessages()
    setAuthAction('passkey')
    showLoading('Waiting for device passkey...', { id: 'auth-passkey' })

    const result = await signInWithPasskey()
    if (!result.ok) {
      setAuthAction(null)
      if (result.reason === 'cancelled') {
        const msg = 'Passkey prompt cancelled. Try again or use Google/Email.'
        setInfo(msg)
        showInfo(msg, { id: 'auth-passkey' })
        return
      }
      publishError(result.message ?? 'Passkey sign-in could not be completed.')
      return
    }

    showSuccess('Welcome back!', { id: 'auth-passkey' })
    navigate(getDefaultAuthorizedPath(), { replace: true })
  }

  function handleIdentityContinue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    resetMessages()

    if (!fullName.trim() || !phone.trim() || !email.trim() || !password || !confirmPassword) {
      publishError('Fill in every required field to continue.')
      return
    }

    if (!emailPattern.test(email.trim())) {
      publishError('Enter a valid email address.')
      return
    }

    if (phone.replace(/\D/g, '').length < 10) {
      publishError('Enter a valid phone number.')
      return
    }

    if (!Object.values(passwordChecks).every(Boolean)) {
      publishError('Password must meet all required rules.')
      return
    }

    if (password !== confirmPassword) {
      publishError('Passwords do not match.')
      return
    }

    void completeSignup()
  }

  async function completeSignup() {
    resetMessages()
    setAuthAction('signup')
    showLoading('Creating account...', { id: 'auth-signup' })

    const result = await registerAccount({
      name: fullName.trim(),
      phone: phone.trim(),
      email: email.trim(),
      password,
    })

    if (!result.ok) {
      setAuthAction(null)
      publishError(
        result.reason === 'not_configured'
          ? 'Supabase is not configured yet. Add the frontend environment keys before creating accounts.'
          : result.reason === 'email_exists'
          ? 'An account with this email already exists.'
          : result.reason === 'phone_exists'
            ? 'An account with this phone number already exists.'
            : (result.message ?? 'Account creation could not be completed.'),
      )
      setSignupStep('identity')
      return
    }

    setCreatedUser(result.user)
    if (result.requiresEmailConfirmation) {
      setInfo('Account created. Confirm your email in Supabase, then sign in to enter the workspace.')
    }
    setAuthAction(null)
    showSuccess(
      result.requiresEmailConfirmation ? 'Account created. Check your email to continue.' : 'Account created successfully.',
      { id: 'auth-signup' },
    )
    setSignupStep('confirmation')
  }

  return (
    <div className="authfx-root">
      <style>{localStyles}</style>

      <div className="authfx-side">
        <header className="authfx-head">
          <button type="button" className="authfx-brand" onClick={() => navigate('/')} aria-label="Back to ProdSync landing page">
            <ArrowLeft size={15} />
            ProdSync
          </button>
          <nav className="authfx-nav" aria-label="Account">
            <button type="button" onClick={openSignIn} aria-current={mode === 'signin' ? 'page' : undefined}>Sign in</button>
            <button type="button" onClick={openSignUp} aria-current={mode === 'signup' ? 'page' : undefined}>Create account</button>
          </nav>
        </header>

        <main key={stepKey} className="authfx-main">
          {mode === 'signin' ? (
            <>
              <h1 className="authfx-title">Welcome back <em>to set</em></h1>
              <p className="authfx-copy">Sign in to continue to your production workspace.</p>

              <form onSubmit={handleSignIn} className="authfx-form">
                <div className="authfx-rows">
                  <Field label="Email" placeholder="crew@prodsync.app" value={signInEmail} onChange={setSignInEmail} type="email" autoComplete="email" />
                  <PasswordField label="Password" value={signInPassword} onChange={setSignInPassword} visible={signInPasswordVisible} onToggleVisibility={() => setSignInPasswordVisible(current => !current)} placeholder="Enter your password" autoComplete="current-password" />
                </div>

                <button type="button" className="authfx-link" onClick={() => { resetMessages(); setInfo('Contact your Executive Producer or workspace administrator to reset your password.'); showInfo('Contact your producer for password recovery.', { id: 'auth-password-recovery' }) }}>
                  Forgot password?
                </button>

                {error ? <Notice tone="error">{error}</Notice> : null}
                {info ? <Notice tone="info">{info}</Notice> : null}

                <div className="authfx-btn-wrap">
                  {lastAuthMethod === 'password' ? <span className="authfx-last-pill">Last used</span> : null}
                  <button type="submit" disabled={authAction !== null} className="authfx-btn is-cta">
                    {authAction === 'signin' ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span>Signing in...</span></> : <><span>Sign in</span><ArrowRight size={16} /></>}
                  </button>
                </div>

                <div className="authfx-divider" aria-hidden="true"><span>or</span></div>

                <div className="authfx-alt-grid">
                  <div className="authfx-btn-wrap">
                    {lastAuthMethod === 'google' ? <span className="authfx-last-pill">Last used</span> : null}
                    <button type="button" onClick={handleGoogleLogin} disabled={authAction !== null} className="authfx-btn is-line">
                      {authAction === 'google' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.16C1.43 8.55 1 10.22 1 12s.43 3.45 1.16 4.93l2.85-2.22.83-.62z" fill="#FBBC05"/>
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.16 7.07l3.68 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                      </svg>
                      )}
                      <span>{authAction === 'google' ? 'Opening...' : 'Continue with Google'}</span>
                    </button>
                  </div>

                  <div className="authfx-btn-wrap">
                    {lastAuthMethod === 'passkey' ? <span className="authfx-last-pill">Last used</span> : null}
                    <button
                      type="button"
                      onClick={() => void handlePasskeyLogin()}
                      disabled={!webAuthnSupported || authAction !== null}
                      title={
                        webAuthnSupported
                          ? "Use your device's Fingerprint, Face ID, Touch ID, or Windows Hello."
                          : "Passkeys aren't supported on this browser. Use Google or Email instead."
                      }
                      className="authfx-btn is-line"
                    >
                      {authAction === 'passkey' ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Fingerprint size={16} strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{authAction === 'passkey' ? 'Verifying...' : 'Passkey'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </>
          ) : signupStep === 'identity' ? (
            <>
              <h1 className="authfx-title">Join the crew <em>before call time</em></h1>
              <p className="authfx-copy">Set up your account details. Project roles are assigned per production.</p>

              <form onSubmit={handleIdentityContinue} className="authfx-form">
                <div className="authfx-rows">
                  <Field label="Full name" placeholder="Alex Rivera" value={fullName} onChange={setFullName} autoComplete="name" />
                  <Field label="Phone" placeholder="+91 98765 43210" value={phone} onChange={setPhone} type="tel" autoComplete="tel" />
                  <Field label="Email" placeholder="you@production.com" value={email} onChange={setEmail} type="email" autoComplete="email" />
                  <PasswordField label="Password" value={password} onChange={setPassword} visible={passwordVisible} onToggleVisibility={() => setPasswordVisible(current => !current)} placeholder="Create password" autoComplete="new-password" />
                  <PasswordField label="Confirm" value={confirmPassword} onChange={setConfirmPassword} visible={confirmPasswordVisible} onToggleVisibility={() => setConfirmPasswordVisible(current => !current)} placeholder="Repeat password" autoComplete="new-password" />
                </div>

                <div className="authfx-strength" role="img" aria-label={`Password strength: ${passwordStrength.label}, ${passwordStrength.score} of 4 rules met`}>
                  {Array.from({ length: 4 }).map((_, index) => (
                    <i key={index} className={index < passwordStrength.score ? 'is-on' : undefined} />
                  ))}
                  <span>{password ? passwordStrength.label : ''}</span>
                </div>
                <ul className="authfx-checks">
                  <ChecklistItem passed={passwordChecks.minLength} label="Min 8 characters" />
                  <ChecklistItem passed={passwordChecks.uppercase} label="1 uppercase letter" />
                  <ChecklistItem passed={passwordChecks.number} label="1 number" />
                  <ChecklistItem passed={passwordChecks.special} label="1 special character" />
                  <ChecklistItem passed={passwordsMatch} label="Passwords match" />
                </ul>

                {error ? <Notice tone="error">{error}</Notice> : null}

                <button type="submit" disabled={authAction === 'signup'} className="authfx-btn is-cta">
                  {authAction === 'signup' ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span>Creating account...</span></> : <><span>Create account</span><ArrowRight size={16} /></>}
                </button>
              </form>
            </>
          ) : (
            <>
              <h1 className="authfx-title">You&apos;re ready <em>to roll</em></h1>
              <p className="authfx-copy">Use a project code or invite link from your producer to join a project.</p>

              <div className="authfx-form">
                <div className="authfx-rows">
                  <div className="authfx-row" style={{ cursor: 'default' }}>
                    <span className="authfx-label">Account</span>
                    <span>{createdUser?.name ?? (fullName || user?.name || 'ProdSync User')}</span>
                  </div>
                </div>
                {info ? <Notice tone="info">{info}</Notice> : null}
                <button
                  type="button"
                  className="authfx-btn is-cta"
                  onClick={() => {
                    setAuthAction('workspace')
                    showLoading('Opening workspace...', { id: 'auth-workspace' })
                    navigate(getDefaultAuthorizedPath(), { replace: true })
                  }}
                  disabled={authAction === 'workspace'}
                >
                  {authAction === 'workspace' ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /><span>Opening workspace...</span></> : <><span>Enter workspace</span><ArrowRight size={16} /></>}
                </button>
              </div>
            </>
          )}
        </main>

        <footer className="authfx-foot">
          <nav aria-label="Legal and help">
            <Link to="/privacy">Privacy</Link>
            <a href="#terms">Terms</a>
            <Link to="/contact">Help</Link>
          </nav>
          <span>Production control for film teams</span>
        </footer>
      </div>

      <div className="authfx-art">
        {/* lazy: phones hide this image, so they never download it */}
        <img src={isDark ? artDark : artLight} alt="" loading="lazy" fetchPriority="high" />
        <button type="button" className="authfx-theme" onClick={toggleTheme} aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}>
          {isDark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <div className="authfx-chip"><Clapperboard size={15} />Every department, one call sheet</div>
      </div>
    </div>
  )
}
