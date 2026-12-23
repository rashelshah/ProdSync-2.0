import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import * as Tooltip from '@radix-ui/react-tooltip'
import { ArrowRight, Check, CircleHelp } from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { Surface } from '@/components/shared/Surface'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { BudgetSheet } from '@/modules/projects/components/BudgetSheet'
import { BudgetTopsheet } from '@/modules/projects/components/BudgetTopsheet'
import { ExistingProjectBudgetImport } from '@/modules/projects/components/ExistingProjectBudgetImport'
import { ErrorState, PageLoader } from '@/components/system/SystemStates'
import { useAssistantWidgetStore } from '@/features/assistant/assistantWidget.store'
import { AccessRestricted } from '@/features/auth/access-control'
import { useAuthStore } from '@/features/auth/auth.store'
import { canViewBudget } from '@/features/auth/role-capabilities'
import { useProjectsStore } from '@/features/projects/projects.store'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  buildDefaultCrewPlanningDepartments,
  crewPlanningDepartmentTotal,
  crewPlanningRoleTotal,
  flattenCrewPlanningDepartments,
  normalizeCrewPlanningDepartments,
  PLANNING_TEMPLATE_SEED_VERSION,
  planningDepartmentTemplates,
  summarizeCrewPlanningDepartments,
  type CrewPlanningDepartment,
  type CrewPlanningRole,
} from '@/modules/projects/planningTemplates'
import type { SheetColumn, SheetSection } from '@/modules/projects/utils/budgetSheetGrid'
import { projectsService } from '@/services/projects.service'
import { screenplayService } from '@/services/screenplay.service'
import { cn, formatCurrency } from '@/utils'
import { PRODUCTION_FORMAT_OPTIONS, type ProductionFormat } from '@/utils/postFormats'
import type { PlanningSectionType, ProjectCurrency, ProjectPhase, ProjectPlanningSection, ProjectRecord, ProjectStage } from '@/types'

type CastRow = { id: string; category: string; estimatedCount: number; estimatedRate: number; estimatedDays: number; sceneId?: string | null; sceneLabel?: string | null }
type ExpenseItem = { id: string; item: string; qty: number; unit: string; rate: number; numberOfDays: number; bufferPercent: number; sceneId?: string | null; sceneIds?: string[]; sceneLabel?: string | null; notes: string; sortOrder: number; isPlanned: boolean }
type ExpenseDepartment = { id: string; name: string; moduleKey: string; isCustom: boolean; sortOrder: number; items: ExpenseItem[] }
type PlanningAction = 'save-draft' | 'save-continue' | null

const steps: Array<{ id: PlanningSectionType; title: string; tab: string; help: string }> = [
  { id: 'project_information', title: 'Project Information', tab: 'Project Info', help: 'Create the project here. This is the official setup screen and only the project name is required.' },
  { id: 'crew_planning', title: 'Crew Planning', tab: 'Crew', help: 'Estimate department manpower and wage costs. Exact crew names can be added later in Crew & Wages.' },
  { id: 'cast_planning', title: 'Cast Planning', tab: 'Cast', help: 'Estimate casting costs without creating operational actor records yet.' },
  { id: 'expense_planning', title: 'Expense Planning', tab: 'Expenses', help: 'Build department-level budget estimates with expandable line items. This is planning, not accounting.' },
  { id: 'budget_review', title: 'Budget Review', tab: 'Topsheet', help: 'Review the current estimate. Actual costs will replace estimates as production progresses.' },
]

const phaseOptions: Array<{ value: ProjectPhase; label: string }> = [
  { value: 'planning', label: 'Planning' },
  { value: 'pre_production', label: 'Pre Production' },
  { value: 'production', label: 'Production' },
  { value: 'post_production', label: 'Post Production' },
  { value: 'completed', label: 'Completed' },
]

const defaultCastCategories = ['Lead Actors', 'Supporting Actors', 'Junior Artists', 'Child Artists', 'Special Performers']

const legacyExpenseCategoryToDepartmentId: Record<string, string> = {
  'Crew & Wages': 'crew-wages',
  Cast: 'actor-juniors',
  Transport: 'transport-logistics',
  Accommodation: 'accommodation-travel',
  'Food & Beverages': 'food-beverages',
  'Camera & Equipment': 'camera-assets',
  'Camera & Assets': 'camera-assets',
  'Art Department': 'art-department',
  Costume: 'wardrobe-makeup',
  Makeup: 'wardrobe-makeup',
  Permissions: 'locations',
  Locations: 'locations',
  'Post Production': 'post-production',
  Miscellaneous: 'miscellaneous',
}

const numberValue = (value: unknown) => Number(value ?? 0) || 0
const normalizeExpenseDays = (value: unknown) => {
  const parsed = Number(value ?? 1)
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : 1
}
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const castRowTotal = (row: CastRow) => numberValue(row.estimatedCount) * numberValue(row.estimatedRate) * numberValue(row.estimatedDays)
const itemBaseTotal = (item: ExpenseItem) => numberValue(item.qty) * numberValue(item.rate) * numberValue(item.numberOfDays)
const itemTotal = (item: ExpenseItem) => itemBaseTotal(item) * (1 + numberValue(item.bufferPercent) / 100)
const departmentTotal = (department: ExpenseDepartment) => department.items.reduce((sum, item) => sum + itemTotal(item), 0)

function upsertAccessibleProjectCache(current: unknown, project: ProjectRecord) {
  if (!current || typeof current !== 'object') {
    return current
  }

  const snapshot = current as { projects?: ProjectRecord[]; projectMembers?: unknown[]; projectQuota?: { used: number; limit: number | null } | null }
  const projects = snapshot.projects ?? []
  const isNew = !projects.some(existing => existing.id === project.id)
  const nextProjects = isNew ? [project, ...projects] : projects.map(existing => existing.id === project.id ? project : existing)

  return {
    ...snapshot,
    projects: nextProjects,
    // a new project uses one of the plan's slots straight away, so the New Project button locks without waiting for a refetch
    projectQuota: isNew && snapshot.projectQuota ? { ...snapshot.projectQuota, used: snapshot.projectQuota.used + 1 } : snapshot.projectQuota,
  }
}

function newExpenseItem(label = 'Line Item', sortOrder = 0): ExpenseItem {
  return {
    id: `item-${crypto.randomUUID()}`,
    item: label,
    qty: 0,
    unit: 'Nos',
    rate: 0,
    numberOfDays: 1,
    bufferPercent: 0,
    sceneId: null,
    sceneLabel: null,
    notes: '',
    sortOrder,
    isPlanned: false,
  }
}

function buildLegacyExpenseDepartments(): ExpenseDepartment[] {
  return planningDepartmentTemplates.map((template, index) => ({
    id: `dept-${template.id}`,
    name: template.name,
    moduleKey: template.moduleKey,
    isCustom: false,
    sortOrder: index,
    items: [],
  }))
}

function normalizeExpenseDepartments(payload: Record<string, unknown> | undefined | null): ExpenseDepartment[] {
  if (payload && Array.isArray(payload.departments) && payload.departments.length > 0) {
    return payload.departments.map((department, departmentIndex) => {
      const departmentRecord = isRecord(department) ? department : {}
      const rawItems = Array.isArray(departmentRecord.items) ? departmentRecord.items : []

      return {
        id: String(departmentRecord.id ?? `dept-${departmentIndex}`),
        name: String(departmentRecord.name ?? 'Department'),
        moduleKey: String(departmentRecord.moduleKey ?? 'custom'),
        isCustom: Boolean(departmentRecord.isCustom),
        sortOrder: Number(departmentRecord.sortOrder ?? departmentIndex),
        items: rawItems.map((item, itemIndex) => {
          const itemRecord = isRecord(item) ? item : {}

          return {
            id: String(itemRecord.id ?? `item-${departmentIndex}-${itemIndex}`),
            item: String(itemRecord.item ?? 'Line Item'),
            qty: numberValue(itemRecord.qty),
            unit: String(itemRecord.unit ?? 'Nos'),
            rate: numberValue(itemRecord.rate),
            numberOfDays: normalizeExpenseDays(itemRecord.numberOfDays ?? itemRecord.dailyWagePerDay ?? itemRecord.dailyWage),
            bufferPercent: numberValue(itemRecord.bufferPercent),
            sceneId: typeof itemRecord.sceneId === 'string' ? itemRecord.sceneId : null,
            // Items approved from the AI breakdown can belong to several scenes.
            ...(Array.isArray(itemRecord.sceneIds) ? { sceneIds: itemRecord.sceneIds.map(String) } : {}),
            sceneLabel: typeof itemRecord.sceneLabel === 'string' ? itemRecord.sceneLabel : null,
            notes: String(itemRecord.notes ?? ''),
            sortOrder: Number(itemRecord.sortOrder ?? itemIndex),
            isPlanned: Boolean(itemRecord.isPlanned),
          }
        }),
      }
    }).sort((left, right) => left.sortOrder - right.sortOrder).map(department => ({
      ...department,
      items: department.items.sort((left, right) => left.sortOrder - right.sortOrder),
    }))
  }

  if (payload && Array.isArray(payload.categories) && payload.categories.length > 0) {
    const legacyDepartments = buildLegacyExpenseDepartments().map(department => {
      const items: ExpenseItem[] = []
      return {
        ...department,
        items,
      }
    })

    for (const [index, row] of payload.categories.entries()) {
      const rowRecord = isRecord(row) ? row : {}
      const legacyName = String(rowRecord.category ?? rowRecord.item ?? rowRecord.name ?? 'Line Item')
      const departmentId = legacyExpenseCategoryToDepartmentId[legacyName] ?? 'miscellaneous'
      const department = legacyDepartments.find(item => item.id === `dept-${departmentId}`)
      if (!department) continue
      department.items.push({
        id: String(rowRecord.id ?? `legacy-${index}`),
        item: legacyName,
        qty: numberValue(rowRecord.qty ?? rowRecord.quantity ?? 0),
        unit: String(rowRecord.unit ?? 'Nos'),
        rate: numberValue(rowRecord.rate ?? rowRecord.estimatedBudget ?? 0),
        numberOfDays: normalizeExpenseDays(rowRecord.numberOfDays ?? rowRecord.dailyWagePerDay ?? rowRecord.dailyWage),
        bufferPercent: numberValue(rowRecord.bufferPercent ?? rowRecord.contingencyPercent ?? 0),
        sceneId: typeof rowRecord.sceneId === 'string' ? rowRecord.sceneId : null,
        sceneLabel: typeof rowRecord.sceneLabel === 'string' ? rowRecord.sceneLabel : null,
        notes: String(rowRecord.notes ?? ''),
        sortOrder: index,
        isPlanned: Boolean(rowRecord.isPlanned ?? rowRecord.planned ?? false),
      })
    }

    return legacyDepartments.map(department => ({
      ...department,
      items: department.items.sort((left, right) => left.sortOrder - right.sortOrder),
    }))
  }

  return []
}

function flattenExpenseDepartments(departments: ExpenseDepartment[]) {
  return departments.flatMap(department =>
    department.items.map(item => ({
      id: item.id,
      departmentId: department.id,
      departmentName: department.name,
      moduleKey: department.moduleKey,
      item: item.item,
      qty: item.qty,
      unit: item.unit,
      rate: item.rate,
      numberOfDays: item.numberOfDays,
      bufferPercent: item.bufferPercent,
      sceneId: item.sceneId ?? null,
      sceneLabel: item.sceneLabel ?? null,
      notes: item.notes,
      sortOrder: item.sortOrder,
      isPlanned: item.isPlanned,
    })),
  )
}
function newCastRow(category = 'Category'): CastRow {
  return { id: crypto.randomUUID(), category, estimatedCount: 0, estimatedRate: 0, estimatedDays: 0 }
}

/** One signature per sheet, so only the sheets that were really edited are ever saved. */
function signSheets(sheets: { info: Record<string, string | number>; crewDepartments: CrewPlanningDepartment[]; castRows: CastRow[]; expenseDepartments: ExpenseDepartment[] }): Record<PlanningSectionType, string> {
  return {
    project_information: JSON.stringify(sheets.info),
    crew_planning: JSON.stringify(sheets.crewDepartments),
    cast_planning: JSON.stringify(sheets.castRows),
    expense_planning: JSON.stringify(sheets.expenseDepartments),
    budget_review: '',
  }
}

/** One instance per project: the editor holds unsaved rows, which must never be autosaved into another project. */
export function ProjectPlanningWizard() {
  const { projectId = '' } = useParams()
  const { projects, activeProjectId, isLoadingProjectContext } = useResolvedProjectContext()
  const projectUser = useProjectUser()
  // The link can name a project other than the active one, so ask that project; the server marks it when the role
  // may not see its budget. On the active project the role on screen counts too, which covers previewing a member.
  const budgetHidden = projects.find(project => project.id === projectId)?.budgetHidden
    || (projectId === activeProjectId && projectUser !== null && !canViewBudget(projectUser))

  if (isLoadingProjectContext && projects.length === 0) return <PageLoader open message="Loading your project access..." />
  if (budgetHidden) return <AccessRestricted />
  return <ProjectPlanningEditor key={projectId} projectId={projectId} />
}

/** The same workbook for the active project, without the setup steps around it. */
export function ProjectBudget() {
  const { activeProjectId } = useResolvedProjectContext()
  return activeProjectId ? <ProjectPlanningEditor key={activeProjectId} projectId={activeProjectId} budgetOnly /> : null
}

function ProjectPlanningEditor({ projectId, budgetOnly = false }: { projectId: string; budgetOnly?: boolean }) {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const projectUser = useProjectUser()
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const [activeAction, setActiveAction] = useState<PlanningAction>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [stepIndex, setStepIndex] = useState(() => {
    if (budgetOnly && urlSceneId) {
      const expenseIdx = steps.findIndex(item => item.id === 'expense_planning')
      return expenseIdx >= 0 ? expenseIdx : steps.length - 1
    }
    return budgetOnly ? steps.length - 1 : 0
  })
  const isDraftMode = projectId === 'new'
  const currentStep = steps[stepIndex]
  const [hydrated, setHydrated] = useState(false)
  const savedRef = useRef<Record<PlanningSectionType, string> | null>(null)
  const pendingRef = useRef<Partial<Record<PlanningSectionType, string>>>({})
  const ownResultRef = useRef<unknown>(null)
  const saveKey = ['save-project-planning', projectId]
  const savesInFlight = useIsMutating({ mutationKey: saveKey })

  const planningQ = useQuery({
    queryKey: ['project-planning', projectId],
    queryFn: () => projectsService.getProjectPlanning(projectId),
    // Edits saved while leaving this page may still be on their way: load after them, not before.
    enabled: Boolean(projectId) && !isDraftMode && (hydrated || savesInFlight === 0),
    staleTime: 0,
  })

  const pendingAiProposalsQ = useQuery({
    queryKey: ['screenplay-ai-budget', projectId, 'pending-count'],
    queryFn: () => screenplayService.countPendingAiBudgetProposals(projectId),
    enabled: Boolean(projectId) && !isDraftMode && canViewBudget(projectUser),
    staleTime: 30_000,
    retry: false,
  })
  const pendingAiProposalsCount = pendingAiProposalsQ.data?.pendingCount ?? 0

  // Never start from a cached copy: saving it back would undo what others changed since.
  const planning = planningQ.isFetchedAfterMount ? planningQ.data : undefined

  const saveMutation = useMutation({
    mutationKey: saveKey,
    mutationFn: (input: { sectionType: PlanningSectionType; payload: Record<string, unknown>; isCompleted?: boolean; isSkipped?: boolean; signature: string }) =>
      projectsService.savePlanningSection(projectId, input),
    onSuccess: async (result, input) => {
      if (savedRef.current) savedRef.current[input.sectionType] = input.signature
      if (pendingRef.current[input.sectionType] === input.signature) delete pendingRef.current[input.sectionType]
      // A load that started before this save would bring the old rows back.
      await queryClient.cancelQueries({ queryKey: ['project-planning', projectId] })
      ownResultRef.current = queryClient.setQueryData(['project-planning', projectId], result)
      queryClient.setQueryData(['project', projectId], result.project)

      if (user?.id) {
        queryClient.setQueryData(['accessible-projects', user.id], (current: unknown) => {
          return upsertAccessibleProjectCache(current, result.project)
        })
      }

      if (input.sectionType === 'project_information') {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['reports-summary', projectId] }),
          queryClient.invalidateQueries({ queryKey: ['reports-burn-chart', projectId] }),
          queryClient.invalidateQueries({ queryKey: ['reports-departments', projectId] }),
          queryClient.invalidateQueries({ queryKey: ['budget-allocations', projectId] }),
        ])
      }

      if (
        input.sectionType === 'expense_planning'
        || input.sectionType === 'crew_planning'
        || input.sectionType === 'cast_planning'
      ) {
        await queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] })
      }

      if (planning?.project.projectPhase === 'planning' && result.project.projectPhase === 'pre_production') {
        showSuccess('Project Planning completed. Project has moved to Pre-Production.')
        if (!budgetOnly) navigate('/projects')
      }
    },
    onError: (_error, input) => {
      delete pendingRef.current[input.sectionType]
    },
  })

  const infoDefaults = useMemo(() => ({
    name: isDraftMode ? '' : (planning?.project.name ?? ''),
    projectType: isDraftMode ? '' : (planning?.project.projectType ?? ''),
    productionHouse: isDraftMode ? '' : (planning?.project.productionHouse ?? ''),
    client: isDraftMode ? '' : (planning?.project.client ?? ''),
    director: isDraftMode ? '' : (planning?.project.director ?? ''),
    startDate: isDraftMode ? '' : (planning?.project.startDate ?? ''),
    endDate: isDraftMode ? '' : (planning?.project.endDate ?? ''),
    language: isDraftMode ? '' : (planning?.project.language ?? ''),
    location: isDraftMode ? '' : (planning?.project.location === 'Location pending' ? '' : planning?.project.location ?? ''),
    description: isDraftMode ? '' : (planning?.project.description ?? ''),
    projectPhase: isDraftMode ? 'planning' : (planning?.project.projectPhase ?? 'planning'),
    productionFormat: isDraftMode ? 'ott_series' : (planning?.project.productionFormat ?? 'ott_series'),
    budgetUSD: isDraftMode ? 0 : (planning?.project.budgetUSD ?? 0),
    currency: isDraftMode ? 'INR' : (planning?.project.currency ?? 'INR'),
  }), [isDraftMode, planning?.project])

  const [info, setInfo] = useState<Record<string, string | number>>(infoDefaults)
  const [crewDepartments, setCrewDepartments] = useState<CrewPlanningDepartment[]>([])
  const [castRows, setCastRows] = useState<CastRow[]>([])
  const [expenseDepartments, setExpenseDepartments] = useState<ExpenseDepartment[]>([])
  const [importCount, setImportCount] = useState(0)
  const currency = (String(info.currency ?? infoDefaults.currency ?? 'INR') as ProjectCurrency)

  const signatures = useMemo(() => signSheets({ info, crewDepartments, castRows, expenseDepartments }), [castRows, crewDepartments, expenseDepartments, info])
  const signaturesRef = useRef(signatures)
  useEffect(() => { signaturesRef.current = signatures }, [signatures])

  const hydratedDraftRef = useRef(false)
  useEffect(() => {
    if (isDraftMode) {
      if (hydratedDraftRef.current) return
      hydratedDraftRef.current = true
      setInfo(infoDefaults)
      setCrewDepartments(buildDefaultCrewPlanningDepartments())
      setCastRows(defaultCastCategories.map(newCastRow))
      setExpenseDepartments([])
      return
    }

    const saved = savedRef.current
    if (!planning || (saved && planning === ownResultRef.current)) return
    const incoming = {
      info: infoDefaults,
      crewDepartments: normalizeCrewPlanningDepartments(planning.sections.find(item => item.sectionType === 'crew_planning')?.payload as Record<string, unknown> | undefined),
      castRows: readRows<CastRow>(planning.sections, 'cast_planning', 'categories', defaultCastCategories.map(newCastRow)),
      expenseDepartments: normalizeExpenseDepartments(planning.sections.find(item => item.sectionType === 'expense_planning')?.payload as Record<string, unknown> | undefined),
    }
    const incomingSignatures = signSheets(incoming)
    // Take in what changed elsewhere (a teammate, the assistant), but leave sheets with unsaved edits alone.
    const accepts = (id: PlanningSectionType) => !saved || signaturesRef.current[id] === saved[id]
    if (accepts('project_information')) setInfo(incoming.info)
    if (accepts('crew_planning')) setCrewDepartments(incoming.crewDepartments)
    if (accepts('cast_planning')) setCastRows(incoming.castRows)
    if (accepts('expense_planning')) setExpenseDepartments(incoming.expenseDepartments)
    savedRef.current = saved
      ? Object.fromEntries(steps.map(({ id }) => [id, accepts(id) ? incomingSignatures[id] : saved[id]])) as Record<PlanningSectionType, string>
      : incomingSignatures
    setHydrated(true)
  }, [importCount, infoDefaults, isDraftMode, planning])

  // The phase can also be changed from the header. Follow it, or the next save of this sheet would put the old phase back.
  const serverPhase = planning?.project.projectPhase
  const knownPhaseRef = useRef(serverPhase)
  useEffect(() => {
    const previous = knownPhaseRef.current
    knownPhaseRef.current = serverPhase
    if (!serverPhase || !previous || serverPhase === previous) return
    setInfo(current => current.projectPhase === previous ? { ...current, projectPhase: serverPhase } : current)
  }, [serverPhase])

  const editedSheets = () => {
    const saved = savedRef.current
    if (!saved || !planning || planningQ.isError || isDraftMode) return []
    return steps.map(step => step.id).filter(id => signatures[id] !== saved[id] && signatures[id] !== pendingRef.current[id])
  }

  const saveEditedSheets = () => Promise.all(editedSheets().map(sectionType => {
    const section = planning?.sections.find(item => item.sectionType === sectionType)
    pendingRef.current[sectionType] = signatures[sectionType]
    return saveMutation.mutateAsync({ sectionType, payload: getPayload(sectionType), isCompleted: Boolean(section?.isCompleted), isSkipped: Boolean(section?.isSkipped), signature: signatures[sectionType] })
  }))

  const autosave = () => {
    if (!activeAction && !importOpen) void saveEditedSheets().catch(() => undefined)
  }

  useEffect(() => {
    if (activeAction || importOpen || editedSheets().length === 0) return
    const timer = window.setTimeout(autosave, 1800)
    return () => window.clearTimeout(timer)
  }, [activeAction, importOpen, planning, signatures])

  // Switching sheets or leaving the page inside the autosave delay must not drop the last edits.
  const flushEditsRef = useRef(autosave)
  useEffect(() => { flushEditsRef.current = autosave })
  useEffect(() => () => flushEditsRef.current(), [])

  const goToStep = (index: number) => {
    autosave()
    setStepIndex(index)
  }

  // After a spreadsheet import replaced the saved planning, reload the editor state from the server.
  const reloadAfterImport = async () => {
    savedRef.current = null
    pendingRef.current = {}
    await queryClient.refetchQueries({ queryKey: ['project-planning', projectId] })
    setImportCount(count => count + 1)
  }

  const actionBusy = activeAction !== null
  const runAction = async (action: Exclude<PlanningAction, null>, handler: () => Promise<void> | void) => {
    if (activeAction) return
    setActiveAction(action)
    try {
      await handler()
    } finally {
      setActiveAction(null)
    }
  }

  useEffect(() => {
    if (isDraftMode || budgetOnly || !planning) return
    const nextIndex = planning.sections.findIndex(sectionItem => !sectionItem.isCompleted && !sectionItem.isSkipped)
    setStepIndex(nextIndex >= 0 ? nextIndex : steps.length - 1)
  }, [budgetOnly, isDraftMode, planning?.project.id])

  if (isDraftMode) {
    const draftProgressPercent = Math.round(((stepIndex + 1) / steps.length) * 100)
    return (
      <Tooltip.Provider delayDuration={350} skipDelayDuration={120}>
        <div className="page-shell sheet-page">
          <PageHeader
            eyebrow="Project Planning"
            title={
              <span className="inline-flex items-center gap-2">
                {currentStep.title}
                <HelpMarker label="Project Information" content="Create the project here. This becomes the official planning entry point." />
              </span>
            }
            subtitle={currentStep.help}
            actions={
              <div className="min-w-[210px] rounded-xl border border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                  <span>Completion</span>
                  <span className="font-semibold text-zinc-900 tabular-nums dark:text-white">{draftProgressPercent}%</span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-zinc-200 dark:bg-white/10"><div className="h-full rounded-full bg-brand-500" style={{ width: `${draftProgressPercent}%` }} /></div>
              </div>
            }
          />

          <Surface variant="raised" padding="none" className="sheet-book overflow-hidden rounded-[10px]">
            <SheetTabs current={stepIndex} />
            <ProjectInfoSheet info={info} setInfo={setInfo} />
            <SheetFooter
              backLabel="Back to Projects"
              onBack={() => navigate('/projects')}
              action={activeAction}
              onSaveDraft={() => void runAction('save-draft', () => saveDraftProject(false))}
              onContinue={() => void runAction('save-continue', () => saveDraftProject(true))}
              continueLabel="Save & Continue"
            />
          </Surface>
        </div>
      </Tooltip.Provider>
    )
  }

  if (planningQ.isError) return <ErrorState message={budgetOnly ? 'The budget could not be loaded.' : 'Project planning could not be loaded.'} />
  if (!planning || !hydrated) return <PageLoader open message={budgetOnly ? 'Loading the budget...' : 'Loading project planning...'} />

  const crewSummary = summarizeCrewPlanningDepartments(crewDepartments)
  const crewCost = crewSummary.estimatedCost
  const castCost = castRows.reduce((sum, row) => sum + castRowTotal(row), 0)
  const expenseCost = expenseDepartments.reduce((sum, department) => sum + departmentTotal(department), 0)
  const crewCount = crewSummary.estimatedCrew
  const castCount = castRows.reduce((sum, row) => sum + numberValue(row.estimatedCount), 0)
  const grandTotal = crewCost + castCost + expenseCost
  const expenseItems = expenseDepartments.flatMap(department => department.items)
  const projectBudget = numberValue(info.budgetUSD)
  const sheetSummary = {
    crew_planning: `${crewSummary.departmentCount} departments · ${crewSummary.plannedRoleCount}/${crewSummary.roleCount} roles planned · ${crewCount} people`,
    cast_planning: `${castRows.length} categories · ${castCount} artists`,
    expense_planning: `${expenseDepartments.length} departments · ${expenseItems.filter(item => item.isPlanned).length}/${expenseItems.length} items planned`,
    project_information: '',
    budget_review: '',
  }[currentStep.id]

  function readRows<T>(sections: ProjectPlanningSection[], sectionType: PlanningSectionType, key: string, fallback: T[]) {
    const rows = sections.find(item => item.sectionType === sectionType)?.payload?.[key]
    return Array.isArray(rows) && rows.length > 0 ? rows as T[] : fallback
  }

  function getPayload(sectionType: PlanningSectionType): Record<string, unknown> {
    if (sectionType === 'project_information') return { ...info, planningTemplateSeedVersion: PLANNING_TEMPLATE_SEED_VERSION }
    if (sectionType === 'crew_planning') return {
      departments: crewDepartments,
      roles: flattenCrewPlanningDepartments(crewDepartments),
      estimatedCrew: crewSummary.estimatedCrew,
      estimatedCost: crewSummary.estimatedCost,
      departmentCount: crewSummary.departmentCount,
      roleCount: crewSummary.roleCount,
      plannedRoleCount: crewSummary.plannedRoleCount,
    }
    if (sectionType === 'cast_planning') return { categories: castRows, estimatedCast: castCount, estimatedCost: castCost }
    if (sectionType === 'expense_planning') return { departments: expenseDepartments, categories: flattenExpenseDepartments(expenseDepartments), estimatedCost: expenseCost, departmentCount: expenseDepartments.length, itemCount: expenseDepartments.reduce((sum, department) => sum + department.items.length, 0), plannedItemCount: expenseDepartments.reduce((sum, department) => sum + department.items.filter(item => item.isPlanned).length, 0) }
    return { crewCost, castCost, expenseCost, crewCount, castCount, departmentCount: crewSummary.departmentCount, grandTotal }
  }

  function buildProjectCreateInput() {
    return {
      name: String(info.name ?? '').trim(),
      location: String(info.location ?? '').trim(),
      status: (String(info.projectPhase ?? 'planning') === 'shooting'
        ? 'shooting'
        : String(info.projectPhase ?? 'planning') === 'post'
          ? 'post'
          : 'pre-production') as ProjectStage,
      projectPhase: String(info.projectPhase ?? 'planning') as ProjectPhase,
      productionFormat: String(info.productionFormat ?? 'ott_series') as ProductionFormat,
      budgetUSD: Number(info.budgetUSD ?? 0) || 0,
      currency,
      activeCrew: 0,
      startDate: String(info.startDate ?? ''),
      endDate: String(info.endDate ?? ''),
      enabledDepartments: [],
      otRulesLabel: '',
      projectType: String(info.projectType ?? ''),
      productionHouse: String(info.productionHouse ?? ''),
      client: String(info.client ?? ''),
      director: String(info.director ?? ''),
      language: String(info.language ?? ''),
      description: String(info.description ?? ''),
    }
  }

  async function saveDraftProject(completeStepOne: boolean) {
    if (!String(info.name ?? '').trim()) {
      showError('Project name is the only required field.')
      return
    }

    let project: ProjectRecord | null = null
    try {
      project = await projectsService.createProject(buildProjectCreateInput())
      if (!project) {
        throw new Error('Project creation did not return a record.')
      }
      if (user?.id) {
        const createdProject = project
        queryClient.setQueryData(['accessible-projects', user.id], (current: unknown) => {
          return upsertAccessibleProjectCache(current, createdProject)
        })
      }
    } catch (error) {
      console.error('[projects][planning][draft] project creation failed', error)
      showError(resolveErrorMessage(error, 'Project could not be created right now.'))
      return
    }

    if (!project) {
      showError('Project could not be created right now.')
      return
    }

    try {
      await projectsService.savePlanningSection(project.id, {
        sectionType: 'project_information',
        payload: { ...info, planningInitialized: true, planningTemplateSeedVersion: PLANNING_TEMPLATE_SEED_VERSION },
        isCompleted: completeStepOne,
        isSkipped: false,
      })
    } catch (error) {
      console.error('[projects][planning][draft] could not save step 1 section', error)
      showError('Project was created, but setup progress could not be saved. You can continue from Step 1.')
    }

    queryClient.setQueryData(['project', project.id], project)
    if (user?.id) {
      queryClient.setQueryData(['accessible-projects', user.id], (current: unknown) => {
        return upsertAccessibleProjectCache(current, project)
      })
    }
    await queryClient.invalidateQueries({ queryKey: ['project-planning', project.id] })
    setActiveProject(project.id, project.currency)
    navigate(`/projects/${project.id}/planning`)
  }

  async function saveStep(options: { completed?: boolean; skipped?: boolean; advance?: boolean; finish?: boolean }) {
    if (currentStep.id === 'project_information' && !String(info.name ?? '').trim()) {
      showError('Project name is the only required field.')
      return
    }
    pendingRef.current[currentStep.id] = signatures[currentStep.id]
    try {
      const result = await saveMutation.mutateAsync({
        sectionType: currentStep.id,
        payload: getPayload(currentStep.id),
        isCompleted: options.completed ?? false,
        isSkipped: options.skipped ?? false,
        signature: signatures[currentStep.id],
      })
      if (result.project.projectPhase !== 'pre_production' && options.finish) {
        showSuccess('Project planning saved.')
        navigate('/projects')
      } else if (result.project.projectPhase !== 'pre_production' && options.advance) {
        setStepIndex(index => Math.min(index + 1, steps.length - 1))
      } else if (result.project.projectPhase !== 'pre_production') {
        showSuccess('Draft saved.')
      }
    } catch {
      showError('Planning could not be saved right now.')
    }
  }

  async function saveBudget() {
    try {
      await saveEditedSheets()
      showSuccess('Budget saved.')
    } catch {
      showError('The budget could not be saved right now.')
    }
  }

  return (
    <Tooltip.Provider delayDuration={350} skipDelayDuration={120}>
      <div className="page-shell sheet-page">
      <PageHeader
        eyebrow={budgetOnly ? planning.project.name : `Project Planning · ${planning.project.name}`}
        title={
          <span className="inline-flex items-center gap-2">
            {budgetOnly ? 'Budget' : currentStep.title}
            <HelpMarker label={currentStep.title} content={currentStep.help} />
          </span>
        }
        subtitle={currentStep.help}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <ExistingProjectBudgetImport project={planning.project} onImported={reloadAfterImport} onOpenChange={setImportOpen} />
            {budgetOnly ? null : <div className="min-w-[180px] rounded-xl border border-zinc-200 bg-white px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                <span>Completion</span>
                <span className="font-semibold text-zinc-900 tabular-nums dark:text-white">{planning.progressPercent}%</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-zinc-200 dark:bg-white/10"><div className="h-full rounded-full bg-brand-500" style={{ width: `${planning.progressPercent}%` }} /></div>
            </div>}
          </div>
        }
      />

      {!isDraftMode && pendingAiProposalsCount > 0 ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 py-1">
            <p className="text-[13px] font-medium text-[color:var(--app-text-secondary)]">
              <span className="font-semibold tabular-nums text-[color:var(--app-text)]">
                {pendingAiProposalsCount}
              </span>{' '}
              AI script budget {pendingAiProposalsCount === 1 ? 'proposal is' : 'proposals are'} waiting for review.
            </p>
            {pendingAiProposalsQ.data?.canReview ? (
              <button
                type="button"
                onClick={() => navigate(`/projects/${projectId}/screenplay?tab=budget`)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-semibold text-[color:var(--app-accent)] transition-colors duration-150 ease-out hover:bg-[color:var(--app-accent-soft)]"
              >
                <span>Review in Screenplay</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <span className="text-[12px] text-[color:var(--app-muted)]">
                Awaiting Executive Producer or Line Producer verification
              </span>
            )}
          </div>
          <TaperedDivider />
        </div>
      ) : null}

      <ScreenplayFilterBanner
        projectId={projectId}
        sceneId={urlSceneId}
        fromScreenplay={fromScreenplay}
        entityLabel="budget line items"
        onClearSceneFilter={() => {
          const next = new URLSearchParams(searchParams)
          next.delete('scene')
          next.delete('from')
          setSearchParams(next, { replace: true })
        }}
      />

      <Surface variant="raised" padding="none" className="sheet-book overflow-hidden rounded-[10px]">
        <SheetTabs
          current={stepIndex}
          sections={planning.sections}
          disabled={actionBusy}
          onSelect={goToStep}
          budgetOnly={budgetOnly}
          saveState={saveMutation.isPending ? 'Saving…' : saveMutation.isError ? `Not saved. Use ${budgetOnly ? 'Save' : 'Save Draft'} to retry.` : saveMutation.isSuccess ? 'Saved' : ''}
        />
        {currentStep.id === 'project_information' && <ProjectInfoSheet info={info} setInfo={setInfo} />}
        {currentStep.id === 'crew_planning' && (
          <CrewSheet
            key={importCount}
            projectId={projectId}
            departments={crewDepartments}
            setDepartments={setCrewDepartments}
            currency={currency}
            sceneFilterId={urlSceneId}
          />
        )}
        {currentStep.id === 'cast_planning' && (
          <CastSheet
            key={importCount}
            projectId={projectId}
            rows={castRows}
            setRows={setCastRows}
            currency={currency}
            sceneFilterId={urlSceneId}
          />
        )}
        {currentStep.id === 'expense_planning' && (
          <ExpenseSheet
            key={importCount}
            projectId={projectId}
            departments={expenseDepartments}
            setDepartments={setExpenseDepartments}
            currency={currency}
            sceneFilterId={urlSceneId}
          />
        )}
        {currentStep.id === 'budget_review' && (
          <BudgetTopsheet
            projectId={projectId}
            crew={crewDepartments.map(department => ({ name: department.name, moduleKey: department.moduleKey, lines: department.roles.length, estimate: crewPlanningDepartmentTotal(department) }))}
            cast={castRows.map(row => ({ name: row.category, lines: 1, estimate: castRowTotal(row) }))}
            expense={expenseDepartments.map(department => ({ name: department.name, moduleKey: department.moduleKey, lines: department.items.length, estimate: departmentTotal(department) }))}
            currency={currency}
            onOpen={step => goToStep(steps.findIndex(item => item.id === step))}
          />
        )}
        <SheetFooter
          backLabel="Back"
          backDisabled={stepIndex === 0 || actionBusy}
          onBack={budgetOnly ? undefined : () => goToStep(Math.max(0, stepIndex - 1))}
          action={activeAction}
          saveLabel={budgetOnly ? 'Save' : 'Save Draft'}
          onSaveDraft={() => void runAction('save-draft', budgetOnly ? saveBudget : () => saveStep({ completed: false }))}
          onContinue={budgetOnly ? undefined : () => void runAction('save-continue', () => saveStep({ completed: true, advance: stepIndex < steps.length - 1, finish: stepIndex === steps.length - 1 }))}
          continueLabel={stepIndex === steps.length - 1 ? 'Finish Planning' : 'Save & Continue'}
        >
          {sheetSummary ? <span className="@max-6xl:hidden">{sheetSummary}</span> : null}
          {currentStep.id === 'project_information' ? null : <SheetAmount label="Grand Total, all sheets" amount={grandTotal} currency={currency} />}
          {currentStep.id === 'budget_review' && projectBudget > 0 ? (
            <>
              <SheetAmount label="Project budget" amount={projectBudget} currency={currency} />
              <SheetAmount label={grandTotal > projectBudget ? 'Over budget by' : 'Left to plan'} amount={Math.abs(projectBudget - grandTotal)} currency={currency} alert={grandTotal > projectBudget} />
            </>
          ) : null}
        </SheetFooter>
      </Surface>
      </div>
    </Tooltip.Provider>
  )
}

function SheetTabs({ current, sections = [], disabled = false, budgetOnly = false, onSelect, saveState }: {
  current: number
  budgetOnly?: boolean
  sections?: ProjectPlanningSection[]
  disabled?: boolean
  onSelect?: (index: number) => void
  saveState?: string
}) {
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    navRef.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])

  return (
    <div className="flex shrink-0 items-center gap-4 border-b border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] pr-4">
      <nav ref={navRef} aria-label="Budget sheets" className="flex min-w-0 flex-1 overflow-x-auto no-scrollbar">
        {steps.map((step, index) => {
          if (budgetOnly && step.id === 'project_information') return null
          const completed = !budgetOnly && sections.find(item => item.sectionType === step.id)?.isCompleted
          const active = index === current
          return (
            <button
              key={step.id}
              type="button"
              aria-current={active ? 'step' : undefined}
              disabled={disabled || (!onSelect && !active)}
              title={step.help}
              onClick={() => onSelect?.(index)}
              className={cn(
                'inline-flex h-10 shrink-0 items-center gap-2 border-r border-[color:var(--app-border)] px-4 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--app-accent)]/50 disabled:cursor-not-allowed',
                active
                  ? 'bg-[color:var(--app-surface-strong)] font-semibold text-[color:var(--app-text)] shadow-[inset_0_2px_0_var(--app-accent)]'
                  : 'font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)] disabled:opacity-60',
              )}
            >
              {step.tab}
              {completed ? <Check className="h-3.5 w-3.5 text-emerald-500" strokeWidth={2.5} aria-label="Completed" /> : null}
            </button>
          )
        })}
      </nav>
      <span role="status" className="shrink-0 text-[12px] text-[color:var(--app-muted)]">{saveState}</span>
    </div>
  )
}

function SheetFooter({ backLabel, backDisabled = false, onBack, action, saveLabel = 'Save Draft', onSaveDraft, onContinue, continueLabel, children }: {
  backLabel: string
  backDisabled?: boolean
  onBack?: () => void
  action: PlanningAction
  saveLabel?: string
  onSaveDraft: () => void
  onContinue?: () => void
  continueLabel: string
  children?: ReactNode
}) {
  const assistantDocked = useAssistantWidgetStore(state => state.mascotDocked)
  return (
    // The assistant's Ask anything box floats over the middle of this bar, so leave a gap for it there,
    // or a strip below the buttons when the bar is too narrow for both.
    <div className="@container shrink-0 border-t border-[color:var(--app-border)]">
      <div className={cn('flex items-center gap-x-4 gap-y-2 px-3 py-2 text-xs leading-4 tabular-nums text-[color:var(--app-text-secondary)] max-md:flex-wrap', !assistantDocked && 'md:@max-5xl:pb-16')}>
        <div className="flex min-w-0 flex-1 items-center gap-3 max-md:basis-full">
          {onBack ? <button type="button" className="btn-soft shrink-0" disabled={backDisabled} onClick={onBack}>{backLabel}</button> : null}
          <div className="flex min-w-0 flex-wrap gap-x-4">{children}</div>
        </div>
        {assistantDocked ? null : <div className="w-[380px] shrink-0 @max-5xl:hidden" />}
        <div className="flex flex-1 justify-end gap-2">
          <button type="button" className={onContinue ? 'btn-ghost' : 'btn-soft'} disabled={action === 'save-draft'} onClick={onSaveDraft}>
            {action === 'save-draft' ? <span className="ui-spinner" /> : null}
            {action === 'save-draft' ? 'Saving...' : saveLabel}
          </button>
          {onContinue ? (
            <button type="button" className="btn-primary" disabled={action === 'save-continue'} onClick={onContinue}>
              {action === 'save-continue' ? <span className="ui-spinner" /> : null}
              {action === 'save-continue' ? 'Saving...' : continueLabel}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function SheetAmount({ label, amount, currency, alert = false }: { label: string; amount: number; currency: ProjectCurrency; alert?: boolean }) {
  return (
    <span>
      {label} <strong className={cn('ml-1 font-semibold', alert ? 'text-red-600 dark:text-red-400' : 'text-[color:var(--app-text)]')}>{formatCurrency(amount, currency, 2)}</strong>
    </span>
  )
}

const infoCell = 'dark:[color-scheme:dark] h-full w-full min-w-0 bg-transparent px-3 text-[13px] text-[color:var(--app-text)] outline-none placeholder:text-[color:var(--app-muted)] focus-visible:shadow-[inset_0_0_0_2px_var(--app-text)]'
const infoSelect = 'h-full rounded-none border-0 bg-transparent text-[13px] focus-visible:ring-inset'

function ProjectInfoSheet({ info, setInfo }: { info: Record<string, string | number>; setInfo: React.Dispatch<React.SetStateAction<Record<string, string | number>>> }) {
  const update = (key: string, value: string | number) => setInfo(current => ({ ...current, [key]: value }))
  const field = (key: string, label: string, type = 'text') => (
    <InfoRow label={label}>
      <input
        type={type}
        aria-label={label}
        required={key === 'name'}
        className={infoCell}
        value={String(info[key] ?? '')}
        onChange={event => update(key, type === 'number' ? Number(event.target.value) || 0 : event.target.value)}
        placeholder={key === 'name' ? 'Required' : 'Can be completed later'}
      />
    </InfoRow>
  )

  return (
    <div className="sheet-body overflow-auto">
    {/* The 1px gaps show the border colour through, which draws the grid lines. */}
    <div className="grid shrink-0 gap-px border-b border-[color:var(--app-border)] bg-[color:var(--app-border)] md:grid-cols-2">
      {field('name', 'Project Name *')}
      {field('projectType', 'Project Type')}
      {field('productionHouse', 'Production House')}
      {field('client', 'Client')}
      {field('director', 'Director')}
      {field('language', 'Language')}
      {field('location', 'Location')}
      <InfoRow label="Project Phase">
        <AppSelect className="h-full" triggerClassName={infoSelect} value={String(info.projectPhase)} onChange={value => update('projectPhase', value)} ariaLabel="Project Phase" options={phaseOptions} />
      </InfoRow>
      <InfoRow label="Production Format">
        <AppSelect className="h-full" triggerClassName={infoSelect} value={String(info.productionFormat ?? 'ott_series')} onChange={value => update('productionFormat', value)} ariaLabel="Production Format" options={PRODUCTION_FORMAT_OPTIONS} />
      </InfoRow>
      {field('startDate', 'Start Date', 'date')}
      {field('endDate', 'End Date', 'date')}
      {field('budgetUSD', 'Estimated Budget', 'number')}
      <InfoRow label="Currency">
        <AppSelect className="h-full" triggerClassName={infoSelect} value={String(info.currency)} onChange={value => update('currency', value)} ariaLabel="Currency" options={[{ value: 'INR', label: 'INR' }, { value: 'USD', label: 'USD' }, { value: 'EUR', label: 'EUR' }]} />
      </InfoRow>
      <InfoRow label="Description" className="md:col-span-2" tall>
        <textarea aria-label="Description" className={cn(infoCell, 'min-h-28 resize-y py-2.5')} value={String(info.description ?? '')} onChange={event => update('description', event.target.value)} placeholder="Can be completed later" />
      </InfoRow>
    </div>
    </div>
  )
}

function InfoRow({ label, children, className, tall = false }: { label: string; children: ReactNode; className?: string; tall?: boolean }) {
  return (
    <div className={cn('grid grid-cols-[8.5rem_1fr] bg-[color:var(--app-surface-strong)] sm:grid-cols-[10.5rem_1fr]', !tall && 'h-11', className)}>
      <span className={cn('flex border-r border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-3 text-[13px] font-medium text-[color:var(--app-text-secondary)]', tall ? 'pt-2.5' : 'items-center')}>{label}</span>
      {children}
    </div>
  )
}

function HelpMarker({ label, content }: { label: string; content: string }) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => setOpen(false), 3600)
    return () => window.clearTimeout(timer)
  }, [open])

  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger asChild>
        <span
          role="img"
          aria-hidden="true"
          className="inline-flex size-5 items-center justify-center rounded-full text-zinc-400 transition-colors hover:text-brand-500 dark:text-zinc-500 dark:hover:text-brand-400"
          aria-label={`${label} help`}
        >
          <CircleHelp className="h-4 w-4" />
        </span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          side="top"
          align="center"
          sideOffset={8}
          className="max-w-72 rounded-2xl border border-zinc-200 bg-white px-3 py-2 text-xs leading-5 text-zinc-700 shadow-xl dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        >
          {content}
          <Tooltip.Arrow className="fill-white dark:fill-zinc-950" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}

const crewColumns: SheetColumn<CrewPlanningRole>[] = [
  { key: 'role', label: 'Description', kind: 'text', extra: { isPreset: false }, hint: 'The crew role being planned inside this department.' },
  { key: 'estimatedCount', label: 'Count', kind: 'number', width: 100, sum: true, hint: 'How many people are needed for this role.' },
  { key: 'shootDays', label: 'Days', kind: 'number', width: 96, hint: 'Expected shoot days for this role.' },
  { key: 'dailyWage', label: 'Daily Wage', kind: 'money', width: 150, hint: 'Expected daily wage for one person in this role.' },
  { key: 'total', label: 'Estimate', kind: 'total', width: 170, hint: 'Count × Days × Daily Wage' },
  { key: 'sceneLabel', label: 'Scene', kind: 'scene', width: 220, hint: 'Optional screenplay scene linked to this role.' },
  { key: 'notes', label: 'Notes', kind: 'text', width: 220 },
  { key: 'isPlanned', label: 'Planned', kind: 'check', width: 84, hint: 'Tick a role once its numbers are settled.' },
]

const castColumns: SheetColumn<CastRow>[] = [
  { key: 'category', label: 'Description', kind: 'text', hint: 'The cast category being planned.' },
  { key: 'estimatedCount', label: 'Artists', kind: 'number', width: 120, sum: true, hint: 'How many artists are expected in this group.' },
  { key: 'estimatedDays', label: 'Days', kind: 'number', width: 110, hint: 'Working days expected for this category.' },
  { key: 'estimatedRate', label: 'Per Day Cost', kind: 'money', width: 170, hint: 'Cost for one artist for one shoot day.' },
  { key: 'total', label: 'Estimate', kind: 'total', width: 190, hint: 'Artists × Days × Per Day Cost' },
  { key: 'sceneLabel', label: 'Scene', kind: 'scene', width: 220, hint: 'Optional screenplay scene linked to this cast row.' },
]

const expenseColumns: SheetColumn<ExpenseItem>[] = [
  { key: 'item', label: 'Description', kind: 'text', hint: 'The specific line item inside this department.' },
  { key: 'qty', label: 'Qty', kind: 'number', width: 76, hint: 'Number of units expected.' },
  { key: 'unit', label: 'Unit', kind: 'text', width: 84, hint: 'Unit of measurement such as Nos, Days, Hours, or Sets.' },
  { key: 'rate', label: 'Rate', kind: 'money', width: 130, hint: 'Estimated cost per unit.' },
  { key: 'numberOfDays', label: 'Days', kind: 'number', width: 80, min: 1, hint: 'Number of days the item is rented or used.' },
  { key: 'bufferPercent', label: 'Buffer %', kind: 'number', width: 104, hint: 'Extra contingency percentage for this line.' },
  { key: 'total', label: 'Estimate', kind: 'total', width: 150, hint: 'Qty × Rate × Days, plus the buffer' },
  { key: 'sceneLabel', label: 'Scene', kind: 'scene', width: 220, hint: 'Optional screenplay scene linked to this line item.' },
  { key: 'notes', label: 'Notes', kind: 'text', width: 150 },
  { key: 'isPlanned', label: 'Planned', kind: 'check', width: 84, hint: 'Tick an item once its numbers are settled.' },
]

/** Saved planning is sorted by sortOrder on load, so it has to follow the position on the sheet. */
const inOrder = <T extends { sortOrder: number }>(items: T[]) => items.map((item, index) => item.sortOrder === index ? item : { ...item, sortOrder: index })

function newCrewRole(): CrewPlanningRole {
  return { id: `crew-role-${crypto.randomUUID()}`, role: 'Crew Role', estimatedCount: 0, shootDays: 0, dailyWage: 0, sceneId: null, sceneLabel: null, notes: '', sortOrder: 0, isPlanned: false, isPreset: false }
}

export function CrewSheet({ projectId, departments, setDepartments, currency, sceneFilterId }: { projectId: string; departments: CrewPlanningDepartment[]; setDepartments: (next: CrewPlanningDepartment[]) => void; currency: ProjectCurrency; sceneFilterId?: string | null }) {
  const sections = useMemo(() => departments.map(({ roles, ...department }) => ({ ...department, lines: roles })), [departments])
  return (
    <BudgetSheet
      title="Crew"
      projectId={projectId}
      series={1}
      lineLabel="crew role"
      sections={sections}
      columns={crewColumns}
      lineTotal={crewPlanningRoleTotal}
      newLine={newCrewRole}
      currency={currency}
      storageKey={`prodsync.sheet.crew.${projectId}`}
      sceneFilterId={sceneFilterId}
      onChange={next => setDepartments(inOrder(next).map(({ lines, ...department }) => ({ ...department, roles: inOrder(lines) })))}
    />
  )
}

function CastSheet({ projectId, rows, setRows, currency, sceneFilterId }: { projectId: string; rows: CastRow[]; setRows: (next: CastRow[]) => void; currency: ProjectCurrency; sceneFilterId?: string | null }) {
  const sections = useMemo<SheetSection<CastRow>[]>(() => [{ id: 'cast', name: 'Cast', moduleKey: 'actors', isCustom: false, sortOrder: 0, lines: rows }], [rows])
  return (
    <BudgetSheet
      flat
      title="Cast"
      projectId={projectId}
      series={2}
      lineLabel="category"
      sections={sections}
      columns={castColumns}
      lineTotal={castRowTotal}
      newLine={newCastRow}
      currency={currency}
      storageKey={`prodsync.sheet.cast.${projectId}`}
      sceneFilterId={sceneFilterId}
      onChange={next => setRows(next[0].lines)}
    />
  )
}

function ExpenseSheet({ projectId, departments, setDepartments, currency, sceneFilterId }: { projectId: string; departments: ExpenseDepartment[]; setDepartments: (next: ExpenseDepartment[]) => void; currency: ProjectCurrency; sceneFilterId?: string | null }) {
  const sections = useMemo(() => departments.map(({ items, ...department }) => ({ ...department, lines: items })), [departments])
  return (
    <BudgetSheet
      title="Expenses"
      projectId={projectId}
      series={3}
      lineLabel="line item"
      sections={sections}
      columns={expenseColumns}
      lineTotal={itemTotal}
      newLine={newExpenseItem}
      currency={currency}
      storageKey={`prodsync.sheet.expense.${projectId}`}
      sceneFilterId={sceneFilterId}
      onChange={next => setDepartments(inOrder(next).map(({ lines, ...department }) => ({ ...department, items: inOrder(lines) })))}
    />
  )
}
