import type { Request } from 'express'

export type TransportAccessRole = 'DRIVER' | 'TRANSPORT_CAPTAIN' | 'LINE_PRODUCER'

type TransportAccessContext = {
  projectAccess?: {
    projectId?: string
    membershipRole: string | null
    projectRole: string | null
    department: string | null
    isOwner: boolean
  } | null
}

function normalizeRole(value?: string | null) {
  if (!value) return null

  return value.trim().toUpperCase().replace(/[\s-]+/g, '_')
}

export function getTransportAccessRoles(req: TransportAccessContext): Set<TransportAccessRole> {
  const roles = new Set<TransportAccessRole>()
  const membershipRole = normalizeRole(req.projectAccess?.membershipRole)
  const projectRole = normalizeRole(req.projectAccess?.projectRole)
  const department = normalizeRole(req.projectAccess?.department)

  if (req.projectAccess?.isOwner || membershipRole === 'EP' || membershipRole === 'LINE_PRODUCER') {
    roles.add('LINE_PRODUCER')
  }

  if (projectRole === 'DRIVER') {
    roles.add('DRIVER')
  }

  if (
    projectRole === 'TRANSPORT_CAPTAIN' ||
    (department === 'TRANSPORT' && (membershipRole === 'HOD' || membershipRole === 'SUPERVISOR'))
  ) {
    roles.add('TRANSPORT_CAPTAIN')
  }

  return roles
}

export function hasTransportAccessRole(req: Request, allowed: TransportAccessRole[]) {
  const roles = getTransportAccessRoles(req)
  return allowed.some(role => roles.has(role))
}

export function hasTransportTrackingViewerAccess(req: TransportAccessContext) {
  const roles = getTransportAccessRoles(req)
  const projectRole = normalizeRole(req.projectAccess?.projectRole)

  return Boolean(
    req.projectAccess?.isOwner ||
    roles.has('LINE_PRODUCER') ||
    roles.has('TRANSPORT_CAPTAIN') ||
    roles.has('DRIVER') ||
    projectRole === 'PRODUCTION_MANAGER',
  )
}
