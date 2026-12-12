import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, FileSpreadsheet, Upload, X } from 'lucide-react'
import { useScrollLock } from '@/hooks/useScrollLock'
import { showError, showSuccess } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import {
  buildProdSyncImportBundle,
  commitBudgetImport,
  commitBudgetImportIntoProject,
  DEPARTMENT_OPTIONS,
  lineTotal,
  parseSheetSafely,
  pickBestSheet,
  readWorkbookFile,
  type ImportBucket,
  type ParsedBudgetLine,
  type ParsedProjectPreview,
  type ParsedWorkbookSheet,
} from '@/modules/projects/utils/budgetSheetParser'
import { cn, formatCurrency } from '@/utils'
import type { ProjectCurrency } from '@/types'

/** When set, the import replaces this project's budget and planning instead of creating a new project. */
export interface BudgetImportTarget {
  projectId: string
  projectName: string
  currency: ProjectCurrency
  currentBudget: number
}

interface ExcelBudgetImportModalProps {
  open: boolean
  onClose: () => void
  target?: BudgetImportTarget
  onImported: (result: { projectId: string; currency: ProjectCurrency; name: string }) => void | Promise<void>
}

const MAX_FILE_BYTES = 25 * 1024 * 1024

export function ExcelBudgetImportModal({ open, onClose, target, onImported }: ExcelBudgetImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [fileName, setFileName] = useState('')
  const [sheets, setSheets] = useState<ParsedWorkbookSheet[]>([])
  const [activeSheetName, setActiveSheetName] = useState('')
  const [preview, setPreview] = useState<ParsedProjectPreview | null>(null)
  const [isImporting, setIsImporting] = useState(false)
  const [filterBucket, setFilterBucket] = useState<'all' | ImportBucket>('all')
  const [confirming, setConfirming] = useState(false)
  useScrollLock(open)

  const bundle = useMemo(() => (preview ? buildProdSyncImportBundle(preview) : null), [preview])
  const lineCountBySheet = useMemo(
    () => new Map(sheets.map(s => [s.name, parseSheetSafely(s, fileName).lines.length])),
    [sheets, fileName],
  )

  // Importing into an existing project: amounts are taken in the project's own currency and name.
  function adopt(next: ParsedProjectPreview): ParsedProjectPreview {
    if (!target) return next
    const warnings = next.detectedCurrency && next.detectedCurrency !== target.currency
      ? [`This sheet looks like ${next.detectedCurrency}, but the project uses ${target.currency}. Amounts are imported as ${target.currency} without conversion.`, ...next.warnings]
      : next.warnings
    return { ...next, currency: target.currency, projectName: target.projectName, warnings }
  }

  function resetState() {
    setConfirming(false)
    setFileName('')
    setSheets([])
    setActiveSheetName('')
    setPreview(null)
    setFilterBucket('all')
  }

  // Escape closes the dialog (unless an import is in flight).
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!open || typeof document === 'undefined') return null

  function handleClose() {
    if (isImporting) return
    resetState()
    onClose()
  }

  async function handleFileSelected(file: File) {
    if (file.size > MAX_FILE_BYTES) {
      showError('That file is larger than 25 MB. Export just the budget tab as .csv and try again.')
      return
    }
    try {
      const buffer = await file.arrayBuffer()
      const parsedSheets = await readWorkbookFile(buffer, file.name)
      const best = pickBestSheet(parsedSheets, file.name)
      setFileName(file.name)
      setSheets(parsedSheets)
      setActiveSheetName(best.sheet.name)
      setPreview(adopt(best.preview))
      setConfirming(false)
      if (best.preview.lines.length === 0) {
        showError('No budget lines were found in this sheet. Try another tab.')
      } else {
        showSuccess(`Loaded "${file.name}" (${parsedSheets.length} sheet${parsedSheets.length > 1 ? 's' : ''})`)
      }
    } catch (err) {
      console.error('[budget-import] could not read file', err)
      showError(err instanceof Error ? err.message : 'Unable to parse spreadsheet. Upload an .xlsx or .csv file.')
    }
  }

  function handleSheetSwitch(sheetName: string) {
    const sheet = sheets.find(s => s.name === sheetName)
    if (!sheet) return
    setActiveSheetName(sheetName)
    setPreview(adopt(parseSheetSafely(sheet, fileName)))
    setConfirming(false)
  }

  function updateLine(lineId: string, patch: Partial<ParsedBudgetLine>) {
    setPreview(prev => {
      if (!prev) return prev
      return {
        ...prev,
        lines: prev.lines.map(line => {
          if (line.id !== lineId) return line
          const next = { ...line, ...patch }
          if (patch.departmentId) {
            const dept = DEPARTMENT_OPTIONS.find(d => d.id === patch.departmentId)
            if (dept) {
              next.departmentName = dept.name
              next.moduleKey = dept.moduleKey
              next.allocationDepartment = next.bucket === 'crew' ? 'crew' : dept.allocationDepartment
            }
          }
          if (patch.bucket === 'crew') {
            next.allocationDepartment = 'crew'
          } else if (patch.bucket === 'cast') {
            next.departmentId = 'dept-actor-juniors'
            next.departmentName = 'Actor & Juniors'
            next.moduleKey = 'actors'
            next.allocationDepartment = 'production'
          }
          next.total = lineTotal(next)
          return next
        }),
      }
    })
  }

  async function handleCommitImport() {
    if (!preview || !bundle) return
    if (!target && preview.projectName.trim().length < 2) {
      showError('Please enter a project name (at least 2 characters) before importing.')
      return
    }

    setIsImporting(true)
    try {
      if (target) {
        await commitBudgetImportIntoProject(bundle, target.projectId, projectsService)
        showSuccess(`Budget imported into "${target.projectName}" (${formatCurrency(bundle.totals.grandTotal, target.currency)}).`)
        await onImported({ projectId: target.projectId, currency: target.currency, name: target.projectName })
      } else {
        const created = await commitBudgetImport(bundle, projectsService)
        showSuccess(`Imported "${created.name}" (${formatCurrency(bundle.totals.grandTotal, created.currency)}) into ProdSync!`)
        await onImported({ projectId: created.id, currency: created.currency, name: created.name })
      }
      resetState()
      onClose()
    } catch (err) {
      setConfirming(false)
      showError(err instanceof Error ? err.message : 'Could not import the budget into ProdSync.')
    } finally {
      setIsImporting(false)
    }
  }

  const visibleLines = (preview?.lines ?? []).filter(l => filterBucket === 'all' || l.bucket === filterBucket)

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isImporting) {
          handleClose()
        }
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Import Excel or CSV budget" className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500/15 text-orange-500">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-zinc-900 dark:text-white">{target ? `Import budget into "${target.projectName}"` : 'Import Excel / CSV Budget Sheet'}</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Upload an .xlsx or .csv budget sheet to map Crew, Cast, Expenses, and department allocations.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-900 dark:hover:text-white"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {!preview ? (
            <div className="space-y-4">
              <div
                onDragOver={e => e.preventDefault()}
                onDrop={e => {
                  e.preventDefault()
                  const file = e.dataTransfer.files?.[0]
                  if (file) void handleFileSelected(file)
                }}
                onClick={() => fileInputRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-zinc-300 bg-zinc-50/70 px-6 py-12 text-center transition hover:border-orange-400 hover:bg-orange-50/30 dark:border-zinc-700 dark:bg-zinc-900/40 dark:hover:border-orange-500/60"
              >
                <Upload className="h-9 w-9 text-orange-500" />
                <div>
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                    Drop any Excel (.xlsx) or CSV budget sheet here, or click to browse
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Supports multi-tab workbooks, INR/USD/EUR detection and line-by-line edits before anything is created.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv"
                  className="hidden"
                  onChange={e => {
                    const file = e.target.files?.[0]
                    if (file) void handleFileSelected(file)
                  }}
                />
              </div>

            </div>
          ) : (
            <div className="space-y-4">
              {/* Sheet selector + file metadata */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/60">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-zinc-700 dark:text-zinc-200">{fileName}</span>
                  {sheets.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-xs text-zinc-400">Tab:</span>
                      {sheets.map(s => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => handleSheetSwitch(s.name)}
                          className={cn(
                            'rounded-lg px-2.5 py-1 text-xs font-medium transition',
                            s.name === activeSheetName
                              ? 'bg-orange-500 text-black'
                              : 'bg-white text-zinc-600 hover:bg-zinc-100 dark:bg-zinc-800 dark:text-zinc-300',
                          )}
                        >
                          {s.name} ({lineCountBySheet.get(s.name) ?? 0})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetState}
                  className="text-xs font-medium text-orange-600 hover:underline dark:text-orange-400"
                >
                  Choose another file
                </button>
              </div>

              {/* Project Metadata Form (new projects only) */}
              {!target && <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="space-y-1 text-xs lg:col-span-2">
                  <span className="font-medium text-zinc-500">Project Name</span>
                  <input
                    value={preview.projectName}
                    onChange={e => setPreview({ ...preview, projectName: e.target.value })}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-500">Client</span>
                  <input
                    value={preview.client}
                    onChange={e => setPreview({ ...preview, client: e.target.value })}
                    placeholder="Client name"
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-500">Production House</span>
                  <input
                    value={preview.productionHouse}
                    onChange={e => setPreview({ ...preview, productionHouse: e.target.value })}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                  />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-zinc-500">Currency</span>
                  <select
                    value={preview.currency}
                    onChange={e => setPreview({ ...preview, currency: e.target.value as ProjectCurrency })}
                    className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </label>
              </div>}

              {/* Reconciled Totals Strip */}
              {bundle && (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="text-xs text-zinc-500">Reconciled Grand Total</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {formatCurrency(bundle.totals.grandTotal, preview.currency)}
                    </div>
                    {preview.detectedGrandTotal != null && (
                      Math.abs(preview.detectedGrandTotal - bundle.totals.grandTotal) < 0.01 ? (
                        <div className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                          Matches sheet total: {formatCurrency(preview.detectedGrandTotal, preview.currency)}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                          Sheet total is {formatCurrency(preview.detectedGrandTotal, preview.currency)} (differs)
                        </div>
                      )
                    )}
                  </div>
                  <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="text-xs text-zinc-500">Crew ({bundle.totals.crewCount})</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {formatCurrency(bundle.totals.crewCost, preview.currency)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="text-xs text-zinc-500">Cast ({bundle.totals.castCount})</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {formatCurrency(bundle.totals.castCost, preview.currency)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="text-xs text-zinc-500">Expenses, Hires &amp; Post</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-zinc-900 dark:text-white">
                      {formatCurrency(bundle.totals.expenseCost, preview.currency)}
                    </div>
                  </div>
                </div>
              )}

              {target && confirming && bundle && (
                <div role="alert" className="space-y-1 rounded-2xl border border-red-300/70 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                  <p className="font-semibold">Replace the budget and planning of "{target.projectName}"?</p>
                  <p>
                    The project budget changes from {formatCurrency(target.currentBudget, target.currency)} to {formatCurrency(bundle.totals.grandTotal, target.currency)}. Crew, Cast and Expense
                    planning and the 7 department allocations are replaced with this sheet. Actual spend, expenses already logged and team members are not touched.
                    If anything fails the previous planning is restored automatically.
                  </p>
                </div>
              )}

              {preview.warnings.length > 0 && (
                <div className="space-y-1 rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  {preview.warnings.map(w => (
                    <p key={w} className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</p>
                  ))}
                </div>
              )}

              {/* Bucket Filter Tabs */}
              <div className="flex flex-wrap items-center gap-2">
                {(['all', 'crew', 'cast', 'expense'] as const).map(bucket => (
                  <button
                    key={bucket}
                    type="button"
                    onClick={() => setFilterBucket(bucket)}
                    className={cn(
                      'rounded-xl px-3 py-1.5 text-xs font-medium capitalize transition',
                      filterBucket === bucket
                        ? 'bg-orange-500 text-black'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300',
                    )}
                  >
                    {bucket === 'all' ? `All Rows (${preview.lines.length})` : `${bucket} (${preview.lines.filter(l => l.bucket === bucket).length})`}
                  </button>
                ))}
              </div>

              {/* Editable Line Items Table */}
              <div className="overflow-x-auto rounded-2xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70">
                    <tr>
                      <th className="px-3 py-2.5">Use</th>
                      <th className="px-3 py-2.5">Particulars</th>
                      <th className="px-3 py-2.5">Section</th>
                      <th className="px-3 py-2.5">Target Bucket</th>
                      <th className="px-3 py-2.5">Department</th>
                      <th className="px-3 py-2.5 text-right">Qty</th>
                      <th className="px-3 py-2.5 text-right">Days</th>
                      <th className="px-3 py-2.5 text-right">Rate</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {visibleLines.map(line => (
                      <tr key={line.id} className={cn(!line.included && 'opacity-45')}>
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={line.included}
                            onChange={e => updateLine(line.id, { included: e.target.checked })}
                            aria-label={`Include ${line.particulars}`}
                            className="accent-orange-500"
                          />
                        </td>
                        <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-100">{line.particulars}</td>
                        <td className="px-3 py-2 text-zinc-500">{line.sourceSection}</td>
                        <td className="px-3 py-2">
                          <select
                            value={line.bucket}
                            onChange={e => updateLine(line.id, { bucket: e.target.value as ImportBucket })}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          >
                            <option value="crew">Crew</option>
                            <option value="cast">Cast</option>
                            <option value="expense">Expense</option>
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={line.departmentId}
                            onChange={e => updateLine(line.id, { departmentId: e.target.value })}
                            className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
                          >
                            {DEPARTMENT_OPTIONS.map(d => (
                              <option key={d.id} value={d.id}>{d.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.qty}
                            onChange={e => updateLine(line.id, { qty: Number(e.target.value) || 0 })}
                            className="w-16 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-right font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={1}
                            value={line.days}
                            onChange={e => updateLine(line.id, { days: Math.max(1, Number(e.target.value) || 1) })}
                            className="w-14 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-right font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </td>
                        <td className="px-2 py-2 text-right">
                          <input
                            type="number"
                            min={0}
                            value={line.rate}
                            onChange={e => updateLine(line.id, { rate: Number(e.target.value) || 0 })}
                            className="w-24 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-right font-mono tabular-nums dark:border-zinc-700 dark:bg-zinc-900"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-zinc-900 dark:text-white">
                          {formatCurrency(lineTotal(line), preview.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div className="text-xs text-zinc-500">
            {preview && bundle
              ? `${preview.lines.filter(l => l.included).length} items selected · ${target ? 'Replaces this project’s budget, planning steps and 7-department allocations' : 'Sets the project budget, fills the planning steps and the 7-department allocations'}`
              : 'Drop any production budget spreadsheet to begin.'}
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Cancel
            </button>
            {target && confirming && (
              <button
                type="button"
                disabled={isImporting}
                onClick={() => setConfirming(false)}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                Back
              </button>
            )}
            <button
              type="button"
              disabled={!preview || !bundle || bundle.totals.grandTotal <= 0 || isImporting}
              onClick={() => (target && !confirming ? setConfirming(true) : void handleCommitImport())}
              className={cn(
                'rounded-xl px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                target && confirming ? 'bg-red-600 text-white hover:bg-red-500' : 'bg-orange-500 text-black hover:bg-orange-400',
              )}
            >
              {isImporting
                ? (target ? 'Importing...' : 'Creating Project...')
                : target
                  ? (confirming ? 'Yes, replace budget & planning' : 'Replace budget & planning')
                  : 'Import & Open Planning Wizard'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
