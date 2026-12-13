import { adminClient } from '../config/supabaseClient'
import { getProjectCurrencyCode } from './projectFinance.service'

export type BudgetHistoryEventType =
  | 'total_budget_updated'
  | 'dept_allocation_updated'
  | 'expense_logged'
  | 'expense_approved'
  | 'expense_removed'

export interface BudgetHistoryRecord {
  id: string
  projectId: string
  eventType: BudgetHistoryEventType
  department: string | null
  previousAmount: number
  newAmount: number
  deltaAmount: number
  currency: string
  reason: string | null
  changedBy: string | null
  changedByName: string
  changedByRole: string | null
  createdAt: string
}

export interface RecordBudgetHistoryInput {
  projectId: string
  eventType: BudgetHistoryEventType
  department?: string | null
  previousAmount?: number
  newAmount?: number
  deltaAmount?: number
  currency?: string | null
  reason?: string | null
  changedBy?: string | null
  changedByName?: string | null
  changedByRole?: string | null
}

export interface ListBudgetHistoryParams {
  projectId: string
  page?: number
  pageSize?: number
  eventType?: string
  department?: string
}

function isMissingBudgetHistoryTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const code = (error as { code?: string }).code
  return code === '42P01' || code === 'PGRST205'
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number(value.toFixed(2))
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) {
      return Number(parsed.toFixed(2))
    }
  }
  return fallback
}

async function resolveActorName(
  userId: string | null | undefined,
  fallback?: string | null,
): Promise<string> {
  if (fallback && fallback.trim()) {
    return fallback.trim()
  }
  if (!userId) {
    return 'ProdSync'
  }

  try {
    const { data, error } = await adminClient
      .from('users')
      .select('full_name, email')
      .eq('id', userId)
      .maybeSingle()

    if (error || !data) {
      return 'ProdSync'
    }

    const row = data as { full_name?: string | null; email?: string | null }
    return row.full_name?.trim() || row.email?.trim() || 'ProdSync'
  } catch {
    return 'ProdSync'
  }
}

export async function recordBudgetHistory(input: RecordBudgetHistoryInput): Promise<void> {
  try {
    const previousAmount = toNumber(input.previousAmount, 0)
    const newAmount = toNumber(input.newAmount, 0)
    const deltaAmount =
      input.deltaAmount !== undefined
        ? toNumber(input.deltaAmount, 0)
        : Number((newAmount - previousAmount).toFixed(2))

    const [currency, changedByName] = await Promise.all([
      input.currency?.trim()
        ? Promise.resolve(input.currency.trim().toUpperCase())
        : getProjectCurrencyCode(input.projectId).catch(() => 'INR'),
      resolveActorName(input.changedBy, input.changedByName),
    ])

    const { error } = await adminClient.from('project_budget_history').insert({
      project_id: input.projectId,
      event_type: input.eventType,
      department: input.department?.trim() || null,
      previous_amount: previousAmount,
      new_amount: newAmount,
      delta_amount: deltaAmount,
      currency,
      reason: input.reason?.trim() || null,
      changed_by: input.changedBy || null,
      changed_by_name: changedByName,
      changed_by_role: input.changedByRole?.trim() || null,
    })

    if (error) {
      if (isMissingBudgetHistoryTableError(error)) {
        console.warn('[budgetHistory] project_budget_history table not created yet; skipping audit write')
        return
      }
      throw error
    }
  } catch (err) {
    if (isMissingBudgetHistoryTableError(err)) {
      return
    }
    console.error('[budgetHistory] Failed to record budget audit entry', err)
  }
}

export async function listBudgetHistory(params: ListBudgetHistoryParams) {
  const page = Math.max(1, Math.floor(params.page ?? 1))
  const pageSize = Math.min(50, Math.max(1, Math.floor(params.pageSize ?? 5)))
  const from = (page - 1) * pageSize
  const to = from + pageSize - 1

  let query = adminClient
    .from('project_budget_history')
    .select('*', { count: 'exact' })
    .eq('project_id', params.projectId)
    .order('created_at', { ascending: false })
    .range(from, to)

  if (params.eventType && params.eventType !== 'all') {
    if (params.eventType === 'expenses') {
      query = query.in('event_type', ['expense_logged', 'expense_approved', 'expense_removed'])
    } else {
      query = query.eq('event_type', params.eventType)
    }
  }

  if (params.department && params.department !== 'all') {
    query = query.eq('department', params.department)
  }

  const { data, error, count } = await query
  if (error) {
    if (isMissingBudgetHistoryTableError(error)) {
      return {
        items: [] as BudgetHistoryRecord[],
        total: 0,
        page,
        pageSize,
        totalPages: 1,
      }
    }
    throw error
  }

  const rows = (data ?? []) as Array<{
    id: string
    project_id: string
    event_type: BudgetHistoryEventType
    department: string | null
    previous_amount: number | string | null
    new_amount: number | string | null
    delta_amount: number | string | null
    currency: string | null
    reason: string | null
    changed_by: string | null
    changed_by_name: string | null
    changed_by_role: string | null
    created_at: string
  }>

  const total = count ?? rows.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  return {
    items: rows.map(
      (row): BudgetHistoryRecord => ({
        id: row.id,
        projectId: row.project_id,
        eventType: row.event_type,
        department: row.department,
        previousAmount: toNumber(row.previous_amount),
        newAmount: toNumber(row.new_amount),
        deltaAmount: toNumber(row.delta_amount),
        currency: row.currency ?? 'INR',
        reason: row.reason,
        changedBy: row.changed_by,
        changedByName: row.changed_by_name ?? 'ProdSync',
        changedByRole: row.changed_by_role,
        createdAt: row.created_at,
      }),
    ),
    total,
    page,
    pageSize,
    totalPages,
  }
}
