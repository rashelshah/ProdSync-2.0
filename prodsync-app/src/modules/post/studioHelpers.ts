import { createElement, useCallback, useMemo, useState, type KeyboardEvent } from 'react'
import { TablePagination } from '@/components/shared/TablePagination'
import { usePersistedPageSize } from '@/hooks/usePersistedPageSize'
import { useProjectsStore } from '@/features/projects/projects.store'
import type { ProjectCurrency } from '@/types'
import { formatCurrency } from '@/utils'

export const STUDIO_JARGON = {
  DCR: 'Daily Camera Report. Logs every camera card shot on set and verifies its backup.',
  'Camera Rolls': 'Daily Camera Report. Logs every camera card shot on set and verifies its backup.',
  SAN: 'Storage Area Network. High-speed central studio server holding raw camera footage.',
  'Studio Storage': 'Storage Area Network. High-speed central studio server holding raw camera footage.',
  LTO: 'Long-term magnetic tape archive used by studios to safely back up raw footage.',
  Proxy: 'Lightweight copy of raw footage created so editors can cut smoothly without lag.',
  DI: 'Digital Intermediate. Final color grading and visual finishing stage.',
  'Color (DI)': 'Digital Intermediate. Final color grading and visual finishing stage.',
  'M&E Track': 'Music and Effects audio mix without dialogue, required for international dubbing.',
  'S&P': 'Standards and Practices. Legal, compliance, and broadcast or OTT content clearance.',
  LKFS: 'Loudness standard used by OTT platforms and broadcasters for final audio mixes.',
  'Picture Lock': 'Final approved edit where scene timing no longer changes, allowing VFX, Color, and Sound to lock.',
} as const

export type JargonKey = keyof typeof STUDIO_JARGON

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function parseDateParts(value: string | null | undefined): { year: number; month: number; day: number } | null {
  if (!value) return null
  // Only a plain date. A moment in time falls on the day it is where the reader is.
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (plain) {
    return {
      year: Number(plain[1]),
      month: Number(plain[2]) - 1,
      day: Number(plain[3]),
    }
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    day: date.getDate(),
  }
}

/** Standardizes target dates to "28 Nov 2026". */
export function formatTargetDate(value: string | null | undefined): string {
  const parts = parseDateParts(value)
  if (!parts) return ''
  return `${parts.day} ${MONTHS[parts.month] ?? ''} ${parts.year}`
}

/** Formats exact timestamp for hover tooltips: "28 Nov 2026, 3:20 pm". */
export function formatExactTimestamp(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.getDate()
  const month = MONTHS[date.getMonth()] ?? ''
  const year = date.getFullYear()
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()
  return `${day} ${month} ${year}, ${time}`
}

/** Relative time ("Just now", "2h ago", "Yesterday", "3d ago", or "22 Dec 2026"). */
export function formatRelativeTime(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(value)
  const time = date.getTime()
  if (Number.isNaN(time)) return ''
  const diffMs = Date.now() - time
  if (diffMs < 60_000) return 'Just now'
  const diffMin = Math.floor(diffMs / 60_000)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) {
    const now = new Date()
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    return time < startToday ? 'Yesterday' : `${diffHr}h ago`
  }
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dayDiff = Math.floor((startToday - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / 86_400_000)
  if (dayDiff === 1) return 'Yesterday'
  if (dayDiff > 1 && dayDiff < 7) return `${dayDiff}d ago`
  return formatTargetDate(value)
}

export function isDateOverdue(value: string | null | undefined, done = false): boolean {
  if (done) return false
  const parts = parseDateParts(value)
  if (!parts) return false
  const now = new Date()
  const todayValue = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate()
  const targetValue = parts.year * 10000 + (parts.month + 1) * 100 + parts.day
  return targetValue < todayValue
}

/** Whole amounts without decimals, others to the paisa. In the project's currency unless told otherwise. */
export const formatExactCurrency = (amount: number, currency?: ProjectCurrency) => formatCurrency(amount, currency, Number.isInteger(amount) ? 0 : 2)

export function formatCompactCurrency(amount: number, currency: ProjectCurrency = useProjectsStore.getState().activeProjectCurrency): string {
  const abs = Math.abs(amount)
  if (!Number.isFinite(amount) || abs < 10_000) return formatExactCurrency(amount, currency)
  if (currency !== 'INR') {
    // German has no short form below a million, so there it is only the cents that go.
    return new Intl.NumberFormat(currency === 'EUR' ? 'de-DE' : 'en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: currency === 'EUR' && abs < 1_000_000 ? 0 : 1 }).format(amount)
  }
  const sign = amount < 0 ? '-' : ''
  if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(2).replace(/\.00$/, '')}Cr`
  if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(1).replace(/\.0$/, '')}L`
  return `${sign}₹${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}K`
}

/** Auto-formats user input cleanly into HH:MM:SS:FF, or HH:MM:SS;FF for drop-frame. */
export function autoFormatTimecode(raw: string): string {
  if (/^\d{2}:[0-5]\d:[0-5]\d([:;]\d{2})?$/.test(raw)) return raw
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}:${digits.slice(2)}`
  const frames = raw.includes(';') ? ';' : ':'
  const seconds = `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4, 6)}`
  return digits.length > 6 ? `${seconds}${frames}${digits.slice(6)}` : digits.length === 6 && /[:;]$/.test(raw) ? `${seconds}${frames}` : seconds
}

const SHORT_TITLES: Record<string, string> = {
  'Executive Producer (EP)': 'EP',
  'Post Supervisor / Coordinator': 'Post Admin',
  'Assistant Post Head': 'Asst Post',
  'VFX Supervisor / Producer': 'VFX Sup',
  'DI Producer / Finishing Producer': 'DI Producer',
  'Supervising Sound Editor / Sound Designer': 'Sound Head',
  'Music Supervisor': 'Music Sup',
  'Network / OTT Post Executive': 'OTT Exec',
  'Technical QC Lead': 'QC',
  'QC Operator': 'QC',
  'Compliance / S&P Coordinator': 'S&P',
  'Post Accountant': 'Accounts',
}

/** Known titles in short, by the whole title: a "Sound / Dubbing / Foley Studio" is not the head of sound. */
export function compactRoleBadge(title: string, external?: boolean): { short: string; detail: string } {
  return { short: SHORT_TITLES[title] ?? title.replace(/\s*\(.+\)/, ''), detail: external ? `${title} · External` : title }
}

/** Makes a whole row open something, with the mouse and with the keyboard. */
export const rowOpens = (open?: () => void) => (open ? {
  onClick: open,
  tabIndex: 0,
  onKeyDown: (event: KeyboardEvent) => {
    // A button inside the row keeps its own Enter.
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    event.preventDefault()
    open()
  },
} : {})

/** Effect-free client-side pagination state synced to localStorage and filter resets. */
export function useTablePagination<T>(
  items: readonly T[],
  storageKey: string,
  resetDependency?: string | number | boolean,
) {
  const [pageSize, setPageSize] = usePersistedPageSize(storageKey, 10, [5, 10, 15])
  const [pageState, setPageState] = useState<{ key: string | number | boolean | undefined; page: number }>({
    key: resetDependency,
    page: 1,
  })

  const rawPage = pageState.key === resetDependency ? pageState.page : 1
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const safePage = Math.min(Math.max(1, rawPage), totalPages)

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return items.slice(start, start + pageSize)
  }, [items, pageSize, safePage])

  const handleSetPage = useCallback(
    (nextPage: number) => {
      setPageState({ key: resetDependency, page: nextPage })
    },
    [resetDependency],
  )

  const handleSetPageSize = useCallback(
    (nextSize: number) => {
      setPageSize(nextSize)
      setPageState({ key: resetDependency, page: 1 })
    },
    [resetDependency, setPageSize],
  )

  const PaginationFooter = ({ itemLabel, className }: { itemLabel?: string; className?: string }) =>
    items.length > 0
      ? createElement(TablePagination, {
          page: safePage,
          pageSize,
          totalItems: items.length,
          onPageChange: handleSetPage,
          onPageSizeChange: handleSetPageSize,
          itemLabel,
          className,
        })
      : null

  return {
    page: safePage,
    setPage: handleSetPage,
    pageSize,
    setPageSize: handleSetPageSize,
    pagedItems,
    totalItems: items.length,
    PaginationFooter,
  }
}
