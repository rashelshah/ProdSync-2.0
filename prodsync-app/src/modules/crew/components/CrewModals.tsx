import { useRef, useState } from 'react'
import {
  AlertTriangle,
  Camera,
  Check,
  KeyRound,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  AppDrawer,
  AppModal,
  ConfirmAppModal,
  FormField,
} from '@/components/shared/AppModal'
import { ImageLightboxModal } from '@/components/shared/ImageLightboxModal'
import {
  FORM_BTN_DANGER,
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import type { CrewPlanningDepartment } from '@/modules/projects/planningTemplates'
import type { ProjectCurrency, WagePayout } from '@/types'
import { cn, formatCurrency, formatDate } from '@/utils'
import type { EnrichedHistoryItem } from '../utils/crewAttendanceAdapter'

interface RequestBattaModalProps {
  open: boolean
  currency?: ProjectCurrency
  initialAmount?: string
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onSubmit: (amount: number, note: string) => void
}

function RequestBattaModalInner({
  currency = 'INR',
  initialAmount = '',
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}: Omit<RequestBattaModalProps, 'open'>) {
  const [amount, setAmount] = useState(initialAmount || '500')
  const [note, setNote] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)

  const handleSubmit = () => {
    const parsed = Number(amount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFieldError('Enter a valid positive Batta amount.')
      return
    }
    setFieldError(null)
    onSubmit(parsed, note.trim())
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="CREW ALLOWANCE"
      title="Request Daily Batta"
      subtitle="Submit an expense or meal allowance request for this shift."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="button" onClick={handleSubmit} disabled={isSubmitting} className={FORM_BTN_PRIMARY}>
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Submitting...' : 'Submit Request'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label={`Amount (${currency})`} required error={fieldError}>
          <input
            type="number"
            min="1"
            step="50"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              if (fieldError) setFieldError(null)
            }}
            placeholder="500"
            className={FORM_INPUT_CLASS}
          />
        </FormField>

        <div className="flex flex-wrap gap-1.5">
          {[300, 500, 800, 1000, 1500].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setAmount(String(preset))
                setFieldError(null)
              }}
              className={cn(
                'h-7 rounded-md border px-2.5 text-[12px] font-medium tabular-nums transition-colors',
                Number(amount) === preset
                  ? 'border-orange-500 bg-orange-500/15 text-orange-400'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.08] dark:text-neutral-400 dark:hover:bg-white/[0.04]',
              )}
            >
              {formatCurrency(preset, currency)}
            </button>
          ))}
        </div>

        <FormField label="Notes (optional)" hint="Meals, travel, or local allowance context">
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g., Night unit food allowance"
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        {errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function RequestBattaModal(props: RequestBattaModalProps) {
  if (!props.open) return null
  return <RequestBattaModalInner key={props.initialAmount || 'default'} {...props} />
}

interface ShiftVerificationModalProps {
  open: boolean
  actionLabel: string
  requireLiveSelfie: boolean
  requireDailyPin: boolean
  expectedPin: string
  isSubmitting: boolean
  onClose: () => void
  onConfirm: (payload: { selfieDataUrl: string | null; pinVerified: boolean }) => void
}

function ShiftVerificationModalInner({
  actionLabel,
  requireLiveSelfie,
  requireDailyPin,
  expectedPin,
  isSubmitting,
  onClose,
  onConfirm,
}: Omit<ShiftVerificationModalProps, 'open'>) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null)
  const [selfieName, setSelfieName] = useState<string | null>(null)
  const [pinInput, setPinInput] = useState('')
  const [error, setError] = useState<string | null>(null)

  const handleCaptureChange = (file: File | null) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Capture a valid camera image file.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Photo must be 8 MB or smaller.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelfieDataUrl(reader.result)
        setSelfieName(file.name)
        setError(null)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSubmit = () => {
    if (requireLiveSelfie && !selfieDataUrl) {
      setError('Take a live on-set selfie photo before continuing.')
      return
    }

    let pinVerified = !requireDailyPin
    if (requireDailyPin) {
      const cleaned = pinInput.trim()
      const qrMatch = cleaned.match(/PRODSYNC-SET:[^:]+:[^:]+:(\d{4})/)
      const extractedPin = qrMatch ? qrMatch[1] : cleaned
      if (!/^\d{4}$/.test(extractedPin)) {
        setError('Enter the 4-digit daily on-set PIN or scan the Set QR code.')
        return
      }
      if (extractedPin !== expectedPin) {
        setError('PIN does not match today’s active on-set PIN. Check with the 1st AD or EP.')
        return
      }
      pinVerified = true
    }

    setError(null)
    onConfirm({ selfieDataUrl, pinVerified })
  }

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="ANTI-PROXY CHECK"
      title={`Verify ${actionLabel}`}
      subtitle="Complete on-set verification required by production rules."
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="button" onClick={handleSubmit} disabled={isSubmitting} className={FORM_BTN_PRIMARY}>
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Verifying...' : `Confirm ${actionLabel}`}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {requireLiveSelfie ? (
          <FormField
            label="Live On-Set Camera Selfie"
            required
            hint="Opens device camera directly (gallery uploads disabled where supported)"
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              capture="user"
              onChange={(e) => {
                handleCaptureChange(e.target.files?.[0] ?? null)
                e.target.value = ''
              }}
              className="sr-only"
            />
            {selfieDataUrl ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 dark:border-white/[0.09] dark:bg-white/[0.03]">
                <div className="flex min-w-0 items-center gap-3">
                  <img
                    src={selfieDataUrl}
                    alt="Live on-set verification preview"
                    className="h-12 w-12 shrink-0 rounded-md border border-white/10 object-cover"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-neutral-100">
                      {selfieName || 'Camera selfie captured'}
                    </p>
                    <p className="text-[11px] text-emerald-500">Live camera proof ready</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-zinc-200 px-2.5 text-[12px] text-zinc-700 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                  >
                    <Upload className="h-3 w-3" />
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelfieDataUrl(null)
                      setSelfieName(null)
                    }}
                    aria-label="Remove selfie"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-500/10 hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50/60 px-4 py-6 text-[13px] font-medium text-zinc-700 transition-colors hover:border-orange-500/60 hover:bg-orange-500/[0.04] dark:border-white/[0.14] dark:bg-white/[0.02] dark:text-neutral-200"
              >
                <Camera className="h-4 w-4 text-orange-500" strokeWidth={1.75} />
                <span>Tap to Capture Live Selfie</span>
              </button>
            )}
          </FormField>
        ) : null}

        {requireDailyPin ? (
          <FormField
            label="Daily 4-Digit On-Set PIN or Set QR"
            required
            hint="Posted at base camp monitor or ask the 1st AD"
          >
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-neutral-500"
                aria-hidden="true"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={64}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value)
                  if (error) setError(null)
                }}
                placeholder="Enter 4-digit PIN (e.g. 4829)"
                className={cn(FORM_INPUT_CLASS, 'pl-9 font-mono tracking-widest')}
              />
            </div>
          </FormField>
        ) : null}

        {error ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {error}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function ShiftVerificationModal(props: ShiftVerificationModalProps) {
  if (!props.open) return null
  return <ShiftVerificationModalInner key={props.actionLabel} {...props} />
}

interface SettleBattaModalProps {
  open: boolean
  payout: WagePayout | null
  currency?: ProjectCurrency
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onConfirm: (method: 'UPI' | 'CASH' | 'BANK', reference: string) => void
}

function SettleBattaModalInner({
  payout,
  currency = 'INR',
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: Omit<SettleBattaModalProps, 'open'> & { payout: WagePayout }) {
  const [method, setMethod] = useState<'UPI' | 'CASH' | 'BANK'>(payout.method ?? 'UPI')
  const [reference, setReference] = useState('')

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="PAYOUT SETTLEMENT"
      title={`Mark Settled — ${payout.crewName}`}
      subtitle={`${payout.department} · ${formatCurrency(payout.amount, currency)}`}
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(method, reference.trim())}
            disabled={isSubmitting}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" />}
            <span>{isSubmitting ? 'Settling...' : 'Confirm Settlement'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Settlement Method" required>
          <div className="grid grid-cols-3 gap-2">
            {(['UPI', 'CASH', 'BANK'] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setMethod(option)}
                className={cn(
                  'h-9 rounded-lg border text-[13px] font-medium transition-colors',
                  method === option
                    ? 'border-orange-500 bg-orange-500/15 text-orange-400'
                    : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.04]',
                )}
              >
                {option}
              </button>
            ))}
          </div>
        </FormField>

        <FormField label="Transaction Reference / Receipt Note" hint="UTR ID, voucher #, or cash custodian">
          <input
            type="text"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder={method === 'UPI' ? 'e.g., UTR 421988120' : method === 'CASH' ? 'e.g., Voucher #042' : 'e.g., NEFT Ref'}
            className={FORM_INPUT_CLASS}
          />
        </FormField>

        {errorMessage ? (
          <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
            {errorMessage}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}

export function SettleBattaModal(props: SettleBattaModalProps) {
  if (!props.open || !props.payout) return null
  return <SettleBattaModalInner key={props.payout.id} {...props} payout={props.payout} />
}

interface RejectBattaModalProps {
  open: boolean
  payout: WagePayout | null
  currency?: ProjectCurrency
  isSubmitting: boolean
  onClose: () => void
  onConfirm: (reason: string) => void
}

function RejectBattaModalInner({
  payout,
  currency = 'INR',
  isSubmitting,
  onClose,
  onConfirm,
}: Omit<RejectBattaModalProps, 'open'> & { payout: WagePayout }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="DECLINE REQUEST"
      title={`Reject Batta — ${payout.crewName}`}
      subtitle={`${formatCurrency(payout.amount, currency)} · ${payout.department}`}
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              if (!reason.trim()) {
                setError('Provide a short reason so the crew member knows why it was declined.')
                return
              }
              onConfirm(reason.trim())
            }}
            className={FORM_BTN_DANGER}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>Reject Request</span>
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <FormField label="Rejection Reason" required error={error}>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value)
              if (error) setError(null)
            }}
            placeholder="e.g., Meals provided by production unit for today's shift."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>
      </div>
    </AppModal>
  )
}

export function RejectBattaModal(props: RejectBattaModalProps) {
  if (!props.open || !props.payout) return null
  return <RejectBattaModalInner key={props.payout.id} {...props} payout={props.payout} />
}

interface ResolveFlaggedShiftModalProps {
  open: boolean
  shift: EnrichedHistoryItem | null
  isSubmitting: boolean
  onClose: () => void
  onConfirm: (payload: {
    mode: 'resolved' | 'adjusted'
    adjustedOutTime: string | null
    note: string
  }) => void
}

function ResolveFlaggedShiftModalInner({
  shift,
  isSubmitting,
  onClose,
  onConfirm,
}: Omit<ResolveFlaggedShiftModalProps, 'open'> & { shift: EnrichedHistoryItem }) {
  const [mode, setMode] = useState<'resolved' | 'adjusted'>('resolved')
  const [outTime, setOutTime] = useState('18:30')
  const [note, setNote] = useState('')

  return (
    <AppModal
      open
      onClose={onClose}
      kicker="ATTENDANCE AUDIT"
      title={`Resolve Flagged Shift — ${shift.name ?? 'Crew Member'}`}
      subtitle={`${formatDate(shift.dateKey)} · ${shift.department ?? 'Production'}`}
      isSubmitting={isSubmitting}
      maxWidthClassName="max-w-md"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() =>
              onConfirm({
                mode,
                adjustedOutTime: mode === 'adjusted' ? outTime : null,
                note: note.trim(),
              })
            }
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" />}
            <span>Save Resolution</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {shift.anomalies.length > 0 ? (
          <div className="border-l-2 border-amber-500/75 bg-amber-500/[0.06] px-3 py-2 text-[12.5px] text-zinc-700 dark:text-neutral-200">
            <div className="flex items-center gap-2 font-medium text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>Detected Flags: {shift.anomalies.join(' · ')}</span>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('resolved')}
            className={cn(
              'h-9 rounded-lg border text-[13px] font-medium transition-colors',
              mode === 'resolved'
                ? 'border-orange-500 bg-orange-500/15 text-orange-400'
                : 'border-zinc-200 text-zinc-600 dark:border-white/[0.1] dark:text-neutral-300',
            )}
          >
            Approve Flagged Shift
          </button>
          <button
            type="button"
            onClick={() => setMode('adjusted')}
            className={cn(
              'h-9 rounded-lg border text-[13px] font-medium transition-colors',
              mode === 'adjusted'
                ? 'border-orange-500 bg-orange-500/15 text-orange-400'
                : 'border-zinc-200 text-zinc-600 dark:border-white/[0.1] dark:text-neutral-300',
            )}
          >
            Adjust Wrap Time
          </button>
        </div>

        {mode === 'adjusted' ? (
          <FormField label="Approved Check-Out Time (24h)" required>
            <input
              type="time"
              value={outTime}
              onChange={(e) => setOutTime(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        ) : null}

        <FormField label="Audit Note (optional)" hint="Reason for producer override">
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g., Confirmed on set by 1st AD; signal dropped near basement stage."
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>
      </div>
    </AppModal>
  )
}

export function ResolveFlaggedShiftModal(props: ResolveFlaggedShiftModalProps) {
  if (!props.open || !props.shift) return null
  return <ResolveFlaggedShiftModalInner key={props.shift.id} {...props} shift={props.shift} />
}

export function ImportPlannedRolesDrawer({
  open,
  onClose,
  departments,
  currency = 'INR',
}: {
  open: boolean
  onClose: () => void
  departments: CrewPlanningDepartment[]
  currency?: ProjectCurrency
}) {
  const nonEmptyDepts = departments.filter((dept) => dept.roles.some((role) => role.isPlanned))

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      kicker="PROJECT PLANNING"
      title="Planned Crew Breakdown"
      subtitle="Headcount, shoot days, and day-rate assumptions from project setup."
      footer={
        <button type="button" onClick={onClose} className={FORM_BTN_PRIMARY}>
          Done
        </button>
      }
    >
      {nonEmptyDepts.length === 0 ? (
        <p className="py-8 text-center text-[13.5px] text-zinc-500 dark:text-neutral-400">
          No planned crew roles configured in Project Planning yet.
        </p>
      ) : (
        <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
          {nonEmptyDepts.map((dept) => {
            const activeRoles = dept.roles.filter((r) => r.isPlanned)
            const deptTotal = activeRoles.reduce(
              (sum, r) => sum + r.estimatedCount * r.shootDays * r.dailyWage,
              0,
            )
            return (
              <div key={dept.id} className="py-4 first:pt-0">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <h3 className="text-[14px] font-semibold text-zinc-900 dark:text-neutral-100">
                    {dept.name}
                  </h3>
                  <span className="text-[12.5px] font-semibold tabular-nums text-orange-500">
                    {formatCurrency(deptTotal, currency)}
                  </span>
                </div>
                <div className="divide-y divide-zinc-200/50 dark:divide-white/[0.05]">
                  {activeRoles.map((role) => (
                    <div
                      key={role.id}
                      className="flex items-center justify-between gap-3 py-2 text-[12.5px]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-zinc-800 dark:text-neutral-200">
                          {role.role}
                        </p>
                        <p className="text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                          {role.estimatedCount} crew · {role.shootDays} days ·{' '}
                          {formatCurrency(role.dailyWage, currency)}/day
                        </p>
                      </div>
                      <span className="shrink-0 font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                        {formatCurrency(role.estimatedCount * role.shootDays * role.dailyWage, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </AppDrawer>
  )
}

export function BulkWrapConfirmModal({
  open,
  activeCount,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean
  activeCount: number
  isSubmitting: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmAppModal
      open={open}
      onClose={onClose}
      onConfirm={onConfirm}
      isSubmitting={isSubmitting}
      tone="primary"
      title="Bulk Mark Pack-Up (Wrap)"
      message={`Log wrap time now for all ${activeCount} currently active checked-in crew member${activeCount === 1 ? '' : 's'}? Final OT and base pay summaries will update immediately.`}
      confirmLabel={`Wrap ${activeCount} Crew`}
    />
  )
}

export function CrewSelfieLightbox({
  src,
  caption,
  onClose,
}: {
  src: string | null
  caption: string
  onClose: () => void
}) {
  if (!src) return null
  return (
    <ImageLightboxModal
      items={[{ id: 'selfie-proof', imageUrl: src, title: caption, subtitle: 'Check-In Selfie Verification' }]}
      activeIndex={0}
      onClose={onClose}
      onChangeIndex={() => {}}
    />
  )
}
