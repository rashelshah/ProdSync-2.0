import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Camera, Gem, History, Plus, RefreshCw, Shirt } from 'lucide-react'
import { ActionFeedbackToast, type ActionFeedbackState } from '@/components/shared/ActionFeedbackToast'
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
import {
  canAccessWardrobeWorkspace,
  canDeleteWardrobeContinuity,
  canManageWardrobeOperations,
} from '@/features/auth/role-capabilities'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useDepartmentBudget } from '@/hooks/useDepartmentBudget'
import {
  AddCostumeModal,
  CreateAccessoryModal,
  CreateLaundryBatchModal,
  EditAccessoryModal,
  EditCostumeModal,
  EditLaundryBatchModal,
  UploadContinuityModal,
  type AccessoryFormState,
  type ContinuityFormState,
  type InventoryFormState,
  type LaundryFormState,
} from '@/modules/wardrobe/components/WardrobeModals'
import {
  WardrobeAccessoriesTab,
  WardrobeAlertsActivityTab,
  WardrobeContinuityTab,
  WardrobeInventoryTab,
  WardrobeLaundryTab,
  type WardrobeActivityItem,
  type WardrobeTabId,
} from '@/modules/wardrobe/components/WardrobeWorkspaceTabs'
import { useWardrobeData } from '@/modules/wardrobe/hooks/useWardrobeData'
import type {
  CreateWardrobeAccessoryInput,
  CreateWardrobeContinuityInput,
  CreateWardrobeInventoryInput,
  CreateWardrobeLaundryInput,
  UpdateWardrobeAccessoryInput,
  UpdateWardrobeInventoryInput,
  UpdateWardrobeLaundryInput,
  WardrobeAccessoryItem,
  WardrobeAccessoryStatus,
  WardrobeContinuityLog,
  WardrobeInventoryItem,
  WardrobeLaundryBatch,
} from '@/modules/wardrobe/types'
import { wardrobeService } from '@/services/wardrobe.service'
import { formatCurrency } from '@/utils'

const todayDate = new Date().toISOString().slice(0, 10)

const emptyContinuityForm: ContinuityFormState = {
  sceneNumber: '',
  sceneId: null,
  characterName: '',
  actorName: '',
  notes: '',
  image: null,
  images: [],
}

const emptyInventoryForm: InventoryFormState = {
  costumeName: '',
  characterName: '',
  actorName: '',
  status: 'in_storage',
  lastUsedScene: '',
  sceneId: null,
}

const emptyLaundryForm: LaundryFormState = {
  items: '',
  vendorName: '',
  sentDate: todayDate,
  expectedReturnDate: todayDate,
  status: 'sent',
}

const emptyAccessoryForm: AccessoryFormState = {
  itemName: '',
  category: 'jewellery',
  assignedCharacter: '',
  status: 'in_safe',
}

function splitLaundryItems(value: string) {
  return value
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean)
}

export function WardrobeView() {
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const activeTab: WardrobeTabId =
    rawTab === 'continuity' ||
    rawTab === 'inventory' ||
    rawTab === 'laundry' ||
    rawTab === 'accessories' ||
    rawTab === 'alerts'
      ? rawTab
      : 'continuity'

  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext, isErrorProjectContext } =
    useResolvedProjectContext()
  const canAccess = canAccessWardrobeWorkspace(user)
  const canManage = canManageWardrobeOperations(user)
  const canDeleteLogs = canDeleteWardrobeContinuity(user)

  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const [feedback, setFeedback] = useState<ActionFeedbackState | null>(null)
  const [sceneFilter, setSceneFilter] = useState('')
  const [characterFilter, setCharacterFilter] = useState('')

  const [continuityModalOpen, setContinuityModalOpen] = useState(false)
  const [inventoryModalOpen, setInventoryModalOpen] = useState(false)
  const [laundryModalOpen, setLaundryModalOpen] = useState(false)
  const [accessoryModalOpen, setAccessoryModalOpen] = useState(false)

  const [inventoryEditTarget, setInventoryEditTarget] = useState<WardrobeInventoryItem | null>(null)
  const [laundryEditTarget, setLaundryEditTarget] = useState<WardrobeLaundryBatch | null>(null)
  const [accessoryEditTarget, setAccessoryEditTarget] = useState<WardrobeAccessoryItem | null>(null)
  const [deleteLogTarget, setDeleteLogTarget] = useState<WardrobeContinuityLog | null>(null)

  const [togglingAccessoryId, setTogglingAccessoryId] = useState<string | null>(null)
  const [updatingBatchId, setUpdatingBatchId] = useState<string | null>(null)

  const [continuityForm, setContinuityForm] = useState<ContinuityFormState>(emptyContinuityForm)
  const [inventoryForm, setInventoryForm] = useState<InventoryFormState>(emptyInventoryForm)
  const [laundryForm, setLaundryForm] = useState<LaundryFormState>(emptyLaundryForm)
  const [accessoryForm, setAccessoryForm] = useState<AccessoryFormState>(emptyAccessoryForm)

  const [modalError, setModalError] = useState<string | null>(null)
  const [continuityFieldErrors, setContinuityFieldErrors] = useState<
    Partial<Record<'sceneNumber' | 'characterName' | 'image', string>>
  >({})
  const [inventoryFieldErrors, setInventoryFieldErrors] = useState<
    Partial<Record<'costumeName', string>>
  >({})
  const [laundryFieldErrors, setLaundryFieldErrors] = useState<
    Partial<Record<'items' | 'vendorName' | 'expectedReturnDate', string>>
  >({})
  const [accessoryFieldErrors, setAccessoryFieldErrors] = useState<
    Partial<Record<'itemName', string>>
  >({})

  const { continuityLogs, inventory, laundry, accessories, alerts, isLoading, isError, refetch } =
    useWardrobeData(activeProjectId, {
      scene: sceneFilter.trim() || undefined,
      sceneId: urlSceneId || undefined,
      character: characterFilter.trim() || undefined,
    })

  const filteredInventory = useMemo(
    () => (urlSceneId ? inventory.filter(item => item.sceneId === urlSceneId) : inventory),
    [inventory, urlSceneId],
  )

  const departmentBudget = useDepartmentBudget(activeProjectId, 'wardrobe')
  const currency = activeProject?.currency ?? 'INR'

  const invalidateWardrobe = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['wardrobe-continuity'] }),
      queryClient.invalidateQueries({ queryKey: ['wardrobe-inventory'] }),
      queryClient.invalidateQueries({ queryKey: ['wardrobe-laundry'] }),
      queryClient.invalidateQueries({ queryKey: ['wardrobe-accessories'] }),
      queryClient.invalidateQueries({ queryKey: ['wardrobe-alerts'] }),
      queryClient.invalidateQueries({ queryKey: ['reports-departments', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', activeProjectId] }),
    ])
  }

  const continuityMutation = useMutation({
    mutationFn: (input: CreateWardrobeContinuityInput) => wardrobeService.createContinuity(input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setContinuityModalOpen(false)
      setContinuityForm(emptyContinuityForm)
      setFeedback({ type: 'success', message: 'Continuity log uploaded.' })
    },
    onError: (error) => {
      const msg = error instanceof Error ? error.message : 'Continuity log could not be uploaded.'
      setModalError(msg)
    },
  })

  const deleteContinuityMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) =>
      wardrobeService.deleteContinuity(projectId, id),
    onSuccess: async () => {
      await invalidateWardrobe()
      setDeleteLogTarget(null)
      setFeedback({ type: 'success', message: 'Continuity log removed.' })
    },
    onError: (error) => {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Continuity log could not be removed.',
      })
    },
  })

  const inventoryCreateMutation = useMutation({
    mutationFn: (input: CreateWardrobeInventoryInput) => wardrobeService.createInventory(input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setInventoryModalOpen(false)
      setInventoryForm(emptyInventoryForm)
      setFeedback({ type: 'success', message: 'Costume added to inventory.' })
    },
    onError: (error) => {
      setModalError(error instanceof Error ? error.message : 'Costume could not be added.')
    },
  })

  const inventoryUpdateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateWardrobeInventoryInput }) =>
      wardrobeService.updateInventory(id, input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setInventoryEditTarget(null)
      setFeedback({ type: 'success', message: 'Costume status updated.' })
    },
    onError: (error) => {
      setModalError(error instanceof Error ? error.message : 'Costume could not be updated.')
    },
  })

  const laundryCreateMutation = useMutation({
    mutationFn: (input: CreateWardrobeLaundryInput) => wardrobeService.createLaundry(input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setLaundryModalOpen(false)
      setLaundryForm(emptyLaundryForm)
      setFeedback({ type: 'success', message: 'Laundry batch created.' })
    },
    onError: (error) => {
      setModalError(error instanceof Error ? error.message : 'Laundry batch could not be created.')
    },
  })

  const laundryUpdateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateWardrobeLaundryInput }) =>
      wardrobeService.updateLaundry(id, input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setLaundryEditTarget(null)
      setUpdatingBatchId(null)
      setFeedback({ type: 'success', message: 'Laundry batch updated.' })
    },
    onError: (error) => {
      setUpdatingBatchId(null)
      const msg = error instanceof Error ? error.message : 'Laundry batch could not be updated.'
      if (laundryEditTarget) {
        setModalError(msg)
      } else {
        setFeedback({ type: 'error', message: msg })
      }
    },
  })

  const accessoryCreateMutation = useMutation({
    mutationFn: (input: CreateWardrobeAccessoryInput) => wardrobeService.createAccessory(input),
    onSuccess: async () => {
      await invalidateWardrobe()
      setModalError(null)
      setAccessoryModalOpen(false)
      setAccessoryForm(emptyAccessoryForm)
      setFeedback({ type: 'success', message: 'Accessory logged.' })
    },
    onError: (error) => {
      setModalError(error instanceof Error ? error.message : 'Accessory could not be logged.')
    },
  })

  const accessoryUpdateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateWardrobeAccessoryInput }) =>
      wardrobeService.updateAccessory(id, input),
    onSuccess: async (_data, variables) => {
      await invalidateWardrobe()
      setModalError(null)
      setAccessoryEditTarget(null)
      setTogglingAccessoryId(null)
      setFeedback({
        type: 'success',
        message:
          variables.input.status === 'in_safe'
            ? 'Accessory checked into safe.'
            : variables.input.status === 'on_set'
              ? 'Accessory checked out to set.'
              : 'Accessory updated.',
      })
    },
    onError: (error) => {
      setTogglingAccessoryId(null)
      const msg = error instanceof Error ? error.message : 'Accessory could not be updated.'
      if (accessoryEditTarget) {
        setModalError(msg)
      } else {
        setFeedback({ type: 'error', message: msg })
      }
    },
  })

  const { actorSuggestions, characterSuggestions } = useMemo(() => {
    const actorMap = new Map<string, string | undefined>()
    const charMap = new Map<string, string | undefined>()

    for (const log of continuityLogs) {
      if (log.actorName && !actorMap.has(log.actorName.toLowerCase())) {
        actorMap.set(log.actorName.toLowerCase(), log.characterName)
      }
      if (log.characterName && !charMap.has(log.characterName.toLowerCase())) {
        charMap.set(log.characterName.toLowerCase(), log.actorName ?? undefined)
      }
    }
    for (const item of inventory) {
      if (item.actorName && !actorMap.has(item.actorName.toLowerCase())) {
        actorMap.set(item.actorName.toLowerCase(), item.characterName ?? undefined)
      }
      if (item.characterName && !charMap.has(item.characterName.toLowerCase())) {
        charMap.set(item.characterName.toLowerCase(), item.actorName ?? undefined)
      }
    }
    for (const acc of accessories) {
      if (acc.assignedCharacter && !charMap.has(acc.assignedCharacter.toLowerCase())) {
        charMap.set(acc.assignedCharacter.toLowerCase(), undefined)
      }
    }

    const actors: AutocompleteSuggestion[] = []
    for (const [lower, secondary] of actorMap.entries()) {
      const original =
        continuityLogs.find((l) => l.actorName?.toLowerCase() === lower)?.actorName ??
        inventory.find((i) => i.actorName?.toLowerCase() === lower)?.actorName ??
        lower
      actors.push({ name: original, secondary })
    }

    const chars: AutocompleteSuggestion[] = []
    for (const [lower, secondary] of charMap.entries()) {
      const original =
        continuityLogs.find((l) => l.characterName.toLowerCase() === lower)?.characterName ??
        inventory.find((i) => i.characterName?.toLowerCase() === lower)?.characterName ??
        accessories.find((a) => a.assignedCharacter?.toLowerCase() === lower)?.assignedCharacter ??
        lower
      chars.push({ name: original, secondary })
    }

    return { actorSuggestions: actors, characterSuggestions: chars }
  }, [accessories, continuityLogs, inventory])

  const recentActivity: WardrobeActivityItem[] = useMemo(
    () =>
      [
        ...continuityLogs.map((log) => ({
          id: `c-${log.id}`,
          title: `Continuity uploaded · Scene ${log.sceneNumber}`,
          subtitle: log.characterName,
          timestamp: log.createdAt,
        })),
        ...laundry
          .filter((batch) => batch.status === 'returned')
          .map((batch) => ({
            id: `l-${batch.id}`,
            title: `Laundry batch ${batch.batchId} returned`,
            subtitle: batch.vendorName ?? 'Laundry vendor',
            timestamp: batch.createdAt,
          })),
        ...accessories
          .filter((item) => item.lastCheckinTime)
          .map((item) => ({
            id: `a-${item.id}`,
            title: `${item.itemName} ${item.status === 'in_safe' ? 'checked into safe' : 'checked out to set'}`,
            subtitle: item.assignedCharacter ?? item.category,
            timestamp: item.lastCheckinTime ?? item.createdAt,
          })),
      ].sort((left, right) => right.timestamp.localeCompare(left.timestamp)),
    [accessories, continuityLogs, laundry],
  )

  const inUseCount = inventory.filter((item) => item.status === 'on_set').length
  const readyCount = inventory.filter(
    (item) => item.status === 'on_set' || item.status === 'in_storage',
  ).length
  const activeLaundryCount = laundry.filter((batch) => batch.status !== 'returned').length
  const returnedLaundry = laundry.filter((batch) => batch.status === 'returned')
  const onTimeLaundry = returnedLaundry.filter(
    (batch) =>
      !batch.expectedReturnDate ||
      !batch.actualReturnDate ||
      batch.actualReturnDate <= batch.expectedReturnDate,
  )
  const turnaround =
    returnedLaundry.length > 0
      ? Math.round((onTimeLaundry.length / returnedLaundry.length) * 100)
      : null

  function handleTabChange(tabId: WardrobeTabId) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', tabId)
    setSearchParams(nextParams, { replace: true })
  }

  function openContinuityModal() {
    setModalError(null)
    setContinuityFieldErrors({})
    setContinuityModalOpen(true)
  }

  function openInventoryModal() {
    setModalError(null)
    setInventoryFieldErrors({})
    setInventoryModalOpen(true)
  }

  function openLaundryModal() {
    setModalError(null)
    setLaundryFieldErrors({})
    setLaundryModalOpen(true)
  }

  function openAccessoryModal() {
    setModalError(null)
    setAccessoryFieldErrors({})
    setAccessoryModalOpen(true)
  }

  async function submitContinuity() {
    if (!activeProjectId || continuityMutation.isPending) return
    const nextErrors: Partial<Record<'sceneNumber' | 'characterName' | 'image', string>> = {}
    if (!continuityForm.sceneNumber.trim()) nextErrors.sceneNumber = 'Scene number is required.'
    if (!continuityForm.characterName.trim()) {
      nextErrors.characterName = 'Character name is required.'
    }
    const files = continuityForm.images.length > 0
      ? continuityForm.images
      : continuityForm.image
        ? [continuityForm.image]
        : []
    if (files.length === 0) nextErrors.image = 'Please attach at least one continuity image.'
    if (files.length > 5) nextErrors.image = 'You can upload up to 5 images at a time.'

    if (Object.keys(nextErrors).length > 0) {
      setContinuityFieldErrors(nextErrors)
      return
    }

    setModalError(null)
    try {
      await continuityMutation.mutateAsync({
        projectId: activeProjectId,
        sceneNumber: continuityForm.sceneNumber.trim(),
        sceneId: continuityForm.sceneId ?? null,
        characterName: continuityForm.characterName.trim(),
        actorName: continuityForm.actorName.trim() || undefined,
        notes: continuityForm.notes.trim() || undefined,
        images: files,
      })
    } catch {
      // handled in onError without clearing form
    }
  }

  async function submitInventory() {
    if (!activeProjectId || inventoryCreateMutation.isPending) return
    if (!inventoryForm.costumeName.trim()) {
      setInventoryFieldErrors({ costumeName: 'Costume name is required.' })
      return
    }

    setModalError(null)
    try {
      await inventoryCreateMutation.mutateAsync({
        projectId: activeProjectId,
        costumeName: inventoryForm.costumeName.trim(),
        characterName: inventoryForm.characterName.trim() || undefined,
        actorName: inventoryForm.actorName.trim() || undefined,
        status: inventoryForm.status,
        lastUsedScene: inventoryForm.lastUsedScene.trim() || undefined,
        sceneId: inventoryForm.sceneId ?? null,
      })
    } catch {
      // handled in onError
    }
  }

  async function submitLaundry() {
    if (!activeProjectId || laundryCreateMutation.isPending) return
    const items = splitLaundryItems(laundryForm.items)
    const nextErrors: Partial<Record<'items' | 'vendorName' | 'expectedReturnDate', string>> = {}
    if (items.length === 0) nextErrors.items = 'Add at least one costume name.'
    if (!laundryForm.vendorName.trim()) nextErrors.vendorName = 'Vendor name is required.'
    if (!laundryForm.expectedReturnDate) {
      nextErrors.expectedReturnDate = 'Expected return date is required.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setLaundryFieldErrors(nextErrors)
      return
    }

    setModalError(null)
    try {
      await laundryCreateMutation.mutateAsync({
        projectId: activeProjectId,
        items,
        vendorName: laundryForm.vendorName.trim(),
        sentDate: laundryForm.sentDate,
        expectedReturnDate: laundryForm.expectedReturnDate,
        status: laundryForm.status,
      })
    } catch {
      // handled in onError
    }
  }

  async function submitAccessory() {
    if (!activeProjectId || accessoryCreateMutation.isPending) return
    if (!accessoryForm.itemName.trim()) {
      setAccessoryFieldErrors({ itemName: 'Accessory name is required.' })
      return
    }

    setModalError(null)
    try {
      await accessoryCreateMutation.mutateAsync({
        projectId: activeProjectId,
        itemName: accessoryForm.itemName.trim(),
        category: accessoryForm.category,
        assignedCharacter: accessoryForm.assignedCharacter.trim() || undefined,
        status: accessoryForm.status,
      })
    } catch {
      // handled in onError
    }
  }

  async function handleToggleAccessoryCustody(
    item: WardrobeAccessoryItem,
    nextStatus: WardrobeAccessoryStatus,
  ) {
    if (!activeProjectId || !canManage || togglingAccessoryId === item.id) return
    setTogglingAccessoryId(item.id)
    try {
      await accessoryUpdateMutation.mutateAsync({
        id: item.id,
        input: {
          projectId: activeProjectId,
          status: nextStatus,
          assignedCharacter: item.assignedCharacter ?? undefined,
        },
      })
    } catch {
      // error toast & state reset handled in onError
    }
  }

  async function handleMarkLaundryReturned(batch: WardrobeLaundryBatch) {
    if (!activeProjectId || !canManage || updatingBatchId === batch.batchId) return
    setUpdatingBatchId(batch.batchId)
    try {
      await laundryUpdateMutation.mutateAsync({
        id: batch.batchId,
        input: {
          projectId: activeProjectId,
          status: 'returned',
          actualReturnDate: todayDate,
        },
      })
    } catch {
      // handled in onError
    }
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Loading wardrobe workspace..." />
  }

  if (isErrorProjectContext) {
    return (
      <div className="page-shell">
        <ErrorState message="The wardrobe project context could not be resolved." />
      </div>
    )
  }

  if (!activeProjectId || !activeProject) {
    return (
      <div className="page-shell">
        <Surface variant="table" padding="lg">
          <EmptyState
            title="No active project selected"
            description="Join or switch to a project to access wardrobe tracking."
            icon="checkroom"
          />
        </Surface>
      </div>
    )
  }

  if (!canAccess) {
    return (
      <div className="page-shell">
        <ErrorState message="Your role does not have wardrobe workspace access for this project." />
      </div>
    )
  }

  if (
    isLoading &&
    continuityLogs.length === 0 &&
    inventory.length === 0 &&
    laundry.length === 0 &&
    accessories.length === 0
  ) {
    return <PageLoader open message="Loading wardrobe records..." />
  }

  if (isError) {
    return (
      <div className="page-shell">
        <ErrorState message="Wardrobe records could not be loaded." retry={() => void refetch()} />
      </div>
    )
  }

  const kpiItems: OpenKpiItem[] = [
    departmentBudget.canView
      ? {
          id: 'wardrobe-budget',
          label: 'Department Budget',
          value: formatCurrency(departmentBudget.allocatedBudget, currency),
          subtext: `${formatCurrency(departmentBudget.usedBudget, currency)} used · ${formatCurrency(departmentBudget.remainingBudget, currency)} left`,
          tone: departmentBudget.isExceeded ? 'critical' : 'default',
          progress: {
            percent: departmentBudget.utilizationPercent,
            isExceeded: departmentBudget.isExceeded,
          },
        }
      : {
          id: 'wardrobe-continuity',
          label: 'Continuity Logs',
          value: String(continuityLogs.length),
          subtext: 'Scene & character refs',
          tone: 'default',
        },
    {
      id: 'wardrobe-costumes',
      label: 'Costumes',
      value: `${inUseCount} active on set`,
      subtext: `${readyCount} shoot-ready`,
      tone: 'default',
    },
    {
      id: 'wardrobe-laundry',
      label: 'Laundry Turnaround',
      value: turnaround !== null ? `${turnaround}%` : '—',
      subtext:
        returnedLaundry.length === 0
          ? activeLaundryCount > 0
            ? `${activeLaundryCount} active · no completed batches yet`
            : 'No completed batches yet'
          : `${activeLaundryCount} active ${activeLaundryCount === 1 ? 'batch' : 'batches'}`,
      tone: 'default',
    },
    {
      id: 'wardrobe-alerts',
      label: 'Alerts & Logs',
      value: `${alerts.length} active ${alerts.length === 1 ? 'alert' : 'alerts'}`,
      subtext: `${continuityLogs.length} continuity ${continuityLogs.length === 1 ? 'log' : 'logs'}`,
      tone: alerts.length > 0 ? 'warning' : 'default',
    },
  ]

  const tabs = [
    {
      id: 'continuity' as const,
      label: 'Continuity Logs',
      icon: Camera,
      badge: continuityLogs.length,
    },
    {
      id: 'inventory' as const,
      label: 'Costume Inventory',
      icon: Shirt,
      badge: inventory.length,
    },
    {
      id: 'laundry' as const,
      label: 'Laundry Batches',
      icon: RefreshCw,
      badge: laundry.length,
    },
    {
      id: 'accessories' as const,
      label: 'High-Value Accessories',
      icon: Gem,
      badge: accessories.length,
    },
    {
      id: 'alerts' as const,
      label: 'Activity & Alerts',
      icon: History,
      badge: alerts.length + recentActivity.length,
    },
  ]

  return (
    <div className="page-shell">
      <ActionFeedbackToast feedback={feedback} onDismiss={() => setFeedback(null)} />

      <UploadContinuityModal
        open={continuityModalOpen}
        projectId={activeProjectId}
        form={continuityForm}
        onChange={setContinuityForm}
        onSubmit={() => void submitContinuity()}
        onClose={() => {
          setContinuityModalOpen(false)
          setModalError(null)
        }}
        isSubmitting={continuityMutation.isPending}
        errorMessage={modalError}
        actorSuggestions={actorSuggestions}
        characterSuggestions={characterSuggestions}
        fieldErrors={continuityFieldErrors}
        onClearFieldError={(field) =>
          setContinuityFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
      />

      <AddCostumeModal
        open={inventoryModalOpen}
        projectId={activeProjectId}
        form={inventoryForm}
        onChange={setInventoryForm}
        onSubmit={() => void submitInventory()}
        onClose={() => {
          setInventoryModalOpen(false)
          setModalError(null)
        }}
        isSubmitting={inventoryCreateMutation.isPending}
        errorMessage={modalError}
        actorSuggestions={actorSuggestions}
        characterSuggestions={characterSuggestions}
        fieldErrors={inventoryFieldErrors}
        onClearFieldError={(field) =>
          setInventoryFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
      />

      <EditCostumeModal
        target={inventoryEditTarget}
        projectId={activeProjectId}
        onChange={setInventoryEditTarget}
        onSubmit={() => {
          if (!inventoryEditTarget) return
          void inventoryUpdateMutation.mutateAsync({
            id: inventoryEditTarget.id,
            input: {
              projectId: activeProjectId,
              status: inventoryEditTarget.status,
              lastUsedScene: inventoryEditTarget.lastUsedScene ?? undefined,
              sceneId: inventoryEditTarget.sceneId ?? null,
            },
          })
        }}
        onClose={() => {
          setInventoryEditTarget(null)
          setModalError(null)
        }}
        isSubmitting={inventoryUpdateMutation.isPending}
        errorMessage={modalError}
      />

      <CreateLaundryBatchModal
        open={laundryModalOpen}
        form={laundryForm}
        onChange={setLaundryForm}
        onSubmit={() => void submitLaundry()}
        onClose={() => {
          setLaundryModalOpen(false)
          setModalError(null)
        }}
        isSubmitting={laundryCreateMutation.isPending}
        errorMessage={modalError}
        fieldErrors={laundryFieldErrors}
        onClearFieldError={(field) =>
          setLaundryFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
      />

      <EditLaundryBatchModal
        target={laundryEditTarget}
        defaultReturnDate={todayDate}
        onChange={setLaundryEditTarget}
        onSubmit={() => {
          if (!laundryEditTarget) return
          void laundryUpdateMutation.mutateAsync({
            id: laundryEditTarget.batchId,
            input: {
              projectId: activeProjectId,
              status: laundryEditTarget.status,
              actualReturnDate: laundryEditTarget.actualReturnDate ?? undefined,
            },
          })
        }}
        onClose={() => {
          setLaundryEditTarget(null)
          setModalError(null)
        }}
        isSubmitting={laundryUpdateMutation.isPending}
        errorMessage={modalError}
      />

      <CreateAccessoryModal
        open={accessoryModalOpen}
        form={accessoryForm}
        onChange={setAccessoryForm}
        onSubmit={() => void submitAccessory()}
        onClose={() => {
          setAccessoryModalOpen(false)
          setModalError(null)
        }}
        isSubmitting={accessoryCreateMutation.isPending}
        errorMessage={modalError}
        characterSuggestions={characterSuggestions}
        fieldErrors={accessoryFieldErrors}
        onClearFieldError={(field) =>
          setAccessoryFieldErrors((prev) => ({ ...prev, [field]: undefined }))
        }
      />

      <EditAccessoryModal
        target={accessoryEditTarget}
        onChange={setAccessoryEditTarget}
        onSubmit={() => {
          if (!accessoryEditTarget) return
          void accessoryUpdateMutation.mutateAsync({
            id: accessoryEditTarget.id,
            input: {
              projectId: activeProjectId,
              status: accessoryEditTarget.status,
              assignedCharacter: accessoryEditTarget.assignedCharacter ?? undefined,
            },
          })
        }}
        onClose={() => {
          setAccessoryEditTarget(null)
          setModalError(null)
        }}
        isSubmitting={accessoryUpdateMutation.isPending}
        errorMessage={modalError}
        characterSuggestions={characterSuggestions}
      />

      <ConfirmAppModal
        open={Boolean(deleteLogTarget)}
        title="Remove Continuity Log"
        message={`Remove the Scene ${deleteLogTarget?.sceneNumber ?? ''} continuity reference for "${deleteLogTarget?.characterName ?? ''}"?`}
        confirmLabel="Remove Log"
        tone="danger"
        isSubmitting={deleteContinuityMutation.isPending}
        onClose={() => setDeleteLogTarget(null)}
        onConfirm={() => {
          if (!deleteLogTarget) return
          void deleteContinuityMutation.mutateAsync({
            projectId: activeProjectId,
            id: deleteLogTarget.id,
          })
        }}
      />

      <PageHeader
        eyebrow="Continuity & Wardrobe"
        title="Wardrobe & Makeup"
        subtitle="Track continuity logs, costume readiness, laundry batches, and high-value accessories."
        actions={
          canManage ? (
            <>
              <button
                type="button"
                onClick={openInventoryModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Add Costume
              </button>
              <button
                type="button"
                onClick={openContinuityModal}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-[13px] font-medium text-brand-fg transition-colors hover:bg-brand-400"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                Upload Continuity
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
        matchCount={continuityLogs.length + filteredInventory.length}
        entityLabel="wardrobe records"
        onClearSceneFilter={() => {
          const next = new URLSearchParams(searchParams)
          next.delete('scene')
          next.delete('from')
          setSearchParams(next, { replace: true })
        }}
      />

      <OperationalAlertBanner
        count={alerts.length}
        summary={`${alerts.length} urgent wardrobe ${alerts.length === 1 ? 'alert' : 'alerts'} · ${alerts[0]?.message ?? 'Review required'}`}
        onViewAlerts={() => handleTabChange('alerts')}
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={handleTabChange}
        ariaLabel="Wardrobe & Makeup sections"
        idPrefix="wardrobe-tab"
      />

      <section
        role="tabpanel"
        id={`wardrobe-tab-panel-${activeTab}`}
        aria-labelledby={`wardrobe-tab-${activeTab}`}
        className="pt-0.5"
      >
        {activeTab === 'continuity' ? (
          <WardrobeContinuityTab
            logs={continuityLogs}
            inventory={inventory}
            sceneFilter={sceneFilter}
            characterFilter={characterFilter}
            onSceneFilterChange={setSceneFilter}
            onCharacterFilterChange={setCharacterFilter}
            canManage={canManage}
            canDeleteLogs={canDeleteLogs}
            onOpenUploadModal={openContinuityModal}
            onDeleteLog={setDeleteLogTarget}
          />
        ) : null}

        {activeTab === 'inventory' ? (
          <WardrobeInventoryTab
            inventory={filteredInventory}
            canManage={canManage}
            onAddCostume={openInventoryModal}
            onEditItem={(item) => {
              setModalError(null)
              setInventoryEditTarget(item)
            }}
          />
        ) : null}

        {activeTab === 'laundry' ? (
          <WardrobeLaundryTab
            laundry={laundry}
            canManage={canManage}
            updatingBatchId={updatingBatchId}
            onNewBatch={openLaundryModal}
            onEditBatch={(batch) => {
              setModalError(null)
              setLaundryEditTarget(batch)
            }}
            onMarkReturned={(batch) => void handleMarkLaundryReturned(batch)}
          />
        ) : null}

        {activeTab === 'accessories' ? (
          <WardrobeAccessoriesTab
            accessories={accessories}
            canManage={canManage}
            togglingAccessoryId={togglingAccessoryId}
            onLogAccessory={openAccessoryModal}
            onToggleCustody={(item, nextStatus) =>
              void handleToggleAccessoryCustody(item, nextStatus)
            }
            onEditAccessory={(item) => {
              setModalError(null)
              setAccessoryEditTarget(item)
            }}
          />
        ) : null}

        {activeTab === 'alerts' ? (
          <WardrobeAlertsActivityTab alerts={alerts} recentActivity={recentActivity} />
        ) : null}
      </section>
    </div>
  )
}
