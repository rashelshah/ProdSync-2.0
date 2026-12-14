import { useCallback, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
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
} from 'lucide-react'
import { GroupedMediaCard } from '@/components/media/GroupedMediaCard'
import { GroupedMediaGrid } from '@/components/media/GroupedMediaGrid'
import { MediaLightbox, type MediaLightboxEntry, type MediaLightboxImage } from '@/components/media/MediaLightbox'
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
    file?: File
    files?: File[]
    notes?: string
    latitude?: number
    longitude?: number
  }) => Promise<unknown>
  onDeleteMedia: (mediaId: string) => Promise<unknown> | void
  onSetCoverPhoto: (mediaId: string) => Promise<unknown> | void
}) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<GalleryFilter>('all')
  const [uploadModalOpen, setUploadModalOpen] = useState(false)
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [uploadNotes, setUploadNotes] = useState('')
  const [uploadLatitude, setUploadLatitude] = useState('')
  const [uploadLongitude, setUploadLongitude] = useState('')

  const [lightboxState, setLightboxState] = useState<{
    entry: MediaLightboxEntry
    imageIndex: number
  } | null>(null)
  const [videoViewerItem, setVideoViewerItem] = useState<LocationMediaRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LocationMediaRecord | null>(null)

  const handleRetryExpiredUrl = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['location-media', projectId, locationId] })
  }, [locationId, projectId, queryClient])

  const filteredItems = useMemo(() => {
    return mediaItems.filter((item) => {
      if (filter === 'image') return item.mediaKind === 'image'
      if (filter === 'video') return item.mediaKind === 'video'
      if (filter === 'geotagged') return item.latitude != null && item.longitude != null
      return true
    })
  }, [filter, mediaItems])

  const handleSelectFiles = async (files: File[]) => {
    setUploadFiles(files)
    if (files.length === 0) return
    for (const file of files) {
      const coords = await extractExifGpsFromFile(file)
      if (coords) {
        setUploadLatitude(String(coords.latitude))
        setUploadLongitude(String(coords.longitude))
        break
      }
    }
  }

  const handleUploadSubmit = async () => {
    if (uploadFiles.length === 0) return
    await onUploadMedia({
      locationId,
      projectId,
      file: uploadFiles[0],
      files: uploadFiles,
      notes: uploadNotes.trim() || undefined,
      latitude: uploadLatitude.trim() ? Number(uploadLatitude) : undefined,
      longitude: uploadLongitude.trim() ? Number(uploadLongitude) : undefined,
    })
    setUploadModalOpen(false)
    setUploadFiles([])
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

      {/* Gallery Grid (5×2 Paginated + Auto-Cycle Cards) */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[3/4] animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]"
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
        <GroupedMediaGrid
          items={filteredItems}
          getItemKey={(item) => item.id}
          pageSize={10}
          resetKey={filter}
          renderCard={(item, indexOnPage) => {
            const isCover = coverMediaId === item.id
            const isImage = item.mediaKind === 'image'
            const images: MediaLightboxImage[] = isImage
              ? item.images && item.images.length > 0
                ? item.images.map((img, idx) => ({
                    id: img.id || `${item.id}-${idx}`,
                    url: img.url,
                    caption: img.caption ?? img.originalName ?? null,
                  }))
                : item.url
                  ? [{ id: `${item.id}-0`, url: item.url, caption: item.originalName }]
                  : []
              : []

            const entry: MediaLightboxEntry = {
              id: item.id,
              title: item.originalName,
              subtitle: item.uploadedByName ?? 'Crew',
              badges: [
                ...(isCover ? ['Cover'] : []),
                ...(item.latitude != null && item.longitude != null ? ['GPS Tagged'] : []),
              ],
              notes: item.notes,
              timestamp: formatDate(item.uploadTime),
              images,
            }

            return (
              <GroupedMediaCard
                images={images}
                cardIndex={indexOnPage}
                lightboxOpen={Boolean(lightboxState)}
                title={item.originalName}
                subtitle={item.uploadedByName ?? 'Crew'}
                metaLine={formatDate(item.uploadTime)}
                onRetryExpiredUrl={handleRetryExpiredUrl}
                customMediaSlot={
                  !isImage ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[color:var(--app-surface)] text-[color:var(--app-muted)]">
                      <Video className="h-7 w-7 text-[color:var(--app-accent)]" />
                      <span className="text-xs font-medium">Recce Video</span>
                    </div>
                  ) : undefined
                }
                onOpenAtIndex={(activeImageIndex) => {
                  if (!isImage) {
                    setVideoViewerItem(item)
                    return
                  }
                  setLightboxState({ entry, imageIndex: activeImageIndex })
                }}
                topLeftSlot={
                  <>
                    {isCover ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[color:var(--app-accent)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--app-accent-fg)]">
                        <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                        Cover
                      </span>
                    ) : null}
                    {item.latitude != null && item.longitude != null ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/65 px-1.5 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">
                        <MapPin className="h-2.5 w-2.5 text-[#FF8C38]" />
                        GPS
                      </span>
                    ) : null}
                  </>
                }
                topRightSlot={
                  canManage ? (
                    <>
                      {isImage && !isCover ? (
                        <button
                          type="button"
                          disabled={isSettingCover}
                          onClick={(e) => {
                            e.stopPropagation()
                            void onSetCoverPhoto(item.id)
                          }}
                          title="Set as Play-Card cover photo"
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-black/65 px-2 text-[10.5px] font-medium text-neutral-100 backdrop-blur-sm transition-colors hover:bg-black/85"
                        >
                          <Sparkles className="h-3 w-3 text-[#FF8C38]" />
                          <span>Cover</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          setDeleteTarget(item)
                        }}
                        aria-label={`Delete ${item.originalName}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-neutral-200 backdrop-blur-sm transition-colors hover:bg-red-500 hover:text-white"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : null
                }
              />
            )
          }}
        />
      )}

      {/* Upload Recce Media Modal */}
      <AppModal
        open={uploadModalOpen}
        onClose={() => !isUploading && setUploadModalOpen(false)}
        kicker="SCOUTING GALLERY"
        title="Upload Recce Media"
        subtitle="Group up to 5 angle photos into one scouting card, or upload a walkthrough video."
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
              disabled={uploadFiles.length === 0 || isUploading}
              onClick={() => void handleUploadSubmit()}
              className={FORM_BTN_PRIMARY}
            >
              {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>
                {isUploading
                  ? 'Uploading...'
                  : uploadFiles.length > 1
                    ? `Upload ${uploadFiles.length} Angles`
                    : 'Upload Media'}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Scouting Photos or Clip" required>
            <FileUploadDropzone
              file={uploadFiles[0] ?? null}
              files={uploadFiles}
              multiple
              maxFiles={5}
              onFilesChange={(files) => void handleSelectFiles(files)}
              onChange={(file) => void handleSelectFiles(file ? [file] : [])}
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
              helperText="Group up to 5 photos (PNG, JPG, WEBP, HEIC) or 1 video (MP4/WEBM) up to 25 MB"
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

      {/* Synced Image Lightbox */}
      <MediaLightbox
        entry={lightboxState?.entry ?? null}
        activeImageIndex={lightboxState?.imageIndex ?? 0}
        onChangeImageIndex={(nextIndex) =>
          setLightboxState((prev) => (prev ? { ...prev, imageIndex: nextIndex } : null))
        }
        onClose={() => setLightboxState(null)}
        onRetryExpiredUrl={handleRetryExpiredUrl}
      />

      {/* Video Player Modal */}
      <AppModal
        open={Boolean(videoViewerItem)}
        onClose={() => setVideoViewerItem(null)}
        kicker="RECCE VIDEO"
        title={videoViewerItem?.originalName ?? 'Recce Video'}
        subtitle={
          videoViewerItem
            ? `${videoViewerItem.uploadedByName ?? 'Crew'} · ${formatDate(videoViewerItem.uploadTime)}${videoViewerItem.notes ? ` · ${videoViewerItem.notes}` : ''}`
            : undefined
        }
        maxWidthClassName="max-w-4xl"
        footer={
          videoViewerItem ? (
            <div className="flex w-full flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => downloadMedia(videoViewerItem)}
                className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </button>
              {canManage ? (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(videoViewerItem)
                    setVideoViewerItem(null)
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-500/30 px-2.5 text-xs font-medium text-red-500 hover:bg-[color:var(--app-danger-soft)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              ) : null}
            </div>
          ) : undefined
        }
      >
        {videoViewerItem ? (
          <div className="flex max-h-[60dvh] items-center justify-center overflow-auto rounded-lg bg-[color:var(--app-bg)] p-2">
            <video src={videoViewerItem.url} controls className="max-h-[56dvh] w-full rounded-lg" />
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
