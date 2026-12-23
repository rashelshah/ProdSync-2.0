import { useMutation, useQueryClient } from '@tanstack/react-query'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'

/** Runs one change, says how it went, and reloads everything on the Post page. */
export function usePostAction(projectId: string) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ action }: { action: () => Promise<unknown>; success?: string; onDone?: () => void }) => action(),
    onSuccess: (_result, { success, onDone }) => {
      if (success) showSuccess(success)
      onDone?.()
    },
    onError: error => showError(resolveErrorMessage(error, 'That did not work. Please try again.')),
    // Also after a failure: it often means someone else changed the same thing.
    onSettled: async () => {
      // Lets a drawer that onDone closed go first, or it would ask again for what was just removed and report it missing.
      await new Promise(resolve => setTimeout(resolve))
      await queryClient.invalidateQueries({ queryKey: ['post', projectId] })
    },
  })
  return {
    busy: mutation.isPending,
    run: (action: () => Promise<unknown>, success?: string, onDone?: () => void) => mutation.mutate({ action, success, onDone }),
  }
}
