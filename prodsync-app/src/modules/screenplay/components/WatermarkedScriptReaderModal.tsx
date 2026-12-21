import { useQuery } from '@tanstack/react-query'
import { Download, Loader2, Lock } from 'lucide-react'
import { useState } from 'react'
import { AppModal } from '@/components/shared/AppModal'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { resolveErrorMessage, showError } from '@/lib/toast'
import {
  REVISION_COLOR_META,
  formatSceneShortCode,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'

interface WatermarkedScriptReaderModalProps {
  open: boolean
  projectId: string | null
  scriptId: string | null
  onClose: () => void
}

export function WatermarkedScriptReaderModal({
  open,
  projectId,
  scriptId,
  onClose,
}: WatermarkedScriptReaderModalProps) {
  const [downloading, setDownloading] = useState(false)

  const readerQuery = useQuery({
    queryKey: ['screenplay-script-read', projectId ?? 'none', scriptId ?? 'none'],
    queryFn: () => screenplayService.readScript(projectId!, scriptId!),
    enabled: Boolean(open && projectId && scriptId),
    staleTime: 30_000,
  })

  const data = readerQuery.data
  const colorMeta = data ? REVISION_COLOR_META[data.script.revisionColor] : null
  const watermarkStamp = data
    ? `${data.watermark.fullName}${data.watermark.email ? ` · ${data.watermark.email}` : ''} · ${new Date(data.watermark.viewedAt).toLocaleString()}`
    : ''

  const handleDownload = async () => {
    if (!projectId || !scriptId || downloading) return
    setDownloading(true)
    try {
      const { signedUrl } = await screenplayService.getScriptDownloadUrl(projectId, scriptId)
      window.open(signedUrl, '_blank', 'noopener,noreferrer')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not generate a download link right now.'))
    } finally {
      setDownloading(false)
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Watermarked Script Reader"
      title={data ? `${data.script.title} (${data.script.draftLabel})` : 'Loading Script...'}
      subtitle={
        data
          ? `${colorMeta?.label ?? ''} · ${data.scenes.length} scenes · Confidential project copy`
          : 'Decrypting script content securely in memory'
      }
      maxWidthClassName="max-w-4xl"
      footer={
        <>
          {data ? (
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={downloading}
              className={FORM_BTN_SECONDARY}
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{downloading ? 'Preparing link...' : 'Download Original'}</span>
            </button>
          ) : null}
          <button type="button" onClick={onClose} className={FORM_BTN_SECONDARY}>
            Close Reader
          </button>
        </>
      }
    >
      {readerQuery.isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-[13px] text-[color:var(--app-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--app-accent)]" aria-hidden="true" />
          <span>Decrypting screenplay revision...</span>
        </div>
      ) : null}

      {readerQuery.isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-[13px] text-red-700 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300">
          {resolveErrorMessage(readerQuery.error, 'Could not open this screenplay revision.')}
        </div>
      ) : null}

      {data ? (
        <div className="relative overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-5 sm:p-8 select-none">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 grid grid-cols-2 gap-12 overflow-hidden p-8 opacity-[0.065] dark:opacity-[0.09]"
          >
            {Array.from({ length: 10 }, (_, idx) => (
              <div
                key={idx}
                className="flex -rotate-12 items-center justify-center text-center text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-text)]"
              >
                {watermarkStamp}
              </div>
            ))}
          </div>

          <div className="relative z-10 mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--app-hairline)] pb-3 text-[11.5px] text-[color:var(--app-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tracked viewer: {watermarkStamp}</span>
            </span>
            {data.script.isLocked ? (
              <span className="rounded-full bg-[color:var(--app-surface-muted)] px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--app-text)]">
                Locked Draft
              </span>
            ) : null}
          </div>

          <div className="relative z-10 space-y-8 font-mono text-[13px] leading-7 text-[color:var(--app-text)]">
            {data.scenes.length === 0 ? (
              <p className="font-sans text-[13px] text-[color:var(--app-muted)]">
                No extracted scene blocks were found in this draft. You can download the original file above.
              </p>
            ) : (
              data.scenes.map(scene => (
                <article key={scene.id} className="space-y-2 border-b border-[color:var(--app-hairline)] pb-6 last:border-b-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="font-semibold uppercase tracking-wide text-[color:var(--app-text)]">
                      {formatSceneShortCode(scene.sceneNumber)} · {scene.slugline}
                    </h3>
                    <span className="font-sans text-[11px] text-[color:var(--app-muted)]">
                      {scene.characters.slice(0, 4).join(', ')}
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-6 text-[color:var(--app-text-secondary)]">
                    {scene.body || scene.synopsis || 'No dialogue or action text logged for this scene.'}
                  </pre>
                </article>
              ))
            )}
          </div>
        </div>
      ) : null}
    </AppModal>
  )
}
