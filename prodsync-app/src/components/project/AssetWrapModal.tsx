import { AlertTriangle, Camera, CheckCircle2, ExternalLink, Package, Shirt } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AppModal } from '@/components/shared/AppModal'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { formatProjectPhase } from '@/features/workflow/projectWorkflow'
import type { AssetWrapCheckResult } from '@/services/projects.service'
import type { ProjectPhase } from '@/types'

interface AssetWrapModalProps {
  open: boolean
  targetPhase: ProjectPhase | null
  wrapCheck: AssetWrapCheckResult | null
  isConfirming?: boolean
  canOverride?: boolean
  onClose: () => void
  onConfirmWrap: () => void
}

export function AssetWrapModal({
  open,
  targetPhase,
  wrapCheck,
  isConfirming = false,
  canOverride = false,
  onClose,
  onConfirmWrap,
}: AssetWrapModalProps) {
  const navigate = useNavigate()
  const targetLabel = targetPhase ? formatProjectPhase(targetPhase) : 'Wrap'
  const totalUnresolved = wrapCheck?.totalUnresolved ?? 0

  function jumpToDepartment(path: string) {
    onClose()
    navigate(path)
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      isSubmitting={isConfirming}
      maxWidthClassName="max-w-2xl"
      title={`Unresolved Assets Before ${targetLabel}`}
      subtitle="The items below are still marked active or unreturned across project departments."
      footer={
        <>
          <button
            type="button"
            disabled={isConfirming}
            onClick={onClose}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isConfirming || (totalUnresolved > 0 && !canOverride)}
            onClick={onConfirmWrap}
            className={FORM_BTN_PRIMARY}
          >
            {isConfirming
              ? 'Updating phase...'
              : totalUnresolved > 0
                ? 'Override & Switch Phase'
                : `Confirm ${targetLabel}`}
          </button>
        </>
      }
    >
      {!wrapCheck ? (
        <div className="py-6 text-center text-[13px] text-[color:var(--app-muted)]">
          Checking outstanding equipment, props, and wardrobe inventory...
        </div>
      ) : totalUnresolved === 0 ? (
        <div className="flex items-center gap-3 border-l-2 border-emerald-500/70 bg-emerald-500/[0.06] px-4 py-3 text-[13px] text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>All camera gear, rented art props, and wardrobe accessories are reconciled.</span>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 border-l-2 border-amber-500/70 bg-amber-500/[0.07] px-3.5 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">
                {totalUnresolved} unresolved item{totalUnresolved === 1 ? '' : 's'} detected across departments
              </p>
              <p className="mt-0.5 text-[12px] opacity-90">
                Close out checked-in gear and returns before wrapping, or override to transition anyway.
              </p>
            </div>
          </div>

          {wrapCheck.cameraItems.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--app-muted)]">
                  <Camera className="h-3.5 w-3.5" />
                  Camera & Assets ({wrapCheck.cameraItems.length})
                </span>
                <button
                  type="button"
                  onClick={() => jumpToDepartment('/camera')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                >
                  Open Camera <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
                {wrapCheck.cameraItems.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[color:var(--app-text)]">{item.name}</p>
                      <p className="truncate text-[11.5px] text-[color:var(--app-muted)]">{item.detail}</p>
                    </div>
                    <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium uppercase text-amber-600 dark:text-amber-300">
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {wrapCheck.artProps.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--app-muted)]">
                  <Package className="h-3.5 w-3.5" />
                  Art Rented Props ({wrapCheck.artProps.length})
                </span>
                <button
                  type="button"
                  onClick={() => jumpToDepartment('/art')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                >
                  Open Art <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
                {wrapCheck.artProps.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[color:var(--app-text)]">{item.name}</p>
                      <p className="truncate text-[11.5px] text-[color:var(--app-muted)]">{item.detail}</p>
                    </div>
                    <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium uppercase text-amber-600 dark:text-amber-300">
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {wrapCheck.wardrobeAccessories.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--app-muted)]">
                  <Shirt className="h-3.5 w-3.5" />
                  Wardrobe Accessories ({wrapCheck.wardrobeAccessories.length})
                </span>
                <button
                  type="button"
                  onClick={() => jumpToDepartment('/wardrobe')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                >
                  Open Wardrobe <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              <div className="divide-y divide-[color:var(--app-hairline)] border-y border-[color:var(--app-hairline)]">
                {wrapCheck.wardrobeAccessories.map(item => (
                  <div key={item.id} className="flex items-center justify-between gap-3 py-2 text-[12.5px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[color:var(--app-text)]">{item.name}</p>
                      <p className="truncate text-[11.5px] text-[color:var(--app-muted)]">{item.detail}</p>
                    </div>
                    <span className="shrink-0 rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium uppercase text-amber-600 dark:text-amber-300">
                      {item.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </AppModal>
  )
}
