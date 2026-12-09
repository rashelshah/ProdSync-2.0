import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { FileSpreadsheet } from 'lucide-react'
import { invalidateProjectData } from '@/context/project-sync'
import { useAuthStore } from '@/features/auth/auth.store'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { canManageProjectWorkflowClient } from '@/features/workflow/projectWorkflow'
import { ExcelBudgetImportModal } from '@/modules/projects/components/ExcelBudgetImportModal'
import type { ProjectRecord } from '@/types'

interface Props {
  project: Pick<ProjectRecord, 'id' | 'name' | 'currency' | 'budgetUSD' | 'ownerId'>
  /** Runs after the import has been saved and project queries were invalidated (e.g. to reload local editor state). */
  onImported?: () => void | Promise<void>
  /** Lets the host pause its own autosave while the dialog is open. */
  onOpenChange?: (open: boolean) => void
  /** Optional class override for the trigger button. */
  className?: string
}

/** "Import Excel / CSV" button for a project the user is already inside. Producers/owners only (the API enforces it too). */
export function ExistingProjectBudgetImport({ project, onImported, onOpenChange, className }: Props) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const projectUser = useProjectUser()

  if (!(canManageProjectWorkflowClient(projectUser) || project.ownerId === user?.id)) return null

  const setOpenState = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }

  return (
    <>
      <button type="button" className={className ?? 'btn-soft'} onClick={() => setOpenState(true)}>
        <FileSpreadsheet className="h-4 w-4" />
        Import Excel / CSV
      </button>
      <ExcelBudgetImportModal
        open={open}
        onClose={() => setOpenState(false)}
        target={{ projectId: project.id, projectName: project.name, currency: project.currency, currentBudget: project.budgetUSD }}
        onImported={async () => {
          await invalidateProjectData(queryClient, { projectId: project.id, userId: user?.id })
          await onImported?.()
        }}
      />
    </>
  )
}
