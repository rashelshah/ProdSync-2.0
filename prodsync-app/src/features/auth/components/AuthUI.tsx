/* eslint-disable react-refresh/only-export-components */
import { CSSProperties, ReactNode } from 'react'
import { CheckCircle2, Circle, Eye, EyeOff, ArrowRight, ArrowLeft, Sparkles } from 'lucide-react'

export const getThemeVars = (isDark: boolean): CSSProperties => ({
  '--auth-bg': isDark
    ? 'radial-gradient(circle at top, rgba(249,115,22,0.08), transparent 32%), #09090b'
    : 'linear-gradient(180deg, #fafafa 0%, #ffffff 45%, #f4f4f5 100%)',
  '--auth-text': isDark ? '#ffffff' : '#18181b',
  '--auth-muted': isDark ? '#a1a1aa' : '#52525b',
  '--auth-soft': isDark ? '#71717a' : '#71717a',
  '--stage-bg': isDark ? '#111111' : '#ffffff',
  '--stage-border': isDark ? 'rgba(255,255,255,0.09)' : '#e4e4e7',
  '--stage-shadow': isDark ? '0 18px 40px rgba(0,0,0,0.4)' : '0 12px 32px rgba(15,23,42,0.06)',
  '--card-bg': isDark ? '#18181b' : '#f4f4f5',
  '--card-shadow': 'none',
  '--inset-bg': isDark ? '#09090b' : '#f4f4f5',
  '--inset-shadow': isDark
    ? 'inset 0 0 0 1px rgba(255,255,255,0.1)'
    : 'inset 0 0 0 1px #e4e4e7',
} as CSSProperties)

export function surfaceStyle(isDark: boolean): CSSProperties {
  return {
    background: 'var(--card-bg)',
    border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #e4e4e7',
  }
}

export function insetStyle(): CSSProperties {
  return {
    background: 'var(--inset-bg)',
    boxShadow: 'var(--inset-shadow)',
  }
}

export function primaryButtonStyle(disabled = false): CSSProperties {
  return {
    minHeight: '38px',
    padding: '0 18px',
    borderRadius: '8px',
    border: 0,
    fontSize: '0.84rem',
    fontWeight: 600,
    color: '#000000',
    background: '#f97316',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.65 : 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    transition: 'background-color 150ms ease, opacity 150ms ease',
  }
}

export function secondaryButtonStyle(isDark: boolean, disabled = false): CSSProperties {
  return {
    minHeight: '38px',
    padding: '0 16px',
    borderRadius: '8px',
    border: isDark ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e4e4e7',
    fontSize: '0.84rem',
    fontWeight: 600,
    color: isDark ? '#ffffff' : '#18181b',
    background: isDark ? '#18181b' : '#ffffff',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.65 : 1,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    transition: 'background-color 150ms ease, border-color 150ms ease',
  }
}

export function StageFrame({ width, panelKey, children }: { width: string; panelKey: string; children: ReactNode }) {
  return (
    <div className="authfx-stage" style={{ '--stage-width': width } as CSSProperties}>
      <div key={panelKey} className="authfx-panel">
        {children}
      </div>
    </div>
  )
}

// Field, PasswordField, ChecklistItem and Notice are styled by the .authfx-* rules in AuthPage.
export function Field({
  label,
  placeholder,
  value,
  onChange,
  type = 'text',
  autoComplete,
}: {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'email' | 'tel'
  autoComplete?: string
}) {
  return (
    <label className="authfx-row">
      <span className="authfx-label">{label}</span>
      <input value={value} onChange={event => onChange(event.target.value)} type={type} placeholder={placeholder} autoComplete={autoComplete} />
    </label>
  )
}

export function PasswordField({
  label,
  value,
  onChange,
  visible,
  onToggleVisibility,
  placeholder,
  autoComplete,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  visible: boolean
  onToggleVisibility: () => void
  placeholder: string
  autoComplete?: string
}) {
  return (
    <label className="authfx-row">
      <span className="authfx-label">{label}</span>
      <input value={value} onChange={event => onChange(event.target.value)} type={visible ? 'text' : 'password'} placeholder={placeholder} autoComplete={autoComplete} />
      <button type="button" className="authfx-eye" onClick={onToggleVisibility} aria-label={visible ? 'Hide password' : 'Show password'}>
        {visible ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </label>
  )
}

export function ChecklistItem({ passed, label }: { passed: boolean; label: string }) {
  return (
    <li className={passed ? 'is-passed' : undefined}>
      {passed ? <CheckCircle2 size={14} /> : <Circle size={14} />}
      <span>{label}</span>
    </li>
  )
}

export function Notice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`authfx-notice is-${tone}`}>{children}</div>
}

export function StepFooter({
  isDark,
  onBack,
  backLabel,
  showBack = true,
  onNext,
  nextLabel = 'Continue',
  note,
}: {
  isDark: boolean
  onBack: () => void
  backLabel: string
  showBack?: boolean
  onNext: () => void
  nextLabel?: string
  note: string | ReactNode
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '14px', marginTop: '28px', flexWrap: 'wrap' }}>
      {showBack ? (
        <button type="button" onClick={onBack} style={secondaryButtonStyle(isDark)}>
          <ArrowLeft size={18} />
          {backLabel}
        </button>
      ) : <span />}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {note ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', borderRadius: '999px', padding: '12px 18px', fontSize: '0.88rem', color: 'var(--auth-muted)', ...surfaceStyle(isDark) }}>
            <Sparkles size={16} style={{ color: '#ff6a3d', flexShrink: 0 }} />
            {note}
          </div>
        ) : null}
        <button type="button" onClick={onNext} style={primaryButtonStyle()}>
          {nextLabel}
          <ArrowRight size={18} />
        </button>
      </div>
    </div>
  )
}
