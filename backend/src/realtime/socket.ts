import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { liveLocationUpdateSchema } from '../models/transport.schemas'
import { getUserFromAccessToken } from '../services/auth.service'
import { getProjectAccess } from '../services/project-access.service'
import { recordVehicleLocationUpdate } from '../services/tracking.service'
import { env, isProduction } from '../utils/env'
import { getRoleDefinition, roleHasModule, roleSeesBudget, type ModuleId } from '../utils/projectRoles'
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

const ALL_SUBSCRIBED_MODULES: readonly ModuleId[] = [
  'dashboard', 'screenplay', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe',
  'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'settings',
]

function projectRoom(projectId: string) {
  return `project:${projectId}`
}

function projectPublicRoom(projectId: string) {
  return `project:${projectId}:public`
}

function projectDeptRoom(projectId: string, deptName: string) {
  return `project:${projectId}:dept:${deptName}`
}

function projectFinanceRoom(projectId: string) {
  return `project:${projectId}:finance`
}

function userRoom(userId: string) {
  return `user:${userId}`
}

function trackingRoom(projectId: string) {
  return `tracking:${projectId}`
}

function transportManagersRoom(projectId: string) {
  return `transport-managers:${projectId}`
}

function transportOwnerRoom(projectId: string, userId: string) {
  return `transport-user:${projectId}:${userId}`
}

type Access = Awaited<ReturnType<typeof getProjectAccess>>

function canSeeAllTransport(access: Access) {
  if (!roleHasModule(access.projectRole, 'transport')) return false
  const roles = getTransportAccessRoles({ projectAccess: access })
  return roles.has('LINE_PRODUCER') || roles.has('TRANSPORT_CAPTAIN')
}

async function syncTransportRooms(
  socket: { join(room: string): unknown; leave(room: string): unknown },
  projectId: string,
  userId: string,
  access: Access | null,
) {
  const member = Boolean(access && (access.isMember || access.isOwner))
  const transport = member && roleHasModule(access?.projectRole, 'transport')

  for (const [room, allowed] of [
    [transportManagersRoom(projectId), Boolean(access && canSeeAllTransport(access))],
    [transportOwnerRoom(projectId, userId), transport],
  ] as const) {
    await (allowed ? socket.join(room) : socket.leave(room))
  }
}

async function syncSegmentedProjectRooms(
  socket: { join(room: string): unknown; leave(room: string): unknown },
  projectId: string,
  access: Access | null,
) {
  // Post-only people (vendors, OTT) get no project-wide live updates.
  const member = Boolean(access && (access.isMember || access.isOwner) && access.projectRole !== 'post_member')
  await (member ? socket.join(projectRoom(projectId)) : socket.leave(projectRoom(projectId)))
  await (member ? socket.join(projectPublicRoom(projectId)) : socket.leave(projectPublicRoom(projectId)))

  const canSeeFinance = member && roleSeesBudget(access?.projectRole)
  await (canSeeFinance ? socket.join(projectFinanceRoom(projectId)) : socket.leave(projectFinanceRoom(projectId)))

  const allowedModules = new Set(getRoleDefinition(access?.projectRole)?.modules ?? [])
  for (const mod of ALL_SUBSCRIBED_MODULES) {
    const room = projectDeptRoom(projectId, mod)
    await (member && allowedModules.has(mod) ? socket.join(room) : socket.leave(room))
  }
}

async function leaveOtherProjectRooms(
  socket: { rooms: Set<string>; leave(room: string): unknown },
  keepProjectId: string,
) {
  for (const room of Array.from(socket.rooms)) {
    if (
      (room.startsWith('project:') && !room.startsWith(`project:${keepProjectId}`)) ||
      (room.startsWith('tracking:') && room !== trackingRoom(keepProjectId)) ||
      (room.startsWith('transport-managers:') && room !== transportManagersRoom(keepProjectId)) ||
      (room.startsWith('transport-user:') && !room.startsWith(`transport-user:${keepProjectId}:`))
    ) {
      await socket.leave(room)
    }
  }
}

// The feed carries every vehicle, so drivers (who may only see their own) stay out of it.
function canAccessTrackingFeed(access: Access) {
  return roleHasModule(access.projectRole, 'transport')
    && hasTransportTrackingViewerAccess({ projectAccess: access })
    && (canSeeAllTransport(access) || !getTransportAccessRoles({ projectAccess: access }).has('DRIVER'))
}

export function initializeRealtimeServer(server: HttpServer) {
  io = new Server(server, {
    cors: {
      origin: isProduction() ? env.clientOrigin.split(',').map(s => s.trim()) : true,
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
    const initialUserId = socket.data.user?.id as string | undefined
    if (initialUserId) {
      void socket.join(userRoom(initialUserId))
    }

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

        await leaveOtherProjectRooms(socket, projectId)
        await syncSegmentedProjectRooms(socket, projectId, access)
        await syncTransportRooms(socket, projectId, userId, access)
        callback?.({ ok: true })
      } catch (error) {
        callback?.({ ok: false, error: error instanceof Error ? error.message : 'Subscription failed.' })
      }
    })

    socket.on('project:unsubscribe', async (projectId: string) => {
      if (!projectId) {
        return
      }

      await syncSegmentedProjectRooms(socket, projectId, null)
      const userId = socket.data.user?.id as string | undefined
      if (userId) await syncTransportRooms(socket, projectId, userId, null)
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

export async function revokeProjectRealtime(projectId: string, userId: string, removed: boolean) {
  if (!io) return

  const access = removed ? null : await getProjectAccess(projectId, userId)
  const mayTrack = Boolean(access && canAccessTrackingFeed(access))

  for (const socket of await io.fetchSockets()) {
    if (socket.data.user?.id !== userId) continue
    if (!mayTrack) await socket.leave(trackingRoom(projectId))
    await syncSegmentedProjectRooms(socket, projectId, access)
    await syncTransportRooms(socket, projectId, userId, access)
  }

  if (removed) {
    io.to(userRoom(userId)).emit('project:access_revoked', { projectId })
  } else {
    io.to(userRoom(userId)).emit('session:permissions_updated', { projectId })
  }
}

export function emitTransportEvent(
  eventName: 'trip_started' | 'trip_ended' | 'fuel_logged' | 'alert_created' | 'vehicle_location_update',
  payload: TransportRealtimeEventPayload,
  ownerUserId?: string | null,
) {
  if (!io) return

  if (eventName === 'vehicle_location_update') {
    io.to(trackingRoom(payload.projectId)).emit(eventName, payload)
    return
  }

  let audience = io.to(transportManagersRoom(payload.projectId))
  if (eventName !== 'alert_created' && ownerUserId) {
    audience = audience.to(transportOwnerRoom(payload.projectId, ownerUserId))
  }
  audience.emit(eventName, payload)

  // Everyone watching the map (Production Managers too) learns that a vehicle came or went.
  if (eventName === 'trip_started' || eventName === 'trip_ended') {
    io.to(trackingRoom(payload.projectId)).emit('tracking_changed', { projectId: payload.projectId })
  }
}

export function emitProjectEvent(eventName: 'project_updated', payload: ProjectRealtimeEventPayload) {
  io?.to(projectRoom(payload.projectId)).emit(eventName, payload)
  io?.to(projectPublicRoom(payload.projectId)).emit(eventName, payload)
}

export function emitFinanceEvent(projectId: string, eventName: string, data: unknown) {
  io?.to(projectFinanceRoom(projectId)).emit(eventName, { projectId, data })
}

export function emitDepartmentEvent(projectId: string, department: ModuleId, eventName: string, data: unknown) {
  io?.to(projectDeptRoom(projectId, department)).emit(eventName, { projectId, department, data })
}

export function emitUserEvent(userId: string, eventName: string, data: unknown) {
  io?.to(userRoom(userId)).emit(eventName, data)
}
