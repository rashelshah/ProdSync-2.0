import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AppModal } from '@/components/shared/AppModal'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'

export const SMALL_BUTTON = `${FORM_BTN_SECONDARY} !h-8 text-[12px]`

export function Row({ title, note, children }: { title: ReactNode; note: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-2 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-semibold text-[color:var(--app-text)]">{title}</div>
        <div className="text-[12px] text-[color:var(--app-muted)]">{note}</div>
      </div>
      {children ? <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  )
}

export function Heading({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">{title}</h2>
        <p className="text-[12.5px] text-[color:var(--app-muted)]">{note}</p>
      </div>
      {children}
    </div>
  )
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">{children}</h3>
}

/** One entry of a history, newest first. */
export function LogLine({ title, note, children }: { title: ReactNode; note: ReactNode; children?: ReactNode }) {
  return (
    <li className="space-y-1 border-l-2 border-[color:var(--app-border)] py-1 pl-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px] text-[color:var(--app-text)]">{title}</div>
      {children}
      <p className="text-[12px] text-[color:var(--app-muted)]">{note}</p>
    </li>
  )
}

export function FormModal({ title, subtitle, submitLabel = 'Save', busy, onSubmit, onClose, children }: {
  title: string
  subtitle?: string
  submitLabel?: string
  busy: boolean
  onSubmit: () => void
  onClose: () => void
  children: ReactNode
}) {
  const formId = useId()
  return (
    <AppModal
      open
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      isSubmitting={busy}
      footer={
        <>
          <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
        </>
      }
    >
      <form id={formId} className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); onSubmit() }}>{children}</form>
    </AppModal>
  )
}

/** Searches once the typing pauses, not on every letter. */
export function SearchInput({ label, onSearch }: { label: string; onSearch: (search: string) => void }) {
  const [text, setText] = useState('')
  const latest = useRef(onSearch)
  useEffect(() => { latest.current = onSearch })
  useEffect(() => {
    const timer = window.setTimeout(() => latest.current(text.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [text])
  return <input type="search" aria-label={label} placeholder={label} maxLength={80} className={`${FORM_INPUT_CLASS} sm:!w-56`} value={text} onChange={event => setText(event.target.value)} />
}
