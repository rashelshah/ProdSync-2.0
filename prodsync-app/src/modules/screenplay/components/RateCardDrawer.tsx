import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { Loader2, Plus, RotateCcw, Save } from 'lucide-react'
import { AppDrawer } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import type { AiBudgetDepartment, BudgetRateCardItem } from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

const DEPARTMENTS: AiBudgetDepartment[] = [
  'Locations',
  'Cast & Extras',
  'Wardrobe',
  'Props & Art',
  'Transport',
  'Equipment & Grip',
  'VFX & Stunts',
]

interface RateCardDrawerProps {
  open: boolean
  projectId: string | null
  canEdit: boolean
  onClose: () => void
}

type EditableRateRow = {
  department: AiBudgetDepartment
  itemKey: string
  label: string
  unitLabel: string
  currency: 'INR' | 'USD' | 'EUR'
  unitPrice: string
}

export function RateCardDrawer({
  open,
  projectId,
  canEdit,
  onClose,
}: RateCardDrawerProps) {
  const { reducedMotion } = useTheme()
  const queryClient = useQueryClient()

  const rateCardQuery = useQuery({
    queryKey: ['screenplay-rate-card', projectId ?? 'none'],
    queryFn: () => screenplayService.getRateCard(projectId!),
    enabled: Boolean(open && projectId),
    staleTime: 60_000,
  })

  const [drafts, setDrafts] = useState<EditableRateRow[]>([])
  const [saving, setSaving] = useState(false)
  const [addingNew, setAddingNew] = useState(false)
  const [newDept, setNewDept] = useState<AiBudgetDepartment>('Locations')
  const [newLabel, setNewLabel] = useState('')
  const [newUnit, setNewUnit] = useState('per day')
  const [newPrice, setNewPrice] = useState('10000')

  useEffect(() => {
    if (!rateCardQuery.data?.items) return
    setDrafts(
      rateCardQuery.data.items.map((item: BudgetRateCardItem) => ({
        department: item.department,
        itemKey: item.itemKey,
        label: item.label,
        unitLabel: item.unitLabel,
        currency: item.currency,
        unitPrice: String(item.unitPrice),
      })),
    )
  }, [rateCardQuery.data?.items])

  const grouped = useMemo(() => {
    return DEPARTMENTS.map(dept => ({
      department: dept,
      rows: drafts
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => row.department === dept),
    })).filter(group => group.rows.length > 0)
  }, [drafts])

  const handleAddItem = () => {
    const cleanLabel = newLabel.trim()
    if (!cleanLabel) return
    const keyBase = cleanLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60)
    const itemKey = `${keyBase || 'custom_rate'}_${Date.now().toString().slice(-4)}`
    const baseCurrency = drafts[0]?.currency ?? 'INR'

    setDrafts(prev => [
      ...prev,
      {
        department: newDept,
        itemKey,
        label: cleanLabel,
        unitLabel: newUnit.trim() || 'per unit',
        currency: baseCurrency,
        unitPrice: String(Math.max(0, Number(newPrice) || 0)),
      },
    ])
    setNewLabel('')
    setAddingNew(false)
  }

  const handleSave = async () => {
    if (!projectId || !canEdit || saving) return
    const unpriced = drafts.find(row => !row.unitPrice.trim() || !(Number(row.unitPrice) >= 0))
    if (unpriced) {
      showError(`Enter a price for "${unpriced.label || unpriced.itemKey}".`)
      return
    }
    setSaving(true)
    try {
      await screenplayService.updateRateCard(
        projectId,
        drafts.map(row => ({
          department: row.department,
          itemKey: row.itemKey,
          label: row.label.trim() || row.itemKey,
          unitLabel: row.unitLabel.trim() || 'per unit',
          currency: row.currency,
          unitPrice: Math.max(0, Number(row.unitPrice) || 0),
        })),
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['screenplay-rate-card', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['screenplay-ai-budget', projectId] }),
      ])
      showSuccess('Project rate card saved.')
      onClose()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not update rate card.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      kicker="Unit Pricing"
      title="Project Budget Rate Card"
      subtitle="Default INR or USD unit rates applied when Gemini estimates script resources."
      maxWidthClassName="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          {canEdit ? (
            <button
              type="button"
              onClick={() => setAddingNew(prev => !prev)}
              className={cn(
                FORM_BTN_SECONDARY,
                'cursor-pointer transition-all duration-150 ease-out',
                !reducedMotion && 'active:scale-[0.98]',
              )}
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{addingNew ? 'Close Add Row' : 'Add Custom Rate'}</span>
            </button>
          ) : (
            <span className="text-[11.5px] text-[color:var(--app-muted)]">
              Managed by Executive Producer and Line Producer.
            </span>
          )}

          <div className="flex items-center gap-2">
            {canEdit && rateCardQuery.data?.items ? (
              <AppTooltip content="Discard unsaved unit price edits.">
                <button
                  type="button"
                  onClick={() =>
                    setDrafts(
                      rateCardQuery.data!.items.map(item => ({
                        department: item.department,
                        itemKey: item.itemKey,
                        label: item.label,
                        unitLabel: item.unitLabel,
                        currency: item.currency,
                        unitPrice: String(item.unitPrice),
                      })),
                    )
                  }
                  className={cn(
                    FORM_BTN_SECONDARY,
                    'cursor-pointer transition-all duration-150 ease-out',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              </AppTooltip>
            ) : null}

            {canEdit ? (
              <button
                type="button"
                disabled={saving || drafts.length === 0}
                onClick={() => void handleSave()}
                className={cn(
                  FORM_BTN_PRIMARY,
                  'cursor-pointer transition-all duration-150 ease-out disabled:cursor-not-allowed',
                  !reducedMotion && 'active:scale-[0.98]',
                )}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{saving ? 'Saving...' : 'Save Rate Card'}</span>
              </button>
            ) : (
              <button type="button" onClick={onClose} className={FORM_BTN_SECONDARY}>
                Close
              </button>
            )}
          </div>
        </div>
      }
    >
      {rateCardQuery.isLoading ? (
        <div className="flex flex-col items-center justify-center gap-2.5 py-16 text-[13px] text-[color:var(--app-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[color:var(--app-accent)]" aria-hidden="true" />
          <span>Loading project rate card...</span>
        </div>
      ) : (
        <div className="space-y-6">
          {addingNew && canEdit ? (
            <div className="space-y-3 border-l-2 border-l-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)]/60 px-4 py-3.5">
              <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                New Custom Rate Entry
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <AppSelect
                  value={newDept}
                  onChange={val => setNewDept(val as AiBudgetDepartment)}
                  options={DEPARTMENTS.map(d => ({ value: d, label: d }))}
                  searchable={false}
                  ariaLabel="Department"
                />
                <input
                  type="text"
                  value={newLabel}
                  onChange={e => setNewLabel(e.target.value)}
                  placeholder="Rate item label (e.g. underwater diver)"
                  className={FORM_INPUT_CLASS}
                />
                <input
                  type="text"
                  value={newUnit}
                  onChange={e => setNewUnit(e.target.value)}
                  placeholder="Unit (e.g. per day)"
                  className={FORM_INPUT_CLASS}
                />
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={newPrice}
                  onChange={e => setNewPrice(e.target.value)}
                  placeholder="Unit price"
                  className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddItem}
                  className={cn(FORM_BTN_PRIMARY, 'h-8 cursor-pointer px-3 text-[12px]')}
                >
                  Add to Rate Card
                </button>
              </div>
            </div>
          ) : null}

          {grouped.map((group, idx) => (
            <section key={group.department} className="space-y-2.5">
              {idx > 0 ? <TaperedDivider /> : null}
              <h4 className="pt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                {group.department}
              </h4>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {group.rows.map(({ row, index }) => (
                  <div
                    key={row.itemKey}
                    className="grid grid-cols-1 gap-2 py-2.5 sm:grid-cols-12 sm:items-center sm:gap-3"
                  >
                    <div className="sm:col-span-6">
                      <p className="text-[13px] font-medium text-[color:var(--app-text)]">
                        {row.label}
                      </p>
                      <p className="text-[11px] font-mono text-[color:var(--app-muted)]">
                        {row.itemKey}
                      </p>
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="text"
                        disabled={!canEdit}
                        value={row.unitLabel}
                        onChange={e =>
                          setDrafts(prev =>
                            prev.map((item, i) =>
                              i === index ? { ...item, unitLabel: e.target.value } : item,
                            ),
                          )
                        }
                        aria-label={`Unit for ${row.label}`}
                        className={cn(FORM_INPUT_CLASS, 'h-8 text-[12px]')}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 sm:col-span-3">
                      <span className="text-[11.5px] font-medium text-[color:var(--app-muted)]">
                        {row.currency}
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="50"
                        disabled={!canEdit}
                        value={row.unitPrice}
                        onChange={e =>
                          setDrafts(prev =>
                            prev.map((item, i) =>
                              i === index ? { ...item, unitPrice: e.target.value } : item,
                            ),
                          )
                        }
                        aria-label={`Price for ${row.label}`}
                        className={cn(FORM_INPUT_CLASS, 'h-8 text-right text-[12.5px] tabular-nums')}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </AppDrawer>
  )
}
