import { create } from 'zustand'

const MASCOT_DOCKED_STORAGE_KEY = 'prodsync.assistant.mascotDocked'

function readInitialMascotDocked(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(MASCOT_DOCKED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

interface AssistantWidgetState {
  mascotDocked: boolean
  chatOpen: boolean
  assistantBusy: boolean
  setMascotDocked: (docked: boolean) => void
  setChatOpen: (open: boolean) => void
  setAssistantBusy: (busy: boolean) => void
}

export const useAssistantWidgetStore = create<AssistantWidgetState>((set) => ({
  mascotDocked: readInitialMascotDocked(),
  chatOpen: false,
  assistantBusy: false,
  setMascotDocked: (docked) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MASCOT_DOCKED_STORAGE_KEY, String(docked))
      } catch {
        // Ignore storage write errors in private browsing modes
      }
    }
    set({ mascotDocked: docked })
  },
  setChatOpen: (open) => set({ chatOpen: open }),
  setAssistantBusy: (busy) => set({ assistantBusy: busy }),
}))
