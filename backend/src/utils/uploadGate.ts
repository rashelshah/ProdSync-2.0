import type { NextFunction, Request, Response } from 'express'
import { projectAccessMiddleware } from '../middleware/projectAccess.middleware'
import { HttpError } from './httpError'
import { type ModuleId, requireModule } from './projectRoles'

type Handler = (req: Request, res: Response, next: NextFunction) => unknown

/**
 * Who may send a file is decided before the file is read, so a signed-in stranger cannot make the
 * server buffer or store one. The form body is not readable yet, so the project id must be in the URL
 * (`?projectId=`); the id inside the form must then match it.
 */
export function gateUpload(module: ModuleId, upload: Handler, ...extraChecks: Handler[]): Handler[] {
  const sameProject = (req: Request, _res: Response, next: NextFunction) => {
    const sent = req.body?.projectId
    return sent && String(sent) !== req.projectAccess?.projectId
      ? next(new HttpError(400, 'Conflicting project ids in this request.'))
      : next()
  }

  return [projectAccessMiddleware, requireModule(module), ...extraChecks, upload, sameProject]
}
