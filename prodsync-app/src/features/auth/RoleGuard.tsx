import type { ReactNode } from 'react'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { isProducerUser } from './role-capabilities'

/** Renders its children only for the producers of the active project. */
export function ProducerOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const user = useProjectUser()

  return <>{isProducerUser(user) ? children : fallback}</>
}
