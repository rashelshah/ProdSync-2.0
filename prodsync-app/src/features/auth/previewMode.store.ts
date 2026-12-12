import { create } from 'zustand'
import type { ProjectRequestedRole } from '@/types'

export interface PreviewTargetMember {
  projectId: string
  userId: string
  name: string
  role: ProjectRequestedRole
  department?: string
}

interface PreviewModeState {
  previewMember: PreviewTargetMember | null
  permissionsRevision: number
  startPreview: (member: PreviewTargetMember) => void
  exitPreview: () => void
  bumpPermissionsRevision: () => void
}

export const usePreviewModeStore = create<PreviewModeState>(set => ({
  previewMember: null,
  permissionsRevision: 0,
  startPreview: member => set({ previewMember: member }),
  exitPreview: () => set({ previewMember: null }),
  bumpPermissionsRevision: () => set(state => ({ permissionsRevision: state.permissionsRevision + 1 })),
}))
