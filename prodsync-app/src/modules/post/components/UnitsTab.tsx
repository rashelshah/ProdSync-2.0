import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { ConfirmAppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { FORM_BTN_PRIMARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { resolveErrorMessage } from '@/lib/toast'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  JargonTerm,
  QuietChip,
  StudioTable,
  TargetDateText,
} from '@/modules/post/components/StudioPrimitives'
import { useTablePagination } from '@/modules/post/studioHelpers'
import { FormModal } from '@/modules/post/components/parts'
import { postService, type PostUnit } from '@/services/post.service'
import { formatPostUnitTitle, getPostFormatMeta, type ProductionFormat } from '@/utils/postFormats'

type UnitFormFields = Omit<PostUnit, 'id'>

const EMPTY_FORM: UnitFormFields = {
  kind: 'episode',
  number: 1,
  title: '',
  pictureLockDate: null,
  finishingDate: null,
  deliveryDate: null,
}

export function UnitsTab({
  projectId,
  canManage,
  productionFormat,
}: {
  projectId: string
  canManage: boolean
  productionFormat: ProductionFormat
}) {
  const units = useQuery(postQueries.units(projectId))
  const progressQ = useQuery(postQueries.progress(projectId))
  const { run, busy } = usePostAction(projectId)
  const [editing, setEditing] = useState<PostUnit | 'new' | null>(null)
  const [removing, setRemoving] = useState<PostUnit | null>(null)

  const formatMeta = getPostFormatMeta(productionFormat)
  const rows = units.data ?? []
  const pagination = useTablePagination(rows, `post:units:${projectId}`)

  const isSigned = (unitId: string, msKey: 'picture_lock' | 'finishing' | 'final_delivery') =>
    progressQ.data?.units
      .find(u => u.id === unitId)
      ?.milestones.find(m => m.milestone === msKey)
      ?.status === 'signed'

  if (units.isLoading) return <LoadingState message={`Loading ${formatMeta.unitPlural.toLowerCase()}...`} />
  if (!units.data) return <ErrorState message={resolveErrorMessage(units.error)} retry={() => void units.refetch()} />

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            {formatMeta.unitPlural} & Targets
          </h2>
        </div>
        {canManage ? (
          <button
            type="button"
            className={`${FORM_BTN_PRIMARY} cursor-pointer transition-all duration-150 ease-out active:scale-[0.98]`}
            onClick={() => setEditing('new')}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add {formatMeta.unitSingular}
          </button>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon="movie"
          title={`No ${formatMeta.unitPlural.toLowerCase()} added yet`}
          description={canManage ? `Add your first ${formatMeta.unitSingular.toLowerCase()} with milestone target dates.` : `No ${formatMeta.unitPlural.toLowerCase()} configured yet.`}
        />
      ) : (
        <>
          <StudioTable
            data={pagination.pagedItems}
            getKey={row => row.id}
            minWidthClass="min-w-[740px]"
            columns={[
              {
                key: 'label',
                label: formatMeta.unitSingular,
                className: 'w-[28%]',
                render: row => (
                  <div className="flex items-center gap-2 font-semibold text-[color:var(--app-text)]">
                    <span className="truncate">{formatPostUnitTitle(row, productionFormat)}</span>
                  </div>
                ),
              },
              {
                key: 'pictureLock',
                label: <JargonTerm term="Picture Lock" label={formatMeta.milestones.picture_lock} />,
                render: row => {
                  const signed = isSigned(row.id, 'picture_lock')
                  return <TargetDateText date={row.pictureLockDate} done={signed} showDoneCheck={signed} emptyLabel="No target" />
                },
              },
              {
                key: 'finishing',
                label: formatMeta.milestones.finishing,
                render: row => {
                  const signed = isSigned(row.id, 'finishing')
                  return <TargetDateText date={row.finishingDate} done={signed} showDoneCheck={signed} emptyLabel="No target" />
                },
              },
              {
                key: 'delivery',
                label: formatMeta.milestones.final_delivery,
                render: row => {
                  const signed = isSigned(row.id, 'final_delivery')
                  return <TargetDateText date={row.deliveryDate} done={signed} showDoneCheck={signed} emptyLabel="No target" />
                },
              },
              ...(canManage
                ? [{
                    key: 'actions',
                    label: '',
                    align: 'right' as const,
                    className: 'w-24',
                    render: (row: PostUnit) => {
                      const label = formatPostUnitTitle(row, productionFormat)
                      return (
                        <div className="inline-flex items-center justify-end gap-1">
                          <AppTooltip content={`Edit ${label}`}>
                            <button
                              type="button"
                              aria-label={`Edit ${label}`}
                              onClick={() => setEditing(row)}
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors duration-150 hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </AppTooltip>
                          <AppTooltip content={`Remove ${label}`}>
                            <button
                              type="button"
                              aria-label={`Remove ${label}`}
                              onClick={() => setRemoving(row)}
                              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[color:var(--app-muted)] transition-colors duration-150 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </AppTooltip>
                        </div>
                      )
                    },
                  }]
                : [{
                    key: 'scope',
                    label: 'Type',
                    render: (row: PostUnit) => <QuietChip label={row.kind === 'episode' ? 'Episode' : 'Reel'} />,
                  }]),
            ]}
          />
          <pagination.PaginationFooter itemLabel={formatMeta.unitPlural.toLowerCase()} />
        </>
      )}

      {editing ? (
        <UnitFormModal
          unit={editing === 'new' ? null : editing}
          existing={rows}
          productionFormat={productionFormat}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(payload, isNew) => {
            if (isNew) {
              run(() => postService.addUnit(projectId, payload), `${formatMeta.unitSingular} added.`, () => setEditing(null))
            } else if (editing !== 'new') {
              run(() => postService.updateUnit(projectId, editing, { ...editing, ...payload }), 'Saved.', () => setEditing(null))
            }
          }}
        />
      ) : null}

      <ConfirmAppModal
        open={Boolean(removing)}
        title={`Remove ${removing ? formatPostUnitTitle(removing, productionFormat) : ''}?`}
        message="Any tasks or deliverables inside it stay on the project as unassigned."
        confirmLabel="Remove"
        isSubmitting={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && run(() => postService.removeUnit(projectId, removing.id), `${formatPostUnitTitle(removing, productionFormat)} removed.`, () => setRemoving(null))}
      />
    </section>
  )
}

function UnitFormModal({
  unit,
  existing,
  productionFormat,
  busy,
  onSave,
  onClose,
}: {
  unit: PostUnit | null
  existing: PostUnit[]
  productionFormat: ProductionFormat
  busy: boolean
  onSave: (fields: UnitFormFields, isNew: boolean) => void
  onClose: () => void
}) {
  const formatMeta = getPostFormatMeta(productionFormat)
  const nextNumber = existing.length > 0 ? Math.max(...existing.map(u => u.number)) + 1 : 1
  const [form, setForm] = useState<UnitFormFields>(
    unit
      ? {
          kind: unit.kind,
          number: unit.number,
          title: unit.title,
          pictureLockDate: unit.pictureLockDate,
          finishingDate: unit.finishingDate,
          deliveryDate: unit.deliveryDate,
        }
      : {
          ...EMPTY_FORM,
          kind: formatMeta.unitSingular.toLowerCase().includes('reel') ? 'reel' : 'episode',
          number: nextNumber,
        },
  )

  return (
    <FormModal
      title={unit ? `Edit ${formatPostUnitTitle(unit, productionFormat)}` : `Add ${formatMeta.unitSingular}`}
      submitLabel={unit ? 'Save' : 'Add'}
      busy={busy}
      onSubmit={() => onSave(form, !unit)}
      onClose={onClose}
    >
      <FormField label="Kind">
        <AppSelect
          ariaLabel="Kind"
          value={form.kind}
          options={[
            { value: 'episode', label: 'Episode / Master' },
            { value: 'reel', label: 'Reel' },
          ]}
          onChange={val => setForm({ ...form, kind: val as UnitFormFields['kind'] })}
        />
      </FormField>
      <FormField label="Number" required>
        <input
          type="number"
          min={1}
          max={999}
          required
          aria-label="Number"
          className={FORM_INPUT_CLASS}
          value={form.number}
          onChange={e => setForm({ ...form, number: Number(e.target.value) || 1 })}
        />
      </FormField>
      <FormField label="Title" hint="Optional" className="sm:col-span-2">
        <input
          aria-label="Title"
          maxLength={200}
          placeholder="e.g. Pilot"
          className={FORM_INPUT_CLASS}
          value={form.title}
          onChange={e => setForm({ ...form, title: e.target.value })}
        />
      </FormField>
      <FormField label={formatMeta.milestones.picture_lock} hint="Optional">
        <input
          type="date"
          aria-label={formatMeta.milestones.picture_lock}
          className={FORM_INPUT_CLASS}
          value={form.pictureLockDate ?? ''}
          onChange={e => setForm({ ...form, pictureLockDate: e.target.value || null })}
        />
      </FormField>
      <FormField label={formatMeta.milestones.finishing} hint="Optional">
        <input
          type="date"
          aria-label={formatMeta.milestones.finishing}
          className={FORM_INPUT_CLASS}
          value={form.finishingDate ?? ''}
          onChange={e => setForm({ ...form, finishingDate: e.target.value || null })}
        />
      </FormField>
      <FormField label={formatMeta.milestones.final_delivery} hint="Optional" className="sm:col-span-2">
        <input
          type="date"
          aria-label={formatMeta.milestones.final_delivery}
          className={FORM_INPUT_CLASS}
          value={form.deliveryDate ?? ''}
          onChange={e => setForm({ ...form, deliveryDate: e.target.value || null })}
        />
      </FormField>
    </FormModal>
  )
}
