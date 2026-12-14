import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Plus,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  CANVAS_ROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
  OpenKpiStrip,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { invalidateProjectData } from '@/context/project-sync'
import { useAuthStore } from '@/features/auth/auth.store'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { projectsService, type VendorSettlement } from '@/services/projects.service'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency } from '@/utils'

const DEPARTMENT_OPTIONS = [
  { value: 'production', label: 'Production' },
  { value: 'locations', label: 'Locations' },
  { value: 'crew', label: 'Crew & Wages' },
  { value: 'actors', label: 'Actors & Juniors' },
  { value: 'accommodation', label: 'Accommodation' },
  { value: 'wardrobe', label: 'Wardrobe & Makeup' },
  { value: 'camera', label: 'Camera & Assets' },
  { value: 'transport', label: 'Transport' },
  { value: 'art', label: 'Art Department' },
  { value: 'food', label: 'Food & Beverages' },
  { value: 'post', label: 'Post Production' },
]

const STATUS_OPTIONS = [
  { value: 'committed', label: 'Committed' },
  { value: 'approved', label: 'Approved' },
  { value: 'advance_paid', label: 'Advance Paid' },
  { value: 'settled', label: 'Settled' },
] as const

const PAYMENT_MODE_OPTIONS = [
  { value: 'BANK', label: 'Bank Transfer (NEFT/RTGS)' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CARD', label: 'Corporate Card' },
]

function roundMoneyClient(value: number) {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
}

function statusVariant(status: VendorSettlement['paymentStatus']) {
  if (status === 'settled') return 'active' as const
  if (status === 'advance_paid') return 'pending' as const
  if (status === 'approved') return 'approved' as const
  return 'idle' as const
}

function statusLabel(status: VendorSettlement['paymentStatus']) {
  if (status === 'advance_paid') return 'Advance Paid'
  return status.charAt(0).toUpperCase() + status.slice(1)
}

export function VendorSettlementsTab({
  projectId,
  currency,
}: {
  projectId: string
  currency: ProjectCurrency
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const userId = useAuthStore(state => state.user?.id)

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | VendorSettlement['paymentStatus']>('all')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(5)

  const [settlementModalOpen, setSettlementModalOpen] = useState(false)
  const [vendorModalOpen, setVendorModalOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [vendorId, setVendorId] = useState('')
  const [vendorName, setVendorName] = useState('')
  const [department, setDepartment] = useState('production')
  const [committedAmount, setCommittedAmount] = useState('')
  const [approvedAmount, setApprovedAmount] = useState('')
  const [advancePaid, setAdvancePaid] = useState('')
  const [balanceSettled, setBalanceSettled] = useState('')
  const [gstRate, setGstRate] = useState('18')
  const [tdsRate, setTdsRate] = useState('2')
  const [paymentStatus, setPaymentStatus] = useState<VendorSettlement['paymentStatus']>('committed')
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'BANK' | 'CASH' | 'CHEQUE' | 'CARD'>('BANK')
  const [utrReference, setUtrReference] = useState('')
  const [isRefundableDeposit, setIsRefundableDeposit] = useState(false)

  const [newVendorName, setNewVendorName] = useState('')
  const [newVendorCategory, setNewVendorCategory] = useState('equipment')
  const [newVendorPhone, setNewVendorPhone] = useState('')
  const [newVendorGstin, setNewVendorGstin] = useState('')
  const [newVendorUpi, setNewVendorUpi] = useState('')
  const [newVendorRate, setNewVendorRate] = useState('')

  const settlementsQ = useQuery({
    queryKey: ['project-settlements', projectId],
    queryFn: () => projectsService.getSettlements(projectId),
    enabled: Boolean(projectId),
    staleTime: 30_000,
  })

  const vendorsQ = useQuery({
    queryKey: ['project-vendors', projectId],
    queryFn: () => projectsService.getVendors(projectId),
    enabled: Boolean(projectId),
    staleTime: 60_000,
  })

  const recordSettlementMutation = useMutation({
    mutationFn: () => {
      const committed = Number(committedAmount) || 0
      const approved = approvedAmount.trim() ? Number(approvedAmount) || 0 : committed
      return projectsService.recordSettlement(projectId, {
        vendorId: vendorId || null,
        vendorName: vendorName.trim(),
        department,
        committedAmount: committed,
        approvedAmount: approved,
        advancePaid: Number(advancePaid) || 0,
        balanceSettled: Number(balanceSettled) || 0,
        gstRate: Number(gstRate) || 0,
        tdsRate: Number(tdsRate) || 0,
        paymentStatus,
        paymentMode,
        utrReference: utrReference.trim() || null,
        isRefundableDeposit,
      })
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project-settlements', projectId] })
      await invalidateProjectData(queryClient, { projectId, userId })
      showSuccess('Vendor settlement recorded.')
      setSettlementModalOpen(false)
      resetSettlementForm()
    },
    onError: error => {
      const msg = resolveErrorMessage(error, 'Could not record settlement.')
      setFormError(msg)
      showError(msg)
    },
  })

  const updateSettlementMutation = useMutation({
    mutationFn: (input: {
      settlementId: string
      paymentStatus?: VendorSettlement['paymentStatus']
      balanceSettled?: number
      depositRefunded?: boolean
    }) =>
      projectsService.updateSettlement(projectId, input.settlementId, {
        paymentStatus: input.paymentStatus,
        balanceSettled: input.balanceSettled,
        depositRefunded: input.depositRefunded,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['project-settlements', projectId] })
      showSuccess('Settlement status updated.')
    },
    onError: error => {
      showError(resolveErrorMessage(error, 'Could not update settlement.'))
    },
  })

  const createVendorMutation = useMutation({
    mutationFn: () =>
      projectsService.createVendor(projectId, {
        name: newVendorName.trim(),
        category: newVendorCategory,
        phone: newVendorPhone.trim() || undefined,
        gstin: newVendorGstin.trim() || undefined,
        bankUpiRef: newVendorUpi.trim() || undefined,
        defaultRate: Number(newVendorRate) || 0,
      }),
    onSuccess: async res => {
      await queryClient.invalidateQueries({ queryKey: ['project-vendors', projectId] })
      showSuccess(`Vendor "${res.vendor.name}" added to project directory.`)
      setVendorModalOpen(false)
      setNewVendorName('')
      setNewVendorPhone('')
      setNewVendorGstin('')
      setNewVendorUpi('')
      setNewVendorRate('')
      setFormError(null)
    },
    onError: error => {
      const msg = resolveErrorMessage(error, 'Could not create vendor.')
      setFormError(msg)
      showError(msg)
    },
  })

  function resetSettlementForm() {
    setFormError(null)
    setVendorId('')
    setVendorName('')
    setDepartment('production')
    setCommittedAmount('')
    setApprovedAmount('')
    setAdvancePaid('')
    setBalanceSettled('')
    setGstRate('18')
    setTdsRate('2')
    setPaymentStatus('committed')
    setPaymentMode('BANK')
    setUtrReference('')
    setIsRefundableDeposit(false)
  }

  const settlements = useMemo(
    () => settlementsQ.data?.settlements ?? [],
    [settlementsQ.data?.settlements],
  )
  const vendors = vendorsQ.data?.vendors ?? []
  const summary = settlementsQ.data?.summary ?? {
    committedTotal: 0,
    approvedTotal: 0,
    advancePaidTotal: 0,
    balanceSettledTotal: 0,
    gstTotal: 0,
    tdsTotal: 0,
    outstandingLiability: 0,
    refundableDepositsHeld: 0,
  }

  const filteredSettlements = useMemo(() => {
    const q = search.trim().toLowerCase()
    return settlements.filter(item => {
      if (statusFilter !== 'all' && item.paymentStatus !== statusFilter) return false
      if (departmentFilter !== 'all' && item.department !== departmentFilter) return false
      if (!q) return true
      return (
        item.vendorName.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q) ||
        (item.utrReference ?? '').toLowerCase().includes(q)
      )
    })
  }, [departmentFilter, search, settlements, statusFilter])

  const paginatedRows = useMemo(() => {
    const safePage = Math.min(page, Math.max(1, Math.ceil(filteredSettlements.length / pageSize)))
    const start = (safePage - 1) * pageSize
    return filteredSettlements.slice(start, start + pageSize)
  }, [filteredSettlements, page, pageSize])

  const kpiItems: OpenKpiItem[] = [
    {
      id: 'vendor-committed',
      label: 'Committed Obligation',
      value: formatCurrency(summary.approvedTotal || summary.committedTotal, currency),
      subtext: `${settlements.length} ledger entr${settlements.length === 1 ? 'y' : 'ies'}`,
    },
    {
      id: 'vendor-paid',
      label: 'Advance & Settled',
      value: formatCurrency(roundMoneyClient(summary.advancePaidTotal + summary.balanceSettledTotal), currency),
      subtext: `GST ${formatCurrency(summary.gstTotal, currency)} · TDS ${formatCurrency(summary.tdsTotal, currency)}`,
    },
    {
      id: 'vendor-outstanding',
      label: 'Outstanding Liability',
      value: formatCurrency(summary.outstandingLiability, currency),
      subtext: summary.outstandingLiability > 0 ? 'Balance payable to vendors' : 'All obligations settled',
      tone: summary.outstandingLiability > 0 ? 'warning' : 'default',
    },
    {
      id: 'vendor-deposits',
      label: 'Refundable Deposits',
      value: formatCurrency(summary.refundableDepositsHeld, currency),
      subtext: 'Held by vendors / locations',
    },
  ]

  const baseObligationPreview = Math.max(0, Number(approvedAmount || committedAmount) || 0)
  const gstPreview = roundMoneyClient((baseObligationPreview * (Number(gstRate) || 0)) / 100)
  const tdsPreview = roundMoneyClient((baseObligationPreview * (Number(tdsRate) || 0)) / 100)
  const netPayablePreview = Math.max(0, roundMoneyClient(baseObligationPreview + gstPreview - tdsPreview))

  function handleSelectExistingVendor(nextId: string) {
    setVendorId(nextId)
    const found = vendors.find(v => v.id === nextId)
    if (found) {
      setVendorName(found.name)
      if (!committedAmount && found.defaultRate > 0) {
        setCommittedAmount(String(found.defaultRate))
      }
    }
  }

  return (
    <div className="space-y-4">
      <OpenKpiStrip items={kpiItems} />

      {settlementsQ.data?.schemaPending ? (
        <div className="border-l-2 border-amber-500/70 bg-amber-500/[0.06] px-4 py-2.5 text-[12.5px] text-amber-700 dark:text-amber-300">
          Vendor & Payout Settlement tables will activate once database migration 034 is applied.
        </div>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" />
            <input
              type="text"
              value={search}
              onChange={event => {
                setSearch(event.target.value)
                setPage(1)
              }}
              placeholder="Search vendor or UTR..."
              className={cn(FORM_INPUT_CLASS, 'pl-8 pr-8')}
            />
            {search ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setPage(1)
                }}
                aria-label="Clear vendor search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="w-40">
            <AppSelect
              value={departmentFilter}
              onChange={val => {
                setDepartmentFilter(val)
                setPage(1)
              }}
              ariaLabel="Filter department"
              options={[{ value: 'all', label: 'All Departments' }, ...DEPARTMENT_OPTIONS]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[color:var(--app-border)] p-0.5">
            {(['all', 'committed', 'approved', 'advance_paid', 'settled'] as const).map(status => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status)
                  setPage(1)
                }}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                  statusFilter === status
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {status === 'all' ? 'All' : statusLabel(status)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/budget')}
            className={FORM_BTN_SECONDARY}
          >
            <span>Budget Plan</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFormError(null)
              setVendorModalOpen(true)
            }}
            className={FORM_BTN_SECONDARY}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Add Vendor</span>
          </button>
          <button
            type="button"
            onClick={() => {
              resetSettlementForm()
              setSettlementModalOpen(true)
            }}
            className={FORM_BTN_PRIMARY}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Record Settlement</span>
          </button>
        </div>
      </div>

      {settlementsQ.isLoading ? (
        <div className="py-12 text-center text-[13px] text-[color:var(--app-muted)]">
          Loading vendor payout ledger...
        </div>
      ) : filteredSettlements.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[color:var(--app-surface-recessed)] text-[color:var(--app-muted)]">
            <Wallet className="h-5 w-5" />
          </div>
          <p className="mt-3 text-[14px] font-medium text-[color:var(--app-text)]">
            No vendor settlements logged
          </p>
          <p className="mt-1 max-w-md text-[12.5px] text-[color:var(--app-muted)]">
            Track committed POs, advances, TDS/GST withholdings, UTR references, and refundable deposits.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Vendor & Dept</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Committed / Net</th>
                <th className={cn(CANVAS_TH, 'text-right')}>GST / TDS</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Paid & UTR</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Balance & Status</th>
                <th className={cn(CANVAS_TH, 'w-12 text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedRows.map(row => (
                <tr key={row.id} className={CANVAS_ROW}>
                  <td className="px-3 py-3.5 align-top">
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {row.vendorName}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[color:var(--app-muted)]">
                        <span className="capitalize">{row.department}</span>
                        {row.isRefundableDeposit ? (
                          <span className="rounded border border-[color:var(--app-border)] px-1.5 py-0 text-[10px]">
                            {row.depositRefundedAt ? 'Deposit Refunded' : 'Refundable Deposit'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-3.5 text-right align-top tabular-nums">
                    <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                      {formatCurrency(row.netPayable, currency)}
                    </p>
                    <p className="text-[11.5px] text-[color:var(--app-muted)]">
                      Base {formatCurrency(row.approvedAmount || row.committedAmount, currency)}
                    </p>
                  </td>

                  <td className="px-3 py-3.5 text-right align-top tabular-nums">
                    <p className="text-[12.5px] text-[color:var(--app-text-secondary)]">
                      +{formatCurrency(row.gstAmount, currency)} GST
                    </p>
                    <p className="text-[11.5px] text-[color:var(--app-muted)]">
                      -{formatCurrency(row.tdsAmount, currency)} TDS
                    </p>
                  </td>

                  <td className="px-3 py-3.5 text-right align-top tabular-nums">
                    <p className="text-[13px] font-medium text-[color:var(--app-text)]">
                      {formatCurrency(roundMoneyClient(row.advancePaid + row.balanceSettled), currency)}
                    </p>
                    <p className="font-mono text-[11px] text-[color:var(--app-muted)]">
                      {row.utrReference ? `UTR ${row.utrReference}` : row.paymentMode ?? 'Pending ref'}
                    </p>
                  </td>

                  <td className="px-3 py-3.5 text-right align-top tabular-nums">
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge variant={statusVariant(row.paymentStatus)} label={statusLabel(row.paymentStatus)} />
                      {row.outstandingBalance > 0 ? (
                        <span className="text-[11.5px] text-amber-600 dark:text-amber-300">
                          Due {formatCurrency(row.outstandingBalance, currency)}
                        </span>
                      ) : null}
                    </div>
                  </td>

                  <td className="px-3 py-3.5 text-right align-top">
                    {row.paymentStatus !== 'settled' || (row.isRefundableDeposit && !row.depositRefundedAt) ? (
                      <ActionMenu
                        triggerLabel={`Actions for ${row.vendorName}`}
                        items={[
                          ...(row.paymentStatus !== 'settled'
                            ? [
                                {
                                  id: 'mark-settled',
                                  label: 'Mark Settled',
                                  icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                                  onSelect: () =>
                                    updateSettlementMutation.mutate({
                                      settlementId: row.id,
                                      paymentStatus: 'settled',
                                      balanceSettled: Math.max(0, roundMoneyClient(row.netPayable - row.advancePaid)),
                                    }),
                                },
                              ]
                            : []),
                          ...(row.isRefundableDeposit && !row.depositRefundedAt
                            ? [
                                {
                                  id: 'refund-deposit',
                                  label: 'Mark Deposit Refunded',
                                  icon: <Wallet className="h-3.5 w-3.5" />,
                                  onSelect: () =>
                                    updateSettlementMutation.mutate({
                                      settlementId: row.id,
                                      depositRefunded: true,
                                    }),
                                },
                              ]
                            : []),
                        ]}
                      />
                    ) : (
                      <span className="text-xs text-[color:var(--app-muted)]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredSettlements.length}
            onPageChange={setPage}
            onPageSizeChange={size => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </div>
      )}

      {/* Record Settlement Modal */}
      <AppModal
        open={settlementModalOpen}
        onClose={() => setSettlementModalOpen(false)}
        isSubmitting={recordSettlementMutation.isPending}
        maxWidthClassName="max-w-2xl"
        title="Record Vendor Settlement"
        subtitle="Log PO commitments, advances, tax deductions, and UTR payout references."
        footer={
          <>
            <button
              type="button"
              disabled={recordSettlementMutation.isPending}
              onClick={() => setSettlementModalOpen(false)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={recordSettlementMutation.isPending || vendorName.trim().length < 2}
              onClick={() => recordSettlementMutation.mutate()}
              className={FORM_BTN_PRIMARY}
            >
              {recordSettlementMutation.isPending ? 'Saving...' : 'Save Settlement'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {formError ? (
            <div className="border-l-2 border-red-500 bg-red-500/[0.08] px-3 py-2 text-[12.5px] text-red-600 dark:text-red-300">
              {formError}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {vendors.length > 0 ? (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                  Saved Vendor (Optional)
                </label>
                <AppSelect
                  value={vendorId}
                  onChange={handleSelectExistingVendor}
                  ariaLabel="Saved vendor"
                  options={[{ value: '', label: 'Enter vendor manually' }, ...vendors.map(v => ({ value: v.id, label: v.name }))]}
                />
              </div>
            ) : null}

            <div className={vendors.length === 0 ? 'sm:col-span-2' : undefined}>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Vendor Name *
              </label>
              <input
                type="text"
                value={vendorName}
                onChange={e => setVendorName(e.target.value)}
                placeholder="e.g., CineRent Grips & Lights"
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Department
              </label>
              <AppSelect value={department} onChange={setDepartment} options={DEPARTMENT_OPTIONS} />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Payment Status
              </label>
              <AppSelect
                value={paymentStatus}
                onChange={val => setPaymentStatus(val as VendorSettlement['paymentStatus'])}
                options={[...STATUS_OPTIONS]}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Committed Amount ({currency})
              </label>
              <input
                type="number"
                min={0}
                value={committedAmount}
                onChange={e => setCommittedAmount(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Approved Amount ({currency})
              </label>
              <input
                type="number"
                min={0}
                value={approvedAmount}
                placeholder={committedAmount || 'Same as committed'}
                onChange={e => setApprovedAmount(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                GST Rate (%)
              </label>
              <input
                type="number"
                min={0}
                max={28}
                step="0.5"
                value={gstRate}
                onChange={e => setGstRate(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                TDS Rate (%)
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step="0.5"
                value={tdsRate}
                onChange={e => setTdsRate(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Advance Paid ({currency})
              </label>
              <input
                type="number"
                min={0}
                value={advancePaid}
                onChange={e => setAdvancePaid(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Balance Settled ({currency})
              </label>
              <input
                type="number"
                min={0}
                value={balanceSettled}
                onChange={e => setBalanceSettled(e.target.value)}
                className={FORM_INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                Payment Mode
              </label>
              <AppSelect
                value={paymentMode}
                onChange={val => setPaymentMode(val as typeof paymentMode)}
                options={PAYMENT_MODE_OPTIONS}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
                UTR / Transaction Reference
              </label>
              <input
                type="text"
                value={utrReference}
                onChange={e => setUtrReference(e.target.value)}
                placeholder="e.g., UTRN492018831"
                className={FORM_INPUT_CLASS}
              />
            </div>
          </div>

          <TaperedDivider />

          <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3.5 py-2.5 text-[12.5px]">
            <label className="inline-flex cursor-pointer items-center gap-2 text-[color:var(--app-text)]">
              <input
                type="checkbox"
                checked={isRefundableDeposit}
                onChange={e => setIsRefundableDeposit(e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
              <span>Track as Refundable Deposit</span>
            </label>
            <div className="tabular-nums text-right">
              <span className="text-[color:var(--app-muted)]">Net Payable: </span>
              <span className="font-semibold text-[color:var(--app-text)]">
                {formatCurrency(netPayablePreview, currency)}
              </span>
            </div>
          </div>
        </div>
      </AppModal>

      {/* Add Vendor Modal */}
      <AppModal
        open={vendorModalOpen}
        onClose={() => setVendorModalOpen(false)}
        isSubmitting={createVendorMutation.isPending}
        title="Add Project Vendor"
        subtitle="Save vendor tax and payment details for faster PO & settlement tracking."
        footer={
          <>
            <button
              type="button"
              disabled={createVendorMutation.isPending}
              onClick={() => setVendorModalOpen(false)}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={createVendorMutation.isPending || newVendorName.trim().length < 2}
              onClick={() => createVendorMutation.mutate()}
              className={FORM_BTN_PRIMARY}
            >
              {createVendorMutation.isPending ? 'Adding...' : 'Save Vendor'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Vendor Name *
            </label>
            <input
              type="text"
              value={newVendorName}
              onChange={e => setNewVendorName(e.target.value)}
              placeholder="e.g., FilmCraft Sound Rentals"
              className={FORM_INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Category
            </label>
            <input
              type="text"
              value={newVendorCategory}
              onChange={e => setNewVendorCategory(e.target.value)}
              placeholder="equipment, catering, location..."
              className={FORM_INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Default Rate ({currency})
            </label>
            <input
              type="number"
              min={0}
              value={newVendorRate}
              onChange={e => setNewVendorRate(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              GSTIN
            </label>
            <input
              type="text"
              value={newVendorGstin}
              onChange={e => setNewVendorGstin(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Phone / Contact
            </label>
            <input
              type="text"
              value={newVendorPhone}
              onChange={e => setNewVendorPhone(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[color:var(--app-text-secondary)]">
              Bank Account / UPI Reference
            </label>
            <input
              type="text"
              value={newVendorUpi}
              onChange={e => setNewVendorUpi(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
          </div>
        </div>
      </AppModal>
    </div>
  )
}
