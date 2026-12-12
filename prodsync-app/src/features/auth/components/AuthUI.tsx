/* eslint-disable react-refresh/only-export-components */
import { CSSProperties, ReactNode } from 'react'
import { CheckCircle2, Eye, EyeOff, KeyRound, ArrowRight, ArrowLeft, Sparkles, XCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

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

function RequiredLabel({ children }: { children: ReactNode }) {
  return (
    <span style={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--auth-muted)' }}>
      {children}
      <span style={{ color: '#f97316', marginLeft: '4px' }}>*</span>
    </span>
  )
}

export function Field({
  label,
  icon: Icon,
  placeholder,
  value,
  onChange,
  type = 'text',
  required = false,
}: {
  label: string
  icon: LucideIcon
  placeholder: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'email' | 'tel'
  required?: boolean
}) {
  return (
    <label style={{ display: 'grid', gap: '6px' }}>
      {required ? <RequiredLabel>{label}</RequiredLabel> : <span style={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--auth-muted)' }}>{label}</span>}
      <span className="authfx-input-shell" style={{ height: '40px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 12px', ...insetStyle() }}>
        <Icon size={16} style={{ color: 'var(--auth-soft)', flexShrink: 0 }} />
        <input
          value={value}
          onChange={event => onChange(event.target.value)}
          type={type}
          placeholder={placeholder}
          style={{ width: '100%', border: 0, outline: 0, background: 'transparent', color: 'var(--auth-text)', fontSize: '0.86rem' }}
        />
      </span>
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
  required = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  visible: boolean
  onToggleVisibility: () => void
  placeholder: string
  required?: boolean
}) {
  return (
    <label style={{ display: 'grid', gap: '6px' }}>
      {required ? <RequiredLabel>{label}</RequiredLabel> : <span style={{ fontSize: '0.7rem', fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: 'var(--auth-muted)' }}>{label}</span>}
      <span className="authfx-input-shell" style={{ height: '40px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 6px 0 12px', ...insetStyle() }}>
        <KeyRound size={16} style={{ color: 'var(--auth-soft)', flexShrink: 0 }} />
        <input
          value={value}
          onChange={event => onChange(event.target.value)}
          type={visible ? 'text' : 'password'}
          placeholder={placeholder}
          style={{ width: '100%', border: 0, outline: 0, background: 'transparent', color: 'var(--auth-text)', fontSize: '0.86rem' }}
        />
        <button
          type="button"
          onClick={onToggleVisibility}
          aria-label={visible ? 'Hide password' : 'Show password'}
          style={{ width: '32px', height: '32px', border: 0, borderRadius: '6px', background: 'transparent', color: 'var(--auth-soft)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          {visible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
    </label>
  )
}

export function ChecklistItem({ passed, label }: { passed: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: passed ? '#f97316' : 'var(--auth-muted)', fontSize: '0.81rem' }}>
      {passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
      <span>{label}</span>
    </div>
  )
}

export function Notice({ tone, children }: { tone: 'error' | 'info'; children: ReactNode }) {
  return (
    <div style={{ padding: '10px 12px', borderRadius: '8px', border: tone === 'error' ? '1px solid rgba(239,68,68,0.28)' : '1px solid rgba(249,115,22,0.28)', background: tone === 'error' ? 'rgba(239,68,68,0.1)' : 'rgba(249,115,22,0.1)', color: tone === 'error' ? '#f87171' : '#fb923c', fontSize: '0.82rem', lineHeight: 1.5 }}>
      {children}
    </div>
  )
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
