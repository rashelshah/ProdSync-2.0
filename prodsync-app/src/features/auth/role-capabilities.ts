import type { ProjectUser } from '@/types'

type UserLike = Pick<ProjectUser, 'role' | 'projectRoleTitle' | 'departmentId' | 'modules' | 'budgetTotalsOverride'> | null | undefined

function hasProjectRole(user: UserLike, titles: string[]) {
  return Boolean(user?.projectRoleTitle && titles.includes(user.projectRoleTitle))
}

export function isProducerUser(user: UserLike) {
  return Boolean(
    user?.role === 'EP'
      || user?.role === 'LineProducer'
      || hasProjectRole(user, ['Executive Producer', 'Line Producer', 'Production Manager']),
  )
}

export function isCameraDop(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['DOP'])
      || (user?.departmentId === 'camera' && user.role === 'HOD'),
  )
}

export function isCameraFirstAc(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['1st AC'])
      || (user?.departmentId === 'camera' && user.role === 'Supervisor'),
  )
}

export function isCameraOperator(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Camera Operator'])
      || (user?.departmentId === 'camera' && user.role === 'Crew'),
  )
}

export function isArtDirector(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Art Director'])
      || (user?.departmentId === 'art' && user.role === 'HOD'),
  )
}

export function isArtAssistant(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Art Assistant'])
      || (user?.departmentId === 'art' && (user.role === 'Supervisor' || user.role === 'Crew')),
  )
}

export function canAccessCameraWorkspace(user: UserLike) {
  return Boolean(user?.modules.includes('camera'))
}

export function canManageCameraWishlist(user: UserLike) {
  return isProducerUser(user) || isCameraDop(user)
}

export function canSubmitCameraRequest(user: UserLike) {
  return canAccessCameraWorkspace(user)
}

export function canLogCameraMovement(user: UserLike) {
  return canAccessCameraWorkspace(user)
}

export function canReportCameraDamage(user: UserLike) {
  return canAccessCameraWorkspace(user)
}

export function canReviewCameraRequestAtDopStage(user: UserLike) {
  return isProducerUser(user) || isCameraDop(user)
}

export function canReviewCameraRequestAtProducerStage(user: UserLike) {
  return isProducerUser(user)
}

export function canAccessArtWorkspace(user: UserLike) {
  return Boolean(user?.modules.includes('expenses'))
}

export function canCreateArtExpense(user: UserLike) {
  return canAccessArtWorkspace(user)
}

export function canDeleteArtExpense(user: UserLike) {
  return isProducerUser(user) || isArtDirector(user)
}

export function canManageArtProps(user: UserLike) {
  return canAccessArtWorkspace(user)
}

export function canDeleteArtProps(user: UserLike) {
  return isProducerUser(user) || isArtDirector(user)
}

export function canManageArtSets(user: UserLike) {
  return canAccessArtWorkspace(user)
}

/** Money at project level is for the Executive Producer and Line Producer only. The API enforces it; this hides the UI. */
export function canViewBudget(user: UserLike) {
  if (typeof user?.budgetTotalsOverride === 'boolean') {
    return user.budgetTotalsOverride
  }
  return user?.role === 'EP' || user?.role === 'LineProducer'
}

export function canViewArtBudget(user: UserLike) {
  return canViewBudget(user)
}

export function canApproveArtExpense(user: UserLike) {
  return isProducerUser(user)
}

export function isActorCoordinator(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Actor Coordinator'])
      || (user?.departmentId === 'actors' && user.role === 'HOD'),
  )
}

export function isJuniorArtistCoordinator(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Junior Artist Coordinator'])
      || (user?.departmentId === 'actors' && user.role === 'Crew'),
  )
}

export function canAccessActorsWorkspace(user: UserLike) {
  return Boolean(user?.modules.includes('actors'))
}

export function canManageActorsOperations(user: UserLike) {
  return isProducerUser(user) || isActorCoordinator(user)
}

export function canDeleteActorLooks(user: UserLike) {
  return isProducerUser(user) || isActorCoordinator(user)
}

export function isCostumeSupervisor(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Costume Supervisor'])
      || (user?.departmentId === 'wardrobe' && user.role === 'HOD'),
  )
}

export function isWardrobeStylist(user: UserLike) {
  return Boolean(
    hasProjectRole(user, ['Wardrobe Stylist'])
      || (user?.departmentId === 'wardrobe' && user.role === 'Crew'),
  )
}

export function canAccessWardrobeWorkspace(user: UserLike) {
  return Boolean(user?.modules.includes('wardrobe'))
}

export function canManageWardrobeOperations(user: UserLike) {
  return canAccessWardrobeWorkspace(user)
}

export function canDeleteWardrobeContinuity(user: UserLike) {
  return isProducerUser(user) || isCostumeSupervisor(user)
}

export function canAccessScreenplayWorkspace(user: UserLike) {
  return Boolean(user?.modules.includes('screenplay'))
}

export function canManageScripts(user: UserLike) {
  return Boolean(
    user?.role === 'EP'
      || hasProjectRole(user, ['Executive Producer', 'Director', 'Writer']),
  )
}

export function canUpdateWorkingScene(user: UserLike) {
  return Boolean(
    user?.role === 'EP'
      || hasProjectRole(user, ['Executive Producer', 'Director', '1st AD']),
  )
}

export function canManageDirectorNotes(user: UserLike) {
  return Boolean(
    user?.role === 'EP'
      || hasProjectRole(user, ['Executive Producer', 'Director', '1st AD', 'DOP']),
  )
}
