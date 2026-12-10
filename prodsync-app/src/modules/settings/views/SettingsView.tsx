import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { Surface } from '@/components/shared/Surface'
import { useProject } from '@/context/ProjectContext'
import { invalidateProjectData } from '@/context/project-sync'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { canViewBudget } from '@/features/auth/role-capabilities'
import { canManageProjectWorkflowClient } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { ExistingProjectBudgetImport } from '@/modules/projects/components/ExistingProjectBudgetImport'
import { projectsService } from '@/services/projects.service'
import { cn } from '@/utils'
import type { BudgetAllocationDepartment, ProjectDepartment, ProjectPhase } from '@/types'
import { BudgetAllocationTab } from '../components/BudgetAllocationTab'
import { GeneralTab } from '../components/GeneralTab'
import { PhaseHistoryTab } from '../components/PhaseHistoryTab'
import { TeamAccessTab } from '../components/TeamAccessTab'
import { UnsavedChangesBar } from '../components/UnsavedChangesBar'
import {
  areAllocationRowsEqual,
  areProjectFieldsEqual,
  buildAllocationsBaseline,
  buildProjectBaseline,
  isValidSettingsTab,
  mapPhaseToStage,
  SETTINGS_TABS,
  type AllocationRowState,
  type ProjectSettingsFormFields,
  type SettingsTabId,
} from '../types'

export function SettingsView() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const user = useProjectUser()
  const {
    project: activeProject,
    activeProjectId,
    projectProgress,
    isLoadingProjectContext,
    isErrorProjectContext,
  } = useProject()

  const tabButtonRefs = useRef<Partial<Record<SettingsTabId, HTMLButtonElement | null>>>({})

  const rawTab = searchParams.get('tab')
  const canSeeBudget = canViewBudget(user)
  const tabs = SETTINGS_TABS.filter(tab => tab.id !== 'budget' || canSeeBudget)
  const activeTab: SettingsTabId = isValidSettingsTab(rawTab) && tabs.some(tab => tab.id === rawTab) ? rawTab : 'general'

  function handleTabChange(nextTab: SettingsTabId) {
    setSearchParams(
      prev => {
        const next = new URLSearchParams(prev)
        if (nextTab === 'general') {
          next.delete('tab')
        } else {
          next.set('tab', nextTab)
        }
        return next
      },
      { replace: true },
    )
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let targetIndex: number | null = null

    if (event.key === 'ArrowRight') {
      targetIndex = (currentIndex + 1) % tabs.length
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (currentIndex - 1 + tabs.length) % tabs.length
    } else if (event.key === 'Home') {
      targetIndex = 0
    } else if (event.key === 'End') {
      targetIndex = tabs.length - 1
    }

    if (targetIndex === null) return
    event.preventDefault()
    const targetTab = tabs[targetIndex]
    handleTabChange(targetTab.id)
    tabButtonRefs.current[targetTab.id]?.focus()
  }

  const canEditProject =
    canManageProjectWorkflowClient(user) || activeProject?.ownerId === user?.id
  const canManageTeam = user?.role === 'EP' || user?.role === 'LineProducer'

  const inviteInfoQ = useQuery({
    queryKey: ['project-invite-info', activeProjectId],
    queryFn: () => projectsService.getProjectInviteInfo(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 60_000,
  })

  const budgetAllocationsQ = useQuery({
    queryKey: ['budget-allocations', activeProjectId],
    queryFn: () => projectsService.getBudgetAllocations(activeProjectId!),
    enabled: Boolean(activeProjectId) && canSeeBudget,
    staleTime: 30_000,
  })

  const projectBaseline = useMemo(
    () => (activeProject ? buildProjectBaseline(activeProject) : null),
    [activeProject],
  )

  const allocationsBaseline = useMemo(
    () => (activeProjectId ? buildAllocationsBaseline(activeProjectId, budgetAllocationsQ.data) : []),
    [activeProjectId, budgetAllocationsQ.data],
  )

  const [projectDraftState, setProjectDraftState] = useState<{
    projectId: string
    fields: ProjectSettingsFormFields
  } | null>(null)

  const [editingAllocationsProjectId, setEditingAllocationsProjectId] = useState<string | null>(null)
  const [allocationsDraftState, setAllocationsDraftState] = useState<{
    projectId: string
    rows: AllocationRowState[]
  } | null>(null)
  const [isSavingAllocations, setIsSavingAllocations] = useState(false)
  const [allocationSaveError, setAllocationSaveError] = useState<string | null>(null)

  const [isSaving, setIsSaving] = useState(false)

  const projectForm =
    projectDraftState && projectDraftState.projectId === activeProjectId
      ? projectDraftState.fields
      : projectBaseline

  const isEditingAllocations = Boolean(
    activeProjectId && editingAllocationsProjectId === activeProjectId,
  )

  const allocationRows =
    isEditingAllocations &&
    allocationsDraftState &&
    allocationsDraftState.projectId === activeProjectId
      ? allocationsDraftState.rows
      : allocationsBaseline

  const updateProjectMutation = useMutation({
    mutationFn: projectsService.updateProject,
    onSuccess: async project => {
      await invalidateProjectData(queryClient, {
        projectId: project?.id ?? activeProjectId,
        userId: user?.id,
      })
    },
  })

  function updateProjectField<K extends keyof ProjectSettingsFormFields>(
    field: K,
    value: ProjectSettingsFormFields[K],
  ) {
    if (!activeProjectId || !projectForm) return
    setProjectDraftState({
      projectId: activeProjectId,
      fields: {
        ...projectForm,
        [field]: value,
      },
    })
  }

  function handleBudgetChange(nextBudget: string) {
    if (!activeProjectId || !projectForm) return
    updateProjectField('budget', nextBudget)

    if (!isEditingAllocations) return

    const nextBudgetValue = Math.max(Number(nextBudget) || 0, 0)
    const hasAllocatedAmounts = allocationRows.some(row => (Number(row.allocatedAmount) || 0) > 0)
    if (!hasAllocatedAmounts) return

    const updatedRows = allocationRows.map(row => {
      const amount = Math.max(Number(row.allocatedAmount) || 0, 0)
      if (!row.allocatedAmount && !row.allocatedPercentage) return row
      const percentage =
        nextBudgetValue > 0 ? Number(((amount / nextBudgetValue) * 100).toFixed(2)) : 0
      return {
        ...row,
        allocatedPercentage: amount > 0 || row.allocatedAmount === '0' ? String(percentage) : '',
      }
    })
    setAllocationsDraftState({ projectId: activeProjectId, rows: updatedRows })
  }

  function toggleDepartment(department: ProjectDepartment) {
    if (!projectForm) return
    const nextDepartments = projectForm.enabledDepartments.includes(department)
      ? projectForm.enabledDepartments.filter(item => item !== department)
      : [...projectForm.enabledDepartments, department]
    updateProjectField('enabledDepartments', nextDepartments)
  }

  const budgetValue = Math.max(Number(projectForm?.budget) || 0, 0)

  function startEditingAllocations() {
    if (!activeProjectId || !canEditProject) return
    setAllocationSaveError(null)
    setEditingAllocationsProjectId(activeProjectId)
    setAllocationsDraftState({
      projectId: activeProjectId,
      rows: allocationsBaseline,
    })
  }

  function cancelEditingAllocations() {
    setEditingAllocationsProjectId(null)
    setAllocationsDraftState(null)
    setAllocationSaveError(null)
  }

  function updateAllocationAmount(department: BudgetAllocationDepartment, value: string) {
    if (!activeProjectId || !isEditingAllocations) return
    const nextRows = allocationRows.map(row => {
      if (row.department !== department) return row
      const amount = Math.max(Number(value) || 0, 0)
      const percentage = budgetValue > 0 ? Number(((amount / budgetValue) * 100).toFixed(2)) : 0
      return {
        ...row,
        allocatedAmount: value,
        allocatedPercentage: amount > 0 || value === '0' ? String(percentage) : '',
      }
    })
    setAllocationsDraftState({ projectId: activeProjectId, rows: nextRows })
  }

  function updateAllocationPercentage(department: BudgetAllocationDepartment, value: string) {
    if (!activeProjectId || !isEditingAllocations) return
    const nextRows = allocationRows.map(row => {
      if (row.department !== department) return row
      const percentage = Math.max(Number(value) || 0, 0)
      const amount = budgetValue > 0 ? Number(((percentage * budgetValue) / 100).toFixed(2)) : 0
      return {
        ...row,
        allocatedPercentage: value,
        allocatedAmount: percentage > 0 || value === '0' ? String(amount) : '',
      }
    })
    setAllocationsDraftState({ projectId: activeProjectId, rows: nextRows })
  }

  function discardChanges() {
    setProjectDraftState(null)
  }

  function handleImportedBudget() {
    setProjectDraftState(null)
    setEditingAllocationsProjectId(null)
    setAllocationsDraftState(null)
    setAllocationSaveError(null)
  }

  const allocationTotalAmount = allocationRows.reduce(
    (sum, row) => sum + (Number(row.allocatedAmount) || 0),
    0,
  )
  const allocationTotalPercentage = allocationRows.reduce(
    (sum, row) => sum + (Number(row.allocatedPercentage) || 0),
    0,
  )
  const allocationRemaining = Math.max(budgetValue - allocationTotalAmount, 0)
  const isOverAllocated =
    allocationTotalAmount > budgetValue + 0.01 || allocationTotalPercentage > 100.01

  // Global sticky bar is decoupled from Department Allocation's explicit Edit/Save workflow.
  const isProjectDirty = Boolean(
    projectBaseline && projectForm && !areProjectFieldsEqual(projectForm, projectBaseline),
  )
  const isDirty = canEditProject && isProjectDirty

  const isAllocationDirty = Boolean(
    isEditingAllocations &&
    budgetAllocationsQ.data &&
    !areAllocationRowsEqual(allocationRows, allocationsBaseline),
  )

  const validationError = !projectForm?.name.trim()
    ? 'Project name is required.'
    : null

  async function saveDepartmentAllocations() {
    if (!activeProjectId || !canEditProject || !isEditingAllocations || isOverAllocated) {
      return
    }

    setIsSavingAllocations(true)
    setAllocationSaveError(null)

    try {
      await projectsService.saveBudgetAllocations(
        activeProjectId,
        allocationRows.map(row => ({
          department: row.department,
          allocatedAmount: Number(row.allocatedAmount) || 0,
          allocatedPercentage: Number(row.allocatedPercentage) || 0,
        })),
      )

      await invalidateProjectData(queryClient, {
        projectId: activeProjectId,
        userId: user?.id,
      })

      setEditingAllocationsProjectId(null)
      setAllocationsDraftState(null)
      showSuccess('Department allocations updated.', { id: 'budget-allocations-save' })
    } catch (error) {
      const message = resolveErrorMessage(error, 'Could not save department allocations.')
      setAllocationSaveError(message)
      showError(message, { id: 'budget-allocations-save' })
    } finally {
      setIsSavingAllocations(false)
    }
  }

  async function saveProjectSettings() {
    if (!activeProjectId || !activeProject || !projectForm || !canEditProject) {
      return
    }

    if (!projectForm.name.trim()) {
      showError('Project name is required.', { id: 'project-settings-save' })
      handleTabChange('general')
      return
    }

    setIsSaving(true)
    showLoading('Saving project settings...', { id: 'project-settings-save' })

    const nextStatus =
      projectForm.projectPhase !== activeProject.projectPhase
        ? mapPhaseToStage(projectForm.projectPhase)
        : activeProject.status

    try {
      await updateProjectMutation.mutateAsync({
        projectId: activeProjectId,
        name: projectForm.name.trim(),
        location: projectForm.location.trim(),
        status: nextStatus,
        projectPhase: projectForm.projectPhase,
        budgetUSD: Number(projectForm.budget) || 0,
        currency: projectForm.currency,
        activeCrew: activeProject.activeCrew ?? 0,
        startDate: projectForm.startDate,
        endDate: projectForm.endDate,
        enabledDepartments: projectForm.enabledDepartments,
        otRulesLabel: projectForm.otRulesLabel.trim(),
      })

      await invalidateProjectData(queryClient, {
        projectId: activeProjectId,
        userId: user?.id,
      })

      discardChanges()
      showSuccess('Project settings updated.', { id: 'project-settings-save' })
    } catch (error) {
      showError(resolveErrorMessage(error, 'Unable to save project settings.'), {
        id: 'project-settings-save',
      })
    } finally {
      setIsSaving(false)
    }
  }

  if (isLoadingProjectContext && !activeProject) {
    return <PageLoader open message="Loading project settings..." />
  }

  if (isErrorProjectContext && !activeProject) {
    return (
      <div className="page-shell page-shell-narrow max-md:pt-16">
        <ErrorState message="Could not load project settings." />
      </div>
    )
  }

  if (!activeProject || !projectForm) {
    return (
      <div className="page-shell page-shell-narrow max-md:pt-16">
        <Surface variant="table" padding="lg">
          <EmptyState
            icon="settings"
            title="No active project selected"
            description="Choose a project in the Projects Hub before editing project settings."
          />
        </Surface>
      </div>
    )
  }

  const spentAmount = projectProgress?.spent ?? activeProject.spentAmount ?? 0
  const progressPercent = projectProgress?.progress ?? activeProject.progressPercent ?? 0

  return (
    <div className="page-shell page-shell-narrow min-h-[calc(100dvh-6rem)] gap-6 max-md:min-h-[calc(100dvh-1rem)] max-md:px-4 max-md:pb-28 max-md:pt-16">
      {/* Page Header */}
      <header className="flex flex-col items-start justify-between gap-4 md:flex-row md:items-center">
        <div className="min-w-0">
          <span className="page-kicker">PROJECT SETTINGS</span>
          <h1 className="page-title page-title-compact">Settings</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            Manage project details{canSeeBudget ? ', budgets,' : ''} and crew access.
          </p>
        </div>

        <ExistingProjectBudgetImport
          project={activeProject}
          onImported={handleImportedBudget}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
        />
      </header>

      {/* Horizontal Tab Bar */}
      <div className="border-b border-zinc-200 dark:border-zinc-800">
        <div
          role="tablist"
          aria-label="Project settings sections"
          className="no-scrollbar flex items-center gap-6 overflow-x-auto"
        >
          {tabs.map((tab, index) => {
            const isSelected = activeTab === tab.id
            return (
              <button
                key={tab.id}
                ref={element => {
                  tabButtonRefs.current[tab.id] = element
                }}
                id={`settings-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`settings-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => handleTabChange(tab.id)}
                onKeyDown={event => handleTabKeyDown(event, index)}
                className={cn(
                  'relative shrink-0 whitespace-nowrap rounded-t-md px-1 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500/40',
                  isSelected
                    ? 'font-semibold text-orange-600 dark:text-orange-500'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200',
                )}
              >
                {tab.label}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-orange-500"
                  />
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* Active Tab Content */}
      <div
        id={`settings-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${activeTab}`}
        className="flex-1"
      >
        {activeTab === 'general' && (
          <GeneralTab
            form={projectForm}
            activeCrewCount={activeProject.activeCrew ?? 0}
            canEditProject={canEditProject}
            onFieldChange={updateProjectField}
            onToggleDepartment={toggleDepartment}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetAllocationTab
            currency={projectForm.currency}
            budget={projectForm.budget}
            budgetValue={budgetValue}
            spentAmount={spentAmount}
            progressPercent={progressPercent}
            allocationRows={allocationRows}
            allocationTotalAmount={allocationTotalAmount}
            allocationTotalPercentage={allocationTotalPercentage}
            allocationRemaining={allocationRemaining}
            isOverAllocated={isOverAllocated}
            isAllocationsLoading={budgetAllocationsQ.isLoading && !budgetAllocationsQ.data}
            isAllocationsError={budgetAllocationsQ.isError}
            isEditingAllocations={isEditingAllocations}
            isAllocationDirty={isAllocationDirty}
            isSavingAllocations={isSavingAllocations}
            allocationSaveError={allocationSaveError}
            canEditProject={canEditProject}
            onCurrencyChange={nextCurrency => updateProjectField('currency', nextCurrency)}
            onBudgetChange={handleBudgetChange}
            onAllocationAmountChange={updateAllocationAmount}
            onAllocationPercentageChange={updateAllocationPercentage}
            onRetryAllocations={() => void budgetAllocationsQ.refetch()}
            onStartEditAllocations={startEditingAllocations}
            onCancelEditAllocations={cancelEditingAllocations}
            onSaveAllocations={() => void saveDepartmentAllocations()}
          />
        )}

        {activeTab === 'team' && (
          <TeamAccessTab
            projectId={activeProject.id}
            inviteInfo={inviteInfoQ.data}
            isInviteLoading={inviteInfoQ.isLoading}
            isInviteError={inviteInfoQ.isError}
            onRetryInvite={() => void inviteInfoQ.refetch()}
            canManageTeam={canManageTeam}
          />
        )}

        {activeTab === 'phase' && (
          <PhaseHistoryTab
            projectId={activeProject.id}
            projectPhase={projectForm.projectPhase}
            canEditProject={canEditProject}
            onPhaseChange={(phase: ProjectPhase) => updateProjectField('projectPhase', phase)}
          />
        )}
      </div>

      {/* Sticky Floating Unsaved Changes Action Bar */}
      <UnsavedChangesBar
        visible={isDirty}
        isSaving={isSaving}
        validationError={validationError}
        onDiscard={discardChanges}
        onSave={() => void saveProjectSettings()}
      />
    </div>
  )
}
