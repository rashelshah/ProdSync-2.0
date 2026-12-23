import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { isWebLink } from '@/modules/post/format'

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

/** Where a file is. Links come from other people, so only real web addresses can be clicked. */
export function FileLocation({ link, checksum }: { link: string | null; checksum: string | null }) {
  return (
    <>
      {link ? (isWebLink(link)
        ? <a href={link} target="_blank" rel="noopener noreferrer" className="block break-all text-[13px] text-[color:var(--app-accent)] hover:underline">{link}</a>
        : <p className="break-all font-mono text-[12px] text-[color:var(--app-text-secondary)]">{link}</p>) : null}
      {checksum ? <p className="break-all font-mono text-[12px] text-[color:var(--app-muted)]">Checksum {checksum}</p> : null}
    </>
  )
}

export function Facts({ facts }: { facts: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {facts.map(([label, value]) => <div key={label}><dt className="text-[12px] text-[color:var(--app-muted)]">{label}</dt><dd className="break-words text-[13.5px] text-[color:var(--app-text)]">{value}</dd></div>)}
    </dl>
  )
}

/** The things someone can do in a drawer. Picking one opens its form; picking it again closes it. */
export function ActionButtons<T extends string>({ actions, active, onPick }: { actions: Array<[T, string]>; active: T | null; onPick: (action: T | null) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map(([value, label]) => <button key={value} type="button" aria-pressed={active === value} className={`${SMALL_BUTTON} ${active === value ? '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]' : ''}`} onClick={() => onPick(active === value ? null : value)}>{label}</button>)}
    </div>
  )
}

export function VersionForm({ submitLabel, busy, onSubmit }: { submitLabel: string; busy: boolean; onSubmit: (version: { link: string; checksum: string; note: string }) => void }) {
  const [form, setForm] = useState({ link: '', checksum: '', note: '' })
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); onSubmit(form) }}>
      <FormField label="Link or file location" required hint="The file stays where it is"><input aria-label="Link or file location" required maxLength={2000} placeholder="https://" className={FORM_INPUT_CLASS} value={form.link} onChange={event => setForm({ ...form, link: event.target.value })} /></FormField>
      <FormField label="Checksum" hint="Optional"><input aria-label="Checksum" maxLength={128} className={`${FORM_INPUT_CLASS} font-mono`} value={form.checksum} onChange={event => setForm({ ...form, checksum: event.target.value })} /></FormField>
      <FormField label="Note" hint="Optional"><textarea aria-label="Note" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
    </form>
  )
}

export function ChangedMeanwhile({ onDone }: { onDone: () => void }) {
  return (
    <div className="space-y-3">
      <p role="alert" className="text-[13px] text-[color:var(--app-text)]">This changed while you had it open. Look at the latest version in the history, then decide.</p>
      <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>OK</button>
    </div>
  )
}

/** A decision with a note. seen names what is on screen: once it differs from when the form opened, the decision is off. */
export function DecisionForm({ seen, label, noteLabel = 'Note', noteRequired, noteMax = 4000, hint, busy, onSubmit, onDone }: {
  seen: string
  label: string
  noteLabel?: string
  noteRequired?: boolean
  noteMax?: number
  hint?: string
  busy: boolean
  onSubmit: (note: string) => void
  onDone: () => void
}) {
  const [opened] = useState(seen)
  const [note, setNote] = useState('')
  if (opened !== seen && !busy) return <ChangedMeanwhile onDone={onDone} />
  return (
    <form className="space-y-4" onSubmit={event => { event.preventDefault(); onSubmit(note) }}>
      <FormField label={noteLabel} required={noteRequired} hint={hint ?? (noteRequired ? undefined : 'Optional')}><textarea aria-label={noteLabel} required={noteRequired} maxLength={noteMax} className={FORM_TEXTAREA_CLASS} value={note} onChange={event => setNote(event.target.value)} /></FormField>
      <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : label}</button>
    </form>
  )
}

const DOCUMENTS = 'application/pdf,image/jpeg,image/png,image/webp,image/heic'
const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024

/** One PDF or photo to send along with a form. */
export function DocumentField({ label, required, hint, className, onPick }: { label: string; required?: boolean; hint?: string; className?: string; onPick: (file: File | null) => void }) {
  return (
    <FormField label={label} required={required} hint={hint ?? 'PDF or photo, up to 15 MB'} className={className}>
      <input
        type="file"
        aria-label={label}
        required={required}
        accept={DOCUMENTS}
        className={`${FORM_INPUT_CLASS} !h-auto py-2 text-[13px] file:mr-3 file:rounded-full file:border-0 file:bg-[color:var(--app-surface-muted)] file:px-3 file:py-1 file:text-[12px] file:text-[color:var(--app-text)]`}
        onChange={event => {
          const file = event.target.files?.[0] ?? null
          // The form then says so itself, in the reader's language or ours, and does not send.
          event.target.setCustomValidity(file && file.size > MAX_DOCUMENT_BYTES ? 'Files can be at most 15 MB.' : '')
          event.target.reportValidity()
          onPick(file)
        }}
      />
    </FormField>
  )
}

/** Takes 2,50,000 as well as 250000. */
export function MoneyField({ label, value, required, hint, onChange }: { label: string; value: string; required?: boolean; hint?: string; onChange: (value: string) => void }) {
  return <FormField label={label} required={required} hint={hint}><input aria-label={label} required={required} inputMode="decimal" pattern="\d{1,10}(\.\d{1,2})?" title="An amount like 1500 or 1500.50" className={FORM_INPUT_CLASS} value={value} onChange={event => onChange(event.target.value.replace(/[,₹\s]/g, ''))} /></FormField>
}

/** A link to a private document, or just its name when it cannot be opened. */
export function DocumentLink({ name, url }: { name: string; url: string | null }) {
  return url
    ? <a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-[13.5px] text-[color:var(--app-accent)] underline underline-offset-2">{name}</a>
    : <span className="break-all text-[13.5px]">{name}</span>
}

export function Tiles({ tiles }: { tiles: Array<[ReactNode, ReactNode, string?]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-[color:var(--app-border)] py-4 sm:grid-cols-3 lg:grid-cols-6">
      {tiles.map(([label, value, note], index) => (
        <div key={index} className="min-w-0">
          <dt className="text-[12px] text-[color:var(--app-muted)]">{label}</dt>
          <dd className="truncate text-[17px] font-semibold tabular-nums text-[color:var(--app-text)]">{value}</dd>
          {note ? <dd className="text-[11.5px] text-[color:var(--app-muted)]">{note}</dd> : null}
        </div>
      ))}
    </dl>
  )
}

export function YourTurn() {
  return <p className="mt-1 text-[12px] font-medium text-[color:var(--app-accent)]">Waiting for you</p>
}
