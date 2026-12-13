import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { AppDrawer, AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import { StatusBadge } from '@/components/shared/StatusBadge'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate } from '@/utils'
import type {
  CreateLocationPermissionInput,
  LocationDocumentRecord,
  LocationPermissionRecord,
  LocationPermissionStatus,
  LocationPermissionType,
} from '../types'
import {
  normalizePermissionLabel,
  PERMISSION_CHECKLIST,
  PERMISSION_STATUS_OPTIONS,
  permissionStatusVariant,
} from '../utils/exifGps'

type StatusFilter = 'all' | LocationPermissionStatus

const PERMISSION_TYPE_OPTIONS: Array<{ value: LocationPermissionType; label: string }> = [
  { value: 'police_permission', label: 'Police Permission' },
  { value: 'corporation_approval', label: 'Corporation Approval' },
  { value: 'traffic_department', label: 'Traffic Department' },
  { value: 'fire_department', label: 'Fire Department' },
  { value: 'private_owner_agreement', label: 'Private Owner Agreement' },
  { value: 'environmental_clearance', label: 'Environmental Clearance' },
  { value: 'custom', label: 'Custom Permit' },
]

const DOC_ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

interface UnifiedPermissionRow {
  rowKey: string
  permissionType: LocationPermissionType
  customLabel?: string
  label: string
  existing: LocationPermissionRecord | null
  status: LocationPermissionStatus
  authorityName: string
  authorityContact: string
  issueDate: string
  expiryDate: string
  feeAmount: number
  notes: string
  daysRemaining: number | null
}

function EditPermissionDrawer({
  row,
  currency,
  isSaving,
  onClose,
  onSave,
}: {
  row: UnifiedPermissionRow
  currency: ProjectCurrency
  isSaving: boolean
  onClose: () => void
  onSave: (values: {
    status: LocationPermissionStatus
    authorityName: string
    authorityContact: string
    issueDate: string
    expiryDate: string
    feeAmount: number
    notes: string
  }) => Promise<void>
}) {
  const [status, setStatus] = useState<LocationPermissionStatus>(row.status)
  const [authorityName, setAuthorityName] = useState(row.authorityName)
  const [authorityContact, setAuthorityContact] = useState(row.authorityContact)
  const [issueDate, setIssueDate] = useState(row.issueDate)
  const [expiryDate, setExpiryDate] = useState(row.expiryDate)
  const [feeAmount, setFeeAmount] = useState(row.feeAmount > 0 ? String(row.feeAmount) : '')
  const [notes, setNotes] = useState(row.notes)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async () => {
    if (issueDate && expiryDate && expiryDate < issueDate) {
      setError('Expiry date cannot be earlier than issue date.')
      return
    }
    setError(null)
    await onSave({
      status,
      authorityName: authorityName.trim(),
      authorityContact: authorityContact.trim(),
      issueDate: issueDate.trim(),
      expiryDate: expiryDate.trim(),
      feeAmount: feeAmount.trim() ? Math.max(0, Number(feeAmount) || 0) : 0,
      notes: notes.trim(),
    })
  }

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker="PERMIT COMPLIANCE"
      title={row.label}
      subtitle="Update authority details, fee exposure, and clearance validity."
      isSubmitting={isSaving}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSave()}
            className={FORM_BTN_PRIMARY}
          >
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>{isSaving ? 'Saving...' : 'Save Permit'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Approval Status" required>
          <AppSelect
            value={status}
            disabled={isSaving}
            ariaLabel="Approval Status"
            onChange={(v) => setStatus(v as LocationPermissionStatus)}
            options={PERMISSION_STATUS_OPTIONS}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Authority Name">
            <input
              type="text"
              value={authorityName}
              disabled={isSaving}
              onChange={(e) => setAuthorityName(e.target.value)}
              placeholder="e.g., Mumbai Traffic Division"
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Authority Contact">
            <input
              type="text"
              value={authorityContact}
              disabled={isSaving}
              onChange={(e) => setAuthorityContact(e.target.value)}
              placeholder="Phone or officer email"
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Issue Date">
            <input
              type="date"
              value={issueDate}
              disabled={isSaving}
              onChange={(e) => setIssueDate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Expiry Date">
            <input
              type="date"
              value={expiryDate}
              disabled={isSaving}
              onChange={(e) => setExpiryDate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <FormField label={`Permit Fee (${currency})`} hint="Rolls into Location Spend total">
          <input
            type="number"
            min="0"
            step="0.01"
            value={feeAmount}
            disabled={isSaving}
            onChange={(e) => setFeeAmount(e.target.value)}
            placeholder="0"
            className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
          />
        </FormField>

        <FormField label="Notes">
          <textarea
            value={notes}
            disabled={isSaving}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Terms, crowd caps, quiet hours, or security conditions..."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        {error ? (
          <p className="border-l-2 border-red-500 bg-[color:var(--app-danger-soft)] px-3 py-2 text-xs font-medium text-red-500 dark:text-red-400">
            {error}
          </p>
        ) : null}
      </div>
    </AppDrawer>
  )
}

export function LocationPermissionsTab({
  projectId,
  locationId,
  currency,
  permissions,
  documents,
  canManage,
  isSavingPermission,
  isUploadingDoc,
  isDeletingPermission,
  onCreatePermission,
  onUpdatePermission,
  onDeletePermission,
  onUploadDocument,
}: {
  projectId: string
  locationId: string
  currency: ProjectCurrency
  permissions: LocationPermissionRecord[]
  documents: LocationDocumentRecord[]
  canManage: boolean
  isSavingPermission: boolean
  isUploadingDoc: boolean
  isDeletingPermission: boolean
  onCreatePermission: (values: CreateLocationPermissionInput) => Promise<LocationPermissionRecord>
  onUpdatePermission: (
    permissionId: string,
    values: Partial<CreateLocationPermissionInput> & { projectId: string },
  ) => Promise<LocationPermissionRecord>
  onDeletePermission: (permissionId: string) => Promise<void> | void
  onUploadDocument: (payload: {
    locationId: string
    projectId: string
    file: File
    category: string
    permissionId?: string
    notes?: string
  }) => Promise<unknown>
}) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [editingRow, setEditingRow] = useState<UnifiedPermissionRow | null>(null)
  const [customModalOpen, setCustomModalOpen] = useState(false)
  const [customType, setCustomType] = useState<LocationPermissionType>('custom')
  const [customLabel, setCustomLabel] = useState('')
  const [customAuthority, setCustomAuthority] = useState('')
  const [customContact, setCustomContact] = useState('')
  const [customFee, setCustomFee] = useState('')
  const [customExpiry, setCustomExpiry] = useState('')
  const [customStatus, setCustomStatus] = useState<LocationPermissionStatus>('pending')

  const [attachTargetRow, setAttachTargetRow] = useState<UnifiedPermissionRow | null>(null)
  const [attachFile, setAttachFile] = useState<File | null>(null)
  const [previewDoc, setPreviewDoc] = useState<LocationDocumentRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LocationPermissionRecord | null>(null)

  const activePermissions = useMemo(
    () => permissions.filter((p) => !p.deletedAt),
    [permissions],
  )

  const docByPermissionId = useMemo(() => {
    const map = new Map<string, LocationDocumentRecord>()
    for (const doc of documents) {
      if (doc.permissionId && !map.has(doc.permissionId)) {
        map.set(doc.permissionId, doc)
      }
    }
    return map
  }, [documents])

  const unifiedRows = useMemo<UnifiedPermissionRow[]>(() => {
    const matchedIds = new Set<string>()
    const checklistRows: UnifiedPermissionRow[] = PERMISSION_CHECKLIST.map((item) => {
      const existing =
        activePermissions.find((p) => {
          if (item.permissionType !== 'custom') {
            return p.permissionType === item.permissionType
          }
          return (
            p.permissionType === 'custom' &&
            normalizePermissionLabel(p.label) === normalizePermissionLabel(item.label)
          )
        }) ?? null

      if (existing) matchedIds.add(existing.id)

      return {
        rowKey: existing?.id ?? `starter-${item.key}`,
        permissionType: item.permissionType,
        customLabel: item.defaultAssignedLabel ?? (item.permissionType === 'custom' ? item.label : undefined),
        label: existing?.label ?? item.label,
        existing,
        status: existing?.status ?? 'pending',
        authorityName: existing?.authorityName ?? '',
        authorityContact: existing?.authorityContact ?? '',
        issueDate: existing?.issueDate ?? '',
        expiryDate: existing?.expiryDate ?? '',
        feeAmount: existing?.feeAmount ?? 0,
        notes: existing?.notes ?? '',
        daysRemaining: existing?.daysRemaining ?? null,
      }
    })

    const extraRows: UnifiedPermissionRow[] = activePermissions
      .filter((p) => !matchedIds.has(p.id))
      .map((p) => ({
        rowKey: p.id,
        permissionType: p.permissionType,
        customLabel: p.permissionType === 'custom' ? p.label : undefined,
        label: p.label,
        existing: p,
        status: p.status,
        authorityName: p.authorityName ?? '',
        authorityContact: p.authorityContact ?? '',
        issueDate: p.issueDate ?? '',
        expiryDate: p.expiryDate ?? '',
        feeAmount: p.feeAmount ?? 0,
        notes: p.notes ?? '',
        daysRemaining: p.daysRemaining ?? null,
      }))

    return [...extraRows, ...checklistRows]
  }, [activePermissions])

  const filteredRows = useMemo(
    () =>
      statusFilter === 'all'
        ? unifiedRows
        : unifiedRows.filter((row) => row.status === statusFilter),
    [statusFilter, unifiedRows],
  )

  const approvedCount = unifiedRows.filter((r) => r.status === 'approved').length
  const totalFeeExposure = unifiedRows.reduce((sum, r) => sum + (r.feeAmount || 0), 0)
  const compliancePct =
    unifiedRows.length > 0 ? Math.round((approvedCount / unifiedRows.length) * 100) : 0

  const handleInlineStatusChange = async (
    row: UnifiedPermissionRow,
    nextStatus: LocationPermissionStatus,
  ) => {
    if (!canManage || nextStatus === row.status) return
    if (row.existing) {
      await onUpdatePermission(row.existing.id, {
        projectId,
        status: nextStatus,
      })
    } else {
      await onCreatePermission({
        projectId,
        permissionType: row.permissionType,
        customLabel: row.permissionType === 'custom' ? row.customLabel ?? row.label : undefined,
        status: nextStatus,
      })
    }
  }

  const handleCreateCustomPermit = async () => {
    if (customType === 'custom' && !customLabel.trim()) return
    await onCreatePermission({
      projectId,
      permissionType: customType,
      customLabel: customType === 'custom' ? customLabel.trim() : undefined,
      authorityName: customAuthority.trim() || undefined,
      authorityContact: customContact.trim() || undefined,
      expiryDate: customExpiry.trim() || undefined,
      feeAmount: customFee.trim() ? Math.max(0, Number(customFee) || 0) : 0,
      status: customStatus,
    })
    setCustomModalOpen(false)
    setCustomType('custom')
    setCustomLabel('')
    setCustomAuthority('')
    setCustomContact('')
    setCustomFee('')
    setCustomExpiry('')
    setCustomStatus('pending')
  }

  const handleAttachDocumentSubmit = async () => {
    if (!attachTargetRow || !attachFile) return
    let permId = attachTargetRow.existing?.id
    if (!permId) {
      const created = await onCreatePermission({
        projectId,
        permissionType: attachTargetRow.permissionType,
        customLabel:
          attachTargetRow.permissionType === 'custom'
            ? attachTargetRow.customLabel ?? attachTargetRow.label
            : undefined,
        status: attachTargetRow.status,
      })
      permId = created.id
    }

    await onUploadDocument({
      locationId,
      projectId,
      file: attachFile,
      category: 'permission',
      permissionId: permId,
      notes: `Permit attachment for ${attachTargetRow.label}`,
    })
    setAttachTargetRow(null)
    setAttachFile(null)
  }

  return (
    <div className="space-y-4">
      {/* Live Compliance Progress Bar + Header Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3 text-[13px]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[color:var(--app-text)]">
              <CheckCircle2 className="h-4 w-4 text-[color:var(--app-accent)]" />
              <span className="tabular-nums">
                {approvedCount} of {unifiedRows.length} Permits Approved
              </span>
            </span>
            {totalFeeExposure > 0 ? (
              <span className="text-xs tabular-nums text-[color:var(--app-muted)]">
                · Total Permit Fees: {formatCurrency(totalFeeExposure, currency)}
              </span>
            ) : null}
          </div>
          <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
            <div
              className="h-full rounded-full bg-[color:var(--app-accent)] transition-[width] duration-300"
              style={{ width: `${compliancePct}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'submitted', label: 'Submitted' },
                { id: 'approved', label: 'Approved' },
                { id: 'expired', label: 'Expired' },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  statusFilter === pill.id
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {canManage ? (
            <button
              type="button"
              onClick={() => setCustomModalOpen(true)}
              className={FORM_BTN_PRIMARY}
            >
              <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              <span>Add Custom Permit</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Single-Screen Compliance Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className={CANVAS_THEAD_ROW}>
              <th className={CANVAS_TH}>Authority &amp; Permit</th>
              <th className={CANVAS_TH}>Status</th>
              <th className={CANVAS_TH}>Expiry &amp; Fee</th>
              <th className={CANVAS_TH}>Document</th>
              <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => {
              const linkedDoc = row.existing ? docByPermissionId.get(row.existing.id) ?? null : null
              const expiringSoon =
                row.daysRemaining !== null && row.daysRemaining >= 0 && row.daysRemaining <= 14
              const isOverdue = row.status === 'expired' || (row.daysRemaining !== null && row.daysRemaining < 0)

              return (
                <tr key={row.rowKey} className={CANVAS_ROW}>
                  <td className="px-3 py-3 align-middle">
                    <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                      {row.label}
                    </p>
                    <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                      {row.authorityName || 'Authority not specified'}
                      {row.authorityContact ? ` · ${row.authorityContact}` : ''}
                    </p>
                  </td>

                  <td className="px-3 py-3 align-middle">
                    {canManage ? (
                      <AppSelect
                        size="sm"
                        value={row.status}
                        disabled={isSavingPermission}
                        ariaLabel={`Status for ${row.label}`}
                        className="w-36"
                        onChange={(val) =>
                          void handleInlineStatusChange(row, val as LocationPermissionStatus)
                        }
                        options={PERMISSION_STATUS_OPTIONS}
                      />
                    ) : (
                      <StatusBadge
                        variant={permissionStatusVariant(row.status)}
                        label={row.status}
                      />
                    )}
                  </td>

                  <td className="px-3 py-3 align-middle tabular-nums">
                    {row.expiryDate ? (
                      <p
                        className={cn(
                          'text-[12.5px] font-medium',
                          isOverdue
                            ? 'text-red-500 dark:text-red-400'
                            : expiringSoon
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-[color:var(--app-text)]',
                        )}
                      >
                        {formatDate(row.expiryDate)}
                        {row.daysRemaining !== null && row.daysRemaining <= 30
                          ? ` (${row.daysRemaining < 0 ? 'Expired' : `${row.daysRemaining}d left`})`
                          : ''}
                      </p>
                    ) : (
                      <span className="text-[12px] text-[color:var(--app-muted)]">No expiry set</span>
                    )}
                    {row.feeAmount > 0 ? (
                      <p className="mt-0.5 text-[11.5px] font-medium text-[color:var(--app-text-secondary)]">
                        Fee: {formatCurrency(row.feeAmount, currency)}
                      </p>
                    ) : null}
                  </td>

                  <td className="px-3 py-3 align-middle">
                    {linkedDoc ? (
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(linkedDoc)}
                        className="inline-flex h-7 max-w-[180px] items-center gap-1.5 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
                      >
                        <FileText className="h-3 w-3 shrink-0 text-[color:var(--app-accent)]" />
                        <span className="truncate">{linkedDoc.originalName}</span>
                      </button>
                    ) : canManage ? (
                      <button
                        type="button"
                        onClick={() => setAttachTargetRow(row)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-[color:var(--app-border-strong)] px-2 text-[11.5px] text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-accent)] hover:text-[color:var(--app-text)]"
                      >
                        <Paperclip className="h-3 w-3" />
                        <span>Attach PDF</span>
                      </button>
                    ) : (
                      <span className="text-[12px] text-[color:var(--app-muted)]">—</span>
                    )}
                  </td>

                  <td className="px-3 py-3 text-right align-middle">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => setEditingRow(row)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                      ) : null}

                      <ActionMenu
                        triggerLabel={`Actions for ${row.label}`}
                        items={[
                          ...(canManage
                            ? [
                                {
                                  id: 'edit',
                                  label: 'Edit Details & Fee',
                                  icon: <Pencil className="h-3.5 w-3.5" />,
                                  onSelect: () => setEditingRow(row),
                                },
                                {
                                  id: 'attach',
                                  label: linkedDoc ? 'Attach New Version' : 'Attach Permit Document',
                                  icon: <Paperclip className="h-3.5 w-3.5" />,
                                  onSelect: () => setAttachTargetRow(row),
                                },
                              ]
                            : []),
                          ...(linkedDoc
                            ? [
                                {
                                  id: 'view-doc',
                                  label: 'View Attached Document',
                                  icon: <Eye className="h-3.5 w-3.5" />,
                                  onSelect: () => setPreviewDoc(linkedDoc),
                                },
                              ]
                            : []),
                          ...(canManage && row.existing
                            ? [
                                {
                                  id: 'delete',
                                  label: 'Delete Permit',
                                  icon: <Trash2 className="h-3.5 w-3.5" />,
                                  onSelect: () => setDeleteTarget(row.existing!),
                                  destructive: true,
                                  dividerBefore: true,
                                },
                              ]
                            : []),
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Edit Permission Drawer */}
      {editingRow ? (
        <EditPermissionDrawer
          key={editingRow.rowKey}
          row={editingRow}
          currency={currency}
          isSaving={isSavingPermission}
          onClose={() => setEditingRow(null)}
          onSave={async (values) => {
            if (editingRow.existing) {
              await onUpdatePermission(editingRow.existing.id, {
                projectId,
                authorityName: values.authorityName || undefined,
                authorityContact: values.authorityContact || undefined,
                issueDate: values.issueDate || undefined,
                expiryDate: values.expiryDate || undefined,
                feeAmount: values.feeAmount,
                status: values.status,
                notes: values.notes || undefined,
              })
            } else {
              await onCreatePermission({
                projectId,
                permissionType: editingRow.permissionType,
                customLabel:
                  editingRow.permissionType === 'custom'
                    ? editingRow.customLabel ?? editingRow.label
                    : undefined,
                authorityName: values.authorityName || undefined,
                authorityContact: values.authorityContact || undefined,
                issueDate: values.issueDate || undefined,
                expiryDate: values.expiryDate || undefined,
                feeAmount: values.feeAmount,
                status: values.status,
                notes: values.notes || undefined,
              })
            }
            setEditingRow(null)
          }}
        />
      ) : null}

      {/* Add Custom Permit Modal */}
      <AppModal
        open={customModalOpen}
        onClose={() => !isSavingPermission && setCustomModalOpen(false)}
        kicker="PERMITS COMPLIANCE"
        title="Add Permit Requirement"
        subtitle="Track authority approvals, expiry dates, and associated permit fees."
        isSubmitting={isSavingPermission}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCustomModalOpen(false)}
              disabled={isSavingPermission}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                isSavingPermission || (customType === 'custom' && !customLabel.trim())
              }
              onClick={() => void handleCreateCustomPermit()}
              className={FORM_BTN_PRIMARY}
            >
              {isSavingPermission ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isSavingPermission ? 'Saving...' : 'Add Permit'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Permit Category" required>
              <AppSelect
                value={customType}
                disabled={isSavingPermission}
                ariaLabel="Permit category"
                onChange={(v) => setCustomType(v as LocationPermissionType)}
                options={PERMISSION_TYPE_OPTIONS}
              />
            </FormField>

            <FormField label="Status" required>
              <AppSelect
                value={customStatus}
                disabled={isSavingPermission}
                ariaLabel="Permit status"
                onChange={(v) => setCustomStatus(v as LocationPermissionStatus)}
                options={PERMISSION_STATUS_OPTIONS}
              />
            </FormField>
          </div>

          {customType === 'custom' ? (
            <FormField label="Permit Name / Label" required>
              <input
                type="text"
                value={customLabel}
                disabled={isSavingPermission}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="e.g., Coastal Guard / Heritage Board NOC"
                className={FORM_INPUT_CLASS}
              />
            </FormField>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Authority Name">
              <input
                type="text"
                value={customAuthority}
                disabled={isSavingPermission}
                onChange={(e) => setCustomAuthority(e.target.value)}
                placeholder="Issuing body"
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label="Contact">
              <input
                type="text"
                value={customContact}
                disabled={isSavingPermission}
                onChange={(e) => setCustomContact(e.target.value)}
                placeholder="Officer / Desk contact"
                className={FORM_INPUT_CLASS}
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Expiry Date">
              <input
                type="date"
                value={customExpiry}
                disabled={isSavingPermission}
                onChange={(e) => setCustomExpiry(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </FormField>
            <FormField label={`Permit Fee (${currency})`}>
              <input
                type="number"
                min="0"
                step="0.01"
                value={customFee}
                disabled={isSavingPermission}
                onChange={(e) => setCustomFee(e.target.value)}
                placeholder="0"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
            </FormField>
          </div>
        </div>
      </AppModal>

      {/* Attach Permit Document Modal */}
      <AppModal
        open={Boolean(attachTargetRow)}
        onClose={() => !isUploadingDoc && setAttachTargetRow(null)}
        kicker="PERMIT DOCUMENT"
        title={attachTargetRow ? `Attach — ${attachTargetRow.label}` : 'Attach Permit Document'}
        subtitle="Upload signed NOC or permit PDF linked directly to this requirement."
        isSubmitting={isUploadingDoc}
        footer={
          <>
            <button
              type="button"
              onClick={() => setAttachTargetRow(null)}
              disabled={isUploadingDoc}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!attachFile || isUploadingDoc}
              onClick={() => void handleAttachDocumentSubmit()}
              className={FORM_BTN_PRIMARY}
            >
              {isUploadingDoc ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isUploadingDoc ? 'Uploading...' : 'Attach File'}</span>
            </button>
          </>
        }
      >
        <FormField label="Select Permit File" required>
          <FileUploadDropzone
            file={attachFile}
            onChange={setAttachFile}
            accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp"
            allowedMimeTypes={DOC_ALLOWED_MIMES}
            maxSizeMb={20}
            helperText="PDF or scanned permit image up to 20 MB"
            disabled={isUploadingDoc}
          />
        </FormField>
      </AppModal>

      {/* Preview Linked Document */}
      <AppModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        kicker="LINKED PERMIT DOCUMENT"
        title={previewDoc?.originalName ?? 'Preview'}
        maxWidthClassName="max-w-5xl"
        footer={
          <button type="button" onClick={() => setPreviewDoc(null)} className={FORM_BTN_SECONDARY}>
            Close
          </button>
        }
      >
        {previewDoc ? (
          previewDoc.mimeType.startsWith('image/') ? (
            <div className="flex justify-center rounded-lg bg-[color:var(--app-bg)] p-2">
              <img
                src={previewDoc.url}
                alt={previewDoc.originalName}
                className="max-h-[62dvh] w-auto object-contain"
              />
            </div>
          ) : (
            <iframe
              src={previewDoc.url}
              title={previewDoc.originalName}
              className="h-[64dvh] w-full rounded-lg border border-[color:var(--app-border)] bg-white"
            />
          )
        ) : null}
      </AppModal>

      {/* Confirm Delete */}
      <ConfirmAppModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Permit Requirement"
        message={`Remove "${deleteTarget?.label ?? ''}" from this location's compliance checklist?`}
        confirmLabel="Delete Permit"
        tone="danger"
        isSubmitting={isDeletingPermission}
        onConfirm={() => {
          if (!deleteTarget) return
          void onDeletePermission(deleteTarget.id)
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
