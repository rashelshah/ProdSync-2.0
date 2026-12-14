import type {
  BudgetAllocationDepartment,
  ProjectBudgetAllocation,
  ProjectCurrency,
  ProjectDepartment,
  ProjectPhase,
  ProjectRecord,
  ProjectStage,
} from '@/types'

export type SettingsTabId = 'general' | 'budget' | 'team' | 'phase'

export interface SettingsTabDefinition {
  id: SettingsTabId
  label: string
}

export const SETTINGS_TABS: SettingsTabDefinition[] = [
  { id: 'general', label: 'General' },
  { id: 'budget', label: 'Budget & Allocation' },
  { id: 'team', label: 'Team & Access' },
  { id: 'phase', label: 'Phase & History' },
]

export function isValidSettingsTab(value: string | null): value is SettingsTabId {
  return value === 'general' || value === 'budget' || value === 'team' || value === 'phase'
}

export const PROJECT_CURRENCIES: Array<{ value: ProjectCurrency; label: string; symbol: string }> = [
  { value: 'INR', label: 'INR (₹)', symbol: '₹' },
  { value: 'USD', label: 'USD ($)', symbol: '$' },
  { value: 'EUR', label: 'EUR (€)', symbol: '€' },
]

export const DEPARTMENTS: Array<{ id: ProjectDepartment; label: string }> = [
  { id: 'camera', label: 'Camera' },
  { id: 'art', label: 'Art' },
  { id: 'transport', label: 'Transport' },
  { id: 'production', label: 'Production' },
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'post', label: 'Post' },
  { id: 'actors', label: 'Actor & Juniors' },
]

export const ALLOCATION_DEPARTMENTS: Array<{ id: BudgetAllocationDepartment; label: string }> = [
  { id: 'transport', label: 'Transport' },
  { id: 'crew', label: 'Crew & Wages' },
  { id: 'camera', label: 'Camera' },
  { id: 'art', label: 'Art' },
  { id: 'wardrobe', label: 'Wardrobe' },
  { id: 'post', label: 'Post' },
  { id: 'production', label: 'Production' },
]

export interface AllocationRowState {
  department: BudgetAllocationDepartment
  allocatedAmount: string
  allocatedPercentage: string
}

export interface ProjectSettingsFormFields {
  name: string
  location: string
  projectPhase: ProjectPhase
  budget: string
  currency: ProjectCurrency
  startDate: string
  endDate: string
  otRulesLabel: string
  enabledDepartments: ProjectDepartment[]
  autoApproveThreshold: string
  approvalSlaHours: string
}

export function mapAllocationState(row: ProjectBudgetAllocation): AllocationRowState {
  return {
    department: row.department,
    allocatedAmount: row.allocatedAmount ? String(row.allocatedAmount) : '',
    allocatedPercentage: row.allocatedPercentage ? String(row.allocatedPercentage) : '',
  }
}

export function buildProjectBaseline(project: ProjectRecord): ProjectSettingsFormFields {
  return {
    name: project.name ?? '',
    location: project.location ?? '',
    projectPhase: project.projectPhase ?? 'planning',
    budget: String(project.budgetUSD ?? 0),
    currency: project.currency ?? 'INR',
    startDate: project.startDate ?? '',
    endDate: project.endDate ?? '',
    otRulesLabel: project.otRulesLabel ?? '',
    enabledDepartments: project.enabledDepartments ?? [],
    autoApproveThreshold: String(project.autoApproveThreshold ?? 0),
    approvalSlaHours: String(project.approvalSlaHours ?? 12),
  }
}

export function buildAllocationsBaseline(
  projectId: string,
  allocations?: ProjectBudgetAllocation[],
): AllocationRowState[] {
  return ALLOCATION_DEPARTMENTS.map(({ id }) =>
    mapAllocationState(
      allocations?.find(row => row.department === id) ?? {
        id: `${projectId}-${id}`,
        projectId,
        department: id,
        allocatedAmount: 0,
        allocatedPercentage: 0,
        createdAt: new Date(0).toISOString(),
      },
    ),
  )
}

function sameDepartmentSet(left: ProjectDepartment[], right: ProjectDepartment[]): boolean {
  if (left.length !== right.length) return false
  const leftSorted = [...left].sort()
  const rightSorted = [...right].sort()
  return leftSorted.every((dept, index) => dept === rightSorted[index])
}

function sameNumericField(left: string, right: string): boolean {
  const leftTrimmed = left.trim()
  const rightTrimmed = right.trim()
  if (leftTrimmed === rightTrimmed) return true
  const leftNum = Number(leftTrimmed)
  const rightNum = Number(rightTrimmed)
  if (!Number.isFinite(leftNum) || !Number.isFinite(rightNum)) return false
  return Math.abs(leftNum - rightNum) < 0.0001
}

export function areProjectFieldsEqual(left: ProjectSettingsFormFields, right: ProjectSettingsFormFields): boolean {
  return (
    left.name === right.name &&
    left.location === right.location &&
    left.projectPhase === right.projectPhase &&
    sameNumericField(left.budget, right.budget) &&
    left.currency === right.currency &&
    left.startDate === right.startDate &&
    left.endDate === right.endDate &&
    left.otRulesLabel === right.otRulesLabel &&
    sameDepartmentSet(left.enabledDepartments, right.enabledDepartments) &&
    sameNumericField(left.autoApproveThreshold, right.autoApproveThreshold) &&
    sameNumericField(left.approvalSlaHours, right.approvalSlaHours)
  )
}

export function areAllocationRowsEqual(left: AllocationRowState[], right: AllocationRowState[]): boolean {
  if (left.length !== right.length) return false
  return ALLOCATION_DEPARTMENTS.every(({ id }) => {
    const leftRow = left.find(row => row.department === id)
    const rightRow = right.find(row => row.department === id)
    if (!leftRow || !rightRow) return leftRow === rightRow
    return (
      sameNumericField(leftRow.allocatedAmount || '0', rightRow.allocatedAmount || '0') &&
      sameNumericField(leftRow.allocatedPercentage || '0', rightRow.allocatedPercentage || '0')
    )
  })
}

export function mapPhaseToStage(phase: ProjectPhase): ProjectStage {
  switch (phase) {
    case 'production':
      return 'shooting'
    case 'post_production':
    case 'completed':
      return 'post'
    case 'planning':
    case 'pre_production':
    default:
      return 'pre-production'
  }
}

export function getCurrencySymbol(currency: ProjectCurrency): string {
  switch (currency) {
    case 'USD':
      return '$'
    case 'EUR':
      return '€'
    case 'INR':
    default:
      return '₹'
  }
}

/** Format a numeric string with currency-appropriate grouping commas (e.g. Indian 12,00,000 for INR). */
export function formatGroupedNumber(rawValue: string, currency: ProjectCurrency): string {
  const trimmed = rawValue.trim()
  if (!trimmed) return ''
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return trimmed
  const locale = currency === 'INR' ? 'en-IN' : 'en-US'
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  }).format(parsed)
}

/** Strip formatting characters while keeping at most one decimal point and up to 2 decimal places. */
export function sanitizeDecimalInput(input: string): string {
  const cleaned = input.replace(/[^0-9.]/g, '')
  const dotIndex = cleaned.indexOf('.')
  if (dotIndex === -1) return cleaned
  const intPart = cleaned.slice(0, dotIndex)
  const decPart = cleaned.slice(dotIndex + 1).replace(/\./g, '').slice(0, 2)
  return `${intPart}.${decPart}`
}

