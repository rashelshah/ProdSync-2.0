import { useQuery } from '@tanstack/react-query'
import { BarChart3, Copy, Link2, UserPlus, X } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { Facts, Heading, Row, SMALL_BUTTON } from '@/modules/post/components/parts'
import { DepartmentTag } from '@/modules/post/components/Tag'
import { money } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { POST_TIER_LABELS, postService, type PostOverview, type PostTeam, type PostTeamMember, type PostTier } from '@/services/post.service'
import { formatDate } from '@/utils'

const NEW_PERSON = 'new'

function usePostTeam(projectId: string) {
  return useQuery(postQueries.team(projectId))
}

/** The link is shown once: the server keeps only a hash of it. */
function InviteLinkModal({ link, onClose }: { link: { link: string; expiresAt: string; who: string } | null; onClose: () => void }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link!.link)
      showSuccess('Link copied.')
    } catch {
      showError('Could not copy. Select the link and copy it yourself.')
    }
  }
  return (
    <AppModal
      open={Boolean(link)}
      onClose={onClose}
      title="Invite link ready"
      subtitle={link ? `For ${link.who}. Works once, until ${formatDate(link.expiresAt)}.` : undefined}
      disableBackdropClose
      footer={<button type="button" className={FORM_BTN_PRIMARY} onClick={onClose}>Done</button>}
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <input readOnly aria-label="Invite link" className={FORM_INPUT_CLASS} value={link?.link ?? ''} onFocus={event => event.target.select()} />
          <button type="button" className={FORM_BTN_SECONDARY} onClick={() => void copy()}><Copy className="h-4 w-4" aria-hidden="true" />Copy</button>
        </div>
        <p className="text-[12.5px] text-[color:var(--app-muted)]">
          Send it to one person only. Whoever opens it gets this access, and it can't be shown again after you close this.
        </p>
      </div>
    </AppModal>
  )
}

function PendingInvites({ invites, busy, onCancel }: { invites: PostTeam['invites']; busy: boolean; onCancel: (id: string) => void }) {
  if (invites.length === 0) return null
  return (
    <div className="space-y-1">
      <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">Links not used yet</h3>
      <div className="divide-y divide-[color:var(--app-hairline)]">
        {invites.map(invite => (
          <Row key={invite.id} title={invite.vendorName ?? invite.title} note={`${invite.vendorName ? `${invite.title} · ` : ''}Expires ${formatDate(invite.expiresAt)}`}>
            <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => onCancel(invite.id)}><X className="h-3.5 w-3.5" aria-hidden="true" />Cancel link</button>
          </Row>
        ))}
      </div>
    </div>
  )
}

function RemovePersonModal({ person, busy, onClose, onConfirm }: { person: PostTeamMember | null; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <ConfirmAppModal
      open={Boolean(person)}
      title={`Remove ${person?.name ?? ''}?`}
      message="They lose Post Production access straight away. If they also work on the shoot, that role stays."
      confirmLabel="Remove"
      isSubmitting={busy}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  )
}

export function TeamTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const team = usePostTeam(projectId)
  const { run, busy } = usePostAction(projectId)
  const [adding, setAdding] = useState<{ role: string; person: string } | null>(null)
  const [link, setLink] = useState<{ link: string; expiresAt: string; who: string } | null>(null)
  const [removing, setRemoving] = useState<PostTeamMember | null>(null)

  if (team.isLoading) return <LoadingState message="Loading the team..." />
  if (!team.data) return <ErrorState message={resolveErrorMessage(team.error)} retry={() => void team.refetch()} />

  const { members, candidates, invites } = team.data
  const roles = overview.assignableRoles.filter(role => role.tier !== 'vendor')
  const role = roles.find(item => item.key === adding?.role)
  const staff = members.filter(member => member.tier !== 'vendor')
  const tiers = (Object.keys(POST_TIER_LABELS) as PostTier[]).filter(tier => staff.some(member => member.tier === tier))

  const submit = () => {
    if (!adding || !role) return
    if (adding.person !== NEW_PERSON) {
      run(() => postService.assign(projectId, adding.person, role.key), 'Added to Post Production.', () => setAdding(null))
      return
    }
    run(async () => {
      const invite = await postService.invite(projectId, role.key)
      setLink({ ...invite, who: role.title })
    }, undefined, () => setAdding(null))
  }

  return (
    <section className="space-y-6">
      <Heading
        title="Post team"
        note={overview.me.tier === 'dept_head' ? 'You run the crew of your own department.' : 'Everyone in-house, and outside executives and auditors.'}
      >
        {roles.length > 0 ? (
          <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding({ role: '', person: NEW_PERSON })}><UserPlus className="h-4 w-4" aria-hidden="true" />Add person</button>
        ) : null}
      </Heading>

      {tiers.map(tier => (
        <div key={tier} className="space-y-1">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">{POST_TIER_LABELS[tier]}</h3>
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {staff.filter(member => member.tier === tier).map(member => (
              <Row
                key={member.userId}
                title={<>{member.name}{member.isYou ? ' (you)' : ''}<DepartmentTag department={member.department} />{member.external ? <StatusBadge variant="info" label="External" /> : null}</>}
                note={member.title}
              >
                {member.canRemove ? <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setRemoving(member)}>Remove</button> : null}
              </Row>
            ))}
          </div>
        </div>
      ))}

      <PendingInvites
        invites={invites.filter(invite => !invite.vendorId)}
        busy={busy}
        onCancel={id => run(() => postService.cancelInvite(projectId, id), 'Link cancelled.')}
      />

      <AppModal
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title="Add person"
        subtitle="Their role decides what they can see and do."
        isSubmitting={busy}
        footer={
          <>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
            <button type="button" className={FORM_BTN_PRIMARY} disabled={busy || !role} onClick={submit}>
              {busy ? 'Working...' : adding?.person === NEW_PERSON ? 'Create invite link' : 'Add to Post'}
            </button>
          </>
        }
      >
        {adding ? (
          <div className="space-y-4">
            <FormField label="Role" required>
              <AppSelect
                ariaLabel="Role"
                placeholder="Choose a role"
                value={adding.role}
                options={roles.map(item => ({ value: item.key, label: item.title, description: `${POST_TIER_LABELS[item.tier]}${item.external ? ' · External' : ''}` }))}
                onChange={key => setAdding({ role: key, person: roles.find(item => item.key === key)?.external ? NEW_PERSON : adding.person })}
              />
            </FormField>
            <FormField label="Person" required>
              <AppSelect
                ariaLabel="Person"
                value={adding.person}
                disabled={role?.external}
                options={[
                  { value: NEW_PERSON, label: 'Someone new', description: 'You get a private link to send them' },
                  ...candidates.map(person => ({ value: person.userId, label: person.name, description: `Already on this project · ${person.projectRole}` })),
                ]}
                onChange={person => setAdding({ ...adding, person })}
              />
            </FormField>
            {role?.external ? <p className="text-[12.5px] text-[color:var(--app-muted)]">People from outside the production always join with a private link, and see only Post Production.</p> : null}
          </div>
        ) : null}
      </AppModal>

      <InviteLinkModal link={link} onClose={() => setLink(null)} />
      <RemovePersonModal
        person={removing}
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeMember(projectId, removing.userId), `${removing.name} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}

export function VendorsTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const team = usePostTeam(projectId)
  const { run, busy } = usePostAction(projectId)
  const [adding, setAdding] = useState<{ type: string; vendorId: string; name: string } | null>(null)
  const [link, setLink] = useState<{ link: string; expiresAt: string; who: string } | null>(null)
  const [removing, setRemoving] = useState<PostTeamMember | null>(null)
  const [ending, setEnding] = useState<{ id: string; name: string } | null>(null)
  const [summaryVendor, setSummaryVendor] = useState<{ id: string; name: string } | null>(null)

  if (team.isLoading) return <LoadingState message="Loading vendors..." />
  if (!team.data) return <ErrorState message={resolveErrorMessage(team.error)} retry={() => void team.refetch()} />

  const { vendors, members, invites, ledgerVendors } = team.data
  const canManage = Boolean(overview.me.areas.setup?.includes('manage'))
  const types = overview.assignableRoles.filter(role => role.tier === 'vendor')
  const ready = Boolean(adding?.type && (adding.vendorId !== NEW_PERSON || adding.name.trim()))

  return (
    <section className="space-y-6">
      <Heading title="Vendors" note="Each vendor sees only its own work. They never see each other, the budget or the rest of the project.">
        {canManage ? (
          <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding({ type: '', vendorId: NEW_PERSON, name: '' })}><UserPlus className="h-4 w-4" aria-hidden="true" />Add vendor</button>
        ) : null}
      </Heading>

      {vendors.length === 0 ? (
        <EmptyState icon="storefront" title="No vendors yet" description={canManage ? 'Add a VFX house, sound studio or other vendor, then invite its people.' : 'A Post Supervisor adds them.'} />
      ) : (
        <div className="divide-y divide-[color:var(--app-border)]">
          {vendors.map(vendor => {
            const people = members.filter(member => member.vendorId === vendor.id)
            return (
              <div key={vendor.id} className="py-2">
                <Row title={<>{vendor.name}<DepartmentTag department={vendor.department} /></>} note={`${vendor.typeTitle} · ${people.length === 1 ? '1 person' : `${people.length} people`}`}>
                  <button type="button" className={SMALL_BUTTON} onClick={() => setSummaryVendor({ id: vendor.id, name: vendor.name })}>
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />Summary
                  </button>
                  {canManage ? (
                    <>
                      <button
                        type="button"
                        className={SMALL_BUTTON}
                        disabled={busy}
                        onClick={() => run(async () => setLink({ ...(await postService.invite(projectId, vendor.type, vendor.id)), who: vendor.name }))}
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />Invite person
                      </button>
                      <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setEnding(vendor)}>End access</button>
                    </>
                  ) : null}
                </Row>
                {people.map(person => (
                  <div key={person.userId} className="flex items-center justify-between gap-3 py-1.5 pl-6 pr-2 text-[13px] text-[color:var(--app-text-secondary)]">
                    <span className="truncate">{person.name}</span>
                    {person.canRemove ? <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setRemoving(person)}>Remove</button> : null}
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}

      <PendingInvites
        invites={invites.filter(invite => invite.vendorId)}
        busy={busy}
        onCancel={id => run(() => postService.cancelInvite(projectId, id), 'Link cancelled.')}
      />

      <AppModal
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title="Add vendor"
        isSubmitting={busy}
        footer={
          <>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
            <button
              type="button"
              className={FORM_BTN_PRIMARY}
              disabled={busy || !ready}
              onClick={() => adding && run(
                () => postService.addVendor(projectId, { type: adding.type, ...(adding.vendorId === NEW_PERSON ? { name: adding.name.trim() } : { vendorId: adding.vendorId }) }),
                'Vendor added. Invite its people next.',
                () => setAdding(null),
              )}
            >
              {busy ? 'Adding...' : 'Add vendor'}
            </button>
          </>
        }
      >
        {adding ? (
          <div className="space-y-4">
            <FormField label="Kind of work" required>
              <AppSelect ariaLabel="Kind of work" placeholder="Choose" value={adding.type} options={types.map(type => ({ value: type.key, label: type.title }))} onChange={type => setAdding({ ...adding, type })} />
            </FormField>
            {ledgerVendors.length > 0 ? (
              <FormField label="Vendor" required>
                <AppSelect
                  ariaLabel="Vendor"
                  value={adding.vendorId}
                  options={[{ value: NEW_PERSON, label: 'New vendor' }, ...ledgerVendors.map(vendor => ({ value: vendor.id, label: vendor.name, description: 'Already in the vendor ledger' }))]}
                  onChange={vendorId => setAdding({ ...adding, vendorId })}
                />
              </FormField>
            ) : null}
            {adding.vendorId === NEW_PERSON ? (
              <FormField label="Company name" required>
                <input aria-label="Company name" maxLength={160} className={FORM_INPUT_CLASS} value={adding.name} onChange={event => setAdding({ ...adding, name: event.target.value })} />
              </FormField>
            ) : null}
          </div>
        ) : null}
      </AppModal>

      <InviteLinkModal link={link} onClose={() => setLink(null)} />
      <RemovePersonModal
        person={removing}
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeMember(projectId, removing.userId), `${removing.name} removed.`, () => setRemoving(null))}
      />
      <ConfirmAppModal
        open={Boolean(ending)}
        title={`End access for ${ending?.name ?? ''}?`}
        message="All of its people lose access straight away and unused links stop working. Its payment records stay."
        confirmLabel="End access"
        isSubmitting={busy}
        onClose={() => setEnding(null)}
        onConfirm={() => ending && run(() => postService.endVendor(projectId, ending.id), `Access ended for ${ending.name}.`, () => setEnding(null))}
      />
      {summaryVendor ? <VendorSummaryDrawer projectId={projectId} vendor={summaryVendor} onClose={() => setSummaryVendor(null)} /> : null}
    </section>
  )
}

function VendorSummaryDrawer({ projectId, vendor, onClose }: { projectId: string; vendor: { id: string; name: string }; onClose: () => void }) {
  const summary = useQuery({
    queryKey: ['post', projectId, 'vendor-summary', vendor.id],
    queryFn: () => postService.vendorSummary(projectId, vendor.id),
  })
  return (
    <AppDrawer open onClose={onClose} kicker="Vendor 360" title={vendor.name} subtitle={summary.data?.vendor.typeTitle}>
      {summary.isLoading ? (
        <p className="text-[13px] text-[color:var(--app-muted)]">Loading vendor summary...</p>
      ) : summary.isError || !summary.data ? (
        <ErrorState message={resolveErrorMessage(summary.error, 'Could not load vendor summary.')} retry={() => void summary.refetch()} />
      ) : (
        <div className="space-y-6">
          <Facts
            facts={[
              ['Active crew members', String(summary.data.peopleCount)],
              ['Edit & Finishing items', `${summary.data.tasksApprovedCount} of ${summary.data.tasksCount} approved`],
              ['Deliverables', `${summary.data.deliverablesPassedCount} of ${summary.data.deliverablesCount} passed QC`],
              ['Open quote / PO requests', String(summary.data.openOrdersCount)],
              ['Committed on POs', money(summary.data.totalCommitted)],
              ['Total billed', money(summary.data.totalBilled)],
              ['Total paid', money(summary.data.totalPaid)],
            ]}
          />
        </div>
      )}
    </AppDrawer>
  )
}
