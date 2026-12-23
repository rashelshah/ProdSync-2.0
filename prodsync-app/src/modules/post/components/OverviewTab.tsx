import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { AppDrawer } from '@/components/shared/AppModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { ActionButtons, DecisionForm, Facts, FileLocation, Heading, LogLine, Row, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import { awaitsSignature, showDate, today, when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { postDeliveryService, type Milestone, type MilestoneKey, type MilestoneStatus, type SignOff, type SignsAs, type Tally, type UnitProgress } from '@/services/postDelivery.service'

const STATUS: Record<MilestoneStatus, { label: string; variant: 'approved' | 'pending' | 'flagged' | 'idle' }> = {
  signed: { label: 'Signed off', variant: 'approved' },
  ready: { label: 'Ready to sign', variant: 'pending' },
  declined: { label: 'Sent back', variant: 'flagged' },
  not_ready: { label: 'Not ready', variant: 'idle' },
}

const isLate = (milestone: Milestone) => Boolean(milestone.targetDate && milestone.targetDate < today() && milestone.status !== 'signed')
/** Signed once, but something it covered is different now. */
const isOutdated = (milestone: Milestone) => milestone.status !== 'signed' && milestone.decision?.decision === 'approved'

export function OverviewTab({ projectId }: { projectId: string }) {
  const progress = useQuery(postQueries.progress(projectId))
  const [open, setOpen] = useState<{ unitId: string; milestone: MilestoneKey } | null>(null)

  if (progress.isLoading) return <LoadingState message="Loading the overview..." />
  if (!progress.data) return <ErrorState message={resolveErrorMessage(progress.error)} retry={() => void progress.refetch()} />
  const { units, unplaced, signsAs } = progress.data
  if (units.length === 0) return <EmptyState icon="movie" title="No episodes or reels yet" description="Progress and sign-offs show up here once the first one is added." />

  const waiting = units.flatMap(unit => unit.milestones.filter(milestone => awaitsSignature(milestone, signsAs)).map(milestone => ({ unit, milestone })))
  const openUnit = units.find(unit => unit.id === open?.unitId)
  const openMilestone = openUnit?.milestones.find(milestone => milestone.milestone === open?.milestone)

  return (
    <section className="space-y-8">
      {signsAs ? (
        <div className="space-y-2">
          <Heading title="Waiting for your sign-off" note={waiting.length > 0 ? 'Everything these depend on is done.' : 'Nothing right now. Items appear here as soon as everything they depend on is done.'} />
          {waiting.length > 0 ? (
            <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-border)]">
              {waiting.map(({ unit, milestone }) => (
                <Row key={`${unit.id} ${milestone.milestone}`} title={milestone.title} note={`${unit.label}. Target: ${showDate(milestone.targetDate)}${isLate(milestone) ? ', overdue' : ''}`}>
                  <button type="button" className={SMALL_BUTTON} aria-label={`Review ${milestone.title}, ${unit.label}`} onClick={() => setOpen({ unitId: unit.id, milestone: milestone.milestone })}>Review</button>
                </Row>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-5">
        <Heading title="Progress" note="Each milestone needs the one before it. A change after a sign-off means signing again." />
        {unplaced > 0 ? <p className="rounded-lg border border-[color:var(--app-border)] px-3 py-2 text-[13px] text-[color:var(--app-text)]">{unplaced === 1 ? '1 unfinished pipeline item belongs' : `${unplaced} unfinished pipeline items belong`} to no episode or reel, so {unplaced === 1 ? 'it holds' : 'they hold'} back no milestone.{signsAs ? '' : ' Set the episode in Pipeline.'}</p> : null}
        {units.map(unit => <UnitCard key={unit.id} unit={unit} onOpen={milestone => setOpen({ unitId: unit.id, milestone })} />)}
      </div>

      {openUnit && openMilestone ? <MilestoneDrawer key={`${openUnit.id} ${openMilestone.milestone}`} projectId={projectId} unit={openUnit} milestone={openMilestone} signsAs={signsAs} onClose={() => setOpen(null)} /> : null}
    </section>
  )
}

function Bar({ label, tally, done }: { label: string; tally: Tally; done: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between gap-2 text-[12px]"><span className="text-[color:var(--app-text-secondary)]">{label}</span><span className="tabular-nums text-[color:var(--app-muted)]">{tally.total === 0 ? 'None yet' : `${tally.done} of ${tally.total} ${done}`}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${tally.total ? (tally.done / tally.total) * 100 : 0}%` }} /></div>
    </div>
  )
}

function UnitCard({ unit, onOpen }: { unit: UnitProgress; onOpen: (milestone: MilestoneKey) => void }) {
  return (
    <article className="space-y-4 border-t border-[color:var(--app-border)] pt-4">
      <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">{unit.label}</h3>
      <div className="grid gap-3 md:grid-cols-3">
        {unit.milestones.map(milestone => (
          <button key={milestone.milestone} type="button" aria-label={`${milestone.title}, ${unit.label}: ${STATUS[milestone.status].label}`} onClick={() => onOpen(milestone.milestone)} className="flex flex-col items-start gap-1.5 rounded-lg border border-[color:var(--app-border)] p-3 text-left transition-colors hover:bg-[color:var(--app-surface-muted)]">
            <span className="flex w-full flex-wrap items-center justify-between gap-2"><span className="text-[13px] font-semibold text-[color:var(--app-text)]">{milestone.title}</span><StatusBadge {...STATUS[milestone.status]} /></span>
            <span className={`text-[12px] ${isLate(milestone) ? 'font-medium text-red-600 dark:text-red-400' : 'text-[color:var(--app-muted)]'}`}>Target: {showDate(milestone.targetDate)}{isLate(milestone) ? ', overdue' : ''}</span>
            {isOutdated(milestone) ? <span className="text-[12px] text-[color:var(--app-text-secondary)]">Signed before, but changed since</span>
              : milestone.blockers[0] ? <span className="text-[12px] text-[color:var(--app-text-secondary)]">{milestone.blockers[0]}{milestone.blockers.length > 1 ? ` and ${milestone.blockers.length - 1} more` : ''}</span> : null}
          </button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Bar label="Pipeline" tally={unit.pipeline} done="approved" />
        <Bar label="Deliverables" tally={unit.deliverables} done="passed QC" />
        <Bar label="Clearances" tally={unit.clearances} done="cleared" />
      </div>
      {unit.screeners.length > 0 ? (
        <div className="space-y-1">
          <SectionLabel>Latest cuts</SectionLabel>
          {unit.screeners.map(cut => (
            <div key={cut.code} className="text-[13px] text-[color:var(--app-text)]">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-medium">{cut.code}, version {cut.version}</span><StatusBadge variant={cut.approved ? 'approved' : 'pending'} label={cut.approved ? 'Approved' : 'Not approved yet'} /><span className="text-[color:var(--app-muted)]">{when(cut.at)}</span></p>
              <FileLocation link={cut.link} checksum={null} />
            </div>
          ))}
        </div>
      ) : null}
    </article>
  )
}

function Decision({ title, decision }: { title: string; decision: SignOff | null }) {
  if (!decision) return <LogLine title={title} note="Not signed yet." />
  return (
    <LogLine title={<>{title}<StatusBadge variant={decision.decision === 'declined' ? 'flagged' : decision.current ? 'approved' : 'idle'} label={decision.decision === 'declined' ? 'Sent back' : decision.current ? 'Signed off' : 'Out of date'} /></>} note={`${decision.by}, ${decision.role}. ${when(decision.at)}`}>
      {decision.note ? <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{decision.note}</p> : null}
    </LogLine>
  )
}

function MilestoneDrawer({ projectId, unit, milestone, signsAs, onClose }: { projectId: string; unit: UnitProgress; milestone: Milestone; signsAs: SignsAs; onClose: () => void }) {
  const [action, setAction] = useState<SignOff['decision'] | null>(null)
  const { run, busy } = usePostAction(projectId)
  const signed = signsAs === 'network' ? Boolean(milestone.network?.current && milestone.network.decision === 'approved') : milestone.status === 'signed'
  const actions: Array<[SignOff['decision'], string]> = !signsAs ? [] : [
    ...(milestone.blockers.length === 0 && !signed ? [['approved', 'Sign off'] as [SignOff['decision'], string]] : []),
    ...(milestone.blockers.length === 0 || signed ? [['declined', signed ? 'Withdraw sign-off' : 'Send back'] as [SignOff['decision'], string]] : []),
  ]
  return (
    <AppDrawer open onClose={onClose} kicker={unit.label} title={milestone.title} isSubmitting={busy}>
      <div className="space-y-6">
        <StatusBadge {...STATUS[milestone.status]} />
        <Facts facts={[['Target', `${showDate(milestone.targetDate)}${isLate(milestone) ? ' (overdue)' : ''}`]]} />
        {milestone.blockers.length > 0 ? (
          <section className="space-y-1.5">
            <SectionLabel>What is left</SectionLabel>
            <ul className="list-disc space-y-1 pl-5 text-[13.5px] text-[color:var(--app-text)]">{milestone.blockers.map(text => <li key={text}>{text}</li>)}</ul>
          </section>
        ) : null}
        {isOutdated(milestone) ? <p className="text-[13px] text-[color:var(--app-text)]">This was signed off, but something it covers has changed since. It has to be signed again.</p> : null}
        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={action} onPick={setAction} />
            {action ? (
              <DecisionForm
                key={action}
                seen={`${milestone.state} ${signed}`}
                label={action === 'approved' ? `Sign off ${milestone.title}` : signed ? 'Withdraw' : 'Send back'}
                noteLabel={action === 'approved' ? 'Note' : 'What needs to change?'}
                noteRequired={action === 'declined'}
                busy={busy}
                onDone={() => setAction(null)}
                onSubmit={note => run(() => postDeliveryService.sign(projectId, unit.id, milestone, action, note), action === 'approved' ? `${milestone.title} signed off.` : `${milestone.title} sent back.`, () => setAction(null))}
              />
            ) : null}
          </div>
        ) : null}
        <section className="space-y-2">
          <SectionLabel>Latest decisions</SectionLabel>
          <ol className="space-y-3"><Decision title="Production" decision={milestone.decision} /><Decision title="Network" decision={milestone.network} /></ol>
        </section>
      </div>
    </AppDrawer>
  )
}
