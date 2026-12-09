import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { liveLocationUpdateSchema } from '../models/transport.schemas'
import { getUserFromAccessToken } from '../services/auth.service'
import { getProjectAccess } from '../services/project-access.service'
import { recordVehicleLocationUpdate } from '../services/tracking.service'
import { env, isProduction } from '../utils/env'
import { roleHasModule } from '../utils/projectRoles'
import { getTransportAccessRoles, hasTransportTrackingViewerAccess } from '../utils/role'

export interface TransportRealtimeEventPayload {
  projectId: string
  entityId: string
  type: string
  data: unknown
}

export interface ProjectRealtimeEventPayload {
  projectId: string
  data?: unknown
}

let io: Server | null = null

function projectRoom(projectId: string) {
  return `project:${projectId}`
}

function trackingRoom(projectId: string) {
  return `tracking:${projectId}`
}

function canAccessTrackingFeed(access: Awaited<ReturnType<typeof getProjectAccess>>) {
  return roleHasModule(access.projectRole, 'transport') && hasTransportTrackingViewerAccess({ projectAccess: access })
}

export function initializeRealtimeServer(server: HttpServer) {
  io = new Server(server, {
    cors: {
      origin: isProduction() ? env.clientOrigin : true,
      credentials: true,
    },
  })

  io.use(async (socket, next) => {
    try {
      const token = typeof socket.handshake.auth.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string' && socket.handshake.headers.authorization.startsWith('Bearer ')
          ? socket.handshake.headers.authorization.slice('Bearer '.length)
          : null

      if (!token) {
        return next(new Error('Authentication token is required.'))
      }

      const user = await getUserFromAccessToken(token)
      socket.data.user = user
      return next()
    } catch (error) {
      return next(error instanceof Error ? error : new Error('Realtime authentication failed.'))
    }
  })

  io.on('connection', (socket) => {
    socket.on('project:subscribe', async (projectId: string, callback?: (response: { ok: boolean; error?: string }) => void) => {
      try {
        const userId = socket.data.user?.id as string | undefined
        if (!userId || !projectId) {
          callback?.({ ok: false, error: 'Project subscription is missing required context.' })
          return
        }

        const access = await getProjectAccess(projectId, userId)
        if (!access.isMember && !access.isOwner) {
          callback?.({ ok: false, error: 'Project access denied.' })
          return
        }

        await socket.join(projectRoom(projectId))
        callback?.({ ok: true })
      } catch (error) {
        callback?.({ ok: false, error: error instanceof Error ? error.message : 'Subscription failed.' })
      }
    })

    socket.on('project:unsubscribe', async (projectId: string) => {
      if (!projectId) {
        return
      }

      await socket.leave(projectRoom(projectId))
    })

    socket.on('tracking:subscribe', async (projectId: string, callback?: (response: { ok: boolean; error?: string }) => void) => {
      try {
        const userId = socket.data.user?.id as string | undefined
        if (!userId || !projectId) {
          callback?.({ ok: false, error: 'Tracking subscription is missing required context.' })
          return
        }

        const access = await getProjectAccess(projectId, userId)
        if (!access.isMember && !access.isOwner) {
          callback?.({ ok: false, error: 'Project access denied.' })
          return
        }

        if (!canAccessTrackingFeed(access)) {
          callback?.({ ok: false, error: 'Tracking access denied.' })
          return
        }

        await socket.join(trackingRoom(projectId))
        callback?.({ ok: true })
      } catch (error) {
        callback?.({ ok: false, error: error instanceof Error ? error.message : 'Tracking subscription failed.' })
      }
    })

    socket.on('tracking:unsubscribe', async (projectId: string) => {
      if (!projectId) {
        return
      }

      await socket.leave(trackingRoom(projectId))
    })

    socket.on('vehicle_location_update', async (payload: unknown, callback?: (response: { ok: boolean; error?: string; data?: unknown }) => void) => {
      try {
        const parsed = liveLocationUpdateSchema.parse(payload)
        const userId = socket.data.user?.id as string | undefined

        if (!userId) {
          callback?.({ ok: false, error: 'Authenticated user context is required.' })
          return
        }

        const access = await getProjectAccess(parsed.projectId, userId)
        if (!access.isMember && !access.isOwner) {
          callback?.({ ok: false, error: 'Project access denied.' })
          return
        }

        if (!roleHasModule(access.projectRole, 'transport')) {
          callback?.({ ok: false, error: 'Tracking access denied.' })
          return
        }

        const roles = getTransportAccessRoles({ projectAccess: access })
        const update = await recordVehicleLocationUpdate(parsed, userId, roles)
        callback?.({ ok: true, data: update })
      } catch (error) {
        callback?.({ ok: false, error: error instanceof Error ? error.message : 'Vehicle location update failed.' })
      }
    })
  })

  return io
}

/**
 * Rooms are joined once and would otherwise keep delivering live data after a member is removed or
 * loses the right to see tracking, so drop them here. A removed member leaves both rooms.
 */
export async function revokeProjectRealtime(projectId: string, userId: string, removed: boolean) {
  if (!io) return

  const access = removed ? null : await getProjectAccess(projectId, userId)
  const mayTrack = Boolean(access && canAccessTrackingFeed(access))
  for (const socket of await io.fetchSockets()) {
    if (socket.data.user?.id !== userId) continue
    if (!mayTrack) await socket.leave(trackingRoom(projectId))
    if (removed) await socket.leave(projectRoom(projectId))
  }
}

export function emitTransportEvent(eventName: 'trip_started' | 'trip_ended' | 'fuel_logged' | 'alert_created' | 'vehicle_location_update', payload: TransportRealtimeEventPayload) {
  const room = eventName === 'vehicle_location_update' ? trackingRoom(payload.projectId) : projectRoom(payload.projectId)
  io?.to(room).emit(eventName, payload)
}

export function emitProjectEvent(eventName: 'project_updated', payload: ProjectRealtimeEventPayload) {
  io?.to(projectRoom(payload.projectId)).emit(eventName, payload)
}
