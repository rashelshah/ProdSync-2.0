import { Router } from 'express'
import { adminClient } from '../config/supabaseClient'
import { authMiddleware } from '../middleware/auth.middleware'
import { projectAccessMiddleware } from '../middleware/projectAccess.middleware'
import { asyncHandler } from '../utils/asyncHandler'
import { HttpError } from '../utils/httpError'

export const filesRouter = Router()

const ALLOWED_BUCKETS = new Set([
  'wardrobe',
  'wardrobe-continuity',
  'locations',
  'receipts',
  'invoices',
  'actors',
  'attendance',
  'prodsync-uploads',
])

filesRouter.get(
  '/:projectId/signed',
  authMiddleware,
  projectAccessMiddleware,
  asyncHandler(async (req, res) => {
    const projectId = String(req.params.projectId ?? '')
    const bucket = String(req.query.bucket ?? '').trim()
    const storagePath = String(req.query.path ?? '').trim().replace(/^\/+/, '')

    if (!bucket || !ALLOWED_BUCKETS.has(bucket)) {
      throw new HttpError(400, 'Invalid storage bucket.')
    }

    if (!storagePath || storagePath.includes('..') || !storagePath.includes(projectId)) {
      throw new HttpError(403, 'Access denied to the requested file path.')
    }

    const ttlSeconds = Math.min(900, Math.max(300, Number(req.query.ttl ?? 600) || 600))
    const { data, error } = await adminClient.storage
      .from(bucket)
      .createSignedUrl(storagePath, ttlSeconds)

    if (error || !data?.signedUrl) {
      throw new HttpError(404, 'Signed file URL could not be generated.')
    }

    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.json({
      signedUrl: data.signedUrl,
      expiresInSeconds: ttlSeconds,
    })
  }),
)
