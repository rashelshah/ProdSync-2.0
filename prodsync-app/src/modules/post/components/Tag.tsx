import { StatusBadge } from '@/components/shared/StatusBadge'
import { KIND_TONES, type Tone } from '@/modules/post/format'

// Says what something is. Statuses are the round capital tags in red, yellow, blue and green; these are square, and keep away from red, yellow and green.
const TONES: Record<Tone, string> = {
  sky: 'bg-sky-50 text-sky-700 ring-sky-600/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/30',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/25 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-400/30',
  orange: 'bg-orange-50 text-orange-800 ring-orange-600/25 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/30',
  teal: 'bg-teal-50 text-teal-800 ring-teal-600/25 dark:bg-teal-500/15 dark:text-teal-300 dark:ring-teal-400/30',
  pink: 'bg-pink-50 text-pink-700 ring-pink-600/25 dark:bg-pink-500/15 dark:text-pink-300 dark:ring-pink-400/30',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/25 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/30',
  fuchsia: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/25 dark:bg-fuchsia-500/15 dark:text-fuchsia-300 dark:ring-fuchsia-400/30',
  grey: 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text-secondary)] ring-[color:var(--app-border-strong)]',
}

/** One colour per department, the same on every tab. */
const DEPARTMENTS: Record<string, [string, Tone]> = {
  editorial: ['Editorial', 'sky'], vfx: ['VFX', 'violet'], di: ['DI', 'orange'], sound: ['Sound', 'teal'], music: ['Music', 'pink'], data: ['Data', 'indigo'], qc: ['QC', 'fuchsia'],
}
export function Tag({ kind, label }: { kind: string; label: string }) {
  return <Chip tone={KIND_TONES[kind] ?? 'grey'} label={label} />
}

export function DepartmentTag({ department }: { department: string | null | undefined }) {
  const known = DEPARTMENTS[department ?? '']
  return known ? <Chip tone={known[1]} label={known[0]} /> : null
}

function Chip({ tone, label }: { tone: Tone; label: string }) {
  return <span className={`inline-flex max-w-full shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium leading-4 ring-1 ring-inset ${TONES[tone]}`}><span className="truncate">{label}</span></span>
}

const SEVERITIES = [['critical', 'critical'], ['major', 'warning'], ['minor', 'idle']] as const
/** How many QC issues are open, worst first. */
export function IssueTags({ issues }: { issues: Record<'critical' | 'major' | 'minor', number> }) {
  return SEVERITIES.map(([severity, variant]) => (issues[severity] ? <StatusBadge key={severity} variant={variant} label={`${issues[severity]} ${severity}`} /> : null))
}
