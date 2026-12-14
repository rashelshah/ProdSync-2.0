export function formatPriorityLabel(priority: string) {
  if (priority === 'emergency') return 'High Priority'
  if (priority === 'high') return 'Urgent'
  if (priority === 'low') return 'Low'
  return 'Normal'
}
