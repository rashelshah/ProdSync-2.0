import { useMemo, useState } from 'react'
import { Loader2, MessageSquare, Plus, Send } from 'lucide-react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { cn, formatDate } from '@/utils'
import type {
  CreateLocationCommentInput,
  CreateLocationTimelineInput,
  LocationCommentRecord,
  LocationTimelineRecord,
} from '../types'

const TIMELINE_EVENT_TYPE_OPTIONS = [
  { value: 'custom', label: 'Custom Note' },
  { value: 'recce_completed', label: 'Recce Completed' },
  { value: 'permission_submitted', label: 'Permission Submitted' },
  { value: 'permission_approved', label: 'Permission Approved' },
  { value: 'shoot_started', label: 'Shoot Started' },
  { value: 'shoot_completed', label: 'Shoot Completed' },
]

export function LocationHistoryDrawer({
  open,
  onClose,
  projectId,
  locationName,
  timeline,
  comments,
  canManage,
  canComment,
  isCreatingTimeline,
  isCreatingComment,
  onCreateTimeline,
  onCreateComment,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  locationName: string
  timeline: LocationTimelineRecord[]
  comments: LocationCommentRecord[]
  canManage: boolean
  canComment: boolean
  isCreatingTimeline: boolean
  isCreatingComment: boolean
  onCreateTimeline: (values: CreateLocationTimelineInput) => void
  onCreateComment: (values: CreateLocationCommentInput) => void
}) {
  const [filter, setFilter] = useState<'all' | 'milestones' | 'comments'>('all')
  const [eventType, setEventType] = useState('custom')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [commentMessage, setCommentMessage] = useState('')

  const feed = useMemo(() => {
    const milestoneItems = timeline.map((item) => ({
      id: `tl-${item.id}`,
      kind: 'milestone' as const,
      title: item.title,
      body: item.description,
      actor: item.createdByName ?? 'ProdSync',
      badge: item.eventType.replace(/_/g, ' '),
      at: item.eventAt,
      sortTime: new Date(item.eventAt).getTime(),
    }))

    const commentItems = comments.map((item) => ({
      id: `cm-${item.id}`,
      kind: 'comment' as const,
      title: item.userName ?? 'Crew Member',
      body: item.message,
      actor: item.userName ?? 'Crew Member',
      badge: 'comment',
      at: item.createdAt,
      sortTime: new Date(item.createdAt).getTime(),
    }))

    const combined =
      filter === 'milestones'
        ? milestoneItems
        : filter === 'comments'
          ? commentItems
          : [...milestoneItems, ...commentItems]

    return combined.sort((a, b) => (Number.isNaN(b.sortTime) ? 0 : b.sortTime) - (Number.isNaN(a.sortTime) ? 0 : a.sortTime))
  }, [comments, filter, timeline])

  const handleAddMilestone = () => {
    if (!title.trim()) return
    onCreateTimeline({
      projectId,
      eventType,
      title: title.trim(),
      description: description.trim() || undefined,
    })
    setTitle('')
    setDescription('')
  }

  const handleAddComment = () => {
    if (!commentMessage.trim()) return
    onCreateComment({
      projectId,
      message: commentMessage.trim(),
    })
    setCommentMessage('')
  }

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      kicker="AUDIT TRAIL & CREW NOTES"
      title={`${locationName} — History`}
      subtitle="Chronological milestones, status changes, and recce comments."
      maxWidthClassName="max-w-lg"
      footer={
        <button type="button" onClick={onClose} className={FORM_BTN_SECONDARY}>
          Close
        </button>
      }
    >
      <div className="space-y-5">
        {/* Quick Comment Input */}
        {canComment ? (
          <div className="space-y-2">
            <FormField label="Post Crew Note">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentMessage}
                  disabled={isCreatingComment}
                  onChange={(e) => setCommentMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && commentMessage.trim()) {
                      e.preventDefault()
                      handleAddComment()
                    }
                  }}
                  placeholder="Share generator notes, parking access, sun angle..."
                  className={FORM_INPUT_CLASS}
                />
                <button
                  type="button"
                  disabled={isCreatingComment || !commentMessage.trim()}
                  onClick={handleAddComment}
                  className={cn(FORM_BTN_PRIMARY, 'px-3')}
                  aria-label="Send comment"
                >
                  {isCreatingComment ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </FormField>
          </div>
        ) : null}

        {/* Optional Log Milestone */}
        {canManage ? (
          <div className="space-y-2.5 border-y border-[color:var(--app-hairline)] py-3.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Log Milestone
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <AppSelect
                size="sm"
                value={eventType}
                onChange={setEventType}
                ariaLabel="Milestone event type"
                options={TIMELINE_EVENT_TYPE_OPTIONS}
              />
              <input
                type="text"
                value={title}
                disabled={isCreatingTimeline}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Milestone title..."
                className={cn(FORM_INPUT_CLASS, 'h-8 text-[12.5px]')}
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={description}
                disabled={isCreatingTimeline}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional note or context"
                className={cn(FORM_INPUT_CLASS, 'h-8 text-[12.5px]')}
              />
              <button
                type="button"
                disabled={isCreatingTimeline || !title.trim()}
                onClick={handleAddMilestone}
                className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-xs')}
              >
                {isCreatingTimeline ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                <span>Add</span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Filter Switcher */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
            {(['all', 'milestones', 'comments'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[11.5px] font-medium capitalize transition-colors',
                  filter === tab
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {tab}
              </button>
            ))}
          </div>
          <span className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
            {feed.length} {feed.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>

        <TaperedDivider />

        {/* Vertical Timeline List */}
        {feed.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-[color:var(--app-muted)]">
            No history entries recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {feed.map((entry) => (
              <div key={entry.id} className="py-3 first:pt-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {entry.kind === 'comment' ? (
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]" />
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[color:var(--app-accent)]" />
                    )}
                    <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                      {entry.title}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--app-muted)]">
                    {formatDate(entry.at)}
                  </span>
                </div>
                {entry.body ? (
                  <p className="mt-1 pl-4 text-[12.5px] leading-relaxed text-[color:var(--app-text-secondary)]">
                    {entry.body}
                  </p>
                ) : null}
                <p className="mt-1 pl-4 text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">
                  {entry.actor} · {entry.badge}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppDrawer>
  )
}
