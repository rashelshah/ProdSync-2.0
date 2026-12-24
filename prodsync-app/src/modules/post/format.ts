import type { Milestone, SignsAs } from '@/services/postDelivery.service'
import { formatExactCurrency, formatExactTimestamp, formatTargetDate } from '@/modules/post/studioHelpers'

export const when = (iso: string) => formatExactTimestamp(iso)

// Midday-safe formatting standardized to "28 Nov 2026".
export const showDate = (date: string | null) => (date ? formatTargetDate(date) : 'No target')

/** Only what was changed in a form, so saving it does not undo someone else's edit. */
export const changedFields = <T extends object>(before: T, after: T) =>
  Object.fromEntries(Object.entries(after).filter(([key, value]) => before[key as keyof T] !== value)) as Partial<T>

export const money = (amount: number) => formatExactCurrency(amount)

/** This month and the eleven before it, newest first, as '2026-12'. */
export const recentMonths = (now = new Date()) => Array.from({ length: 12 }, (_, back) => {
  const month = new Date(now.getFullYear(), now.getMonth() - back, 1)
  return { value: `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, '0')}`, label: month.toLocaleString('en-IN', { month: 'long', year: 'numeric' }) }
})

/** An empty number field is unknown, not zero. */
export const optionalNumber = (value: string) => (value.trim() === '' ? null : Number(value))

/** Today where the user is, as a date field writes it. */
export const today = () => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-')
}

/** Links come from other people, so only real web addresses become clickable. */
export const isWebLink = (link: string) => /^https?:\/\//i.test(link)

export const parseCodes = (text: string) => text.split(/[\n,]/).map(code => code.trim()).filter(Boolean)

export const storageLevel = (usedTb: number, capacityTb: number) => {
  const percent = capacityTb > 0 ? (usedTb / capacityTb) * 100 : 0
  return { percent, tone: percent >= 95 ? 'full' as const : percent >= 85 ? 'low' as const : 'ok' as const }
}

/** Everything is in place for this person to sign, and they have not decided on exactly this yet. */
export const awaitsSignature = (milestone: Pick<Milestone, 'status' | 'blockers' | 'network'>, signsAs: SignsAs) =>
  signsAs === 'production' ? milestone.status === 'ready'
    : signsAs === 'network' ? milestone.blockers.length === 0 && !milestone.network?.current
      : false

/** The usual delivery list. Specs are left open: they come from the platform's own delivery sheet. */
export const USUAL_DELIVERABLES = [
  { kind: 'picture_master', name: 'Picture master' },
  { kind: 'textless', name: 'Textless elements' },
  { kind: 'audio_mix', name: '5.1 mix' },
  { kind: 'audio_mix', name: 'Stereo mix' },
  { kind: 'music_effects', name: 'M&E track' },
  { kind: 'subtitles', name: 'Subtitles' },
  { kind: 'trailer', name: 'Trailer' },
  { kind: 'other', name: 'Artwork and metadata' },
]

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

export type Tone = 'sky' | 'violet' | 'orange' | 'teal' | 'pink' | 'indigo' | 'fuchsia' | 'grey'
/** Kinds of work, deliverables and licences take the colour of the department they belong to where they can. */
export const KIND_TONES: Record<string, Tone> = {
  offline_edit: 'sky', online_edit: 'sky', vfx_shot: 'violet', grade: 'orange', finishing: 'orange', dialogue_edit: 'teal', adr: 'teal', foley: 'teal', sound_design: 'teal', final_mix: 'teal', music: 'pink',
  picture_master: 'orange', textless: 'orange', audio_mix: 'teal', music_effects: 'teal', music_stems: 'pink', subtitles: 'sky', trailer: 'sky', vfx_elements: 'violet',
  stock_footage: 'violet', brand_logo: 'orange', font: 'sky', artwork: 'indigo', release: 'teal', compliance: 'fuchsia',
  food: 'orange', conveyance: 'sky', runner: 'indigo', outdoor: 'teal', shift: 'violet',
  media: 'indigo', pipeline: 'violet', deliverables: 'sky', legal: 'pink', finance: 'teal', overheads: 'orange',
}

/** Vendors by the department their work belongs to. */
export const VENDOR_SPECIALTIES = [
  { key: 'editorial', label: 'Editing' },
  { key: 'vfx', label: 'VFX' },
  { key: 'sound', label: 'Sound' },
  { key: 'di', label: 'DI' },
  { key: 'music', label: 'Music' },
  { key: 'qc', label: 'Subtitling' },
  { key: 'data', label: 'Outdoor' },
]

/** Nobody is waiting for this work, so it cannot be late either. */
export const isClosed = (task: { status: string }) => ['approved', 'on_hold', 'omitted'].includes(task.status)
