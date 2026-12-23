import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { getCacheString, setCacheString } from '../../services/cache.service'

// What a person was last shown in Post, kept until anything on the project changes.
// Their access is checked before this on every request, so someone who was removed or changed role never gets an old answer.
// Answers hold amounts and licence details that the database keeps encrypted, so they stay in this process's memory.
// Only the project's version number goes to the shared cache, which is how other servers learn that something changed.
const KEPT_MS = 5 * 60_000
const MAX_KEPT = 300

const kept = new Map<string, { version: string; json: string; until: number }>()
const versionKey = (projectId: string) => `post:version:${projectId.toLowerCase()}`

async function newVersion(projectId: string) {
  const version = randomUUID()
  await setCacheString(versionKey(projectId), version, 24 * 60 * 60)
  return version
}

/** Goes after the access check and before the routes. */
export async function postCache(req: Request, res: Response, next: NextFunction) {
  const { projectId, post } = req.projectAccess ?? {}
  // Every search text would be an answer of its own.
  if (req.method !== 'GET' || !projectId || !post || req.query.search) return next()

  // Read before the data is, so an answer that a change overtakes is filed under the old version and never used.
  const version = await getCacheString(versionKey(projectId)).then(found => found ?? newVersion(projectId)).catch(() => null)
  if (!version) return next()

  const key = JSON.stringify([req.authUser?.id, post, req.originalUrl])
  const found = kept.get(key)
  if (found && found.version === version && found.until > Date.now()) {
    res.setHeader('X-Post-Cache', 'hit')
    return res.type('json').send(found.json)
  }

  const send = res.json.bind(res)
  res.json = body => {
    if (res.statusCode !== 200) return send(body)
    const json = JSON.stringify(body)
    kept.delete(key)
    kept.set(key, { version, json, until: Date.now() + KEPT_MS })
    // A Map keeps the order things were added in, so the first is the oldest.
    if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value!)
    return res.type('json').send(json)
  }
  next()
}

/** Something Post shows has changed: nothing kept for this project is used again. */
export async function postChanged(projectId: string) {
  await newVersion(projectId).catch(() => {
    // The shared cache is down. This server still forgets; another one keeps its answers for a few minutes at most.
    for (const [key] of kept) if (key.toLowerCase().includes(projectId.toLowerCase())) kept.delete(key)
  })
}

const PROJECT_IN_PATH = /^\/api\/(?:projects|requests)\/([0-9a-f-]{36})(?:\/|$)/i

/**
 * For every change made anywhere in the app: Post also shows scenes, budgets, vendors and members that other modules look after.
 * The answer waits for this, so whoever made the change sees it when they load again.
 */
export function noteProjectChanges(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
  const path = req.originalUrl
  const send = res.json.bind(res)
  res.json = body => {
    const projectId = req.projectAccess?.projectId ?? PROJECT_IN_PATH.exec(path)?.[1]
    if (!projectId) return send(body)
    void postChanged(projectId).finally(() => send(body))
    return res
  }
  next()
}
