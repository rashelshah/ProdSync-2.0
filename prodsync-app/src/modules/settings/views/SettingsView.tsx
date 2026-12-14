import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { History, SlidersHorizontal, Users, Wallet, type LucideIcon } from 'lucide-react'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { useProjectsStore } from '@/features/projects/projects.store'
import { useProject } from '@/context/ProjectContext'
import { invalidateProjectData } from '@/context/project-sync'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { canViewBudget } from '@/features/auth/role-capabilities'
import { canManageProjectWorkflowClient } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { ExistingProjectBudgetImport } from '@/modules/projects/components/ExistingProjectBudgetImport'
import { projectsService } from '@/services/projects.service'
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
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const setActiveProject = useProjectsStore(state => state.setActiveProject)
  const user = useProjectUser()
  const {
    project: activeProject,
    activeProjectId,
    projectProgress,
    isLoadingProjectContext,
    isErrorProjectContext,
  } = useProject()

  const rawTab = searchParams.get('tab')
  const canSeeBudget = canViewBudget(user)
  const tabIcons: Record<SettingsTabId, LucideIcon> = {
    general: SlidersHorizontal,
    budget: Wallet,
    team: Users,
    phase: History,
  }
  const tabs = SETTINGS_TABS
    .filter(tab => tab.id !== 'budget' || canSeeBudget)
    .map(tab => ({ ...tab, icon: tabIcons[tab.id] }))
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
  const [budgetChangeReason, setBudgetChangeReason] = useState('')
  const [allocationReason, setAllocationReason] = useState('')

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
    setAllocationReason('')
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
    setBudgetChangeReason('')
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
        allocationReason,
      )

      await invalidateProjectData(queryClient, {
        projectId: activeProjectId,
        userId: user?.id,
      })

      setEditingAllocationsProjectId(null)
      setAllocationsDraftState(null)
      setAllocationReason('')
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
        budgetReason: budgetChangeReason.trim() || undefined,
        autoApproveThreshold: Math.max(0, Number(projectForm.autoApproveThreshold) || 0),
        approvalSlaHours: Math.max(1, Math.min(720, Math.round(Number(projectForm.approvalSlaHours) || 12))),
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

  const [isArchivingProject, setIsArchivingProject] = useState(false)

  const handleExportProjectSnapshot = () => {
    if (!activeProject || !projectForm) return
    const snapshot = {
      exportedAt: new Date().toISOString(),
      project: {
        ...activeProject,
        ...projectForm,
        budgetAllocations: budgetAllocationsQ.data ?? [],
      },
    }
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' })
    const url = window.URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${(activeProject.name || 'prodsync-project').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-snapshot.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.URL.revokeObjectURL(url)
    showSuccess('Project snapshot downloaded.')
  }

  const handleArchiveProject = async () => {
    if (!activeProjectId) return
    setIsArchivingProject(true)
    showLoading('Archiving project...', { id: 'archive-project' })
    try {
      await projectsService.deleteProject(activeProjectId)
      await invalidateProjectData(queryClient, { projectId: activeProjectId, userId: user?.id })
      setActiveProject(null, 'INR')
      showSuccess('Project archived.', { id: 'archive-project' })
      navigate('/projects')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not archive project.'), { id: 'archive-project' })
    } finally {
      setIsArchivingProject(false)
    }
  }

  if (isLoadingProjectContext && !activeProject) {
    return <PageLoader open message="Loading project settings..." />
  }

  if (isErrorProjectContext && !activeProject) {
    return (
      <div className="page-shell page-shell-narrow">
        <ErrorState message="Could not load project settings." />
      </div>
    )
  }

  if (!activeProject || !projectForm) {
    return (
      <div className="page-shell page-shell-narrow">
        <div className="py-12">
          <EmptyState
            icon="settings"
            title="No active project selected"
            description="Choose a project in the Project Workspace before editing project settings."
          />
        </div>
      </div>
    )
  }

  const spentAmount = projectProgress?.spent ?? activeProject.spentAmount ?? 0
  const progressPercent = projectProgress?.progress ?? activeProject.progressPercent ?? 0
  const isProjectOwner = Boolean(activeProject.ownerId && user?.id && activeProject.ownerId === user.id)

  return (
    <div className="page-shell page-shell-narrow">
      <PageHeader
        eyebrow="Project Settings"
        title="Settings"
        subtitle={`Manage project details${canSeeBudget ? ', budgets,' : ''} and crew access.`}
        actions={
          <ExistingProjectBudgetImport
            project={activeProject}
            onImported={handleImportedBudget}
            className="btn-soft"
          />
        }
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={handleTabChange}
        ariaLabel="Project settings sections"
        idPrefix="settings"
      />

      {/* Active Tab Content */}
      <div
        id={`settings-panel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${activeTab}`}
        className="flex-1 pt-0.5"
      >
        {activeTab === 'general' && (
          <GeneralTab
            form={projectForm}
            activeCrewCount={activeProject.activeCrew ?? 0}
            canEditProject={canEditProject}
            isOwner={isProjectOwner}
            ownerName={activeProject.ownerName}
            inviteInfo={inviteInfoQ.data}
            currency={projectForm.currency}
            projectPhase={projectForm.projectPhase}
            isArchiving={isArchivingProject}
            onFieldChange={updateProjectField}
            onToggleDepartment={toggleDepartment}
            onExportSnapshot={handleExportProjectSnapshot}
            onArchiveProject={handleArchiveProject}
          />
        )}

        {activeTab === 'budget' && (
          <BudgetAllocationTab
            currency={projectForm.currency}
            budget={projectForm.budget}
            budgetValue={budgetValue}
            budgetChangeReason={budgetChangeReason}
            spentAmount={spentAmount}
            progressPercent={progressPercent}
            allocationRows={allocationRows}
            allocationReason={allocationReason}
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
            onBudgetReasonChange={setBudgetChangeReason}
            onAllocationReasonChange={setAllocationReason}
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
            canManageInvites={user?.role === 'EP' || isProjectOwner}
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
