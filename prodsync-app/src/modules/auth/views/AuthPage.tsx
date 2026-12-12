import { useEffect, useMemo, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Mail,
  Moon,
  Phone,
  Sun,
  User as UserIcon,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { useTheme } from '@/components/theme/ThemeProvider'
import { getDefaultAuthorizedPath } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { showError, showInfo, showLoading, showSuccess } from '@/lib/toast'
import type { User } from '@/types'

import {
  getThemeVars,
  surfaceStyle,
  insetStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  StageFrame,
  Field,
  PasswordField,
} from '@/features/auth/components/AuthUI'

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
.authfx-root{position:relative;min-height:100vh;overflow-x:hidden;background:var(--auth-bg);color:var(--auth-text)}
.authfx-shell{position:relative;z-index:1;min-height:100vh;max-width:960px;margin:0 auto;padding:24px 16px;display:flex;flex-direction:column;align-items:center;justify-content:center}
.authfx-stage{width:100%;max-width:var(--stage-width);padding:22px 24px;border-radius:14px;background:var(--stage-bg);border:1px solid var(--stage-border);box-shadow:var(--stage-shadow)}
.authfx-panel{animation:authfx-enter .3s cubic-bezier(.22,1,.36,1) both}
.authfx-grid{display:grid;gap:12px}
.authfx-grid-2{grid-template-columns:repeat(2,minmax(0,1fr))}
.authfx-summary{display:grid;gap:10px}
.authfx-meter{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.authfx-meter span{height:5px;border-radius:999px;background:rgba(160,160,170,.24);transition:background .2s ease}
.authfx-meter span.is-on{background:#f97316}
.authfx-input-shell{transition:box-shadow 150ms ease}
.authfx-input-shell:focus-within{box-shadow:0 0 0 1px #f97316,0 0 0 3px rgba(249,115,22,0.16) !important}
@media (max-width:900px){.authfx-summary{grid-template-columns:1fr}}
@media (max-width:680px){.authfx-shell{padding:72px 16px 28px}.authfx-grid-2{grid-template-columns:1fr}.authfx-stage{padding:18px}}
@keyframes authfx-enter{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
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
  const themeVars = getThemeVars(isDark)

  const signInWithEmail = useAuthStore(state => state.signInWithEmail)
  const signInWithGoogle = useAuthStore(state => state.signInWithGoogle)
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
  const [authAction, setAuthAction] = useState<'signin' | 'google' | 'signup' | 'workspace' | null>(null)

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
    navigate('/projects', { replace: true })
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
      navigate('/projects', { replace: true })
    }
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

  const sectionTitleStyle: CSSProperties = {
    fontSize: '1.25rem',
    lineHeight: 1.25,
    fontWeight: 600,
    letterSpacing: '-0.02em',
  }

  const copyStyle: CSSProperties = {
    marginTop: '4px',
    fontSize: '0.84rem',
    lineHeight: 1.5,
    color: 'var(--auth-muted)',
  }

  return (
    <div className="authfx-root" style={themeVars}>
      <style>{localStyles}</style>

      <button
        onClick={() => navigate('/')}
        aria-label="Back to landing page"
        style={{
          position: 'fixed',
          top: '16px',
          left: '16px',
          zIndex: 40,
          width: '36px',
          height: '36px',
          borderRadius: '8px',
          border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e4e4e7',
          background: isDark ? '#18181b' : '#ffffff',
          color: isDark ? '#ffffff' : '#18181b',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <ArrowLeft size={16} />
      </button>

      <button
        onClick={toggleTheme}
        aria-label={`Switch to ${isDark ? 'light' : 'dark'} mode`}
        style={{
          position: 'fixed',
          top: '16px',
          right: '16px',
          zIndex: 40,
          width: '36px',
          height: '36px',
          borderRadius: '8px',
          border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e4e4e7',
          background: isDark ? '#18181b' : '#ffffff',
          color: isDark ? '#ffffff' : '#18181b',
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <div className="authfx-shell">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', textAlign: 'center', marginBottom: '16px' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#000000', background: '#f97316' }}>
            <Clapperboard size={18} />
          </div>
          <div>
            <div style={{ fontSize: '1.15rem', lineHeight: 1.2, fontWeight: 600, letterSpacing: '-0.025em' }}>ProdSync</div>
            <div style={{ marginTop: '2px', fontSize: '0.82rem', color: 'var(--auth-muted)' }}>Production control for film teams</div>
          </div>
        </div>
        {mode === 'signin' ? (
          <StageFrame width="420px" panelKey={stepKey}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', padding: '4px', borderRadius: '10px', ...insetStyle() }}>
              <button type="button" onClick={openSignIn} style={{ border: 0, borderRadius: '7px', height: '34px', fontSize: '0.84rem', fontWeight: 600, color: '#000000', background: '#f97316', cursor: 'pointer' }}>Sign In</button>
              <button type="button" onClick={openSignUp} style={{ border: 0, borderRadius: '7px', height: '34px', fontSize: '0.84rem', fontWeight: 600, color: 'var(--auth-muted)', background: 'transparent', cursor: 'pointer' }}>Create Account</button>
            </div>

            <form onSubmit={handleSignIn} style={{ display: 'grid', gap: '12px', marginTop: '16px' }}>
              <div>
                <h1 style={sectionTitleStyle}>Welcome Back</h1>
                <p style={copyStyle}>Sign in to continue to your production workspace.</p>
              </div>

              <button type="button" onClick={handleGoogleLogin} disabled={authAction !== null} style={{ width: '100%', ...secondaryButtonStyle(isDark, authAction !== null) }}>
                {authAction === 'google' ? <span className="ui-spinner" /> : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.16v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.16C1.43 8.55 1 10.22 1 12s.43 3.45 1.16 4.93l2.85-2.22.83-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.16 7.07l3.68 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                )}
                {authAction === 'google' ? 'Opening Google...' : 'Continue with Google'}
              </button>

              <Field label="Email" icon={Mail} placeholder="crew@prodsync.app" value={signInEmail} onChange={setSignInEmail} type="email" />
              <PasswordField label="Password" value={signInPassword} onChange={setSignInPassword} visible={signInPasswordVisible} onToggleVisibility={() => setSignInPasswordVisible(current => !current)} placeholder="Enter your password" />

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => { resetMessages(); setInfo('Contact your Executive Producer or workspace administrator to reset your password.'); showInfo('Contact your producer for password recovery.', { id: 'auth-password-recovery' }) }} style={{ border: 0, background: 'transparent', color: '#f97316', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}>
                  Forgot Password?
                </button>
              </div>

              {error ? <Notice tone="error">{error}</Notice> : null}
              {info ? <Notice tone="info">{info}</Notice> : null}

              <button type="submit" disabled={authAction !== null} style={primaryButtonStyle(authAction !== null)}>
                {authAction === 'signin' ? <span className="ui-spinner" /> : 'Sign In'}
                {authAction === 'signin' ? 'Signing In...' : null}
                {authAction === 'signin' ? null : <ArrowRight size={16} />}
              </button>
            </form>
          </StageFrame>
        ) : signupStep === 'identity' ? (
          <StageFrame width="480px" panelKey={stepKey}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px', padding: '4px', borderRadius: '10px', ...insetStyle() }}>
              <button type="button" onClick={openSignIn} style={{ border: 0, borderRadius: '7px', height: '34px', fontSize: '0.84rem', fontWeight: 600, color: 'var(--auth-muted)', background: 'transparent', cursor: 'pointer' }}>Sign In</button>
              <button type="button" onClick={openSignUp} style={{ border: 0, borderRadius: '7px', height: '34px', fontSize: '0.84rem', fontWeight: 600, color: '#000000', background: '#f97316', cursor: 'pointer' }}>Create Account</button>
            </div>

            <form onSubmit={handleIdentityContinue} style={{ display: 'grid', gap: '12px', marginTop: '16px' }}>
              <div>
                <h1 style={sectionTitleStyle}>Create Your Account</h1>
                <p style={copyStyle}>Set up your account details. Project roles are assigned per production.</p>
              </div>

              <div className="authfx-grid authfx-grid-2">
                <Field label="Full Name" icon={UserIcon} placeholder="Alex Rivera" value={fullName} onChange={setFullName} required />
                <Field label="Phone Number" icon={Phone} placeholder="+91 98765 43210" value={phone} onChange={setPhone} type="tel" required />
              </div>

              <Field label="Email" icon={Mail} placeholder="you@production.com" value={email} onChange={setEmail} type="email" required />

              <div className="authfx-grid authfx-grid-2">
                <PasswordField label="Password" value={password} onChange={setPassword} visible={passwordVisible} onToggleVisibility={() => setPasswordVisible(current => !current)} placeholder="Create password" required />
                <PasswordField label="Confirm Password" value={confirmPassword} onChange={setConfirmPassword} visible={confirmPasswordVisible} onToggleVisibility={() => setConfirmPasswordVisible(current => !current)} placeholder="Repeat password" required />
              </div>

              <div style={{ borderRadius: '10px', padding: '12px 14px', ...surfaceStyle(isDark) }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: '0.72rem', fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--auth-muted)' }}>
                    Password Strength · <span style={{ color: 'var(--auth-text)' }}>{passwordStrength.label}</span>
                  </div>
                  <div style={{ color: passwordStrength.score >= 3 ? '#f97316' : 'var(--auth-soft)', fontSize: '0.78rem', fontWeight: 500 }}>
                    {passwordStrength.score}/4 rules
                  </div>
                </div>

                <div className="authfx-meter" style={{ marginTop: '10px' }}>
                  {Array.from({ length: 4 }).map((_, index) => (
                    <span key={index} className={index < passwordStrength.score ? 'is-on' : ''} />
                  ))}
                </div>

                <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '6px' }}>
                  <ChecklistItem passed={passwordChecks.minLength} label="Min 8 characters" />
                  <ChecklistItem passed={passwordChecks.uppercase} label="1 uppercase letter" />
                  <ChecklistItem passed={passwordChecks.number} label="1 number" />
                  <ChecklistItem passed={passwordChecks.special} label="1 special character" />
                  <ChecklistItem passed={passwordsMatch} label="Passwords match" />
                </div>
              </div>

              {error ? <Notice tone="error">{error}</Notice> : null}

              <button type="submit" disabled={authAction === 'signup'} style={primaryButtonStyle(authAction === 'signup')}>
                {authAction === 'signup' ? <span className="ui-spinner" /> : null}
                {authAction === 'signup' ? 'Creating Account...' : 'Create Account'}
                {authAction !== 'signup' ? <ArrowRight size={16} /> : null}
              </button>
            </form>
          </StageFrame>
        ) : (
          <StageFrame width="460px" panelKey={stepKey}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ width: '48px', height: '48px', margin: '0 auto 12px', borderRadius: '12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#000000', background: '#f97316' }}>
                <CheckCircle2 size={22} />
              </div>
              <h1 style={sectionTitleStyle}>You&apos;re Ready</h1>
              <p style={copyStyle}>Use a project code or invite link from your producer to join a project.</p>

              <div className="authfx-summary" style={{ margin: '16px 0', padding: '12px 14px', borderRadius: '10px', textAlign: 'left', ...surfaceStyle(isDark) }}>
                <SummaryCard title="Account Name" value={createdUser?.name ?? (fullName || user?.name || 'ProdSync User')} icon={UserIcon} isDark={isDark} />
              </div>

              <button
                type="button"
                onClick={() => {
                  setAuthAction('workspace')
                  showLoading('Opening workspace...', { id: 'auth-workspace' })
                  navigate('/projects', { replace: true })
                }}
                disabled={authAction === 'workspace'}
                style={{ width: '100%', ...primaryButtonStyle(authAction === 'workspace') }}
              >
                {authAction === 'workspace' ? <span className="ui-spinner" /> : 'Enter Workspace'}
                {authAction === 'workspace' ? 'Opening Workspace...' : null}
                {authAction === 'workspace' ? null : <ArrowRight size={16} />}
              </button>
              {info ? <div style={{ marginTop: '12px' }}><Notice tone="info">{info}</Notice></div> : null}
            </div>
          </StageFrame>
        )}

        <div style={{ marginTop: '16px', display: 'flex', justifyContent: 'center', gap: '16px', flexWrap: 'wrap', color: 'var(--auth-soft)', fontSize: '0.8rem' }}>
          <a href="#privacy" style={{ color: 'inherit', textDecoration: 'none' }}>Privacy Policy</a>
          <a href="#terms" style={{ color: 'inherit', textDecoration: 'none' }}>Terms of Service</a>
          <a href="#help" style={{ color: 'inherit', textDecoration: 'none' }}>Help Center</a>
        </div>
      </div>
    </div>
  )
}

function ChecklistItem({ passed, label }: { passed: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: passed ? '#ff6a3d' : 'var(--auth-muted)', fontSize: '0.92rem' }}>
      {passed ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
      <span>{label}</span>
    </div>
  )
}

function Notice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <div style={{ padding: '12px 14px', borderRadius: '18px', background: tone === 'error' ? 'rgba(239,68,68,0.1)' : 'rgba(255,106,61,0.1)', color: tone === 'error' ? '#c33f2f' : '#c54a22', fontSize: '0.92rem', lineHeight: 1.6 }}>
      {children}
    </div>
  )
}

function SummaryCard({
  title,
  value,
  icon: Icon,
  isDark,
}: {
  title: string
  value: string
  icon: LucideIcon
  isDark: boolean
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <div style={{ width: '36px', height: '36px', borderRadius: '8px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#f97316', ...surfaceStyle(isDark) }}>
        <Icon size={16} />
      </div>
      <div>
        <div style={{ fontSize: '0.68rem', fontWeight: 600, color: 'var(--auth-soft)', letterSpacing: '0.14em', textTransform: 'uppercase' }}>{title}</div>
        <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{value}</div>
      </div>
    </div>
  )
}
