import { useMemo, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  ClipboardList,
  GitPullRequest,
  Plus,
  QrCode,
  ShieldAlert,
} from 'lucide-react'
import { ActionFeedbackToast } from '@/components/shared/ActionFeedbackToast'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  OpenKpiStrip,
  OperationalAlertBanner,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { Surface } from '@/components/shared/Surface'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { useProjectUser } from '@/features/projects/useProjectUser'
import {
  canLogCameraMovement,
  canManageCameraWishlist,
  canReportCameraDamage,
  canReviewCameraRequestAtDopStage,
  canReviewCameraRequestAtProducerStage,
  canSubmitCameraRequest,
} from '@/features/auth/role-capabilities'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useDepartmentBudget } from '@/hooks/useDepartmentBudget'
import {
  CameraDamageAlertsTab,
  CameraLogsTab,
  CameraRequestsTab,
  CameraWishlistTab,
  type CameraTabId,
} from '@/modules/camera/components/CameraWorkspaceTabs'
import { useCameraData } from '@/modules/camera/hooks/useCameraData'
import type {
  CameraIssueType,
  CameraRequest,
  CameraRequestStatus,
  CameraWishlistItem,
} from '@/modules/camera/types'
import { cameraService } from '@/services/camera.service'
import { formatCurrency } from '@/utils'

const emptyWishlistForm = {
  itemName: '',
  category: 'camera' as 'camera' | 'lighting' | 'grip',
  vendorName: '',
  quantity: '1',
  estimatedRate: '',
  sceneId: null as string | null,
  sceneLabel: '',
}

const emptyRequestForm = {
  itemName: '',
  quantity: '1',
  notes: '',
  sceneId: null as string | null,
  sceneLabel: '',
}

const emptyScanForm = {
  mode: 'in' as 'in' | 'out',
  assetName: '',
  assetId: '',
  notes: '',
}

const emptyDamageForm = {
  assetName: '',
  assetId: '',
  issueType: 'damaged' as CameraIssueType,
  imageUrl: '',
  notes: '',
}

function parsePositiveInteger(value: string | null) {
  if (!value) {
    return null
  }

  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error('Please enter a whole number greater than 0.')
  }

  return parsed
}

function parseOptionalNumber(value: string | null) {
  if (!value) {
    return undefined
  }

  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error('Please enter a valid non-negative number.')
  }

  return parsed
}

function ModalShell({
  open,
  title,
  kicker,
  description,
  isSubmitting,
  onClose,
  children,
  primaryLabel,
  primaryTone = 'primary',
  onSubmit,
}: {
  open: boolean
  title: string
  kicker: string
  description: string
  isSubmitting: boolean
  onClose: () => void
  children: ReactNode
  primaryLabel: string
  primaryTone?: 'primary' | 'danger'
  onSubmit: () => void
}) {
  if (!open) {
    return null
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm pt-safe">
      <Surface variant="table" padding="none" className="w-full max-w-lg rounded-xl border border-zinc-200 p-5 shadow-xl dark:border-zinc-800 flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200/80 pb-3 dark:border-zinc-800 shrink-0">
          <div>
            <p className="section-kicker">{kicker}</p>
            <h2 className="section-title mt-0.5">{title}</h2>
            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">{description}</p>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost h-8 px-2.5 text-xs">
            Close
          </button>
        </div>

        <div className="mt-4 flex-1 overflow-y-auto pr-1 break-words settings-scrollbar">{children}</div>

        <div className="mt-4 flex justify-end gap-2.5 border-t border-zinc-200/80 pt-3 dark:border-zinc-800 shrink-0">
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost">
            Cancel
          </button>
          <button
            onClick={onSubmit}
            disabled={isSubmitting}
            className={
              primaryTone === 'danger'
                ? 'inline-flex h-9 items-center justify-center rounded-lg bg-red-500 px-4 text-[13px] font-medium text-white transition-colors hover:bg-red-600 disabled:opacity-60'
                : 'btn-primary disabled:opacity-60'
            }
          >
            {isSubmitting ? 'Saving...' : primaryLabel}
          </button>
        </div>
      </Surface>
    </div>
  )
}

function ModalField({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={className}>
      <span className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">
        {label}
      </span>
      {children}
    </label>
  )
}

function ModalTextInput({
  value,
  onChange,
  placeholder,
  disabled,
  inputMode,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled: boolean
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode']
}) {
  return (
    <div className="project-modal-input-shell">
      <input
        value={value}
        onChange={event => onChange(event.target.value)}
        className="project-modal-input"
        placeholder={placeholder}
        disabled={disabled}
        inputMode={inputMode}
      />
    </div>
  )
}

function ModalTextarea({
  value,
  onChange,
  placeholder,
  disabled,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled: boolean
}) {
  return (
    <div className="project-modal-input-shell">
      <textarea
        value={value}
        onChange={event => onChange(event.target.value)}
        className="project-modal-input min-h-[112px] resize-none bg-transparent"
        placeholder={placeholder}
        disabled={disabled}
      />
    </div>
  )
}

function WishlistItemModal({
  open,
  projectId,
  mode,
  form,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
  onSceneChange,
}: {
  open: boolean
  projectId: string | null
  mode: 'create' | 'edit'
  form: typeof emptyWishlistForm
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptyWishlistForm, value: string) => void
  onSceneChange: (selection: { sceneId: string | null; sceneLabel: string }) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Pre-Production"
      title={mode === 'edit' ? 'Edit Wishlist Item' : 'Add Wishlist Item'}
      description="Add a planned camera, lighting, or grip requirement without leaving the page."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel={mode === 'edit' ? 'Save Changes' : 'Add Item'}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ModalField label="Item Name" className="sm:col-span-2">
          <ModalTextInput
            value={form.itemName}
            onChange={value => onChange('itemName', value)}
            placeholder="ARRI Alexa Mini LF body"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Category">
          <AppSelect
            value={form.category}
            onChange={value => onChange('category', value)}
            disabled={isSubmitting}
            ariaLabel="Category"
            options={[
              { value: 'camera', label: 'Camera' },
              { value: 'lighting', label: 'Lighting' },
              { value: 'grip', label: 'Grip' },
            ]}
          />
        </ModalField>

        <ModalField label="Quantity">
          <ModalTextInput
            value={form.quantity}
            onChange={value => onChange('quantity', value)}
            placeholder="1"
            disabled={isSubmitting}
            inputMode="numeric"
          />
        </ModalField>

        <ModalField label="Vendor">
          <ModalTextInput
            value={form.vendorName}
            onChange={value => onChange('vendorName', value)}
            placeholder="Vendor name"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Estimated Rate">
          <ModalTextInput
            value={form.estimatedRate}
            onChange={value => onChange('estimatedRate', value)}
            placeholder="Optional"
            disabled={isSubmitting}
            inputMode="decimal"
          />
        </ModalField>

        <ModalField label="Linked Scene" className="sm:col-span-2">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId}
            sceneLabel={form.sceneLabel}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onSceneChange({
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber,
              })
            }
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

function RequestGearModal({
  open,
  projectId,
  form,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
  onSceneChange,
}: {
  open: boolean
  projectId: string | null
  form: typeof emptyRequestForm
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptyRequestForm, value: string) => void
  onSceneChange: (selection: { sceneId: string | null; sceneLabel: string }) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="On-Set"
      title="Request Gear"
      description="Capture an ad-hoc camera department request and route it into the approval flow."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel="Create Request"
    >
      <div className="grid gap-4">
        <ModalField label="Item Name">
          <ModalTextInput
            value={form.itemName}
            onChange={value => onChange('itemName', value)}
            placeholder="Additional V-mount batteries"
            disabled={isSubmitting}
          />
        </ModalField>

        <div className="grid gap-4 sm:grid-cols-2">
          <ModalField label="Quantity">
            <ModalTextInput
              value={form.quantity}
              onChange={value => onChange('quantity', value)}
              placeholder="1"
              disabled={isSubmitting}
              inputMode="numeric"
            />
          </ModalField>
        </div>

        <ModalField label="Linked Scene">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId}
            sceneLabel={form.sceneLabel}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onSceneChange({
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber,
              })
            }
          />
        </ModalField>

        <ModalField label="Notes">
          <ModalTextarea
            value={form.notes}
            onChange={value => onChange('notes', value)}
            placeholder="Optional context for DOP or producer approval"
            disabled={isSubmitting}
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

function ScanAssetModal({
  open,
  form,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
}: {
  open: boolean
  form: typeof emptyScanForm
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptyScanForm, value: string) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Movement"
      title="Scan Asset"
      description="Log a check-in or check-out event without leaving the camera operations screen."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel={form.mode === 'out' ? 'Check Out Asset' : 'Check In Asset'}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ModalField label="Scan Type">
          <AppSelect
            value={form.mode}
            onChange={value => onChange('mode', value)}
            disabled={isSubmitting}
            ariaLabel="Scan Type"
            options={[
              { value: 'in', label: 'Check In' },
              { value: 'out', label: 'Check Out' },
            ]}
          />
        </ModalField>

        <ModalField label="Asset Reference">
          <ModalTextInput
            value={form.assetId}
            onChange={value => onChange('assetId', value)}
            placeholder="Optional QR / asset code"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Asset Name" className="sm:col-span-2">
          <ModalTextInput
            value={form.assetName}
            onChange={value => onChange('assetName', value)}
            placeholder="ARRI Alexa Mini LF body"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Notes" className="sm:col-span-2">
          <ModalTextarea
            value={form.notes}
            onChange={value => onChange('notes', value)}
            placeholder="Optional movement notes"
            disabled={isSubmitting}
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

function DamageReportModal({
  open,
  form,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
}: {
  open: boolean
  form: typeof emptyDamageForm
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptyDamageForm, value: string) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Incidents"
      title="Report Damage or Loss"
      description="Log a damaged, lost, or received-damaged asset with optional evidence and notes."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel="Save Report"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ModalField label="Asset Name" className="sm:col-span-2">
          <ModalTextInput
            value={form.assetName}
            onChange={value => onChange('assetName', value)}
            placeholder="Tilta Nucleus-M hand unit"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Issue Type">
          <AppSelect
            value={form.issueType}
            onChange={value => onChange('issueType', value)}
            disabled={isSubmitting}
            ariaLabel="Issue Type"
            options={[
              { value: 'damaged', label: 'Damaged' },
              { value: 'lost', label: 'Lost' },
              { value: 'received_damaged', label: 'Received Damaged' },
            ]}
          />
        </ModalField>

        <ModalField label="Asset Reference">
          <ModalTextInput
            value={form.assetId}
            onChange={value => onChange('assetId', value)}
            placeholder="Optional asset code"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Image URL" className="sm:col-span-2">
          <ModalTextInput
            value={form.imageUrl}
            onChange={value => onChange('imageUrl', value)}
            placeholder="Optional evidence link"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Notes" className="sm:col-span-2">
          <ModalTextarea
            value={form.notes}
            onChange={value => onChange('notes', value)}
            placeholder="Describe what happened"
            disabled={isSubmitting}
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

function RequestApprovalModal({
  open,
  request,
  nextStatus,
  notes,
  isSubmitting,
  onClose,
  onSubmit,
  onNotesChange,
}: {
  open: boolean
  request: CameraRequest | null
  nextStatus: CameraRequestStatus | null
  notes: string
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onNotesChange: (value: string) => void
}) {
  if (!request || !nextStatus) {
    return null
  }

  const title = nextStatus === 'rejected'
    ? 'Reject Request'
    : nextStatus === 'approved'
      ? 'Approve Request'
      : 'Forward to Producer'

  const description = nextStatus === 'rejected'
    ? 'Add an optional note explaining why this request is being rejected.'
    : 'Add an optional note for the next approval stage or final approval.'

  const primaryLabel = nextStatus === 'rejected'
    ? 'Reject Request'
    : nextStatus === 'approved'
      ? 'Approve Request'
      : 'Send to Producer'

  return (
    <ModalShell
      open={open}
      kicker="Approvals"
      title={title}
      description={description}
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel={primaryLabel}
    >
      <div className="grid gap-4">
        <div className="rounded-3xl border border-zinc-200 bg-zinc-50 px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">{request.itemName}</p>
          <p className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            Qty {request.quantity} | Current status: {request.status.replace('_', ' ')}
          </p>
        </div>

        <ModalField label="Notes">
          <ModalTextarea
            value={notes}
            onChange={onNotesChange}
            placeholder="Optional approval or rejection note"
            disabled={isSubmitting}
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

export function CameraView() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const rawTab = searchParams.get('tab')
  const activeTab: CameraTabId =
    rawTab === 'wishlist' ||
    rawTab === 'requests' ||
    rawTab === 'logs' ||
    rawTab === 'damage_alerts'
      ? rawTab
      : 'wishlist'
  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext } = useResolvedProjectContext()
  const { wishlist, requests, logs, damageReports, alerts, isLoading, isError } = useCameraData(activeProjectId)
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<CameraWishlistItem | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false)
  const [wishlistModalMode, setWishlistModalMode] = useState<'create' | 'edit'>('create')
  const [editingWishlistItem, setEditingWishlistItem] = useState<CameraWishlistItem | null>(null)
  const [wishlistForm, setWishlistForm] = useState(emptyWishlistForm)
  const [requestModalOpen, setRequestModalOpen] = useState(false)
  const [requestForm, setRequestForm] = useState(emptyRequestForm)
  const [scanModalOpen, setScanModalOpen] = useState(false)
  const [scanForm, setScanForm] = useState(emptyScanForm)
  const [damageModalOpen, setDamageModalOpen] = useState(false)
  const [damageForm, setDamageForm] = useState(emptyDamageForm)
  const [approvalModalOpen, setApprovalModalOpen] = useState(false)
  const [approvalRequest, setApprovalRequest] = useState<CameraRequest | null>(null)
  const [approvalNextStatus, setApprovalNextStatus] = useState<CameraRequestStatus | null>(null)
  const [approvalNotes, setApprovalNotes] = useState('')

  const createWishlistMutation = useMutation({ mutationFn: cameraService.createWishlistItem })
  const updateWishlistMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof cameraService.updateWishlistItem>[1] }) =>
      cameraService.updateWishlistItem(id, input),
  })
  const deleteWishlistMutation = useMutation({
    mutationFn: ({ id, projectId }: { id: string; projectId: string }) =>
      cameraService.deleteWishlistItem(id, projectId),
  })
  const createRequestMutation = useMutation({ mutationFn: cameraService.createRequest })
  const updateRequestMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof cameraService.updateRequest>[1] }) =>
      cameraService.updateRequest(id, input),
  })
  const checkInMutation = useMutation({ mutationFn: cameraService.checkIn })
  const checkOutMutation = useMutation({ mutationFn: cameraService.checkOut })
  const createDamageMutation = useMutation({ mutationFn: cameraService.createDamageReport })

  const canManageWishlist = canManageCameraWishlist(user)
  const canCreateCameraRequests = canSubmitCameraRequest(user)
  const canCreateMovementLogs = canLogCameraMovement(user)
  const canCreateDamageReports = canReportCameraDamage(user)
  const canReviewDopStage = canReviewCameraRequestAtDopStage(user)
  const canReviewProducerStage = canReviewCameraRequestAtProducerStage(user)

  const pendingRequests = requests.filter(request => request.status === 'pending_dop' || request.status === 'pending_producer')
  const checkedInAssets = logs.filter(log => log.status === 'checked_in')
  const checkedOutAssets = logs.filter(log => log.status === 'checked_out')

  const departmentBudget = useDepartmentBudget(activeProjectId, 'camera')
  const currency = activeProject?.currency ?? 'INR'
  const wishlistTotalEstimate = useMemo(
    () =>
      wishlist.reduce(
        (sum, item) => sum + Number(item.estimatedRate ?? 0) * Number(item.quantity ?? 1),
        0,
      ),
    [wishlist],
  )

  const kpiItems: OpenKpiItem[] = [
    departmentBudget.canView
      ? {
          id: 'camera-budget',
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
          id: 'camera-movement',
          label: 'Movement Logs',
          value: String(logs.length),
          subtext: `${checkedOutAssets.length} checked out`,
          tone: 'default',
        },
    {
      id: 'camera-wishlist',
      label: 'Wishlist Items',
      value: String(wishlist.length),
      subtext: `${formatCurrency(wishlistTotalEstimate, currency)} total est.`,
      tone: 'default',
    },
    {
      id: 'camera-pending',
      label: 'Pending Requests',
      value: String(pendingRequests.length),
      subtext:
        pendingRequests.length > 0
          ? 'Awaiting DOP / Producer'
          : 'All requests cleared',
      tone: pendingRequests.length > 0 ? 'warning' : 'default',
    },
    {
      id: 'camera-incidents',
      label: 'Active Check-Ins / Incidents',
      value: `${checkedInAssets.length} checked in`,
      subtext: `${damageReports.length} damage ${damageReports.length === 1 ? 'report' : 'reports'} · ${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'}`,
      tone:
        damageReports.some(report => report.issueType === 'lost')
          ? 'critical'
          : damageReports.length > 0 || alerts.length > 0
            ? 'warning'
            : 'default',
    },
  ]

  const alertBannerSummary =
    pendingRequests.length > 0 && damageReports.length > 0
      ? `${alerts.length} operational ${alerts.length === 1 ? 'alert' : 'alerts'} · ${pendingRequests.length} pending approval, ${damageReports.length} ${damageReports.length === 1 ? 'incident' : 'incidents'}`
      : pendingRequests.length > 0
        ? `${alerts.length} operational ${alerts.length === 1 ? 'alert' : 'alerts'} · ${pendingRequests.length} gear ${pendingRequests.length === 1 ? 'request' : 'requests'} awaiting approval`
        : `${alerts.length} operational ${alerts.length === 1 ? 'alert' : 'alerts'} active`

  const tabs = [
    { id: 'wishlist' as const, label: 'Wishlist', icon: ClipboardList, badge: wishlist.length },
    { id: 'requests' as const, label: 'Requests & Approvals', icon: GitPullRequest, badge: requests.length },
    { id: 'logs' as const, label: 'QR Activity Log', icon: QrCode, badge: logs.length },
    {
      id: 'damage_alerts' as const,
      label: 'Damage & Loss & Alerts',
      icon: ShieldAlert,
      badge: damageReports.length + alerts.length,
    },
  ]

  function handleTabChange(tabId: CameraTabId) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', tabId)
    setSearchParams(nextParams, { replace: true })
  }

  async function refreshCameraQueries() {
    if (!activeProjectId) {
      return
    }

    await Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: ['camera-wishlist', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['camera-requests', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['camera-logs', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['camera-damage', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['camera-alerts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['reports-departments', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', activeProjectId] }),
    ])
  }

  async function runCameraAction(action: () => Promise<unknown>, successMessage: string) {
    setFeedback(null)

    try {
      await action()
      await refreshCameraQueries()
      setFeedback({ type: 'success', message: successMessage })
      return true
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Camera module action failed.',
      })
      return false
    }
  }

  function resetWishlistModal() {
    setWishlistModalMode('create')
    setEditingWishlistItem(null)
    setWishlistForm(emptyWishlistForm)
    setWishlistModalOpen(false)
  }

  function openWishlistModal() {
    if (!canManageWishlist) {
      setFeedback({ type: 'error', message: 'Only the DOP can manage the camera wishlist.' })
      return
    }

    setFeedback(null)
    setWishlistModalMode('create')
    setEditingWishlistItem(null)
    setWishlistForm(emptyWishlistForm)
    setWishlistModalOpen(true)
  }

  function openEditWishlistModal(item: CameraWishlistItem) {
    if (!canManageWishlist) {
      setFeedback({ type: 'error', message: 'Only the DOP can manage the camera wishlist.' })
      return
    }

    setFeedback(null)
    setWishlistModalMode('edit')
    setEditingWishlistItem(item)
    setWishlistForm({
      itemName: item.itemName,
      category: item.category,
      vendorName: item.vendorName ?? '',
      quantity: String(item.quantity),
      estimatedRate: item.estimatedRate != null ? String(item.estimatedRate) : '',
      sceneId: item.sceneId ?? null,
      sceneLabel: item.sceneLabel ?? '',
    })
    setWishlistModalOpen(true)
  }

  function updateWishlistForm(field: keyof typeof emptyWishlistForm, value: string) {
    setWishlistForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleCreateWishlistFromModal() {
    const projectId = editingWishlistItem?.projectId ?? activeProjectId
    if (!projectId) {
      return
    }

    try {
      const itemName = wishlistForm.itemName.trim()
      if (!itemName) {
        setFeedback({ type: 'error', message: 'Wishlist item name is required.' })
        return
      }

      const quantity = parsePositiveInteger(wishlistForm.quantity)
      if (!quantity) {
        setFeedback({ type: 'error', message: 'Quantity is required.' })
        return
      }

      const estimatedRate = parseOptionalNumber(wishlistForm.estimatedRate)

      const submitAction = wishlistModalMode === 'edit' && editingWishlistItem
        ? () =>
            updateWishlistMutation.mutateAsync({
              id: editingWishlistItem.id,
              input: {
                projectId,
                itemName,
                category: wishlistForm.category,
                vendorName: wishlistForm.vendorName.trim() || undefined,
                estimatedRate,
                quantity,
                sceneId: wishlistForm.sceneId ?? null,
                sceneLabel: wishlistForm.sceneLabel.trim() || null,
              },
            })
        : () =>
            createWishlistMutation.mutateAsync({
              projectId,
              itemName,
              category: wishlistForm.category,
              vendorName: wishlistForm.vendorName.trim() || undefined,
              estimatedRate,
              quantity,
              sceneId: wishlistForm.sceneId ?? null,
              sceneLabel: wishlistForm.sceneLabel.trim() || null,
            })

      const created = await runCameraAction(
        submitAction,
        wishlistModalMode === 'edit' ? 'Wishlist item updated.' : 'Wishlist item added.',
      )

      if (created) {
        resetWishlistModal()
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Please check the wishlist form values.',
      })
      return
    }
  }

  async function handleEditWishlistItem(item: CameraWishlistItem) {
    if (!canManageWishlist) {
      setFeedback({ type: 'error', message: 'Only the DOP can manage the camera wishlist.' })
      return
    }

    openEditWishlistModal(item)
  }

  async function handleDeleteWishlistItem(item: CameraWishlistItem) {
    if (!canManageWishlist) {
      setFeedback({ type: 'error', message: 'Only the DOP can manage the camera wishlist.' })
      return
    }

    setConfirmDeleteItem(item)
  }

  async function confirmRemoveWishlistItem() {
    if (!confirmDeleteItem) {
      return
    }

    const removed = await runCameraAction(
      () => deleteWishlistMutation.mutateAsync({ id: confirmDeleteItem.id, projectId: confirmDeleteItem.projectId }),
      'Wishlist item removed.',
    )

    if (removed) {
      setConfirmDeleteItem(null)
    }
  }

  function resetRequestModal() {
    setRequestForm(emptyRequestForm)
    setRequestModalOpen(false)
  }

  function openRequestModal() {
    if (!canCreateCameraRequests) {
      setFeedback({ type: 'error', message: 'This role cannot submit camera requests.' })
      return
    }

    setFeedback(null)
    setRequestForm(emptyRequestForm)
    setRequestModalOpen(true)
  }

  function updateRequestForm(field: keyof typeof emptyRequestForm, value: string) {
    setRequestForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleCreateRequest() {
    if (!activeProjectId) {
      return
    }

    try {
      const itemName = requestForm.itemName.trim()
      if (!itemName) {
        setFeedback({ type: 'error', message: 'Requested item name is required.' })
        return
      }

      const quantity = parsePositiveInteger(requestForm.quantity)
      if (!quantity) {
        setFeedback({ type: 'error', message: 'Quantity is required.' })
        return
      }

      const created = await runCameraAction(
        () =>
          createRequestMutation.mutateAsync({
            projectId: activeProjectId,
            itemName,
            quantity,
            notes: requestForm.notes.trim() || undefined,
            sceneId: requestForm.sceneId ?? null,
            sceneLabel: requestForm.sceneLabel.trim() || null,
          }),
        'On-set request created.',
      )

      if (created) {
        resetRequestModal()
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Please check the request form values.',
      })
    }
  }

  function resetApprovalModal() {
    setApprovalModalOpen(false)
    setApprovalRequest(null)
    setApprovalNextStatus(null)
    setApprovalNotes('')
  }

  function openApprovalModal(request: CameraRequest, nextStatus: CameraRequestStatus) {
    if (!canApproveRequest(request)) {
      setFeedback({ type: 'error', message: 'This role cannot review that camera request.' })
      return
    }

    setFeedback(null)
    setApprovalRequest(request)
    setApprovalNextStatus(nextStatus)
    setApprovalNotes(request.notes ?? '')
    setApprovalModalOpen(true)
  }

  async function handleUpdateRequest() {
    if (!approvalRequest || !approvalNextStatus) {
      return
    }

    const successMessage = approvalNextStatus === 'rejected'
      ? 'Request rejected.'
      : approvalNextStatus === 'approved'
        ? 'Request approved.'
        : 'Request forwarded to producer.'

    const updated = await runCameraAction(
      () =>
        updateRequestMutation.mutateAsync({
          id: approvalRequest.id,
          input: {
            projectId: approvalRequest.projectId,
            status: approvalNextStatus,
            notes: approvalNotes.trim() || undefined,
          },
        }),
      successMessage,
    )

    if (updated) {
      resetApprovalModal()
    }
  }

  function resetScanModal() {
    setScanForm(emptyScanForm)
    setScanModalOpen(false)
  }

  function openScanModal() {
    if (!canCreateMovementLogs) {
      setFeedback({ type: 'error', message: 'This role cannot log camera movement.' })
      return
    }

    setFeedback(null)
    setScanForm(emptyScanForm)
    setScanModalOpen(true)
  }

  function updateScanForm(field: keyof typeof emptyScanForm, value: string) {
    setScanForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleScanAsset() {
    if (!activeProjectId) {
      return
    }

    const assetName = scanForm.assetName.trim()
    if (!assetName) {
      setFeedback({ type: 'error', message: 'Asset name is required for a scan.' })
      return
    }

    const mutation = scanForm.mode === 'out' ? checkOutMutation : checkInMutation
    const successMessage = scanForm.mode === 'out' ? 'Asset checked out.' : 'Asset checked in.'

    const scanned = await runCameraAction(
      () =>
        mutation.mutateAsync({
          projectId: activeProjectId,
          assetName,
          assetId: scanForm.assetId.trim() || undefined,
          notes: scanForm.notes.trim() || undefined,
        }),
      successMessage,
    )

    if (scanned) {
      resetScanModal()
    }
  }

  function resetDamageModal() {
    setDamageForm(emptyDamageForm)
    setDamageModalOpen(false)
  }

  function openDamageModal() {
    if (!canCreateDamageReports) {
      setFeedback({ type: 'error', message: 'This role cannot report camera issues.' })
      return
    }

    setFeedback(null)
    setDamageForm(emptyDamageForm)
    setDamageModalOpen(true)
  }

  function updateDamageForm(field: keyof typeof emptyDamageForm, value: string) {
    setDamageForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleCreateDamageReport() {
    if (!activeProjectId) {
      return
    }

    const assetName = damageForm.assetName.trim()
    if (!assetName) {
      setFeedback({ type: 'error', message: 'Asset name is required to report an issue.' })
      return
    }

    const created = await runCameraAction(
      () =>
        createDamageMutation.mutateAsync({
          projectId: activeProjectId,
          assetName,
          assetId: damageForm.assetId.trim() || undefined,
          issueType: damageForm.issueType,
          imageUrl: damageForm.imageUrl.trim() || undefined,
          notes: damageForm.notes.trim() || undefined,
        }),
      'Damage report logged.',
    )

    if (created) {
      resetDamageModal()
    }
  }

  function canApproveRequest(request: CameraRequest) {
    return (request.status === 'pending_dop' && canReviewDopStage)
      || (request.status === 'pending_producer' && canReviewProducerStage)
  }

  function nextApprovalStatus(request: CameraRequest): CameraRequestStatus | null {
    if (request.status === 'pending_dop') {
      return 'pending_producer'
    }

    if (request.status === 'pending_producer') {
      return 'approved'
    }

    return null
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Resolving project access..." />
  }

  if (!activeProjectId || !activeProject) {
    return (
      <div className="page-shell">
        <Surface variant="table" padding="lg">
          <EmptyState
            icon="workspaces"
            title="Select a project first"
            description="Camera operations are project-scoped. Choose an active project before managing wishlist items, movement logs, or on-set approvals."
          />
        </Surface>
      </div>
    )
  }

  if (isLoading) return <PageLoader open message="Loading camera operations..." />
  if (isError) return <ErrorState message="Failed to load camera module data" />

  return (
    <div className="page-shell">
      <ActionFeedbackToast feedback={feedback} onDismiss={() => setFeedback(null)} />

      <WishlistItemModal
        open={wishlistModalOpen}
        projectId={activeProjectId}
        mode={wishlistModalMode}
        form={wishlistForm}
        isSubmitting={createWishlistMutation.isPending || updateWishlistMutation.isPending}
        onClose={resetWishlistModal}
        onSubmit={handleCreateWishlistFromModal}
        onChange={updateWishlistForm}
        onSceneChange={sel =>
          setWishlistForm(current => ({ ...current, sceneId: sel.sceneId, sceneLabel: sel.sceneLabel }))
        }
      />
      <RequestGearModal
        open={requestModalOpen}
        projectId={activeProjectId}
        form={requestForm}
        isSubmitting={createRequestMutation.isPending}
        onClose={resetRequestModal}
        onSubmit={handleCreateRequest}
        onChange={updateRequestForm}
        onSceneChange={sel =>
          setRequestForm(current => ({ ...current, sceneId: sel.sceneId, sceneLabel: sel.sceneLabel }))
        }
      />
      <ScanAssetModal
        open={scanModalOpen}
        form={scanForm}
        isSubmitting={checkInMutation.isPending || checkOutMutation.isPending}
        onClose={resetScanModal}
        onSubmit={handleScanAsset}
        onChange={updateScanForm}
      />
      <DamageReportModal
        open={damageModalOpen}
        form={damageForm}
        isSubmitting={createDamageMutation.isPending}
        onClose={resetDamageModal}
        onSubmit={handleCreateDamageReport}
        onChange={updateDamageForm}
      />
      <RequestApprovalModal
        open={approvalModalOpen}
        request={approvalRequest}
        nextStatus={approvalNextStatus}
        notes={approvalNotes}
        isSubmitting={updateRequestMutation.isPending}
        onClose={resetApprovalModal}
        onSubmit={handleUpdateRequest}
        onNotesChange={setApprovalNotes}
      />

      <ModalShell
        open={Boolean(confirmDeleteItem)}
        kicker="Confirmation"
        title="Remove Wishlist Item"
        description={`Remove "${confirmDeleteItem?.itemName ?? ''}" from the camera wishlist?`}
        isSubmitting={deleteWishlistMutation.isPending}
        onClose={() => {
          if (!deleteWishlistMutation.isPending) {
            setConfirmDeleteItem(null)
          }
        }}
        onSubmit={() => {
          void confirmRemoveWishlistItem()
        }}
        primaryLabel="Remove Item"
        primaryTone="danger"
      >
        <p className="text-[13px] text-zinc-500 dark:text-neutral-400">
          This removes the item from the pre-production equipment list.
        </p>
      </ModalShell>

      <div className="space-y-3">
        <PageHeader
          eyebrow="Asset Operations"
          title="Camera & Assets"
          subtitle="Plan gear wishlists, manage approvals, and track QR movements."
          actions={
            <>
              {canCreateMovementLogs ? (
                <button
                  type="button"
                  onClick={openScanModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                >
                  <QrCode className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Scan QR
                </button>
              ) : null}
              {canCreateCameraRequests ? (
                <button
                  type="button"
                  onClick={openRequestModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-[13px] font-medium text-brand-fg transition-colors hover:bg-brand-400"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  Request Gear
                </button>
              ) : null}
            </>
          }
        />

        <OpenKpiStrip items={kpiItems} />

        <ScreenplayFilterBanner
          projectId={activeProjectId}
          sceneId={urlSceneId}
          fromScreenplay={fromScreenplay}
          matchCount={
            (urlSceneId ? wishlist.filter(i => i.sceneId === urlSceneId).length : wishlist.length)
            + (urlSceneId ? requests.filter(r => r.sceneId === urlSceneId).length : requests.length)
          }
          entityLabel="camera items"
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
          onViewAlerts={() => handleTabChange('damage_alerts')}
        />

        <ModuleTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={handleTabChange}
          ariaLabel="Camera & Assets sections"
          idPrefix="camera-tab"
        />

        <section
          role="tabpanel"
          id={`camera-tab-panel-${activeTab}`}
          aria-labelledby={`camera-tab-${activeTab}`}
          className="pt-0.5"
        >
          {activeTab === 'wishlist' ? (
            <CameraWishlistTab
              wishlist={urlSceneId ? wishlist.filter(i => i.sceneId === urlSceneId) : wishlist}
              currency={currency}
              canManageWishlist={canManageWishlist}
              onAddItem={openWishlistModal}
              onEditItem={handleEditWishlistItem}
              onDeleteItem={handleDeleteWishlistItem}
            />
          ) : null}

          {activeTab === 'requests' ? (
            <CameraRequestsTab
              requests={urlSceneId ? requests.filter(r => r.sceneId === urlSceneId) : requests}
              canCreateCameraRequests={canCreateCameraRequests}
              canApproveRequest={canApproveRequest}
              nextApprovalStatus={nextApprovalStatus}
              onRequestGear={openRequestModal}
              onOpenApproval={openApprovalModal}
            />
          ) : null}

          {activeTab === 'logs' ? (
            <CameraLogsTab
              logs={logs}
              canCreateMovementLogs={canCreateMovementLogs}
              onOpenScan={openScanModal}
            />
          ) : null}

          {activeTab === 'damage_alerts' ? (
            <CameraDamageAlertsTab
              damageReports={damageReports}
              alerts={alerts}
              canCreateDamageReports={canCreateDamageReports}
              onReportIssue={openDamageModal}
              onReviewRequest={() => handleTabChange('requests')}
              onInspectLogs={() => handleTabChange('logs')}
            />
          ) : null}
        </section>
      </div>
    </div>
  )
}
