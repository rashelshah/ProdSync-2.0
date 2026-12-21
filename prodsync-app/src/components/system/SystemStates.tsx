import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Surface } from '@/components/shared/Surface'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { cn } from '@/utils'
const EXIT_FADE_MS = 180

export function LoadingState({ message = 'Loading...' }: { message?: string }) {
  return <PageLoader open message={message} />
}

export function PageLoader({
  open,
  message = 'Loading...',
}: {
  open?: boolean
  message?: string
}) {
  const variant = skeletonForPath(useLocation().pathname)
  const [isMounted, setIsMounted] = useState(open !== false)
  const [isExiting, setIsExiting] = useState(false)
  const exitTimerRef = useRef<number | null>(null)

  const clearTimers = () => {
    if (exitTimerRef.current != null) {
      window.clearTimeout(exitTimerRef.current)
      exitTimerRef.current = null
    }
  }

  const beginExit = () => {
    if (isExiting || exitTimerRef.current != null) {
      return
    }

    setIsExiting(true)
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null
      setIsMounted(false)
      setIsExiting(false)
    }, EXIT_FADE_MS)
  }

  useEffect(() => {
    if (open !== false) {
      clearTimers()
      setIsMounted(true)
      setIsExiting(false)
    }
  }, [open])

  useEffect(() => {
    if (open === false && isMounted) {
      beginExit()
    }
  }, [isMounted, open])

  useEffect(() => () => clearTimers(), [])

  if (!isMounted) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'page-shell animate-pulse transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]',
        NARROW_SKELETONS.has(variant) && 'page-shell-narrow',
        isExiting ? 'opacity-0' : 'opacity-100',
      )}
    >
      <span className="sr-only">{message}</span>
      <SkeletonBody variant={variant} />
    </div>
  )
}

type SkeletonVariant = 'blank' | 'dashboard' | 'table' | 'map' | 'charts' | 'cards' | 'detail' | 'projects' | 'form' | 'sheet'

const NARROW_SKELETONS = new Set<SkeletonVariant>(['dashboard', 'charts', 'cards', 'detail', 'projects', 'form'])

// Mirrors the routes in app/router: each page gets a skeleton shaped like its real layout.
function skeletonForPath(path: string): SkeletonVariant {
  const [, section = '', sub] = path.split('/')
  if (section === 'dashboard') return 'dashboard'
  if (section === 'transport') return 'map'
  if (section === 'reports') return 'charts'
  if (section === 'locations') return sub ? 'detail' : 'cards'
  if (section === 'projects') return sub === 'screenplay' || path.includes('/screenplay') ? 'cards' : sub ? 'sheet' : 'projects'
  if (section === 'screenplay') return 'cards'
  if (section === 'budget') return 'sheet'
  if (section === 'settings') return 'form'
  if (['approvals', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages'].includes(section)) return 'table'
  // Public pages (landing, auth, callback, join) have no app layout to mimic.
  return 'blank'
}

function Bone({ className }: { className?: string }) {
  return <div className={cn('rounded-md bg-zinc-200/80 dark:bg-zinc-800/80', className)} />
}

function HeaderBones({ actions = 2 }: { actions?: number }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2">
        <Bone className="h-2.5 w-24" />
        <Bone className="h-6 w-56" />
        <Bone className="h-3.5 w-80 max-w-full" />
      </div>
      <div className="flex gap-2.5">
        {Array.from({ length: actions }, (_, i) => <Bone key={i} className="h-9 w-28 rounded-lg" />)}
      </div>
    </header>
  )
}

function KpiBones() {
  return (
    <section>
      <TaperedDivider />
      <div className="grid grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="space-y-2 px-4 py-2.5">
            <Bone className="h-2.5 w-20" />
            <Bone className="h-6 w-24" />
            <Bone className="h-3 w-28" />
          </div>
        ))}
      </div>
    </section>
  )
}

function TabBones({ count = 4 }: { count?: number }) {
  return (
    <div className="flex gap-6 border-b border-[color:var(--app-border)] pb-2.5">
      {Array.from({ length: count }, (_, i) => <Bone key={i} className="h-3.5 w-20" />)}
    </div>
  )
}

function RowBones({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[color:var(--app-hairline)]">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <Bone className="h-8 w-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Bone className="h-3.5 w-1/3" />
            <Bone className="h-3 w-1/4" />
          </div>
          <Bone className="hidden h-3.5 w-20 sm:block" />
          <Bone className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  )
}

function TableBones({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-3 pt-0.5">
      <div className="flex justify-between gap-3">
        <Bone className="h-9 w-64 max-w-full rounded-lg" />
        <Bone className="h-9 w-28 rounded-lg" />
      </div>
      <Surface variant="table" padding="none">
        <div className="flex gap-6 border-b border-[color:var(--app-border)] px-4 py-3">
          {[0, 1, 2, 3].map(i => <Bone key={i} className="h-2.5 w-20" />)}
        </div>
        <RowBones rows={rows} />
      </Surface>
    </div>
  )
}

function SkeletonBody({ variant }: { variant: SkeletonVariant }) {
  switch (variant) {
    case 'blank':
      return null
    case 'dashboard':
      return (
        <>
          <HeaderBones actions={3} />
          <KpiBones />
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <Surface variant="muted" className="h-[340px] lg:col-span-7" padding="none" />
            <div className="lg:col-span-5"><RowBones rows={6} /></div>
          </section>
        </>
      )
    case 'table':
      return (
        <>
          <HeaderBones />
          <KpiBones />
          <TabBones count={5} />
          <TableBones />
        </>
      )
    case 'map':
      return (
        <>
          <HeaderBones />
          <KpiBones />
          <TabBones />
          <section className="grid grid-cols-1 gap-5 pt-0.5 lg:grid-cols-12">
            <div className="space-y-2.5 lg:col-span-8">
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map(i => <Bone key={i} className="h-7 w-20" />)}
              </div>
              <Surface variant="muted" className="h-[420px]" padding="none" />
            </div>
            <Surface variant="table" padding="none" className="lg:col-span-4"><RowBones rows={7} /></Surface>
          </section>
        </>
      )
    case 'charts':
      return (
        <>
          <HeaderBones />
          <KpiBones />
          <TabBones />
          <section className="grid grid-cols-1 gap-6 pt-0.5 lg:grid-cols-12">
            <Surface variant="muted" className="h-[300px] lg:col-span-7" padding="none" />
            <div className="space-y-4 lg:col-span-5">
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} className="space-y-2">
                  <Bone className="h-3 w-32" />
                  <Bone className="h-2 w-full rounded-full" />
                </div>
              ))}
            </div>
          </section>
          <TaperedDivider />
          <Surface variant="table" padding="none"><RowBones rows={4} /></Surface>
        </>
      )
    case 'cards':
      return (
        <>
          <HeaderBones actions={1} />
          <TaperedDivider />
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {[0, 1, 2, 3].map(i => <div key={i} className="h-64 rounded-xl bg-[color:var(--app-surface-recessed)]" />)}
          </div>
        </>
      )
    case 'detail':
      return (
        <>
          <Bone className="h-3 w-24" />
          <HeaderBones actions={3} />
          <TabBones count={5} />
          <section className="grid grid-cols-1 gap-6 pt-0.5 lg:grid-cols-12">
            <Surface variant="muted" className="h-[320px] lg:col-span-7" padding="none" />
            <Surface variant="table" padding="none" className="lg:col-span-5"><RowBones rows={5} /></Surface>
          </section>
        </>
      )
    case 'projects':
      return (
        <>
          <HeaderBones />
          <TabBones count={2} />
          <div className="flex flex-col gap-3 pt-0.5 lg:flex-row lg:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 4].map(i => <Bone key={i} className="h-8 w-20 rounded-lg" />)}
            </div>
            <Bone className="h-9 w-64 max-w-full rounded-lg" />
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            {[0, 1, 2, 3].map(i => (
              <Surface key={i} variant="table" padding="lg" className="space-y-4">
                <Bone className="h-5 w-48" />
                <Bone className="h-3 w-32" />
                <div className="grid grid-cols-3 gap-3">
                  {[0, 1, 2].map(j => <Bone key={j} className="h-10" />)}
                </div>
                <Bone className="h-2 w-full rounded-full" />
              </Surface>
            ))}
          </div>
        </>
      )
    case 'form':
      return (
        <>
          <HeaderBones actions={1} />
          <TabBones />
          <Surface variant="table" padding="lg" className="grid gap-5 sm:grid-cols-2">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="space-y-2">
                <Bone className="h-3 w-24" />
                <Bone className="h-10 w-full rounded-lg" />
              </div>
            ))}
          </Surface>
        </>
      )
    case 'sheet':
      return (
        <>
          <HeaderBones actions={1} />
          <Surface variant="raised" padding="none" className="overflow-hidden rounded-[10px]">
            <div className="flex gap-6 border-b border-[color:var(--app-border)] px-4 py-3">
              {[0, 1, 2, 3, 4].map(i => <Bone key={i} className="h-3.5 w-24" />)}
            </div>
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="grid grid-cols-[2fr_1fr_1fr_1fr] gap-4 border-b border-[color:var(--app-hairline)] px-4 py-3">
                {[0, 1, 2, 3].map(j => <Bone key={j} className="h-3.5" />)}
              </div>
            ))}
          </Surface>
        </>
      )
  }
}

export function ErrorState({ message = 'Something went wrong', retry }: { message?: string; retry?: () => void }) {
  return (
    <Surface variant="danger" className="mx-auto mt-8 max-w-xl" padding="lg">
      <div className="flex h-56 flex-col items-center justify-center gap-4 text-center">
        <span className="material-symbols-outlined text-5xl text-red-500 dark:text-red-400">error_outline</span>
        <p className="text-base font-semibold text-zinc-900 dark:text-white">{message}</p>
        {retry && (
          <button
            onClick={retry}
            className="rounded-full border border-zinc-200 px-5 py-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-900 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-600 dark:border-zinc-800 dark:text-white dark:hover:border-brand-500/20 dark:hover:bg-brand-500/10 dark:hover:text-brand-400"
          >
            Retry
          </button>
        )}
      </div>
    </Surface>
  )
}

export function EmptyState({ title, description, icon = 'inbox' }: { title: string; description?: string; icon?: string }) {
  return (
    <div className="flex h-64 flex-col items-center justify-center gap-4 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-[20px] bg-brand-50 text-brand-500 dark:bg-brand-500/10 dark:text-brand-400">
        <span className="material-symbols-outlined text-3xl">{icon}</span>
      </div>
      <div className="space-y-2">
        <p className="text-lg font-semibold text-zinc-900 dark:text-white">{title}</p>
        {description && <p className="mx-auto max-w-md text-sm leading-6 text-zinc-500 dark:text-zinc-400">{description}</p>}
      </div>
    </div>
  )
}
