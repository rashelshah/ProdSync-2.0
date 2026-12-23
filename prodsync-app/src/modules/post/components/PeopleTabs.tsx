import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Copy, Link2, UserPlus, X } from 'lucide-react'
import { AppDrawer, AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  AnimatedProgressBar,
  CollapsibleSection,
  CompactMoney,
  FilterPill,
  QuietChip,
  RolePill,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { useTablePagination } from '@/modules/post/studioHelpers'
import { DepartmentTag } from '@/modules/post/components/Tag'
import { Row, SearchInput, SectionLabel, SMALL_BUTTON } from '@/modules/post/components/parts'
import {
  POST_TIER_LABELS,
  postService,
  type PostOverview,
  type PostTeam,
  type PostTeamMember,
  type PostTier,
} from '@/services/post.service'

const NEW_PERSON = '__new__'

function usePostTeam(projectId: string) {
  return useQuery(postQueries.team(projectId))
}

function InviteLinkModal({ link, onClose }: { link: { link: string; expiresAt: string; who: string } | null; onClose: () => void }) {
  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.link)
      showSuccess('Invite link copied.')
    } catch {
      showError('Select the link and copy it.')
    }
  }

  return (
    <AppModal
      open={Boolean(link)}
      onClose={onClose}
      title={`Invite link for ${link?.who ?? ''}`}
      subtitle={`Expires ${link?.expiresAt ? new Date(link.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'soon'}`}
      footer={<button type="button" className={FORM_BTN_PRIMARY} onClick={onClose}>Done</button>}
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <input readOnly aria-label="Invite link" className={FORM_INPUT_CLASS} value={link?.link ?? ''} onFocus={e => e.target.select()} />
          <button type="button" className={FORM_BTN_SECONDARY} onClick={() => void copy()}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copy
          </button>
        </div>
        <p className="text-[12.5px] text-[color:var(--app-muted)]">
          Send to one recipient. This invite link is shown only once.
        </p>
      </div>
    </AppModal>
  )
}

function PendingInvitesCollapsible({ invites, busy, onCancel }: { invites: PostTeam['invites']; busy: boolean; onCancel: (id: string) => void }) {
  if (invites.length === 0) return null
  return (
    <CollapsibleSection title="Pending Invites" count={invites.length} defaultOpen={false}>
      <TaperedDivider />
      <div className="divide-y divide-[color:var(--app-hairline)]">
        {invites.map(invite => (
          <Row
            key={invite.id}
            title={invite.vendorName ?? invite.title}
            note={
              <span className="inline-flex items-center gap-1.5">
                {invite.vendorName ? <span>{invite.title} ·</span> : null}
                <span>Expires <TargetDateText date={invite.expiresAt} /></span>
              </span>
            }
          >
            <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => onCancel(invite.id)}>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </button>
          </Row>
        ))}
      </div>
    </CollapsibleSection>
  )
}

export function TeamTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const team = usePostTeam(projectId)
  const { run, busy } = usePostAction(projectId)
  const [adding, setAdding] = useState<{ role: string; person: string } | null>(null)
  const [link, setLink] = useState<{ link: string; expiresAt: string; who: string } | null>(null)
  const [removing, setRemoving] = useState<PostTeamMember | null>(null)

  const staff = useMemo(() => (team.data?.members ?? []).filter(m => m.tier !== 'vendor'), [team.data?.members])
  const pagination = useTablePagination(staff, `post:team:staff:${projectId}`)

  if (team.isLoading) return <LoadingState message="Loading Post Team..." />
  if (!team.data) return <ErrorState message={resolveErrorMessage(team.error)} retry={() => void team.refetch()} />

  const { candidates, invites } = team.data
  const roles = overview.assignableRoles.filter(r => r.tier !== 'vendor')
  const role = roles.find(item => item.key === adding?.role)
  const tiers = (Object.keys(POST_TIER_LABELS) as PostTier[]).filter(t => pagination.pagedItems.some(m => m.tier === t))
  const totalInTier = (tier: PostTier) => staff.filter(m => m.tier === tier).length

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
          Post Team ({staff.length})
        </h2>
        {roles.length > 0 ? (
          <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding({ role: '', person: NEW_PERSON })}>
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Add Person
          </button>
        ) : null}
      </div>

      {staff.length === 0 ? (
        <EmptyState icon="group" title="No team members in Post" description="Assign project members or generate single-use invite links." />
      ) : (
        <div className="space-y-6">
          {tiers.map(tier => {
            const membersInTier = pagination.pagedItems.filter(m => m.tier === tier)
            return (
              <div key={tier} className="space-y-1.5">
                <h3 className="px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {POST_TIER_LABELS[tier]} · {totalInTier(tier)}
                </h3>
                <TaperedDivider />
                <div className="divide-y divide-[color:var(--app-hairline)]">
                  {membersInTier.map(member => (
                    <Row
                      key={member.userId}
                      title={
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{member.name}{member.isYou ? ' (you)' : ''}</span>
                          <RolePill title={member.title} external={member.external} />
                          <DepartmentTag department={member.department} />
                        </span>
                      }
                    >
                      {member.canRemove ? (
                        <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setRemoving(member)}>
                          Remove
                        </button>
                      ) : null}
                    </Row>
                  ))}
                </div>
              </div>
            )
          })}
          <pagination.PaginationFooter itemLabel="members" />
        </div>
      )}

      <PendingInvitesCollapsible
        invites={invites.filter(i => !i.vendorId)}
        busy={busy}
        onCancel={id => run(() => postService.cancelInvite(projectId, id), 'Invite cancelled.')}
      />

      <AppModal
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title="Add Person to Post"
        isSubmitting={busy}
        footer={
          <>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
            <button type="button" className={FORM_BTN_PRIMARY} disabled={busy || !role} onClick={submit}>
              {adding?.person === NEW_PERSON ? 'Create invite link' : 'Assign'}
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
                  { value: NEW_PERSON, label: 'Someone new (invite link)' },
                  ...candidates.map(p => ({ value: p.userId, label: p.name, description: p.projectRole })),
                ]}
                onChange={person => setAdding({ ...adding, person })}
              />
            </FormField>
          </div>
        ) : null}
      </AppModal>

      <InviteLinkModal link={link} onClose={() => setLink(null)} />
      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message="They lose Post Production access immediately."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeMember(projectId, removing.userId), `${removing.name} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}

const VENDOR_SPECIALTIES = [
  { key: 'vfx', label: 'VFX', match: ['vfx'] },
  { key: 'sound', label: 'Sound', match: ['sound', 'audio'] },
  { key: 'di', label: 'DI', match: ['di', 'color', 'grad'] },
  { key: 'music', label: 'Music', match: ['music'] },
  { key: 'subtitling', label: 'Subtitling', match: ['subtitl', 'loc'] },
  { key: 'outdoor', label: 'Outdoor', match: ['outdoor', 'shoot', 'camera'] },
] as const

function vendorMatchesSpecialty(v: { department?: string | null; typeTitle?: string | null }, key: string) {
  const spec = VENDOR_SPECIALTIES.find(s => s.key === key)
  if (!spec) return true
  const hay = `${v.department ?? ''} ${v.typeTitle ?? ''}`.toLowerCase()
  return spec.match.some(m => hay.includes(m))
}

export function VendorsTab({ projectId, overview }: { projectId: string; overview: PostOverview }) {
  const team = usePostTeam(projectId)
  const { run, busy } = usePostAction(projectId)
  const [search, setSearch] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [adding, setAdding] = useState<{ type: string; vendorId: string; name: string } | null>(null)
  const [link, setLink] = useState<{ link: string; expiresAt: string; who: string } | null>(null)
  const [removing, setRemoving] = useState<PostTeamMember | null>(null)
  const [ending, setEnding] = useState<{ id: string; name: string } | null>(null)
  const [summaryVendor, setSummaryVendor] = useState<{ id: string; name: string } | null>(null)

  const vendors = useMemo(() => team.data?.vendors ?? [], [team.data?.vendors])
  const teamMembers = useMemo(() => team.data?.members ?? [], [team.data?.members])
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return vendors.filter(v => {
      if (specialty && !vendorMatchesSpecialty(v, specialty)) return false
      if (!q) return true
      const vendorMembers = teamMembers.filter(m => m.vendorId === v.id).map(m => m.name)
      return [v.name, v.typeTitle, v.department ?? '', ...vendorMembers].some(val => val.toLowerCase().includes(q))
    })
  }, [vendors, teamMembers, specialty, search])
  const pagination = useTablePagination(filtered, `post:team:vendors:${projectId}`, `${specialty}:${search}`)

  if (team.isLoading) return <LoadingState message="Loading vendors..." />
  if (!team.data) return <ErrorState message={resolveErrorMessage(team.error)} retry={() => void team.refetch()} />

  const { members, invites, ledgerVendors } = team.data
  const canManage = Boolean(overview.me.areas.setup?.includes('manage'))
  const types = overview.assignableRoles.filter(r => r.tier === 'vendor')
  const ready = Boolean(adding?.type && (adding.vendorId !== NEW_PERSON || adding.name.trim()))

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            Post Vendors ({vendors.length})
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search vendor, specialty, member..." onSearch={setSearch} className="sm:w-64" />
          {canManage ? (
            <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding({ type: '', vendorId: NEW_PERSON, name: '' })}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add Vendor
            </button>
          ) : null}
        </div>
      </div>

      {vendors.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={specialty === ''} label="All" count={vendors.length} onClick={() => setSpecialty('')} />
          {VENDOR_SPECIALTIES.map(spec => {
            const count = vendors.filter(v => vendorMatchesSpecialty(v, spec.key)).length
            return (
              <FilterPill
                key={spec.key}
                active={specialty === spec.key}
                label={spec.label}
                count={count}
                onClick={() => setSpecialty(specialty === spec.key ? '' : spec.key)}
              />
            )
          })}
        </div>
      ) : null}

      {vendors.length === 0 ? (
        <EmptyState icon="storefront" title="No vendors added" description="Add VFX houses, grading labs, sound studios, or subtitling partners." />
      ) : filtered.length === 0 ? (
        <EmptyState icon="storefront" title="No matching vendors" description="Try another search query or specialty filter." />
      ) : (
        <div className="space-y-4">
          <TaperedDivider />
          <div className="divide-y divide-[color:var(--app-hairline)]">
            {pagination.pagedItems.map(vendor => {
              const people = members.filter(m => m.vendorId === vendor.id)
              return (
                <div key={vendor.id} className="py-1.5">
                  <Row
                    onClick={() => setSummaryVendor({ id: vendor.id, name: vendor.name })}
                    title={
                      <span className="flex flex-wrap items-center gap-2">
                        <span>{vendor.name}</span>
                        <DepartmentTag department={vendor.department} />
                        {vendor.typeTitle ? (
                          <span className="text-[11.5px] font-normal text-[color:var(--app-muted)]">{vendor.typeTitle}</span>
                        ) : null}
                      </span>
                    }
                    note={`${people.length} active ${people.length === 1 ? 'member' : 'members'}`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5" onClick={e => e.stopPropagation()}>
                      <button type="button" className={SMALL_BUTTON} onClick={() => setSummaryVendor({ id: vendor.id, name: vendor.name })}>
                        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                        360° Summary
                      </button>
                      {canManage ? (
                        <>
                          <button
                            type="button"
                            className={SMALL_BUTTON}
                            disabled={busy}
                            onClick={() => run(async () => setLink({ ...(await postService.invite(projectId, vendor.type, vendor.id)), who: vendor.name }))}
                          >
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Invite
                          </button>
                          <button
                            type="button"
                            className={`${SMALL_BUTTON} hover:!border-rose-500/40 hover:!bg-rose-500/10 hover:!text-rose-600 dark:hover:!text-rose-400`}
                            disabled={busy}
                            onClick={() => setEnding(vendor)}
                          >
                            End access
                          </button>
                        </>
                      ) : null}
                    </div>
                  </Row>
                  {people.map(person => (
                    <div key={person.userId} className="flex items-center justify-between gap-3 py-1.5 pl-6 pr-2.5 text-[12.5px] text-[color:var(--app-text-secondary)]">
                      <span className="truncate">{person.name}</span>
                      {person.canRemove ? (
                        <button type="button" className={SMALL_BUTTON} disabled={busy} onClick={() => setRemoving(person)}>Remove</button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
          <pagination.PaginationFooter itemLabel="vendors" />
        </div>
      )}

      <PendingInvitesCollapsible
        invites={invites.filter(i => Boolean(i.vendorId))}
        busy={busy}
        onCancel={id => run(() => postService.cancelInvite(projectId, id), 'Invite cancelled.')}
      />

      {summaryVendor ? (
        <VendorSummaryDrawer
          key={summaryVendor.id}
          projectId={projectId}
          vendorId={summaryVendor.id}
          vendorName={summaryVendor.name}
          onClose={() => setSummaryVendor(null)}
        />
      ) : null}

      <AppModal
        open={Boolean(adding)}
        onClose={() => setAdding(null)}
        title="Add Vendor"
        isSubmitting={busy}
        footer={
          <>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
            <button
              type="button"
              className={FORM_BTN_PRIMARY}
              disabled={busy || !ready}
              onClick={() => adding && run(() => postService.addVendor(projectId, {
                type: adding.type,
                ...(adding.vendorId === NEW_PERSON ? { name: adding.name.trim() } : { vendorId: adding.vendorId }),
              }), 'Vendor added.', () => setAdding(null))}
            >
              Add vendor
            </button>
          </>
        }
      >
        {adding ? (
          <div className="space-y-4">
            <FormField label="Specialty" required>
              <AppSelect ariaLabel="Specialty" value={adding.type} options={types.map(t => ({ value: t.key, label: t.title }))} onChange={type => setAdding({ ...adding, type })} />
            </FormField>
            {ledgerVendors.length > 0 ? (
              <FormField label="Vendor">
                <AppSelect
                  ariaLabel="Vendor"
                  value={adding.vendorId}
                  options={[{ value: NEW_PERSON, label: 'New vendor' }, ...ledgerVendors.map(v => ({ value: v.id, label: v.name }))]}
                  onChange={vendorId => setAdding({ ...adding, vendorId })}
                />
              </FormField>
            ) : null}
            {adding.vendorId === NEW_PERSON ? (
              <FormField label="Vendor studio name" required>
                <input aria-label="Vendor studio name" required maxLength={160} className={FORM_INPUT_CLASS} value={adding.name} onChange={e => setAdding({ ...adding, name: e.target.value })} />
              </FormField>
            ) : null}
          </div>
        ) : null}
      </AppModal>

      <InviteLinkModal link={link} onClose={() => setLink(null)} />
      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing?.name ?? ''}?`}
        message="This removes the vendor user's access."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeMember(projectId, removing.userId), `${removing.name} removed.`, () => setRemoving(null))}
      />
      <ConfirmAppModal
        open={Boolean(ending)}
        title={`End Post access for ${ending?.name ?? ''}?`}
        message="Their members lose access and unused links cancel. Past records stay intact."
        confirmLabel="End access"
        isSubmitting={busy}
        onClose={() => setEnding(null)}
        onConfirm={() => ending && run(() => postService.endVendor(projectId, ending.id), `${ending.name} removed from Post.`, () => setEnding(null))}
      />
    </section>
  )
}

function VendorSummaryDrawer({
  projectId,
  vendorId,
  vendorName,
  onClose,
}: {
  projectId: string
  vendorId: string
  vendorName: string
  onClose: () => void
}) {
  const summaryQ = useQuery(postQueries.vendorSummary(projectId, vendorId))
  const s = summaryQ.data
  const tasksPct = s && s.tasksCount > 0 ? Math.round((s.tasksApprovedCount / s.tasksCount) * 100) : 0
  const delivPct = s && s.deliverablesCount > 0 ? Math.round((s.deliverablesPassedCount / s.deliverablesCount) * 100) : 0

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker="Vendor 360°"
      title={vendorName}
      subtitle={s?.vendor.typeTitle}
      headerMeta={
        s ? (
          <div className="flex flex-wrap items-center gap-2">
            <DepartmentTag department={s.vendor.department} />
            <QuietChip label={`${s.peopleCount} active ${s.peopleCount === 1 ? 'member' : 'members'}`} />
          </div>
        ) : undefined
      }
      footer={
        <div className="flex w-full justify-end">
          <button type="button" className={FORM_BTN_SECONDARY} onClick={onClose}>
            Close
          </button>
        </div>
      }
    >
      {summaryQ.isLoading ? <LoadingState message="Loading vendor summary..." /> : !s ? (
        <ErrorState message={resolveErrorMessage(summaryQ.error)} retry={() => void summaryQ.refetch()} />
      ) : (
        <div className="space-y-6">
          <section className="space-y-3">
            <SectionLabel>Work Progress</SectionLabel>
            <div className="space-y-2">
              <div className="flex justify-between text-[12.5px]">
                <span className="font-medium text-[color:var(--app-text)]">Edit & Finishing</span>
                <span className="tabular-nums text-[color:var(--app-muted)]">{s.tasksApprovedCount}/{s.tasksCount} approved ({tasksPct}%)</span>
              </div>
              <AnimatedProgressBar percent={tasksPct} tone="emerald" />
            </div>
            <div className="space-y-2 pt-1">
              <div className="flex justify-between text-[12.5px]">
                <span className="font-medium text-[color:var(--app-text)]">Deliverables QC</span>
                <span className="tabular-nums text-[color:var(--app-muted)]">{s.deliverablesPassedCount}/{s.deliverablesCount} passed ({delivPct}%)</span>
              </div>
              <AnimatedProgressBar percent={delivPct} tone="accent" />
            </div>
          </section>

          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Financial Standing</SectionLabel>
            <div className="grid grid-cols-2 gap-4 pt-1">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Open POs</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-[color:var(--app-text)]">{s.openOrdersCount}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Committed</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-[color:var(--app-text)]"><CompactMoney amount={s.totalCommitted} /></p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Total Billed</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-[color:var(--app-text)]"><CompactMoney amount={s.totalBilled} /></p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-[color:var(--app-muted)]">Total Paid</p>
                <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400"><CompactMoney amount={s.totalPaid} /></p>
              </div>
            </div>
          </section>
        </div>
      )}
    </AppDrawer>
  )
}
