import { io, type Socket } from 'socket.io-client'
import { apiOrigin } from '@/lib/api'
import { supabase } from '@/lib/supabase'

let transportSocket: Socket | null = null

async function getAccessToken() {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

export async function getTransportSocket() {
  if (transportSocket) {
    return transportSocket
  }

  const accessToken = await getAccessToken()
  if (!accessToken) {
    return null
  }

  if (!transportSocket) {
    const socket = io(apiOrigin(), {
      // Asked again on every reconnect: the token from page load expires after an hour.
      auth: send => { void getAccessToken().then(token => send({ token })) },
      transports: ['websocket'],
    })
    // socket.io does not retry by itself when the server refuses the login.
    socket.on('connect_error', () => {
      if (!socket.active) window.setTimeout(() => { if (transportSocket === socket) socket.connect() }, 5_000)
    })
    transportSocket = socket
  }

  return transportSocket
}

// The connection carries one person's identity, so the next person to sign in needs a new one.
supabase.auth.onAuthStateChange(event => {
  if (event !== 'SIGNED_OUT') return
  transportSocket?.disconnect()
  transportSocket = null
})

/** Joins a room now and after every reconnect, since the server forgets rooms when a connection drops. Returns a leave function. */
export function joinRoom(socket: Socket, room: 'project' | 'tracking', projectId: string) {
  const join = () => { socket.emit(`${room}:subscribe`, projectId) }
  if (socket.connected) join()
  socket.on('connect', join)
  return () => {
    socket.off('connect', join)
    if (socket.connected) socket.emit(`${room}:unsubscribe`, projectId)
  }
}
