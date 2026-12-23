import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUp, FileSpreadsheet, FileText, Image, Loader2, Maximize2, MessageSquare, Minus, Paperclip, Sparkles, Trash2, X, type LucideIcon } from 'lucide-react'
import { apiFetch, readApiJson } from '@/lib/api'
import {
  classifyFile,
  describeFiles,
  MAX_PHOTOS,
  PROJECT_ACCEPT,
  readPhoto,
  saveWardrobePhotos,
  SHEET_ACCEPT,
  uploadAttachedScript,
  type AttachedPhoto,
  type ScriptInput,
  type WardrobePhotosInput,
} from '@/features/assistant/attachments'
import { useAssistantWidgetStore } from '@/features/assistant/assistantWidget.store'
import { useModalAccessibility } from '@/components/shared/AppModal'
import { useIsModalOpen } from '@/hooks/useScrollLock'
import { useProject } from '@/context/ProjectContext'
import { invalidateProjectData } from '@/context/project-sync'
import { canAccessRoute, isPostOnly } from '@/features/auth/access-rules'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectsStore } from '@/features/projects/projects.store'
import { projectsService } from '@/services/projects.service'
import { screenplayService } from '@/services/screenplay.service'
import { wardrobeService } from '@/services/wardrobe.service'
import { countLabel, type UploadPreviewResponse } from '@/modules/screenplay/types'
import {
  buildProdSyncImportBundle,
  commitBudgetImport,
  commitBudgetImportIntoProject,
  pickBestSheet,
  readWorkbookFile,
  type ParsedProjectPreview,
} from '@/modules/projects/utils/budgetSheetParser'
import { cn, formatCurrency } from '@/utils'

const ConflictResolutionModal = lazy(() =>
  import('@/modules/screenplay/components/ConflictResolutionModal').then(module => ({ default: module.ConflictResolutionModal })),
)

type ToolResult = { tool_use_id: string; name: string; content: string; is_error?: boolean }
/** A change in Post Production, in the server's words. It runs only after the person clicks Confirm. */
type Confirmation = { title: string; facts: Array<[string, string]> }
type PostChange = { method?: string; path?: string; body?: unknown; confirm?: Confirmation }
type PendingAction = { id: string; name: string; input: { target?: string; project_name?: string; confirmed_by_user?: boolean } & WardrobePhotosInput & ScriptInput & PostChange }
type ChatResponse = { reply?: string; pendingAction?: PendingAction; changed?: boolean }
/** Photos show in the open chat only; saved history keeps their file names. */
type Bubble = { role: 'user' | 'assistant' | 'error'; text: string; photos?: string[] }
type Sheet = { fileName: string; preview: ParsedProjectPreview }
/** Files stay attached after they are sent, because the assistant may first ask for the scene or a confirmation. */
type Attached = { sheet: Sheet | null; script: File | null; photos: AttachedPhoto[]; sent: { sheet: boolean; script: boolean; photos: boolean } }
type Review = { projectId: string; preview: UploadPreviewResponse; finish: (applied: boolean) => void }

const NOTHING_ATTACHED: Attached = { sheet: null, script: null, photos: [], sent: { sheet: false, script: false, photos: false } }
const MAX_LISTED_LINES = 80

function describeSheet({ fileName, preview }: Sheet) {
  const bundle = buildProdSyncImportBundle(preview)
  const lines = preview.lines.filter(line => line.included)
  const money = (value: number) => formatCurrency(value, preview.currency)
  const byDepartment = new Map<string, number>()
  for (const line of lines) byDepartment.set(line.departmentName, (byDepartment.get(line.departmentName) ?? 0) + line.total)

  return [
    `[The user attached a budget sheet: ${fileName}, sheet "${preview.sheetName}". The app parsed it; nothing is imported until import_budget_sheet is called.]`,
    `Detected: project name "${preview.projectName || '(none)'}", client "${preview.client || '-'}", production house "${preview.productionHouse || '-'}", type "${preview.projectType || '-'}", location "${preview.location || '-'}", currency ${preview.currency}${preview.detectedCurrency && preview.detectedCurrency !== preview.currency ? ` (sheet shows ${preview.detectedCurrency})` : ''}.`,
    `Totals: ${lines.length} lines; crew ${bundle.totals.crewCount} people ${money(bundle.totals.crewCost)}; cast ${bundle.totals.castCount} ${money(bundle.totals.castCost)}; expenses ${money(bundle.totals.expenseCost)}; grand total ${money(bundle.totals.grandTotal)}${preview.detectedGrandTotal ? ` (sheet's own grand total ${money(preview.detectedGrandTotal)})` : ''}.`,
    `7-department allocation: ${bundle.budgetAllocations.map(a => `${a.department} ${money(a.allocatedAmount)}`).join(', ')}.`,
    `By department: ${[...byDepartment].map(([name, total]) => `${name} ${money(total)}`).join(', ')}.`,
    preview.warnings.length ? `Parser warnings: ${preview.warnings.join(' | ')}` : '',
    `Lines${lines.length > MAX_LISTED_LINES ? ` (first ${MAX_LISTED_LINES} of ${lines.length})` : ''}:`,
    ...lines.slice(0, MAX_LISTED_LINES).map(line => `- ${line.particulars} | ${line.departmentName} | ${line.bucket} | ${line.rate} x ${line.qty} x ${line.days} = ${line.total}`),
  ].filter(Boolean).join('\n').slice(0, 29_000)
}

// The Ask anything box and the chat share one centre line and bottom edge.
const assistantFrame = 'bottom-5 left-[var(--page-center)] -translate-x-1/2'
const iconButton = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-[color:var(--app-nav-text)] transition-colors hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)] disabled:opacity-40'
const promptButton = 'rounded-[12px] border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5 text-left text-[13.5px] transition-colors hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] disabled:opacity-50'

// Each prompt is offered to roles that can open its page.
const PROJECT_PROMPTS = [
  { route: 'screenplay', text: 'Which scenes are left to shoot?' },
  { route: 'approvals', text: 'What is pending approval?' },
  { route: 'crew', text: 'Summarise today’s crew attendance' },
  { route: 'budget', text: 'How much of the budget has been spent?' },
] as const
const POST_PROMPTS = ['What needs my attention?', 'What is due this week?', 'What is overdue?']
const HUB_PROMPTS = ['Which projects am I part of?', 'What can you help me with?']

/** Replies are plain text except for **bold**, `code` and "- " lists. Dates are kept on one line. */
function formatReply(text: string) {
  return text.replace(/^[-*] /gm, '• ').split(/(\*\*.+?\*\*|`[^`\n]+`|\d{4}-\d{2}-\d{2})/g).map((part, index) => {
    if (index % 2 === 0) return part
    if (part.startsWith('**')) return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>
    if (part.startsWith('`')) return <span key={index} className="font-medium">{part.slice(1, -1)}</span>
    return <span key={index} className="whitespace-nowrap">{part}</span>
  })
}

function AttachmentChip({ icon: Icon, preview, name, sent, disabled, onRemove }: {
  icon: LucideIcon
  preview?: string | null
  name: string
  sent: boolean
  disabled: boolean
  onRemove: () => void
}) {
  return (
    <li className="flex min-w-0 max-w-full items-center gap-2 rounded-[9px] bg-[color:var(--app-surface-hover)] py-1.5 pl-2 pr-2.5 text-xs">
      {preview
        ? <img src={preview} alt="" className="h-7 w-7 shrink-0 rounded-[6px] object-cover" />
        : <Icon className="h-4 w-4 shrink-0 text-[color:var(--app-accent)]" strokeWidth={1.75} aria-hidden="true" />}
      <span className="max-w-[11rem] truncate">{name}</span>
      {sent && <span className="shrink-0 text-[color:var(--app-nav-text)]">shared</span>}
      <button type="button" onClick={onRemove} disabled={disabled} className="shrink-0 text-[color:var(--app-nav-text)] hover:text-[color:var(--app-text)] disabled:opacity-40" aria-label={`Remove ${name}`}>
        <X className="h-3.5 w-3.5" />
      </button>
    </li>
  )
}

function AssistantAvatar({ className }: { className: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-full border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-muted)]', className)} aria-hidden="true">
      <Sparkles className="h-[46%] w-[46%]" strokeWidth={1.75} />
    </span>
  )
}

/** Side, avatar, name and bubble colour all say who is speaking. */
function Message({ from, userName, children }: { from: Bubble['role']; userName?: string; children: ReactNode }) {
  const isUser = from === 'user'
  return (
    <div className={cn('flex gap-2.5 sm:gap-3', isUser && 'flex-row-reverse')}>
      {isUser
        ? <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color:var(--app-text)] text-xs font-semibold text-[color:var(--app-bg)]" aria-hidden="true">{userName?.charAt(0) ?? 'U'}</span>
        : <AssistantAvatar className="h-8 w-8" />}
      <div className={cn('flex min-w-0 max-w-[80%] flex-col gap-1', isUser ? 'items-end' : 'items-start')}>
        <p className="text-xs font-medium text-[color:var(--app-nav-text)]">{isUser ? 'You' : 'Assistant'}</p>
        <div
          className={cn(
            'whitespace-pre-wrap break-words rounded-[16px] border px-3.5 py-2.5',
            from === 'user' && 'rounded-tr-[4px] border-transparent bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]',
            from === 'assistant' && 'rounded-tl-[4px] border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)]',
            from === 'error' && 'rounded-tl-[4px] border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300',
          )}
        >
          {children}
        </div>
      </div>
    </div>
  )
}

/** Head to tail. Many overlapping blobs step through these in small shades, so the eye sees one gradient, faint at both ends. */
const BEAM_STOPS = ['#f06fb5', '#a36bff', '#4f8bff', '#2dd4bf']
const BEAM_LENGTH = 22
const BEAM_COLORS = Array.from({ length: BEAM_LENGTH }, (_, index) => {
  const at = index / (BEAM_LENGTH - 1)
  const stop = Math.min(Math.floor(at * (BEAM_STOPS.length - 1)), BEAM_STOPS.length - 2)
  const mix = Math.round((at * (BEAM_STOPS.length - 1) - stop) * 100)
  const strength = Math.round(Math.sin((at * 0.84 + 0.08) * Math.PI) * 100)
  return `color-mix(in oklab, color-mix(in oklab, ${BEAM_STOPS[stop + 1]} ${mix}%, ${BEAM_STOPS[stop]}) ${strength}%, transparent)`
})

/** A soft gradient that glides along the border: one lap every so often, or, while thinking, lap after lap without a rest. */
function BorderBeam({ thinking }: { thinking: boolean }) {
  return ['beam beam-glow', 'beam beam-line'].map(className => (
    <span key={className} className={cn(className, thinking && 'beam-thinking')} aria-hidden="true">
      {BEAM_COLORS.map((color, index) => <i key={color} style={{ '--i': index, '--c': color } as CSSProperties} />)}
    </span>
  ))
}

export function AssistantWidget() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const { activeProject } = useProject()
  const projectUser = useProjectUser()
  const postOnly = isPostOnly(projectUser)

  // Same rule as the sidebar: on the Projects hub no project is open.
  const planningProjectId = pathname.match(/^\/projects\/([^/]+)\/planning/)?.[1]
  const projectId = planningProjectId ?? (pathname === '/projects' ? null : activeProject?.id ?? null)

  const mascotDocked = useAssistantWidgetStore(state => state.mascotDocked)
  const setMascotDocked = useAssistantWidgetStore(state => state.setMascotDocked)
  const open = useAssistantWidgetStore(state => state.chatOpen)
  const setOpen = useAssistantWidgetStore(state => state.setChatOpen)
  const setAssistantBusy = useAssistantWidgetStore(state => state.setAssistantBusy)
  const isModalOpen = useIsModalOpen()
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [attached, setAttached] = useState<Attached>(NOTHING_ATTACHED)
  const { sheet } = attached
  const hasAttachment = Boolean(sheet || attached.script || attached.photos.length)
  const hasUnsent = Boolean((sheet && !attached.sent.sheet) || (attached.script && !attached.sent.script) || (attached.photos.length && !attached.sent.photos))
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const reviewApplied = useRef(false)
  const uploadedScripts = useRef(new WeakSet<File>())
  const [confirming, setConfirming] = useState<(Confirmation & { answer: (yes: boolean) => void }) | null>(null)
  const [replyWaiting, setReplyWaiting] = useState(false)
  // The conversation itself is kept by the server, per user. This holds the result of an import that ran
  // here but has not reached the server yet; it goes with the next message.
  const undelivered = useRef<ToolResult[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)

  // Load the saved conversation whenever a different user signs in.
  useEffect(() => {
    setBubbles([])
    setAttached(NOTHING_ATTACHED)
    undelivered.current = []
    if (!user?.id) return
    let cancelled = false
    void apiFetch('/assistant/history')
      .then(async response => {
        if (!response.ok) throw new Error('Could not load your earlier chat.')
        const data = await response.json() as { messages: Bubble[] }
        if (!cancelled) setBubbles(data.messages)
      })
      .catch(error => {
        if (!cancelled) setBubbles([{ role: 'error', text: error instanceof Error ? error.message : 'Could not load your earlier chat.' }])
      })
    return () => { cancelled = true }
  }, [user?.id])

  const close = useCallback(() => {
    setReplyWaiting(false)
    setOpen(false)
  }, [setOpen])
  // A question asked in the box opens the chat once it is answered, but never on top of another open dialog.
  useEffect(() => {
    if (replyWaiting && !isModalOpen) setOpen(true)
  }, [replyWaiting, isModalOpen, setOpen])
  useModalAccessibility(open, false, panel, close)

  // Moving to another project, or signing out, answers a waiting change with Cancel.
  const openProject = useRef(projectId)
  useEffect(() => {
    openProject.current = projectId
    return () => confirming?.answer(false)
  }, [confirming, projectId, user?.id])

  useEffect(() => {
    setAssistantBusy(Boolean(busy))
  }, [busy, setAssistantBusy])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [bubbles, busy, confirming])

  async function runAction(action: PendingAction): Promise<ToolResult> {
    const fail = (content: string): ToolResult => ({ tool_use_id: action.id, name: action.name, content, is_error: true })
    const done = (content: string): ToolResult => ({ tool_use_id: action.id, name: action.name, content })
    const { script, photos } = attached

    if (action.name === 'api_request') {
      const { method, path, body, confirm } = action.input
      if (!method || !path || !confirm) return fail('The change could not be shown to the user, so it was not made.')
      if (openProject.current !== projectId) return fail('The user has moved to another project, so the change was not made.')
      setBusy('Waiting for your answer…')
      setOpen(true)
      const yes = await new Promise<boolean>(answer => setConfirming({ ...confirm, answer }))
      setConfirming(null)
      if (!yes) return fail('The user clicked Cancel. Nothing was changed. Do not try it again unless they ask.')
      setBusy('Saving…')
      try {
        const response = await apiFetch(path.replace(/^\/api/, ''), { method, body: body ? JSON.stringify(body) : undefined })
        const answer = `${response.status} ${await response.text()}`.slice(0, 20_000)
        return response.ok ? done(answer) : fail(answer)
      } catch (error) {
        return fail(error instanceof Error ? error.message : 'The change could not be sent.')
      } finally {
        void queryClient.invalidateQueries()
      }
    }

    if (action.name === 'save_wardrobe_photos' || action.name === 'upload_script') {
      if (!projectId) return fail('No project is open. Ask the user to open the project first.')
      try {
        if (action.name === 'save_wardrobe_photos') {
          setBusy('Saving photos…')
          return done(await saveWardrobePhotos(action.input, photos, projectId, { ...wardrobeService, ...screenplayService }))
        }
        if (script && uploadedScripts.current.has(script)) return fail('This script was already uploaded. Ask the user to attach it again if they want another draft.')
        setBusy('Reading the script…')
        const { applied, message } = await uploadAttachedScript(action.input, script, projectId, screenplayService, preview =>
          new Promise<boolean>(resolve => {
            // The review window takes the place of the chat until the user applies or cancels it.
            setBusy('Waiting for your review…')
            setOpen(false)
            setReview({ projectId, preview, finish: result => { setReview(null); setOpen(true); resolve(result) } })
          }),
          count => window.confirm(`Replace all scenes? This clears the ${countLabel(count, 'scene', 'scenes')} in this project, with their shots, progress and pending AI proposals. It cannot be undone.`))
        if (applied && script) {
          uploadedScripts.current.add(script)
          setAttached(current => (current.script === script ? { ...current, script: null } : current))
        }
        return done(message)
      } catch (error) {
        return fail(error instanceof Error ? error.message : 'The upload failed.')
      } finally {
        void queryClient.invalidateQueries()
      }
    }
    if (action.name !== 'import_budget_sheet') return fail(`Unknown action ${action.name}.`)
    if (!sheet) return fail('No budget sheet is attached. Ask the user to attach an .xlsx or .csv file with the paperclip button.')

    try {
      if (action.input.target === 'current_project') {
        if (!projectId || !activeProject || activeProject.id !== projectId) return fail('No project is open to import into.')
        if (!action.input.confirmed_by_user) return fail('Replacing a budget needs the user\'s explicit yes first.')
        setBusy('Importing budget…')
        const bundle = buildProdSyncImportBundle({ ...sheet.preview, currency: activeProject.currency, projectName: activeProject.name })
        await commitBudgetImportIntoProject(bundle, projectId, projectsService)
        await invalidateProjectData(queryClient, { projectId, userId: user?.id })
        return { tool_use_id: action.id, name: action.name, content: `Imported into "${activeProject.name}": grand total ${formatCurrency(bundle.totals.grandTotal, activeProject.currency)}.` }
      }

      const name = (action.input.project_name || sheet.preview.projectName).trim()
      if (name.length < 2) return fail('The project needs a name (at least 2 characters). Ask the user for one.')
      setBusy('Creating project…')
      const bundle = buildProdSyncImportBundle({ ...sheet.preview, projectName: name })
      const created = await commitBudgetImport(bundle, projectsService)
      await invalidateProjectData(queryClient, { projectId: created.id, userId: user?.id })
      setActiveProject(created.id, created.currency)
      navigate(`/projects/${created.id}/planning`)
      return { tool_use_id: action.id, name: action.name, content: `Created project "${created.name}" (id ${created.id}) with grand total ${formatCurrency(bundle.totals.grandTotal, created.currency)}. The user is its Executive Producer and has been taken to its planning screen to review it.` }
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'The import failed.')
    }
  }

  async function exchange(body: { message?: string; attachment?: string; attachmentName?: string; photos?: Array<{ number: number; data: string }> }) {
    const response = await apiFetch('/assistant/chat', {
      method: 'POST',
      body: JSON.stringify({ projectId, screen: pathname, ...body, toolResults: undelivered.current }),
    })
    const data = await readApiJson<ChatResponse>(response)
    undelivered.current = []
    // The bot changed data through the API: refetch what the open screens show.
    if (data.changed) void queryClient.invalidateQueries()
    if (data.reply) setBubbles(prev => [...prev, { role: 'assistant', text: data.reply! }])

    if (data.pendingAction) {
      undelivered.current = [await runAction(data.pendingAction)]
      setBusy('Thinking…')
      await exchange({})
    }
  }

  function handleSubmit(event?: FormEvent) {
    event?.preventDefault()
    return send(input.trim())
  }

  async function send(message: string, fromBox = false) {
    if ((!message && !hasUnsent) || busy || reading) return
    const newSheet = attached.sent.sheet ? null : sheet
    const newScript = attached.sent.script ? null : attached.script
    const newPhotos = attached.sent.photos ? [] : attached.photos
    const attachment = [newSheet && describeSheet(newSheet), describeFiles(newPhotos, newScript)].filter(Boolean).join('\n') || undefined
    const names = [newSheet?.fileName, newScript?.name, ...newPhotos.map(photo => photo.file.name)].filter(Boolean).join(', ')
    const previews = newPhotos.flatMap(photo => photo.preview ?? [])
    setBubbles(prev => [...prev, { role: 'user', text: [names && `📎 ${names}`, message].filter(Boolean).join('\n'), photos: previews }])
    setInput('')
    setBusy('Thinking…')
    try {
      await exchange({
        message: message || 'I attached a file.',
        attachment,
        attachmentName: names.slice(0, 1000) || undefined,
        photos: newPhotos.flatMap((photo, index) => (photo.preview ? [{ number: index + 1, data: photo.preview.split(',')[1] }] : [])),
      })
      setAttached(current => ({ ...current, sent: { sheet: Boolean(current.sheet), script: Boolean(current.script), photos: current.photos.length > 0 } }))
    } catch (error) {
      setBubbles(prev => [...prev, { role: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' }])
      // A step may have changed data before the failure; refetching is cheap and keeps screens honest.
      void queryClient.invalidateQueries()
    } finally {
      setBusy(null)
      if (fromBox) setReplyWaiting(true)
    }
  }

  async function handleFiles(files: File[]) {
    if (busy || reading || files.length === 0 || postOnly) return
    const problems: string[] = []
    const photos: File[] = []
    let script: File | undefined
    let budget: Sheet | undefined
    setReading(true)
    for (const file of files) {
      const type = classifyFile(file, Boolean(projectId))
      if ('error' in type) problems.push(type.error)
      else if (type.kind === 'photo') photos.push(file)
      else if (type.kind === 'script') script = file
      else {
        try {
          const best = pickBestSheet(await readWorkbookFile(await file.arrayBuffer(), file.name), file.name)
          if (best.preview.lines.length === 0) throw new Error('No budget lines were found in this sheet.')
          budget = { fileName: file.name, preview: best.preview }
        } catch (error) {
          problems.push(error instanceof Error ? error.message : 'Unable to read that spreadsheet. Upload an .xlsx or .csv file.')
        }
      }
    }
    // Photos that were already sent make way for new ones, so photo numbers always match what the assistant saw.
    const earlier = attached.sent.photos ? [] : attached.photos
    const room = MAX_PHOTOS - earlier.length
    if (photos.length > room) problems.push(`Up to ${MAX_PHOTOS} photos can be attached at a time. The first ${MAX_PHOTOS} were kept.`)
    const added = await Promise.all(photos.slice(0, room).map(readPhoto))
    setAttached(current => ({
      sheet: budget ?? current.sheet,
      script: script ?? current.script,
      photos: added.length ? [...earlier, ...added] : current.photos,
      sent: {
        sheet: budget ? false : current.sent.sheet,
        script: script ? false : current.sent.script,
        photos: added.length ? false : current.sent.photos,
      },
    }))
    if (problems.length) setBubbles(prev => [...prev, { role: 'error', text: [...new Set(problems)].join('\n') }])
    setReading(false)
  }

  async function clearHistory() {
    if (busy || !window.confirm('Clear your whole chat history? The assistant will forget these conversations.')) return
    try {
      const response = await apiFetch('/assistant/history', { method: 'DELETE' })
      await readApiJson(response)
      undelivered.current = []
      setBubbles([])
      setAttached(NOTHING_ATTACHED)
    } catch (error) {
      setBubbles(prev => [...prev, { role: 'error', text: error instanceof Error ? error.message : 'Could not clear the chat.' }])
    }
  }

  const attachLabel = projectId ? 'Attach a photo, script or budget sheet' : 'Attach a budget sheet (.xlsx, .csv)'

  return (
    <>
      {review && (
        <Suspense fallback={null}>
          <ConflictResolutionModal
            key={review.preview.stagingId}
            open
            projectId={review.projectId}
            preview={review.preview}
            onCommitted={async () => { reviewApplied.current = true }}
            onClose={() => { review.finish(reviewApplied.current); reviewApplied.current = false }}
          />
        </Suspense>
      )}
      {/* Stays mounted and only fades, scales and slides, so the conversation keeps its scroll position. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ProdSync Assistant"
        inert={!open}
        onMouseDown={event => { if (event.target === event.currentTarget) close() }}
        className={cn(
          'fixed inset-0 z-[100] bg-black/55 backdrop-blur-sm transition-opacity duration-200 ease-out motion-reduce:transition-none dark:bg-black/65',
          !open && 'pointer-events-none opacity-0',
        )}
      >
        <div
          ref={panel}
          tabIndex={-1}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={event => {
            if (!event.dataTransfer.types.includes('Files')) return
            event.preventDefault()
            setDragging(false)
            void handleFiles([...event.dataTransfer.files])
          }}
          className={cn(
            'absolute flex h-[min(720px,calc(100dvh-2.5rem))] w-[min(480px,calc(100vw-1.5rem))] origin-bottom flex-col overflow-hidden rounded-[20px] border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] text-[color:var(--app-text)] shadow-2xl outline-none transition-[scale,translate] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            assistantFrame,
            !open && 'translate-y-4 scale-[0.98]',
            dragging && 'border-[color:var(--app-accent)]',
          )}
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-[color:var(--app-border)] px-4 py-3 sm:px-5">
            <AssistantAvatar className="h-9 w-9" />
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[14.5px] font-semibold leading-5">ProdSync Assistant</h2>
              <p className="truncate text-xs text-[color:var(--app-nav-text)]">{projectId ? (activeProject?.name ?? 'Current project') : 'Projects hub'}</p>
            </div>
            {mascotDocked && (
              <button type="button" onClick={() => setMascotDocked(false)} className={iconButton} aria-label="Show the Ask anything box" title="Show the Ask anything box">
                <Maximize2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
            {bubbles.length > 0 && (
              <button type="button" onClick={() => void clearHistory()} disabled={Boolean(busy)} className={iconButton} aria-label="Clear chat history" title="Clear chat history">
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
            <button type="button" onClick={close} className={iconButton} aria-label="Close assistant" title="Close">
              <X className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </button>
          </header>

          <div ref={scroller} className="settings-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 text-sm leading-relaxed sm:px-5" aria-live="polite">
            {bubbles.length === 0 ? (
              <div className="flex min-h-full flex-col items-center justify-center py-4 text-center">
                <AssistantAvatar className="h-12 w-12" />
                <h3 className="mt-4 text-lg font-semibold">How can I help?</h3>
                <p className="mt-1 max-w-sm text-[13.5px] text-[color:var(--app-text-secondary)]">Ask a question or tell me what to change. I can only do what your role on this project allows.</p>
                <div className="mt-6 grid w-full max-w-md gap-2">
                  {(projectId ? (postOnly || /^\/post(\/|$)/.test(pathname)) ? POST_PROMPTS : PROJECT_PROMPTS.filter(prompt => canAccessRoute(projectUser, prompt.route)).map(prompt => prompt.text) : HUB_PROMPTS).map(prompt => (
                    <button key={prompt} type="button" disabled={Boolean(busy)} onClick={() => void send(prompt)} className={promptButton}>{prompt}</button>
                  ))}
                  {postOnly ? null : <button type="button" onClick={() => fileInput.current?.click()} className={promptButton}>{projectId ? 'Attach a wardrobe photo, script or budget sheet' : 'Create a project from a budget sheet (.xlsx, .csv)'}</button>}
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {bubbles.map((bubble, index) => (
                  <Message key={index} from={bubble.role} userName={user?.name}>
                    {bubble.photos?.length ? (
                      <span className="mb-2 flex flex-wrap gap-1.5">
                        {bubble.photos.map((photo, at) => <img key={at} src={photo} alt={`Attached photo ${at + 1}`} className="h-20 w-20 rounded-[10px] object-cover" />)}
                      </span>
                    ) : null}
                    {bubble.role === 'assistant' ? formatReply(bubble.text) : bubble.text}
                  </Message>
                ))}
                {confirming ? (
                  <Message from="assistant">
                    <div role="group" aria-label="Confirm this change" className="space-y-3">
                      <p className="font-semibold">{confirming.title}?</p>
                      <dl className="space-y-1.5 text-[13px]">
                        {confirming.facts.map(([name, value], index) => (
                          <div key={index}><dt className="text-xs text-[color:var(--app-nav-text)]">{name}</dt><dd>{value}</dd></div>
                        ))}
                      </dl>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => confirming.answer(true)} className="rounded-[10px] bg-[color:var(--app-accent)] px-3.5 py-2 text-[13px] font-medium text-[color:var(--app-accent-fg)] hover:bg-[color:var(--app-accent-strong)]">Confirm</button>
                        <button type="button" onClick={() => confirming.answer(false)} className="rounded-[10px] border border-[color:var(--app-border-strong)] px-3.5 py-2 text-[13px] font-medium hover:bg-[color:var(--app-surface-hover)]">Cancel</button>
                      </div>
                    </div>
                  </Message>
                ) : busy && (
                  <Message from="assistant">
                    <span className="flex items-center gap-2.5 text-[color:var(--app-text-secondary)]">
                      <span className="flex gap-1 pt-1" aria-hidden="true">
                        {[0, 150, 300].map(delay => <i key={delay} className="h-1.5 w-1.5 animate-bounce rounded-full motion-reduce:animate-none bg-current" style={{ animationDelay: `${delay}ms` }} />)}
                      </span>
                      <span className="thinking-text">{busy}</span>
                    </span>
                  </Message>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="shrink-0 border-t border-[color:var(--app-border)] px-3 pb-2.5 pt-3 sm:px-4">
            <div className="rounded-[14px] border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)] p-1.5 transition-colors focus-within:border-[color:var(--app-nav-text)]">
              {hasAttachment && (
                <ul className="mb-1.5 flex flex-wrap gap-1.5" aria-label="Attached files">
                  {sheet && (
                    <AttachmentChip icon={FileSpreadsheet} name={sheet.fileName} sent={attached.sent.sheet} disabled={Boolean(busy)} onRemove={() => setAttached(current => ({ ...current, sheet: null }))} />
                  )}
                  {attached.script && (
                    <AttachmentChip icon={FileText} name={attached.script.name} sent={attached.sent.script} disabled={Boolean(busy)} onRemove={() => setAttached(current => ({ ...current, script: null }))} />
                  )}
                  {attached.photos.map((photo, index) => (
                    <AttachmentChip
                      key={index}
                      icon={Image}
                      preview={photo.preview}
                      name={photo.file.name}
                      sent={attached.sent.photos}
                      disabled={Boolean(busy)}
                      // Sent photos are numbered for the assistant, so they leave together.
                      onRemove={() => setAttached(current => ({ ...current, photos: current.sent.photos ? [] : current.photos.filter(item => item !== photo) }))}
                    />
                  ))}
                </ul>
              )}
              <div className="flex items-end gap-1.5">
                <input
                  ref={fileInput}
                  type="file"
                  accept={projectId ? PROJECT_ACCEPT : SHEET_ACCEPT}
                  multiple={Boolean(projectId)}
                  className="hidden"
                  onChange={event => {
                    void handleFiles([...(event.target.files ?? [])])
                    event.target.value = ''
                  }}
                />
                {postOnly ? null : (
                  <button type="button" onClick={() => fileInput.current?.click()} disabled={Boolean(busy) || reading} className={iconButton} aria-label={attachLabel} title={attachLabel}>
                    {reading ? <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} /> : <Paperclip className="h-4 w-4" strokeWidth={1.75} />}
                  </button>
                )}
                <textarea
                  data-autofocus
                  value={input}
                  onChange={event => setInput(event.target.value)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void handleSubmit()
                    }
                  }}
                  onPaste={event => {
                    // Cells copied from a spreadsheet carry a picture next to their text: those paste as text.
                    const files = [...event.clipboardData.files]
                    if (files.length === 0 || event.clipboardData.types.includes('text/plain')) return
                    event.preventDefault()
                    void handleFiles(files)
                  }}
                  rows={1}
                  placeholder="Ask anything"
                  aria-label="Message"
                  className="field-sizing-content max-h-32 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm leading-5 outline-none placeholder:text-[color:var(--app-nav-text)]"
                />
                <button type="submit" disabled={Boolean(busy) || reading || (!input.trim() && !hasUnsent)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)] transition-colors hover:bg-[color:var(--app-accent-strong)] disabled:!bg-[color:var(--app-surface-hover)] disabled:!text-[color:var(--app-nav-text)]" aria-label="Send">
                  <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
                </button>
              </div>
            </div>
            <p className="pt-2 text-center text-[11px] text-[color:var(--app-nav-text)]">The assistant can make mistakes. Check important changes.</p>
          </form>
        </div>
      </div>

      <div
        inert={open || mascotDocked}
        className={cn(
          'group fixed z-40 w-[min(380px,calc(100vw-6rem))] origin-bottom transition-[opacity,scale,left] duration-300 ease-out motion-reduce:transition-none',
          assistantFrame,
          open || mascotDocked ? 'pointer-events-none opacity-0' : isModalOpen && 'pointer-events-none',
        )}
      >
        <button
          type="button"
          onClick={() => setMascotDocked(true)}
          aria-label="Minimize assistant"
          title="Minimize assistant to toolbar"
          className="absolute -right-1.5 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] text-[color:var(--app-nav-text)] opacity-0 shadow-sm transition-opacity hover:text-[color:var(--app-text)] focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <Minus className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
        </button>

        <form
          onSubmit={event => {
            event.preventDefault()
            void send(input.trim(), true)
          }}
          className="relative flex h-12 items-center gap-1 rounded-[14px] border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] pr-2 shadow-lg transition-colors focus-within:border-[color:var(--app-nav-text)]"
        >
          {/* Not rendered while hidden, so the animation costs nothing then. */}
          {open || mascotDocked ? null : <BorderBeam key={String(Boolean(busy))} thinking={Boolean(busy)} />}
          <label className="relative flex h-full min-w-0 flex-1 cursor-text items-center gap-2.5 pl-3.5">
            <Sparkles className={cn('h-4 w-4 shrink-0', busy ? 'thinking-icon text-[color:var(--app-text)]' : 'text-[color:var(--app-nav-text)]')} strokeWidth={1.75} aria-hidden="true" />
            {busy && <span className="thinking-text truncate text-[13.5px] font-medium max-md:text-base" aria-hidden="true">{busy}</span>}
            <input
              value={input}
              onChange={event => setInput(event.target.value)}
              readOnly={Boolean(busy)}
              placeholder={busy ? undefined : 'Ask anything'}
              aria-label="Ask the ProdSync assistant anything"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent text-[13.5px] text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-text-secondary)] read-only:caret-transparent max-md:text-base"
            />
          </label>
          <span role="status" className="sr-only">{busy}</span>
          <button type="button" onClick={() => setOpen(true)} className={cn(iconButton, 'relative h-8 w-8')} aria-label="Open chat" title="Open chat">
            <MessageSquare className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="submit"
            disabled={Boolean(busy) || !input.trim()}
            className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)] transition-colors hover:bg-[color:var(--app-accent-strong)] disabled:!bg-[color:var(--app-surface-muted)] disabled:!text-[color:var(--app-nav-text)]"
            aria-label="Send"
          >
            <ArrowUp className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </form>
      </div>

      {mascotDocked && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open ProdSync assistant"
          title="Open ProdSync assistant"
          className={cn(
            'md:hidden fixed right-0 bottom-6 z-40 flex items-center gap-1 rounded-l-full border border-r-0 border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] py-1.5 pl-2 pr-1.5 shadow-md transition-colors hover:border-[color:var(--app-border-strong)]',
            isModalOpen && 'pointer-events-none',
          )}
        >
          <Sparkles className="h-4 w-4 text-[color:var(--app-accent)]" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </>
  )
}
