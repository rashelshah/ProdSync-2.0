import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { AppModal, ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { showDate } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { postService, type PostUnit } from '@/services/post.service'
import { formatPostUnitTitle, getPostFormatMeta, type ProductionFormat } from '@/utils/postFormats'

const KINDS = [{ value: 'episode', label: 'Episode' }, { value: 'reel', label: 'Reel' }]

export function UnitsTab({ projectId, canManage, productionFormat }: { projectId: string; canManage: boolean; productionFormat?: ProductionFormat }) {
  const formatMeta = getPostFormatMeta(productionFormat)
  const unitName = (unit: PostUnit) => formatPostUnitTitle(unit, productionFormat)
  const dates = [
    ['pictureLockDate', formatMeta.milestones.picture_lock],
    ['finishingDate', formatMeta.milestones.finishing],
    ['deliveryDate', formatMeta.milestones.final_delivery],
  ] as const

  const units = useQuery(postQueries.units(projectId))
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState<PostUnit | null>(null)
  const [original, setOriginal] = useState<PostUnit | null>(null)
  const [removing, setRemoving] = useState<PostUnit | null>(null)

  if (units.isLoading) return <LoadingState message={`Loading ${formatMeta.unitPlural.toLowerCase()}...`} />
  if (!units.data) return <ErrorState message={resolveErrorMessage(units.error)} retry={() => void units.refetch()} />

  const openNew = () => {
    const last = units.data[units.data.length - 1]
    const kind = last?.kind ?? formatMeta.defaultUnitKind
    const number = Math.max(0, ...units.data.filter(unit => unit.kind === kind).map(unit => unit.number)) + 1
    setForm({ id: '', kind, number, title: '', pictureLockDate: null, finishingDate: null, deliveryDate: null })
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    const { id, ...unit } = form
    run(() => id && original ? postService.updateUnit(projectId, original, form) : postService.addUnit(projectId, unit), `${unitName(form)} saved.`, () => setForm(null))
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">{formatMeta.unitPlural}</h2>
          <p className="text-[12.5px] text-[color:var(--app-muted)]">Every cut, task and delivery in Post belongs to one of these.</p>
        </div>
        {canManage ? (
          <button type="button" className={FORM_BTN_PRIMARY} onClick={openNew}><Plus className="h-4 w-4" aria-hidden="true" />Add {formatMeta.unitSingular.toLowerCase()}</button>
        ) : null}
      </div>

      {units.data.length === 0 ? (
        <EmptyState icon="movie" title={`No ${formatMeta.unitPlural.toLowerCase()} yet`} description={canManage ? 'Add the first one to set its target dates.' : 'A Post Supervisor adds them.'} />
      ) : (
        <DataTable
          className="[&_table]:min-w-[600px]"
          data={units.data}
          getKey={unit => unit.id}
          columns={[
            {
              key: 'number', label: formatMeta.unitSingular, render: unit => (
                <div className="min-w-0">
                  <p className="font-semibold text-[color:var(--app-text)]">{unitName(unit)}</p>
                  {unit.title ? <p className="truncate text-[12.5px] text-[color:var(--app-muted)]" title={unit.title}>{unit.title}</p> : null}
                </div>
              ),
            },
            ...dates.map(([key, label]) => ({ key, label, render: (unit: PostUnit) => showDate(unit[key]) })),
            ...(canManage ? [{
              key: 'actions', label: '', align: 'right' as const, render: (unit: PostUnit) => (
                <div className="flex justify-end gap-1.5">
                  <button type="button" aria-label={`Edit ${unitName(unit)}`} className={`${FORM_BTN_SECONDARY} !h-8 !px-2.5`} onClick={() => { setOriginal(unit); setForm(unit) }}><Pencil className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label={`Remove ${unitName(unit)}`} className={`${FORM_BTN_SECONDARY} !h-8 !px-2.5`} onClick={() => setRemoving(unit)}><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ),
            }] : []),
          ]}
        />
      )}

      <AppModal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id && original ? `Edit ${unitName(original)}` : `Add ${formatMeta.unitSingular.toLowerCase()}`}
        subtitle="Dates are targets. You can change them later."
        isSubmitting={busy}
        footer={
          <>
            <button type="button" className={FORM_BTN_SECONDARY} disabled={busy} onClick={() => setForm(null)}>Cancel</button>
            <button type="submit" form="post-unit-form" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
          </>
        }
      >
        {form ? (
          <form id="post-unit-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <FormField label="Type" required>
              <AppSelect ariaLabel="Type" value={form.kind} options={KINDS} onChange={kind => setForm({ ...form, kind: kind as PostUnit['kind'] })} />
            </FormField>
            <FormField label="Number" required>
              <input aria-label="Number" type="number" min={1} max={999} required className={FORM_INPUT_CLASS} value={form.number || ''} onChange={event => setForm({ ...form, number: Number(event.target.value) })} />
            </FormField>
            <FormField label="Title" hint="Optional" className="sm:col-span-2">
              <input aria-label="Title" maxLength={200} className={FORM_INPUT_CLASS} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} />
            </FormField>
            {dates.map(([key, label], index) => (
              <FormField key={key} label={label} hint="Optional">
                <input
                  aria-label={label}
                  type="date"
                  className={FORM_INPUT_CLASS}
                  min={dates.slice(0, index).map(([earlier]) => form[earlier]).filter(Boolean).pop() ?? undefined}
                  value={form[key] ?? ''}
                  onChange={event => setForm({ ...form, [key]: event.target.value || null })}
                />
              </FormField>
            ))}
          </form>
        ) : null}
      </AppModal>

      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing ? unitName(removing) : ''}?`}
        message="It disappears from Post Production. The audit trail keeps a record of it."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeUnit(projectId, removing.id), `${unitName(removing)} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}
