import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CalendarDays,
  Plus,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react'
import { type AutocompleteSuggestion } from '@/components/shared/ActorAutocomplete'
import { ConfirmAppModal } from '@/components/shared/AppModal'
import {
  OpenKpiStrip,
  OperationalAlertBanner,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { Surface } from '@/components/shared/Surface'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import {
  canAccessActorsWorkspace,
  canManageActorsOperations,
} from '@/features/auth/role-capabilities'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  AddActorPaymentModal,
  CreateCallSheetDrawer,
  LogJuniorSupplyModal,
  UploadLookTestModal,
  type LookTestFormState,
} from '@/modules/actors/components/ActorsModals'
import {
  ActorsAlertsTab,
  ActorsCallSheetsTab,
  ActorsJuniorsTab,
  ActorsLookTestsTab,
  ActorsPaymentsTab,
  type ActorsTabId,
} from '@/modules/actors/components/ActorsWorkspaceTabs'
import { useActorsData } from '@/modules/actors/hooks/useActorsData'
import type {
  ActorCallSheetAssignmentType,
  ActorCallSheetType,
  ActorLook,
  ActorPayment,
  ActorPaymentStatus,
  CreateActorCallSheetInput,
  CreateActorPaymentInput,
  CreateJuniorArtistLogInput,
  JuniorArtistLog,
} from '@/modules/actors/types'
import { actorsService } from '@/services/actors.service'
import { projectsService } from '@/services/projects.service'
import { formatCurrency } from '@/utils'

const callSheetPresets: Record<
  ActorCallSheetType,
  Array<{ label: string; timeIn: string; timeOut: string }>
> = {
  standard: [
    { label: '9:00 AM - 6:00 PM', timeIn: '09:00', timeOut: '18:00' },
    { label: '2:00 PM - 10:00 PM', timeIn: '14:00', timeOut: '22:00' },
    { label: '6:00 PM - 2:00 AM', timeIn: '18:00', timeOut: '02:00' },
  ],
  one_and_half: [
    { label: '9:00 AM - 9:00 PM', timeIn: '09:00', timeOut: '21:00' },
    { label: '2:00 PM - 2:00 AM', timeIn: '14:00', timeOut: '02:00' },
  ],
  double: [
    { label: '9:00 AM - 2:00 AM', timeIn: '09:00', timeOut: '02:00' },
    { label: '2:00 PM - 6:00 AM', timeIn: '14:00', timeOut: '06:00' },
  ],
  custom: [],
}

function isDateWithinProject(date: string, startDate?: string, endDate?: string) {
  if (!date) return false
  if (startDate && date < startDate) return false
  if (endDate && date > endDate) return false
  return true
}

function hasValidTimeRange(timeIn: string, timeOut: string) {
  return Boolean(timeIn && timeOut && timeIn !== timeOut)
}

function resolveActorsActionError(error: unknown, fallback: string) {
  const message = resolveErrorMessage(error, fallback)
  const normalized = message.toLowerCase()

  if (
    normalized.includes('database setup is incomplete') ||
    normalized.includes('database migration') ||
    (typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      (error as { status?: unknown }).status === 503)
  ) {
    return 'Actor & Juniors is not ready for saving yet. Apply the latest database migration, then try again.'
  }

  return message
}

function resolveActorsLoadError(error: unknown) {
  const message = resolveErrorMessage(error, 'Actor & Juniors data could not be loaded.')
  const normalized = message.toLowerCase()
  const status =
    typeof error === 'object' && error !== null && 'status' in error
      ? (error as { status?: unknown }).status
      : null

  if (status === 404 || normalized.includes('route not found')) {
    return 'Actor & Juniors is not available on the deployed backend yet. Redeploy the backend service with the latest actors module, then refresh this page.'
  }

  return message
}

export function ActorsView() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const rawTab = searchParams.get('tab')
  const activeTab: ActorsTabId =
    rawTab === 'call-sheets' ||
    rawTab === 'juniors' ||
    rawTab === 'payments' ||
    rawTab === 'looks' ||
    rawTab === 'alerts'
      ? rawTab
      : 'call-sheets'

  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext } = useResolvedProjectContext()

  const planningQ = useQuery({
    queryKey: ['project-planning', activeProjectId],
    queryFn: () => projectsService.getProjectPlanning(activeProjectId!),
    enabled: Boolean(activeProjectId && user?.modules.includes('settings')),
    staleTime: 30_000,
  })

  const canManageActors = canManageActorsOperations(user)
  const [lookActorFilter, setLookActorFilter] = useState('')
  const [lookCharacterFilter, setLookCharacterFilter] = useState('')
  const [paymentsInitialFilter, setPaymentsInitialFilter] = useState<
    'all' | 'pending' | 'paid' | 'batta' | 'remuneration'
  >('all')

  const [callSheetDrawerOpen, setCallSheetDrawerOpen] = useState(false)
  const [juniorModalOpen, setJuniorModalOpen] = useState(false)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false)
  const [lookModalOpen, setLookModalOpen] = useState(false)

  const [deleteJuniorTarget, setDeleteJuniorTarget] = useState<JuniorArtistLog | null>(null)
  const [deleteLookTarget, setDeleteLookTarget] = useState<ActorLook | null>(null)
  const [togglingPaymentId, setTogglingPaymentId] = useState<string | null>(null)

  const [modalError, setModalError] = useState<string | null>(null)
  const [juniorFieldErrors, setJuniorFieldErrors] = useState<
    Partial<Record<'shootDate' | 'agentName' | 'numberOfArtists' | 'ratePerArtist', string>>
  >({})
  const [paymentFieldErrors, setPaymentFieldErrors] = useState<
    Partial<Record<'actorName' | 'amount' | 'paymentDate', string>>
  >({})
  const [lookFieldErrors, setLookFieldErrors] = useState<
    Partial<Record<'actorName' | 'image', string>>
  >({})

  const [juniorForm, setJuniorForm] = useState<CreateJuniorArtistLogInput>({
    projectId: activeProjectId ?? '',
    shootDate: '',
    agentName: '',
    numberOfArtists: 0,
    ratePerArtist: 0,
  })
  const [callSheetForm, setCallSheetForm] = useState<CreateActorCallSheetInput>({
    projectId: activeProjectId ?? '',
    shootDate: '',
    locationId: '',
    location: '',
    callType: 'standard',
    timeIn: '09:00',
    timeOut: '18:00',
    callTime: '09:00',
    assignmentType: 'actor',
    assignments: [],
    sceneId: null,
    sceneLabel: null,
    notes: '',
  })
  const [callSheetPresetIndex, setCallSheetPresetIndex] = useState(0)
  const [callSheetAssignmentType, setCallSheetAssignmentType] =
    useState<ActorCallSheetAssignmentType>('actor')
  const [actorAssignmentDraft, setActorAssignmentDraft] = useState({
    actorName: '',
    characterName: '',
  })
  const [crewAssignmentDraft, setCrewAssignmentDraft] = useState({ crewMemberId: '' })
  const [paymentForm, setPaymentForm] = useState<CreateActorPaymentInput>({
    projectId: activeProjectId ?? '',
    actorName: '',
    paymentType: 'batta',
    amount: 0,
    paymentDate: '',
    status: 'pending',
  })
  const [lookForm, setLookForm] = useState<LookTestFormState>({
    actorName: '',
    characterName: '',
    sceneId: null,
    sceneLabel: '',
    notes: '',
    image: null,
  })

  const {
    juniorLogs,
    callSheets,
    callSheetGroups,
    projectLocations,
    crewMembers,
    payments,
    looks,
    alerts,
    error,
    isLoading,
    isError,
    refetch,
  } = useActorsData(activeProjectId, {
    actor: lookActorFilter.trim() || undefined,
    character: lookCharacterFilter.trim() || undefined,
  })

  const filteredCallSheetGroups = useMemo(() => {
    if (!urlSceneId) return callSheetGroups
    return callSheetGroups
      .map(group => ({
        ...group,
        entries: group.entries.filter(entry => entry.sceneId === urlSceneId),
      }))
      .filter(group => group.entries.length > 0)
  }, [callSheetGroups, urlSceneId])

  const filteredLooks = useMemo(
    () => (urlSceneId ? looks.filter(look => look.sceneId === urlSceneId) : looks),
    [looks, urlSceneId],
  )

  const estimatedCast = Number(
    planningQ.data?.sections.find((section) => section.sectionType === 'cast_planning')?.payload
      ?.estimatedCast ?? 0,
  )

  const { actorSuggestions, characterSuggestions, knownActors } = useMemo(() => {
    const actorMap = new Map<string, { display: string; character?: string }>()
    const charMap = new Map<string, { display: string; actor?: string }>()

    const registerActor = (name?: string | null, char?: string | null) => {
      const trimmed = name?.trim()
      if (!trimmed) return
      const key = trimmed.toLowerCase()
      const existing = actorMap.get(key)
      if (!existing) {
        actorMap.set(key, { display: trimmed, character: char?.trim() || undefined })
      } else if (!existing.character && char?.trim()) {
        existing.character = char.trim()
      }

      const trimmedChar = char?.trim()
      if (trimmedChar && !charMap.has(trimmedChar.toLowerCase())) {
        charMap.set(trimmedChar.toLowerCase(), { display: trimmedChar, actor: trimmed })
      }
    }

    for (const sheet of callSheets) {
      registerActor(sheet.actorName, sheet.characterName)
      for (const a of sheet.assignments ?? []) {
        if (a.assignmentType === 'actor') {
          registerActor(a.actorName, a.characterName)
        }
      }
    }
    for (const p of payments) {
      registerActor(p.actorName, null)
    }
    for (const look of looks) {
      registerActor(look.actorName, look.characterName)
    }

    const actors: AutocompleteSuggestion[] = Array.from(actorMap.values()).map((entry) => ({
      name: entry.display,
      secondary: entry.character,
    }))
    const characters: AutocompleteSuggestion[] = Array.from(charMap.values()).map((entry) => ({
      name: entry.display,
      secondary: entry.actor,
    }))
    return {
      actorSuggestions: actors,
      characterSuggestions: characters,
      knownActors: actors.map((a) => a.name),
    }
  }, [callSheets, looks, payments])

  const totals = useMemo(() => {
    const juniorCost = juniorLogs.reduce((sum, item) => sum + item.totalCost, 0)
    const totalArtists = juniorLogs.reduce((sum, item) => sum + Number(item.numberOfArtists || 0), 0)
    const pendingBattaItems = payments.filter(
      (item) => item.paymentType === 'batta' && item.status === 'pending',
    )
    const pendingBattaAmount = pendingBattaItems.reduce((sum, item) => sum + Number(item.amount || 0), 0)
    const scheduledAssignees = callSheetGroups.reduce(
      (sum, group) =>
        sum +
        group.entries.reduce((eSum, entry) => eSum + Math.max(entry.assignments?.length ?? 0, 1), 0),
      0,
    )

    const lookAlertCount = alerts.filter((a) => a.message.toLowerCase().includes('look')).length
    const lookSet = new Set(looks.map((l) => l.actorName.trim().toLowerCase()))
    const unlookedActors = knownActors.filter((name) => !lookSet.has(name.toLowerCase())).length
    const missingLookCount = Math.max(lookAlertCount, lookAlertCount > 0 ? lookAlertCount : unlookedActors)

    return {
      juniorCost,
      totalArtists,
      pendingBatta: pendingBattaItems.length,
      pendingBattaAmount,
      lookCount: looks.length,
      missingLookCount,
      callSheetDays: callSheetGroups.length,
      scheduledAssignees,
    }
  }, [alerts, callSheetGroups, juniorLogs, knownActors, looks, payments])

  async function refreshProject() {
    await invalidateProjectData(queryClient, {
      projectId: activeProjectId,
      userId: user?.id,
    })
  }

  const activeCallSheetPresets = callSheetPresets[callSheetForm.callType]
  const selectedCrewMember =
    crewMembers.find((member) => member.id === crewAssignmentDraft.crewMemberId) ?? null

  function updateCallSheetType(callType: ActorCallSheetType) {
    const preset = callSheetPresets[callType][0]
    setCallSheetPresetIndex(0)
    setCallSheetForm((current) => ({
      ...current,
      projectId: activeProjectId ?? current.projectId,
      callType,
      timeIn: preset?.timeIn ?? current.timeIn,
      timeOut: preset?.timeOut ?? current.timeOut,
      callTime: preset?.timeIn ?? current.timeIn,
    }))
  }

  function updateCallSheetPreset(index: number) {
    const preset = activeCallSheetPresets[index]
    if (!preset) return
    setCallSheetPresetIndex(index)
    setCallSheetForm((current) => ({
      ...current,
      projectId: activeProjectId ?? current.projectId,
      timeIn: preset.timeIn,
      timeOut: preset.timeOut,
      callTime: preset.timeIn,
    }))
  }

  function addCallSheetAssignment() {
    setModalError(null)
    if (callSheetAssignmentType === 'actor') {
      const actorName = actorAssignmentDraft.actorName.trim()
      if (!actorName) {
        setModalError('Enter an actor name before clicking Add Assignee.')
        return
      }

      setCallSheetForm((current) => ({
        ...current,
        projectId: activeProjectId ?? current.projectId,
        assignmentType: 'actor',
        assignments: [
          ...current.assignments,
          {
            assignmentType: 'actor',
            actorName,
            characterName: actorAssignmentDraft.characterName.trim() || null,
          },
        ],
      }))
      setActorAssignmentDraft({ actorName: '', characterName: '' })
      return
    }

    if (!selectedCrewMember) {
      setModalError('Select a crew member before clicking Add Assignee.')
      return
    }

    setCallSheetForm((current) => ({
      ...current,
      projectId: activeProjectId ?? current.projectId,
      assignmentType: 'crew',
      assignments: [
        ...current.assignments,
        {
          assignmentType: 'crew',
          crewMemberId: selectedCrewMember.id,
          crewName: selectedCrewMember.name,
          department: selectedCrewMember.department,
          designation: selectedCrewMember.designation,
        },
      ],
    }))
    setCrewAssignmentDraft({ crewMemberId: '' })
  }

  function removeCallSheetAssignment(index: number) {
    setCallSheetForm((current) => ({
      ...current,
      assignments: current.assignments.filter((_, currentIndex) => currentIndex !== index),
    }))
  }

  const createJuniorMutation = useMutation({
    mutationFn: actorsService.createJuniorLog,
    onSuccess: async () => {
      showSuccess('Junior artist log added.')
      setModalError(null)
      setJuniorModalOpen(false)
      setJuniorForm((current) => ({
        ...current,
        shootDate: '',
        agentName: '',
        numberOfArtists: 0,
        ratePerArtist: 0,
      }))
      await refreshProject()
    },
    onError: (error) => {
      setModalError(resolveActorsActionError(error, 'Could not save junior artist log.'))
    },
  })

  const deleteJuniorMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) =>
      actorsService.deleteJuniorLog(projectId, id),
    onSuccess: async () => {
      showSuccess('Junior artist log removed.')
      setDeleteJuniorTarget(null)
      await refreshProject()
    },
    onError: (error) =>
      showError(resolveActorsActionError(error, 'Could not remove junior artist log.')),
  })

  const createCallSheetMutation = useMutation({
    mutationFn: actorsService.createCallSheet,
    onSuccess: async () => {
      showSuccess('Call sheet created.')
      setModalError(null)
      setCallSheetDrawerOpen(false)
      setCallSheetForm((current) => ({
        ...current,
        shootDate: '',
        locationId: '',
        location: '',
        callType: 'standard',
        timeIn: '09:00',
        timeOut: '18:00',
        callTime: '09:00',
        assignmentType: 'actor',
        assignments: [],
        sceneId: null,
        sceneLabel: null,
        notes: '',
      }))
      setCallSheetPresetIndex(0)
      setCallSheetAssignmentType('actor')
      setActorAssignmentDraft({ actorName: '', characterName: '' })
      setCrewAssignmentDraft({ crewMemberId: '' })
      await refreshProject()
    },
    onError: (error) => {
      setModalError(resolveActorsActionError(error, 'Could not create call sheet.'))
    },
  })

  const createPaymentMutation = useMutation({
    mutationFn: actorsService.createPayment,
    onSuccess: async () => {
      showSuccess('Actor payment saved.')
      setModalError(null)
      setPaymentModalOpen(false)
      setPaymentForm((current) => ({
        ...current,
        actorName: '',
        amount: 0,
        paymentDate: '',
        paymentType: 'batta',
        status: 'pending',
      }))
      await refreshProject()
    },
    onError: (error) => {
      setModalError(resolveActorsActionError(error, 'Could not save actor payment.'))
    },
  })

  const updatePaymentMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ActorPaymentStatus }) =>
      actorsService.updatePaymentStatus(id, {
        projectId: activeProjectId!,
        status,
      }),
    onMutate: async ({ id, status }) => {
      setTogglingPaymentId(id)
      await queryClient.cancelQueries({ queryKey: ['actors-payments', activeProjectId] })
      const previous = queryClient.getQueryData<ActorPayment[]>([
        'actors-payments',
        activeProjectId,
      ])
      if (previous) {
        queryClient.setQueryData<ActorPayment[]>(
          ['actors-payments', activeProjectId],
          previous.map((item) => (item.id === id ? { ...item, status } : item)),
        )
      }
      return { previous }
    },
    onSuccess: async (_data, variables) => {
      setTogglingPaymentId(null)
      showSuccess(
        variables.status === 'paid' ? 'Marked as paid.' : 'Moved back to pending.',
      )
      await refreshProject()
    },
    onError: (error, _variables, context) => {
      setTogglingPaymentId(null)
      if (context?.previous) {
        queryClient.setQueryData(['actors-payments', activeProjectId], context.previous)
      }
      showError(resolveActorsActionError(error, 'Could not update payment status.'))
    },
  })

  const createLookMutation = useMutation({
    mutationFn: () =>
      actorsService.createLook({
        projectId: activeProjectId!,
        actorName: lookForm.actorName.trim(),
        characterName: lookForm.characterName.trim() || undefined,
        sceneId: lookForm.sceneId ?? null,
        sceneLabel: lookForm.sceneLabel?.trim() || null,
        notes: lookForm.notes.trim() || undefined,
        image: lookForm.image!,
      }),
    onSuccess: async () => {
      showSuccess('Look test uploaded.')
      setModalError(null)
      setLookModalOpen(false)
      setLookForm({ actorName: '', characterName: '', sceneId: null, sceneLabel: '', notes: '', image: null })
      await refreshProject()
    },
    onError: (error) => {
      setModalError(resolveActorsActionError(error, 'Could not upload look test.'))
    },
  })

  const deleteLookMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) =>
      actorsService.deleteLook(projectId, id),
    onSuccess: async () => {
      showSuccess('Look test removed.')
      setDeleteLookTarget(null)
      await refreshProject()
    },
    onError: (error) =>
      showError(resolveActorsActionError(error, 'Could not remove look test.')),
  })

  function handleTabChange(tabId: ActorsTabId) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', tabId)
    setSearchParams(nextParams, { replace: true })
  }

  function openCallSheetDrawer() {
    setModalError(null)
    setCallSheetDrawerOpen(true)
  }

  function openJuniorModal() {
    setModalError(null)
    setJuniorFieldErrors({})
    setJuniorModalOpen(true)
  }

  function openPaymentModal() {
    setModalError(null)
    setPaymentFieldErrors({})
    setPaymentModalOpen(true)
  }

  function openLookModal(prefillActor?: string) {
    setModalError(null)
    setLookFieldErrors({})
    if (prefillActor) {
      setLookForm((prev) => ({ ...prev, actorName: prefillActor }))
    }
    setLookModalOpen(true)
  }

  function handleSubmitCallSheet() {
    if (!activeProjectId || createCallSheetMutation.isPending) return
    if (!canManageActors) {
      setModalError('You do not have permission to create call sheets.')
      return
    }
    if (!callSheetForm.shootDate) {
      setModalError('Shoot date is required.')
      return
    }
    if (
      !isDateWithinProject(
        callSheetForm.shootDate,
        activeProject?.startDate,
        activeProject?.endDate,
      )
    ) {
      setModalError('Call sheet date must fall within the project start and end dates.')
      return
    }
    if (!callSheetForm.locationId) {
      setModalError('Select a project location.')
      return
    }
    if (!hasValidTimeRange(callSheetForm.timeIn, callSheetForm.timeOut)) {
      setModalError('Select a valid start and wrap time range.')
      return
    }
    if (callSheetForm.assignments.length === 0) {
      setModalError('Add at least one actor or crew assignee.')
      return
    }
    setModalError(null)
    createCallSheetMutation.mutate({
      ...callSheetForm,
      projectId: activeProjectId,
      callTime: callSheetForm.timeIn,
    })
  }

  function handleSubmitJunior() {
    if (!activeProjectId || createJuniorMutation.isPending) return
    if (!canManageActors) {
      setModalError('You do not have permission to create junior artist logs.')
      return
    }

    const errors: Partial<
      Record<'shootDate' | 'agentName' | 'numberOfArtists' | 'ratePerArtist', string>
    > = {}
    if (!juniorForm.shootDate) errors.shootDate = 'Shoot date is required.'
    if (!juniorForm.agentName.trim()) errors.agentName = 'Agent name is required.'
    if (juniorForm.numberOfArtists <= 0) {
      errors.numberOfArtists = 'Enter a count greater than 0.'
    }
    if (juniorForm.ratePerArtist <= 0) errors.ratePerArtist = 'Enter a rate greater than 0.'

    if (Object.keys(errors).length > 0) {
      setJuniorFieldErrors(errors)
      return
    }

    setModalError(null)
    createJuniorMutation.mutate({
      ...juniorForm,
      agentName: juniorForm.agentName.trim(),
      projectId: activeProjectId,
    })
  }

  function handleSubmitPayment() {
    if (!activeProjectId || createPaymentMutation.isPending) return
    if (!canManageActors) {
      setModalError('You do not have permission to create actor payments.')
      return
    }

    const errors: Partial<Record<'actorName' | 'amount' | 'paymentDate', string>> = {}
    if (!paymentForm.actorName.trim()) errors.actorName = 'Actor name is required.'
    if (paymentForm.amount <= 0) errors.amount = 'Enter an amount greater than 0.'
    if (!paymentForm.paymentDate) errors.paymentDate = 'Payment date is required.'

    if (Object.keys(errors).length > 0) {
      setPaymentFieldErrors(errors)
      return
    }

    setModalError(null)
    createPaymentMutation.mutate({
      ...paymentForm,
      actorName: paymentForm.actorName.trim(),
      projectId: activeProjectId,
    })
  }

  function handleSubmitLook() {
    if (!activeProjectId || createLookMutation.isPending) return
    if (!canManageActors) {
      setModalError('You do not have permission to upload look tests.')
      return
    }

    const errors: Partial<Record<'actorName' | 'image', string>> = {}
    if (!lookForm.actorName.trim()) errors.actorName = 'Actor name is required.'
    if (!lookForm.image) errors.image = 'Please upload a look test photo.'

    if (Object.keys(errors).length > 0) {
      setLookFieldErrors(errors)
      return
    }

    setModalError(null)
    createLookMutation.mutate()
  }

  if (!user) {
    return null
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading actor workspace..." />
  }

  if (!activeProjectId) {
    return (
      <div className="page-shell">
        <Surface variant="muted" className="mx-auto mt-8 max-w-3xl" padding="lg">
          <EmptyState
            icon="workspaces"
            title="Select a project first"
            description="Actor & Juniors data is scoped to the active project."
          />
        </Surface>
      </div>
    )
  }

  if (!canAccessActorsWorkspace(user)) {
    return (
      <div className="page-shell">
        <Surface variant="muted" className="mx-auto mt-8 max-w-3xl" padding="lg">
          <EmptyState
            icon="lock"
            title="Actor workspace access required"
            description="Your current role does not include Actor & Juniors access for this project."
          />
        </Surface>
      </div>
    )
  }

  if (isLoading) {
    return <PageLoader open message="Loading actor records..." />
  }

  if (isError) {
    return <ErrorState message={resolveActorsLoadError(error)} retry={() => void refetch()} />
  }

  const currency = activeProject?.currency ?? 'INR'
  const kpiItems: OpenKpiItem[] = [
    {
      id: 'actors-junior-spend',
      label: 'Junior Spend',
      value: formatCurrency(totals.juniorCost, currency),
      subtext: `${totals.totalArtists} ${totals.totalArtists === 1 ? 'artist' : 'artists'} logged${estimatedCast > 0 ? ` · ${estimatedCast} planned` : ''}`,
      tone: 'default',
    },
    {
      id: 'actors-pending-batta',
      label: 'Pending Batta',
      value: `${totals.pendingBatta} pending`,
      subtext: `${formatCurrency(totals.pendingBattaAmount, currency)} awaiting payout`,
      tone: totals.pendingBatta > 0 ? 'warning' : 'default',
    },
    {
      id: 'actors-call-sheets',
      label: 'Call Sheet Days',
      value: `${totals.callSheetDays} shoot ${totals.callSheetDays === 1 ? 'day' : 'days'}`,
      subtext: `${totals.scheduledAssignees} ${totals.scheduledAssignees === 1 ? 'assignee' : 'assignees'} scheduled`,
      tone: 'default',
    },
    {
      id: 'actors-look-tests',
      label: 'Look Tests',
      value: `${totals.lookCount} uploaded`,
      subtext:
        totals.missingLookCount > 0
          ? `${totals.missingLookCount} missing look ${totals.missingLookCount === 1 ? 'test' : 'tests'}`
          : 'Look continuity covered',
      tone: totals.missingLookCount > 0 ? 'warning' : 'default',
    },
  ]

  const criticalAlertsCount = alerts.filter((a) => a.type === 'critical').length
  const warningAlertsCount = alerts.length - criticalAlertsCount
  const alertBreakdown: string[] = []
  if (criticalAlertsCount > 0) {
    alertBreakdown.push(`${criticalAlertsCount} critical`)
  }
  if (warningAlertsCount > 0) {
    alertBreakdown.push(`${warningAlertsCount} ${warningAlertsCount === 1 ? 'warning' : 'warnings'}`)
  }
  const alertBannerSummary =
    alertBreakdown.length > 0
      ? `${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'} · ${alertBreakdown.join(', ')}`
      : `${alerts.length} active ${alerts.length === 1 ? 'alert' : 'alerts'}`

  const tabs = [
    {
      id: 'call-sheets' as const,
      label: 'Call Sheets',
      icon: CalendarDays,
      badge: callSheetGroups.length,
    },
    {
      id: 'juniors' as const,
      label: 'Junior Artists',
      icon: Users,
      badge: juniorLogs.length,
    },
    {
      id: 'payments' as const,
      label: 'Batta & Payments',
      icon: Wallet,
      badge: payments.length,
    },
    {
      id: 'looks' as const,
      label: 'Look Tests',
      icon: UserCheck,
      badge: looks.length,
    },
    {
      id: 'alerts' as const,
      label: 'Alerts',
      icon: AlertTriangle,
      badge: alerts.length,
    },
  ]

  return (
    <div className="page-shell">
      <CreateCallSheetDrawer
        open={callSheetDrawerOpen}
        projectId={activeProjectId}
        form={callSheetForm}
        projectLocations={projectLocations}
        crewMembers={crewMembers}
        activePresets={activeCallSheetPresets}
        presetIndex={callSheetPresetIndex}
        assignmentType={callSheetAssignmentType}
        actorDraft={actorAssignmentDraft}
        crewDraftId={crewAssignmentDraft.crewMemberId}
        actorSuggestions={actorSuggestions}
        characterSuggestions={characterSuggestions}
        startDate={activeProject?.startDate}
        endDate={activeProject?.endDate}
        isSubmitting={createCallSheetMutation.isPending}
        errorMessage={modalError}
        onClose={() => {
          setCallSheetDrawerOpen(false)
          setModalError(null)
        }}
        onFormChange={setCallSheetForm}
        onCallTypeChange={updateCallSheetType}
        onPresetChange={updateCallSheetPreset}
        onAssignmentTypeChange={setCallSheetAssignmentType}
        onActorDraftChange={setActorAssignmentDraft}
        onCrewDraftChange={(id) => setCrewAssignmentDraft({ crewMemberId: id })}
        onAddAssignment={addCallSheetAssignment}
        onRemoveAssignment={removeCallSheetAssignment}
        onSubmit={handleSubmitCallSheet}
      />

      <LogJuniorSupplyModal
        open={juniorModalOpen}
        form={juniorForm}
        currency={currency}
        isSubmitting={createJuniorMutation.isPending}
        errorMessage={modalError}
        fieldErrors={juniorFieldErrors}
        onClearFieldError={(field) =>
          setJuniorFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
        onChange={setJuniorForm}
        onClose={() => {
          setJuniorModalOpen(false)
          setModalError(null)
        }}
        onSubmit={handleSubmitJunior}
      />

      <AddActorPaymentModal
        open={paymentModalOpen}
        form={paymentForm}
        actorSuggestions={actorSuggestions}
        isSubmitting={createPaymentMutation.isPending}
        errorMessage={modalError}
        fieldErrors={paymentFieldErrors}
        onClearFieldError={(field) =>
          setPaymentFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
        onChange={setPaymentForm}
        onClose={() => {
          setPaymentModalOpen(false)
          setModalError(null)
        }}
        onSubmit={handleSubmitPayment}
      />

      <UploadLookTestModal
        open={lookModalOpen}
        projectId={activeProjectId}
        form={lookForm}
        actorSuggestions={actorSuggestions}
        characterSuggestions={characterSuggestions}
        isSubmitting={createLookMutation.isPending}
        errorMessage={modalError}
        fieldErrors={lookFieldErrors}
        onClearFieldError={(field) =>
          setLookFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
        onChange={setLookForm}
        onClose={() => {
          setLookModalOpen(false)
          setModalError(null)
        }}
        onSubmit={handleSubmitLook}
      />

      <ConfirmAppModal
        open={Boolean(deleteJuniorTarget)}
        title="Remove Junior Supply Log"
        message={`Remove "${deleteJuniorTarget?.agentName ?? ''}" (${deleteJuniorTarget?.numberOfArtists ?? 0} artists) from junior artist records?`}
        confirmLabel="Remove Entry"
        tone="danger"
        isSubmitting={deleteJuniorMutation.isPending}
        onClose={() => setDeleteJuniorTarget(null)}
        onConfirm={() => {
          if (!deleteJuniorTarget) return
          deleteJuniorMutation.mutate({ projectId: activeProjectId, id: deleteJuniorTarget.id })
        }}
      />

      <ConfirmAppModal
        open={Boolean(deleteLookTarget)}
        title="Remove Look Test"
        message={`Remove the look test reference for "${deleteLookTarget?.actorName ?? ''}"?`}
        confirmLabel="Remove Look"
        tone="danger"
        isSubmitting={deleteLookMutation.isPending}
        onClose={() => setDeleteLookTarget(null)}
        onConfirm={() => {
          if (!deleteLookTarget) return
          deleteLookMutation.mutate({ projectId: activeProjectId, id: deleteLookTarget.id })
        }}
      />

      <PageHeader
        eyebrow="Cast & Crowd"
        title="Actor & Juniors"
        subtitle="Manage call sheets, junior artist supply, batta payouts, and look tests."
        actions={
          canManageActors ? (
            <>
              <button
                type="button"
                onClick={openJuniorModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Log Juniors
              </button>
              <button
                type="button"
                onClick={openCallSheetDrawer}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-[13px] font-medium text-brand-fg transition-colors hover:bg-brand-400"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Create Call Sheet
              </button>
            </>
          ) : undefined
        }
      />

      <OpenKpiStrip items={kpiItems} />

      <ScreenplayFilterBanner
        projectId={activeProjectId}
        sceneId={urlSceneId}
        fromScreenplay={fromScreenplay}
        matchCount={filteredCallSheetGroups.reduce((s, g) => s + g.entries.length, 0) + filteredLooks.length}
        entityLabel="cast records"
        onClearSceneFilter={() => {
          const next = new URLSearchParams(searchParams)
          next.delete('scene')
          next.delete('from')
          setSearchParams(next, { replace: true })
        }}
      />

      <OperationalAlertBanner
        count={alerts.length}
        summary={alertBannerSummary}
        tone={criticalAlertsCount > 0 ? 'critical' : 'warning'}
        actionLabel="Review Alerts"
        onViewAlerts={() => handleTabChange('alerts')}
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={handleTabChange}
        ariaLabel="Actor & Juniors sections"
        idPrefix="actors-tab"
      />

      <section
        role="tabpanel"
        id={`actors-tab-panel-${activeTab}`}
        aria-labelledby={`actors-tab-${activeTab}`}
        className="pt-0.5"
      >
        {activeTab === 'call-sheets' ? (
          <ActorsCallSheetsTab
            projectId={activeProjectId ?? undefined}
            projectName={activeProject?.name ?? 'ProdSync Project'}
            groups={filteredCallSheetGroups}
            projectStartDate={activeProject?.startDate}
            projectEndDate={activeProject?.endDate}
            canManageActors={canManageActors}
            onCreateCallSheet={openCallSheetDrawer}
            onShiftApplied={() => {
              void invalidateProjectData(queryClient, {
                projectId: activeProjectId,
                userId: user?.id,
              })
            }}
          />
        ) : null}

        {activeTab === 'juniors' ? (
          <ActorsJuniorsTab
            logs={juniorLogs}
            currency={currency}
            canManageActors={canManageActors}
            isDeleting={deleteJuniorMutation.isPending}
            onLogJuniorSupply={openJuniorModal}
            onDeleteLog={setDeleteJuniorTarget}
          />
        ) : null}

        {activeTab === 'payments' ? (
          <ActorsPaymentsTab
            key={paymentsInitialFilter}
            payments={payments}
            currency={currency}
            canManageActors={canManageActors}
            togglingPaymentId={togglingPaymentId}
            initialFilter={paymentsInitialFilter}
            onAddPayment={openPaymentModal}
            onToggleStatus={(payment, nextStatus) =>
              updatePaymentMutation.mutate({ id: payment.id, status: nextStatus })
            }
          />
        ) : null}

        {activeTab === 'looks' ? (
          <ActorsLookTestsTab
            looks={filteredLooks}
            actorFilter={lookActorFilter}
            characterFilter={lookCharacterFilter}
            onActorFilterChange={setLookActorFilter}
            onCharacterFilterChange={setLookCharacterFilter}
            canManageActors={canManageActors}
            onUploadLookTest={() => openLookModal()}
            onDeleteLook={setDeleteLookTarget}
          />
        ) : null}

        {activeTab === 'alerts' ? (
          <ActorsAlertsTab
            alerts={alerts}
            knownActors={knownActors}
            canManageActors={canManageActors}
            onUploadLookForActor={(actorName) => openLookModal(actorName)}
            onInspectCallSheets={() => handleTabChange('call-sheets')}
            onInspectPendingBatta={() => {
              setPaymentsInitialFilter('pending')
              handleTabChange('payments')
            }}
          />
        ) : null}
      </section>
    </div>
  )
}
