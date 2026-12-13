import { useMemo, useState } from 'react'
import { Download, Eye, FileText, Loader2, Plus, Search, Trash2, UploadCloud, X } from 'lucide-react'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { EmptyState } from '@/components/system/SystemStates'
import { usePagination } from '@/hooks/usePagination'
import { cn, formatDate } from '@/utils'
import type { LocationDocumentRecord, LocationPermissionRecord } from '../types'
import { DOCUMENT_CATEGORY_OPTIONS, labelizeLocationText } from '../utils/exifGps'

const DOC_ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

export function LocationDocumentsTab({
  projectId,
  locationId,
  documents,
  permissions,
  isLoading,
  canManage,
  isUploading,
  isDeleting,
  onUploadDocument,
  onDeleteDocument,
}: {
  projectId: string
  locationId: string
  documents: LocationDocumentRecord[]
  permissions: LocationPermissionRecord[]
  isLoading: boolean
  canManage: boolean
  isUploading: boolean
  isDeleting: boolean
  onUploadDocument: (payload: {
    locationId: string
    projectId: string
    file: File
    category: string
    permissionId?: string
    notes?: string
  }) => Promise<unknown>
  onDeleteDocument: (documentId: string) => Promise<unknown> | void
}) {
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [docFile, setDocFile] = useState<File | null>(null)
  const [docCategory, setDocCategory] = useState('noc')
  const [docPermissionId, setDocPermissionId] = useState('')
  const [docNotes, setDocNotes] = useState('')

  const [previewDoc, setPreviewDoc] = useState<LocationDocumentRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LocationDocumentRecord | null>(null)

  const activePermissions = useMemo(
    () => permissions.filter((p) => !p.deletedAt),
    [permissions],
  )

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return documents.filter((doc) => {
      if (categoryFilter !== 'all' && doc.category !== categoryFilter) return false
      if (!q) return true
      return `${doc.originalName} ${doc.category} ${doc.notes ?? ''} ${doc.uploadedByName ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [categoryFilter, documents, search])

  const {
    page,
    pageSize,
    totalItems,
    paginatedItems,
    setPage,
    setPageSize,
  } = usePagination({
    items: filteredDocs,
    defaultPageSize: 5,
    resetKey: `${search.trim().toLowerCase()}|${categoryFilter}`,
  })

  const handleUploadSubmit = async () => {
    if (!docFile) return
    await onUploadDocument({
      locationId,
      projectId,
      file: docFile,
      category: docCategory,
      permissionId: docPermissionId || undefined,
      notes: docNotes.trim() || undefined,
    })
    setUploadModalOpen(false)
    setDocFile(null)
    setDocCategory('noc')
    setDocPermissionId('')
    setDocNotes('')
  }

  const triggerDownload = (doc: LocationDocumentRecord) => {
    const anchor = document.createElement('a')
    anchor.href = doc.url
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    anchor.download = doc.originalName
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  return (
    <div className="space-y-4">
      {/* Clean Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename or notes..."
              aria-label="Search documents"
              className={cn(FORM_INPUT_CLASS, 'pl-8 pr-8')}
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear document search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <AppSelect
            size="sm"
            value={categoryFilter}
            onChange={setCategoryFilter}
            ariaLabel="Filter documents by category"
            className="w-44"
            options={[
              { value: 'all', label: 'All Categories' },
              ...DOCUMENT_CATEGORY_OPTIONS,
            ]}
          />
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={() => setUploadModalOpen(true)}
            className={FORM_BTN_PRIMARY}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            <span>Upload Document</span>
          </button>
        ) : null}
      </div>

      {/* Tier-2 Hairline Table */}
      {isLoading ? (
        <div className="space-y-2 py-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-12 animate-pulse rounded-lg bg-[color:var(--app-surface-recessed)]"
            />
          ))}
        </div>
      ) : filteredDocs.length === 0 ? (
        <div className="py-12">
          <EmptyState
            icon="folder_open"
            title="No location documents found"
            description="Store NOCs, owner contracts, insurance certificates, and authority permits cleanly."
          />
          {canManage ? (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className={FORM_BTN_PRIMARY}
              >
                <UploadCloud className="h-4 w-4" />
                <span>Upload Document</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Document</th>
                  <th className={CANVAS_TH}>Category</th>
                  <th className={CANVAS_TH}>Linked Permit</th>
                  <th className={CANVAS_TH}>Uploaded</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((doc) => {
                  const linkedPermission = doc.permissionId
                    ? permissions.find((p) => p.id === doc.permissionId)
                    : null
                  const permLabel =
                    linkedPermission?.label ?? doc.metadata?.permissionName ?? null
                  const permDeleted =
                    Boolean(doc.permissionId) &&
                    (!linkedPermission || Boolean(linkedPermission.deletedAt))

                  return (
                    <tr key={doc.id} className={CANVAS_ROW}>
                      <td className="px-3 py-3 align-middle">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText
                            className="h-4 w-4 shrink-0 text-[color:var(--app-accent)]"
                            strokeWidth={1.75}
                          />
                          <div className="min-w-0">
                            <p
                              title={doc.originalName}
                              className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]"
                            >
                              {doc.originalName}
                            </p>
                            {doc.notes ? (
                              <p className="truncate text-[11.5px] text-[color:var(--app-muted)]">
                                {doc.notes}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <span className="rounded-md border border-[color:var(--app-border)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                          {labelizeLocationText(doc.category)}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-middle">
                        {permLabel ? (
                          <StatusBadge
                            variant={permDeleted ? 'flagged' : 'approved'}
                            label={permLabel}
                          />
                        ) : (
                          <span className="text-[12px] text-[color:var(--app-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 align-middle">
                        <p className="text-[12.5px] text-[color:var(--app-text)]">
                          {doc.uploadedByName ?? 'ProdSync User'}
                        </p>
                        <p className="text-[11px] tabular-nums text-[color:var(--app-muted)]">
                          {formatDate(doc.createdAt)}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
                          >
                            <Eye className="h-3 w-3" />
                            <span>View</span>
                          </button>

                          <ActionMenu
                            triggerLabel={`Actions for ${doc.originalName}`}
                            items={[
                              {
                                id: 'preview',
                                label: 'Preview',
                                icon: <Eye className="h-3.5 w-3.5" />,
                                onSelect: () => setPreviewDoc(doc),
                              },
                              {
                                id: 'download',
                                label: 'Download File',
                                icon: <Download className="h-3.5 w-3.5" />,
                                onSelect: () => triggerDownload(doc),
                              },
                              ...(canManage
                                ? [
                                    {
                                      id: 'delete',
                                      label: 'Delete Document',
                                      icon: <Trash2 className="h-3.5 w-3.5" />,
                                      onSelect: () => setDeleteTarget(doc),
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

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next)
              setPage(1)
            }}
            itemLabel="documents"
          />
        </>
      )}

      {/* Upload Document Modal */}
      <AppModal
        open={uploadModalOpen}
        onClose={() => !isUploading && setUploadModalOpen(false)}
        kicker="LOCATION DOCUMENTS"
        title="Upload Document"
        subtitle="Attach NOCs, agreements, insurance, or authority permits."
        isSubmitting={isUploading}
        footer={
          <>
            <button
              type="button"
              onClick={() => setUploadModalOpen(false)}
              disabled={isUploading}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!docFile || isUploading}
              onClick={() => void handleUploadSubmit()}
              className={FORM_BTN_PRIMARY}
            >
              {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isUploading ? 'Uploading...' : 'Upload Document'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Document File" required>
            <FileUploadDropzone
              file={docFile}
              onChange={setDocFile}
              accept=".pdf,.doc,.docx,image/png,image/jpeg,image/webp"
              allowedMimeTypes={DOC_ALLOWED_MIMES}
              maxSizeMb={20}
              helperText="PDF, Word document, or scan image up to 20 MB"
              disabled={isUploading}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Category" required>
              <AppSelect
                value={docCategory}
                disabled={isUploading}
                ariaLabel="Document category"
                onChange={setDocCategory}
                options={DOCUMENT_CATEGORY_OPTIONS}
              />
            </FormField>

            <FormField label="Link to Permit (Optional)">
              <AppSelect
                value={docPermissionId}
                disabled={isUploading}
                ariaLabel="Linked permission"
                onChange={setDocPermissionId}
                options={[
                  { value: '', label: 'None (General document)' },
                  ...activePermissions.map((p) => ({ value: p.id, label: p.label })),
                ]}
              />
            </FormField>
          </div>

          <FormField label="Notes (Optional)">
            <input
              type="text"
              value={docNotes}
              disabled={isUploading}
              onChange={(e) => setDocNotes(e.target.value)}
              placeholder="Contract version, valid dates, contact person..."
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>
      </AppModal>

      {/* Document Preview Modal */}
      <AppModal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        kicker={previewDoc ? labelizeLocationText(previewDoc.category) : 'DOCUMENT'}
        title={previewDoc?.originalName ?? 'Document Preview'}
        maxWidthClassName="max-w-5xl"
        footer={
          previewDoc ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => triggerDownload(previewDoc)}
                className={FORM_BTN_SECONDARY}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className={FORM_BTN_SECONDARY}
              >
                Close
              </button>
            </div>
          ) : undefined
        }
      >
        {previewDoc ? (
          previewDoc.mimeType.startsWith('image/') ? (
            <div className="flex justify-center bg-[color:var(--app-bg)] p-2 rounded-lg">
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
        title="Delete Document"
        message={`Remove "${deleteTarget?.originalName ?? ''}" from location documents?`}
        confirmLabel="Delete"
        tone="danger"
        isSubmitting={isDeleting}
        onConfirm={() => {
          if (!deleteTarget) return
          void onDeleteDocument(deleteTarget.id)
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
