import type { NextFunction, Request, Response } from 'express'
import { getProjectAccess } from '../services/project-access.service'
import { HttpError } from '../utils/httpError'

async function checkProjectAccess(req: Request, next: NextFunction, allowPostOnly: boolean) {
  try {
    // Controllers read the id from whichever place suits them, so every copy sent must agree.
    // Otherwise a caller could be checked against one project and act on another.
    const sentIds = [req.params?.projectId, req.body?.projectId, req.query?.projectId].filter(Boolean).map(String)
    const projectId = sentIds[0] ?? ''
    const userId = req.authUser?.id

    if (!projectId) {
      throw new HttpError(400, 'Project id is required for this request.')
    }

    if (sentIds.some(id => id !== projectId)) {
      throw new HttpError(400, 'Conflicting project ids in this request.')
    }

    if (!userId) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const access = await getProjectAccess(projectId, userId)

    if (!access.isMember && !access.isOwner) {
      throw new HttpError(403, 'Cross-project access is not allowed.')
    }

    if (access.projectRole === 'post_member' && !allowPostOnly) {
      throw new HttpError(403, 'Your access on this project covers Post Production only.')
    }

    req.projectAccess = {
      projectId,
      membershipRole: access.membershipRole,
      projectRole: access.projectRole,
      department: access.department,
      isOwner: access.isOwner,
      post: access.post,
    }

    next()
  } catch (error) {
    next(error)
  }
}

/** The gate for every project route. People who are only in Post are refused here, so new routes start closed to them. */
export function projectAccessMiddleware(req: Request, _res: Response, next: NextFunction) {
  return checkProjectAccess(req, next, false)
}

/** For Post Production routes only: everyone with a post role, including vendors. */
export function postAccessMiddleware(req: Request, _res: Response, next: NextFunction) {
  return checkProjectAccess(req, error => {
    next(error ?? (req.projectAccess?.post ? undefined : new HttpError(403, 'You are not part of Post Production on this project.')))
  }, true)
}
