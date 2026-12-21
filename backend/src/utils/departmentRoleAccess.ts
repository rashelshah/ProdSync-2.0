import type { Request } from 'express'
import { hasModule, roleSeesBudget } from './projectRoles'

function normalize(value?: string | null) {
  return value?.trim().toUpperCase().replace(/[\s-]+/g, '_') ?? null
}

function membershipRole(req: Request) {
  return normalize(req.projectAccess?.membershipRole)
}

function projectRole(req: Request) {
  return normalize(req.projectAccess?.projectRole)
}

function department(req: Request) {
  return normalize(req.projectAccess?.department)
}

export function isProducerRequest(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || membershipRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'PRODUCTION_MANAGER',
  )
}

export function canAccessCameraModule(req: Request) {
  return hasModule(req, 'camera')
}

export function canManageCameraWishlist(req: Request) {
  return Boolean(
    isProducerRequest(req)
      || projectRole(req) === 'DOP'
      || (department(req) === 'CAMERA' && membershipRole(req) === 'HOD'),
  )
}

export function canSubmitCameraRequest(req: Request) {
  return canAccessCameraModule(req)
}

export function canLogCameraMovement(req: Request) {
  return canAccessCameraModule(req)
}

export function canReportCameraDamage(req: Request) {
  return canAccessCameraModule(req)
}

export function resolveCameraApprovalStage(req: Request) {
  if (isProducerRequest(req)) {
    return 'producer' as const
  }

  if (
    projectRole(req) === 'DOP'
    || (department(req) === 'CAMERA' && membershipRole(req) === 'HOD')
  ) {
    return 'dop' as const
  }

  return null
}

export function canAccessArtModule(req: Request) {
  return hasModule(req, 'expenses')
}

export function canCreateArtExpense(req: Request) {
  return canAccessArtModule(req)
}

export function canDeleteArtExpense(req: Request) {
  return Boolean(
    isProducerRequest(req)
      || projectRole(req) === 'ART_DIRECTOR'
      || (department(req) === 'ART' && membershipRole(req) === 'HOD'),
  )
}

export function canManageArtProps(req: Request) {
  return canAccessArtModule(req)
}

export function canDeleteArtProps(req: Request) {
  return canDeleteArtExpense(req)
}

export function canManageArtSets(req: Request) {
  return canAccessArtModule(req)
}

export function canViewArtBudget(req: Request) {
  return roleSeesBudget(req.projectAccess?.projectRole)
}

export function canAccessWardrobeModule(req: Request) {
  return hasModule(req, 'wardrobe')
}

export function canAccessActorsModule(req: Request) {
  return hasModule(req, 'actors')
}

export function canManageActorsModule(req: Request) {
  return Boolean(
    isProducerRequest(req)
      || projectRole(req) === 'ACTOR_COORDINATOR'
      || (department(req) === 'ACTORS' && membershipRole(req) === 'HOD')
  )
}

export function canDeleteActorLooks(req: Request) {
  return Boolean(
    isProducerRequest(req)
      || projectRole(req) === 'ACTOR_COORDINATOR'
      || (department(req) === 'ACTORS' && membershipRole(req) === 'HOD'),
  )
}

export function canManageWardrobeContinuity(req: Request) {
  return canAccessWardrobeModule(req)
}

export function canDeleteWardrobeContinuity(req: Request) {
  return Boolean(
    isProducerRequest(req)
      || projectRole(req) === 'COSTUME_SUPERVISOR'
      || (department(req) === 'WARDROBE' && membershipRole(req) === 'HOD'),
  )
}

export function canManageWardrobeLaundry(req: Request) {
  return canAccessWardrobeModule(req)
}

export function canManageWardrobeInventory(req: Request) {
  return canAccessWardrobeModule(req)
}

export function canManageWardrobeAccessories(req: Request) {
  return canAccessWardrobeModule(req)
}

export function canAccessScreenplayModule(req: Request) {
  return hasModule(req, 'screenplay')
}

export function canManageScripts(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'DIRECTOR'
      || projectRole(req) === 'WRITER',
  )
}

export function canUpdateWorkingScene(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'DIRECTOR'
      || projectRole(req) === 'FIRST_AD',
  )
}

export function canManageDirectorNotes(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'DIRECTOR'
      || projectRole(req) === 'FIRST_AD'
      || projectRole(req) === 'DOP',
  )
}

export function canTriggerAiBudget(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || membershipRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'DIRECTOR',
  )
}

export function canManageAiBudgetProposals(req: Request) {
  return Boolean(
    req.projectAccess?.isOwner
      || membershipRole(req) === 'EP'
      || membershipRole(req) === 'LINE_PRODUCER'
      || projectRole(req) === 'EXECUTIVE_PRODUCER'
      || projectRole(req) === 'LINE_PRODUCER',
  )
}
