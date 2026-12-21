import { ArrowLeft, Clapperboard, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { formatSceneOptionLabel } from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'

interface ScreenplayFilterBannerProps {
  projectId: string | null | undefined
  sceneId: string | null
  fromScreenplay?: boolean
  onClearSceneFilter?: () => void
  matchCount?: number
  entityLabel?: string
}

export function ScreenplayFilterBanner({
  projectId,
  sceneId,
  fromScreenplay = false,
  onClearSceneFilter,
  matchCount,
  entityLabel = 'records',
}: ScreenplayFilterBannerProps) {
  const scenesQuery = useQuery({
    queryKey: ['screenplay-scenes', projectId ?? 'none'],
    queryFn: () => screenplayService.listScenes(projectId!),
    enabled: Boolean(projectId && (sceneId || fromScreenplay)),
    staleTime: 60_000,
    retry: 1,
  })

  if (!sceneId && !fromScreenplay) {
    return null
  }

  const matchedScene = sceneId
    ? scenesQuery.data?.scenes.find(scene => scene.id === sceneId) ?? null
    : null
  const label = matchedScene ? formatSceneOptionLabel(matchedScene) : sceneId ? 'Selected scene' : ''
  const backPath = projectId
    ? `/projects/${projectId}/screenplay${sceneId ? `?tab=scenes&scene=${encodeURIComponent(sceneId)}` : ''}`
    : '/screenplay'

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] px-3.5 py-2.5 text-[12.5px]">
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        {fromScreenplay ? (
          <Link
            to={backPath}
            className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-2.5 py-1 text-[12px] font-medium text-[color:var(--app-text)] transition-colors hover:border-[color:var(--app-accent)] hover:text-[color:var(--app-accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Screenplay</span>
          </Link>
        ) : null}

        {sceneId ? (
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[color:var(--app-text-secondary)]">
            <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]" aria-hidden="true" />
            <span className="truncate">
              Filtered to <strong className="font-semibold text-[color:var(--app-text)]">{label}</strong>
              {typeof matchCount === 'number' ? ` (${matchCount} ${entityLabel})` : ''}
            </span>
          </span>
        ) : null}
      </div>

      {sceneId && onClearSceneFilter ? (
        <button
          type="button"
          onClick={onClearSceneFilter}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
        >
          <X className="h-3 w-3" aria-hidden="true" />
          <span>Show all</span>
        </button>
      ) : null}
    </div>
  )
}
