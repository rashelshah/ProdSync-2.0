import { HttpError } from './httpError'

const activeExportsByUser = new Map<string, number>()

export async function withExportGuard<T>(
  userId: string,
  task: () => Promise<T>,
  timeoutMs = 25_000,
): Promise<T> {
  const key = userId || 'anon'
  const current = activeExportsByUser.get(key) ?? 0
  if (current >= 1) {
    throw new HttpError(429, 'Another report export is already running for your account. Please wait a moment.')
  }

  activeExportsByUser.set(key, current + 1)

  let timeoutHandle: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      task(),
      new Promise<never>((_resolve, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new HttpError(504, 'Report export timed out. Narrow the scope or try CSV export.'))
        }, timeoutMs)
        timeoutHandle.unref?.()
      }),
    ])
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle)
    const after = (activeExportsByUser.get(key) ?? 1) - 1
    if (after <= 0) activeExportsByUser.delete(key)
    else activeExportsByUser.set(key, after)
  }
}
