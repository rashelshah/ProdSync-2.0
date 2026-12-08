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

export function canViewFoodBeverages(req: Request) {
  return hasModule(req, 'food-beverages')
}

export function canManageFoodBeverages(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || membershipRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'PRODUCTION_MANAGER'
      || projectRole(req) === 'PRODUCTION_COORDINATOR',
  )
}

export function canViewAllFoodBeverages(req: Request) {
  return canManageFoodBeverages(req)
    || membershipRole(req) === 'LINE_PRODUCER'
}

export function canSubmitFoodForecast(req: Request) {
  return canViewFoodBeverages(req)
}
