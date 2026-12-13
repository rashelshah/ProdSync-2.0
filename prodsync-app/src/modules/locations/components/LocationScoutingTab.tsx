import { useMemo, useState } from 'react'
import {
  Check,
  Download,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Video,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { EmptyState } from '@/components/system/SystemStates'
import { cn, formatDate } from '@/utils'
import type { LocationMediaRecord } from '../types'
import { extractExifGpsFromFile } from '../utils/exifGps'

type GalleryFilter = 'all' | 'image' | 'video' | 'geotagged'

export function LocationScoutingTab({
  projectId,
  locationId,
  coverMediaId,
  mediaItems,
  isLoading,
  canUpload,
  canManage,
  isUploading,
  isDeleting,
  isSettingCover,
  onUploadMedia,
  onDeleteMedia,
  onSetCoverPhoto,
}: {
  projectId: string
  locationId: string
  coverMediaId?: string | null
  mediaItems: LocationMediaRecord[]
  isLoading: boolean
  canUpload: boolean
  canManage: boolean
  isUploading: boolean
  isDeleting: boolean
  isSettingCover: boolean
  onUploadMedia: (payload: {
    locationId: string
    projectId: string
    file: File
    notes?: string
    latitude?: number
    longitude?: number
  }) => Promise<unknown>
  onDeleteMedia: (mediaId: string) => Promise<unknown> | void
  onSetCoverPhoto: (mediaId: string) => Promise<unknown> | void
}) {
  const [filter, setFilter] = useState<GalleryFilter>('all')
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadNotes, setUploadNotes] = useState('')
  const [uploadLatitude, setUploadLatitude] = useState('')
  const [uploadLongitude, setUploadLongitude] = useState('')

  const [viewerItem, setViewerItem] = useState<LocationMediaRecord | null>(null)
  const [viewerScale, setViewerScale] = useState(1)
  const [deleteTarget, setDeleteTarget] = useState<LocationMediaRecord | null>(null)

  const filteredItems = useMemo(() => {
    return mediaItems.filter((item) => {
      if (filter === 'image') return item.mediaKind === 'image'
      if (filter === 'video') return item.mediaKind === 'video'
      if (filter === 'geotagged') return item.latitude != null && item.longitude != null
      return true
    })
  }, [filter, mediaItems])

  const handleSelectFile = async (file: File | null) => {
    setUploadFile(file)
    if (!file) return
    const coords = await extractExifGpsFromFile(file)
    if (coords) {
      setUploadLatitude(String(coords.latitude))
      setUploadLongitude(String(coords.longitude))
    }
  }

  const handleUploadSubmit = async () => {
    if (!uploadFile) return
    await onUploadMedia({
      locationId,
      projectId,
      file: uploadFile,
      notes: uploadNotes.trim() || undefined,
      latitude: uploadLatitude.trim() ? Number(uploadLatitude) : undefined,
      longitude: uploadLongitude.trim() ? Number(uploadLongitude) : undefined,
    })
    setUploadModalOpen(false)
    setUploadFile(null)
    setUploadNotes('')
    setUploadLatitude('')
    setUploadLongitude('')
  }

  const downloadMedia = (item: LocationMediaRecord) => {
    const anchor = document.createElement('a')
    anchor.href = item.url
    anchor.download = item.originalName
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
          {(
            [
              { id: 'all', label: `All (${mediaItems.length})` },
              { id: 'image', label: 'Photos' },
              { id: 'video', label: 'Videos' },
              { id: 'geotagged', label: 'Geotagged' },
            ] as Array<{ id: GalleryFilter; label: string }>
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(pill.id)}
              className={cn(
                'h-7 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                filter === pill.id
                  ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                  : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {canUpload ? (
          <button
            type="button"
            onClick={() => setUploadModalOpen(true)}
            className={FORM_BTN_PRIMARY}
          >
            <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            <span>Upload Recce Media</span>
          </button>
        ) : null}
      </div>

      {/* Gallery Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[16/10] animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]"
            />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="py-12">
          <EmptyState
            icon="photo_library"
            title="No recce media matching filter"
            description="Upload scout photos or walkthrough clips to build visual continuity for this location."
          />
          {canUpload ? (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className={FORM_BTN_PRIMARY}
              >
                <ImagePlus className="h-4 w-4" />
                <span>Upload Recce Photo</span>
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredItems.map((item) => {
            const isCover = coverMediaId === item.id
            const isImage = item.mediaKind === 'image'

            return (
              <div
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setViewerItem(item)
                    setViewerScale(1)
                  }}
                  className="relative aspect-[16/10] w-full overflow-hidden bg-[color:var(--app-surface)] text-left"
                >
                  {isImage ? (
                    <img
                      src={item.url}
                      alt={item.originalName}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[color:var(--app-muted)]">
                      <Video className="h-7 w-7 text-[color:var(--app-accent)]" />
                      <span className="text-xs font-medium">Recce Video</span>
                    </div>
                  )}

                  {isCover ? (
                    <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-[color:var(--app-accent)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--app-accent-fg)]">
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                      Cover
                    </span>
                  ) : null}

                  {item.latitude != null && item.longitude != null ? (
                    <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]/90 px-1.5 py-0.5 font-mono text-[10px] text-[color:var(--app-text)] backdrop-blur-sm">
                      <MapPin className="h-2.5 w-2.5 text-[color:var(--app-accent)]" />
                      GPS
                    </span>
                  ) : null}
                </button>

                <div className="flex items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <p
                      title={item.originalName}
                      className="truncate text-[12.5px] font-medium text-[color:var(--app-text)]"
                    >
                      {item.originalName}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[color:var(--app-muted)]">
                      {item.uploadedByName ?? 'Crew'} · {formatDate(item.uploadTime)}
                    </p>
                  </div>

                  {canManage ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {isImage && !isCover ? (
                        <button
                          type="button"
                          disabled={isSettingCover}
                          onClick={() => void onSetCoverPhoto(item.id)}
                          title="Set as Play-Card cover photo"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                        >
                          <Sparkles className="h-3 w-3 text-[color:var(--app-accent)]" />
                          <span>Cover</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`Delete ${item.originalName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-[color:var(--app-muted)] transition-colors hover:border-red-500/30 hover:bg-[color:var(--app-danger-soft)] hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Upload Recce Media Modal */}
      <AppModal
        open={uploadModalOpen}
        onClose={() => !isUploading && setUploadModalOpen(false)}
        kicker="SCOUTING GALLERY"
        title="Upload Recce Media"
        subtitle="Photos or walkthrough clips (EXIF GPS is detected automatically)."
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
              disabled={!uploadFile || isUploading}
              onClick={() => void handleUploadSubmit()}
              className={FORM_BTN_PRIMARY}
            >
              {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isUploading ? 'Uploading...' : 'Upload Media'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Media File" required>
            <FileUploadDropzone
              file={uploadFile}
              onChange={(file) => void handleSelectFile(file)}
              accept="image/png,image/jpeg,image/webp,image/heic,video/mp4,video/webm"
              allowedMimeTypes={[
                'image/jpeg',
                'image/png',
                'image/webp',
                'image/heic',
                'image/heif',
                'video/mp4',
                'video/webm',
              ]}
              maxSizeMb={25}
              helperText="PNG, JPG, WEBP, MP4, or WEBM up to 25 MB"
              disabled={isUploading}
            />
          </FormField>

          <FormField label="Notes (Optional)">
            <input
              type="text"
              value={uploadNotes}
              disabled={isUploading}
              onChange={(e) => setUploadNotes(e.target.value)}
              placeholder="Sun angle, parking entrance, acoustic conditions..."
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Latitude Override">
              <input
                type="number"
                step="0.00001"
                value={uploadLatitude}
                disabled={isUploading}
                onChange={(e) => setUploadLatitude(e.target.value)}
                placeholder="Auto from EXIF"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
            </FormField>
            <FormField label="Longitude Override">
              <input
                type="number"
                step="0.00001"
                value={uploadLongitude}
                disabled={isUploading}
                onChange={(e) => setUploadLongitude(e.target.value)}
                placeholder="Auto from EXIF"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
            </FormField>
          </div>
        </div>
      </AppModal>

      {/* Media Lightbox Modal */}
      <AppModal
        open={Boolean(viewerItem)}
        onClose={() => setViewerItem(null)}
        kicker="RECCE VIEWER"
        title={viewerItem?.originalName ?? 'Media Preview'}
        subtitle={
          viewerItem
            ? `${viewerItem.uploadedByName ?? 'Crew'} · ${formatDate(viewerItem.uploadTime)}${viewerItem.notes ? ` · ${viewerItem.notes}` : ''}`
            : undefined
        }
        maxWidthClassName="max-w-5xl"
        footer={
          viewerItem ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {viewerItem.mediaKind === 'image' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setViewerScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))))}
                      className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-xs')}
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-12 text-center text-xs tabular-nums text-[color:var(--app-muted)]">
                      {Math.round(viewerScale * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewerScale((s) => Math.min(3, Number((s + 0.5).toFixed(2))))}
                      className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-xs')}
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canManage && viewerItem.mediaKind === 'image' && coverMediaId !== viewerItem.id ? (
                  <button
                    type="button"
                    disabled={isSettingCover}
                    onClick={() => {
                      void onSetCoverPhoto(viewerItem.id)
                      setViewerItem(null)
                    }}
                    className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-xs')}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Set as Cover Photo</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => downloadMedia(viewerItem)}
                  className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </button>
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteTarget(viewerItem)
                      setViewerItem(null)
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-500/30 px-2.5 text-xs font-medium text-red-500 hover:bg-[color:var(--app-danger-soft)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : undefined
        }
      >
        {viewerItem ? (
          <div className="flex max-h-[60dvh] items-center justify-center overflow-auto rounded-lg bg-[color:var(--app-bg)] p-2">
            {viewerItem.mediaKind === 'image' ? (
              <img
                src={viewerItem.url}
                alt={viewerItem.originalName}
                style={{ transform: `scale(${viewerScale})` }}
                className="max-h-[56dvh] w-auto object-contain transition-transform duration-150"
              />
            ) : (
              <video src={viewerItem.url} controls className="max-h-[56dvh] w-full rounded-lg" />
            )}
          </div>
        ) : null}
      </AppModal>

      {/* Confirm Delete */}
      <ConfirmAppModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Recce Media"
        message={`Remove "${deleteTarget?.originalName ?? ''}" permanently from this location gallery?`}
        confirmLabel="Delete File"
        tone="danger"
        isSubmitting={isDeleting}
        onConfirm={() => {
          if (!deleteTarget) return
          void onDeleteMedia(deleteTarget.id)
          setDeleteTarget(null)
        }}
      />
    </div>
  )
}
