import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { BotAvatar } from 'bot-avatars'
import { FileSpreadsheet, Maximize2, Minus, Paperclip, RotateCcw, Send, X } from 'lucide-react'
import { apiFetch, readApiJson } from '@/lib/api'
import { useAssistantWidgetStore } from '@/features/assistant/assistantWidget.store'
import { useIsModalOpen } from '@/hooks/useScrollLock'
import { useProject } from '@/context/ProjectContext'
import { invalidateProjectData } from '@/context/project-sync'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectsStore } from '@/features/projects/projects.store'
import { projectsService } from '@/services/projects.service'
import {
  buildProdSyncImportBundle,
  commitBudgetImport,
  commitBudgetImportIntoProject,
  pickBestSheet,
  readWorkbookFile,
  type ParsedProjectPreview,
} from '@/modules/projects/utils/budgetSheetParser'
import { cn, formatCurrency } from '@/utils'

type ToolResult = { tool_use_id: string; name: string; content: string; is_error?: boolean }
type PendingAction = { id: string; name: string; input: { target?: string; project_name?: string; confirmed_by_user?: boolean } }
type ChatResponse = { reply?: string; pendingAction?: PendingAction; changed?: boolean }
type Bubble = { role: 'user' | 'assistant' | 'error'; text: string }
type Sheet = { fileName: string; preview: ParsedProjectPreview }

const MAX_FILE_BYTES = 25 * 1024 * 1024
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

export function AssistantWidget() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const { activeProject } = useProject()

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
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [sheetSent, setSheetSent] = useState(false)
  // The conversation itself is kept by the server, per user. This holds the result of an import that ran
  // here but has not reached the server yet; it goes with the next message.
  const undelivered = useRef<ToolResult[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)

  // Load the saved conversation whenever a different user signs in.
  useEffect(() => {
    setBubbles([])
    setSheet(null)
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

  useEffect(() => {
    setAssistantBusy(Boolean(busy))
  }, [busy, setAssistantBusy])

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
  }, [bubbles, busy])

  async function runAction(action: PendingAction): Promise<ToolResult> {
    const fail = (content: string): ToolResult => ({ tool_use_id: action.id, name: action.name, content, is_error: true })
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

  async function exchange(body: { message?: string; attachment?: string; attachmentName?: string }) {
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

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault()
    const message = input.trim()
    if ((!message && !sheet) || busy) return
    const attachment = sheet && !sheetSent ? describeSheet(sheet) : undefined
    setBubbles(prev => [...prev, { role: 'user', text: [attachment ? `📎 ${sheet!.fileName}` : '', message].filter(Boolean).join('\n') }])
    setInput('')
    setBusy('Thinking…')
    try {
      await exchange({ message: message || 'I attached a budget sheet.', attachment, attachmentName: attachment ? sheet!.fileName : undefined })
      if (attachment) setSheetSent(true)
    } catch (error) {
      setBubbles(prev => [...prev, { role: 'error', text: error instanceof Error ? error.message : 'Something went wrong.' }])
      // A step may have changed data before the failure; refetching is cheap and keeps screens honest.
      void queryClient.invalidateQueries()
    } finally {
      setBusy(null)
    }
  }

  async function handleFile(file: File) {
    if (file.size > MAX_FILE_BYTES) {
      setBubbles(prev => [...prev, { role: 'error', text: 'That file is larger than 25 MB. Export just the budget tab as .csv and try again.' }])
      return
    }
    try {
      const best = pickBestSheet(await readWorkbookFile(await file.arrayBuffer(), file.name), file.name)
      if (best.preview.lines.length === 0) throw new Error('No budget lines were found in this sheet.')
      setSheet({ fileName: file.name, preview: best.preview })
      setSheetSent(false)
    } catch (error) {
      setBubbles(prev => [...prev, { role: 'error', text: error instanceof Error ? error.message : 'Unable to read that spreadsheet. Upload an .xlsx or .csv file.' }])
    }
  }

  async function clearHistory() {
    if (busy || !window.confirm('Clear your whole chat history? The assistant will forget these conversations.')) return
    try {
      const response = await apiFetch('/assistant/history', { method: 'DELETE' })
      await readApiJson(response)
      undelivered.current = []
      setBubbles([])
      setSheet(null)
      setSheetSent(false)
    } catch (error) {
      setBubbles(prev => [...prev, { role: 'error', text: error instanceof Error ? error.message : 'Could not clear the chat.' }])
    }
  }

  return (
    <>
      {/* Both stay mounted and only fade/scale (transform + opacity), so nothing on the page moves. */}
      <section
          aria-label="ProdSync assistant"
          inert={!open}
          className={`fixed bottom-6 right-6 z-[70] flex h-[min(600px,calc(100dvh-3rem))] w-[400px] origin-bottom-right flex-col overflow-hidden rounded-[24px] border border-zinc-200 bg-white shadow-2xl transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none dark:border-zinc-800 dark:bg-zinc-900 max-md:right-3 max-md:w-[calc(100vw-1.5rem)] ${open && !isModalOpen ? 'scale-100 opacity-100' : open ? 'pointer-events-none scale-100 opacity-100' : 'pointer-events-none scale-90 opacity-0'}`}
        >
          <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
            <div className="flex items-center gap-3">
              <BotAvatar type="cat" state={busy ? 'working' : 'default'} size={40} paused={!open} />
              <div>
                <p className="text-sm font-semibold">ProdSync Assistant</p>
                <p className="text-xs text-zinc-500">{projectId ? (activeProject?.name ?? 'Current project') : 'Projects hub'}</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {mascotDocked && (
                <button
                  type="button"
                  onClick={() => setMascotDocked(false)}
                  className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  aria-label="Restore floating mascot"
                  title="Restore corner mascot"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button type="button" onClick={() => void clearHistory()} disabled={Boolean(busy)} className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800" aria-label="Clear chat history" title="Clear chat history">
                <RotateCcw className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Close assistant">
                <X className="h-4 w-4" />
              </button>
            </div>
          </header>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm" aria-live="polite">
            {bubbles.length === 0 && (
              <div className="space-y-2 text-zinc-500">
                <p>Ask about your project or tell me what to do. I can only do what your role on this project allows.</p>
                <p>Try: “What is pending approval?”, “Summarise today’s crew attendance”, or attach a budget sheet and say “Create a project from this budget”.</p>
              </div>
            )}
            {bubbles.map((bubble, index) => (
              <div
                key={index}
                className={cn(
                  'max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2',
                  bubble.role === 'user' && 'ml-auto bg-zinc-900 text-white dark:bg-white dark:text-zinc-900',
                  bubble.role === 'assistant' && 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100',
                  bubble.role === 'error' && 'border border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300',
                )}
              >
                {bubble.text}
              </div>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-zinc-500">
                <BotAvatar type="cat" state="working" size={24} aria-hidden="true" /> {busy}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="border-t border-zinc-200 p-3 dark:border-zinc-800">
            {sheet && (
              <div className="mb-2 flex items-center gap-2 rounded-xl bg-zinc-100 px-3 py-1.5 text-xs dark:bg-zinc-800">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-orange-500" />
                <span className="truncate">{sheet.fileName}{sheetSent ? ' (shared)' : ''}</span>
                <button type="button" onClick={() => { setSheet(null); setSheetSent(false) }} className="ml-auto text-zinc-500" aria-label="Remove attachment" disabled={Boolean(busy)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={event => {
                  const file = event.target.files?.[0]
                  if (file) void handleFile(file)
                  event.target.value = ''
                }}
              />
              <button type="button" onClick={() => fileInput.current?.click()} disabled={Boolean(busy)} className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 disabled:opacity-40 dark:hover:bg-zinc-800" aria-label="Attach budget sheet" title="Attach budget sheet (.xlsx, .csv)">
                <Paperclip className="h-4 w-4" />
              </button>
              <textarea
                value={input}
                onChange={event => setInput(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    void handleSubmit()
                  }
                }}
                rows={1}
                placeholder="Ask or tell me what to do…"
                aria-label="Message"
                className="max-h-32 min-h-[40px] flex-1 resize-none rounded-2xl border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-zinc-400 dark:border-zinc-700"
              />
              <button type="submit" disabled={Boolean(busy) || (!input.trim() && !sheet)} className="rounded-full bg-zinc-900 p-2.5 text-white disabled:opacity-40 dark:bg-white dark:text-zinc-900" aria-label="Send">
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </section>

      <div
        inert={open || mascotDocked}
        className={cn(
          'group fixed bottom-5 right-5 z-40 origin-bottom-right transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none max-md:right-3',
          open || mascotDocked
            ? 'pointer-events-none scale-50 opacity-0'
            : isModalOpen
              ? 'pointer-events-none scale-100 opacity-100'
              : 'scale-100 opacity-100',
        )}
      >
        <button
          type="button"
          onClick={() => setMascotDocked(true)}
          aria-label="Minimize assistant"
          title="Minimize assistant to toolbar"
          className="absolute -right-1 -top-1 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-zinc-200/80 bg-white/90 text-zinc-600 opacity-0 shadow-sm backdrop-blur-md transition-all hover:border-orange-500/50 hover:text-orange-500 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 dark:border-white/[0.15] dark:bg-zinc-900/90 dark:text-neutral-300 dark:hover:border-orange-500/50 dark:hover:text-orange-400"
        >
          <Minus className="h-3 w-3" strokeWidth={2.25} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex cursor-pointer items-center justify-center bg-transparent p-0 transition-transform duration-200 hover:scale-105"
          aria-label="Open ProdSync assistant"
        >
          <BotAvatar type="cat" state={busy ? 'working' : 'default'} size={96} paused={open || mascotDocked || isModalOpen} aria-hidden="true" />
        </button>
      </div>

      {mascotDocked && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open ProdSync assistant"
          title="Open ProdSync assistant"
          className={cn(
            'md:hidden fixed right-0 bottom-6 z-40 flex items-center gap-1 rounded-l-full border border-r-0 border-zinc-200/80 bg-white/90 py-1.5 pl-2 pr-1.5 shadow-md backdrop-blur-md transition-colors hover:border-orange-500/40 dark:border-white/[0.12] dark:bg-zinc-900/90',
            isModalOpen && 'pointer-events-none',
          )}
        >
          <BotAvatar type="cat" state={busy ? 'working' : 'default'} size={24} paused={isModalOpen} aria-hidden="true" />
        </button>
      )}
    </>
  )
}
