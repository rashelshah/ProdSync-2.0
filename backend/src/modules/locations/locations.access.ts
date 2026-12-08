import type { Request } from 'express'
import { hasModule } from '../../utils/projectRoles'

function normalize(value?: string | null) {
  return value?.trim().toUpperCase().replace(/[\s-]+/g, '_') ?? null
}

function membershipRole(req: Request) {
  return normalize(req.projectAccess?.membershipRole)
}

function projectRole(req: Request) {
  return normalize(req.projectAccess?.projectRole)
}

export function canManageLocations(req: Request) {
  const membership = membershipRole(req)
  const project = projectRole(req)

  return Boolean(
    req.projectAccess?.isOwner
      || membership === 'EP'
      || membership === 'LINE_PRODUCER'
      || project === 'EXECUTIVE_PRODUCER'
      || project === 'LINE_PRODUCER'
      || project === 'PRODUCTION_MANAGER',
  )
}

export function canViewLocations(req: Request) {
  return hasModule(req, 'locations')
}

export function canUploadLocationMedia(req: Request) {
  return canViewLocations(req)
}

export function canCommentOnLocations(req: Request) {
  return canViewLocations(req)
}

export function canViewAllLocations(req: Request) {
  return canManageLocations(req)
}
