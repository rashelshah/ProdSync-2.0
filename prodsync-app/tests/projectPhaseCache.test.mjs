import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient } from '@tanstack/react-query'
import { setCachedProjectPhase } from '../src/context/project-sync.ts'

test('a saved phase shows in the active project and the project list, and nowhere else', () => {
  const client = new QueryClient()
  const a = { id: 'a', name: 'A', projectPhase: 'planning' }
  const b = { id: 'b', name: 'B', projectPhase: 'planning' }
  client.setQueryData(['project', 'a'], a)
  client.setQueryData(['accessible-projects', 'u1'], { projects: [a, b], projectMembers: [], projectQuota: null })

  setCachedProjectPhase(client, 'a', 'production')
  assert.deepEqual(client.getQueryData(['project', 'a']), { ...a, projectPhase: 'production' })
  assert.deepEqual(client.getQueryData(['accessible-projects', 'u1']).projects, [{ ...a, projectPhase: 'production' }, b])

  // A project that was never loaded must not get a half-filled record.
  setCachedProjectPhase(client, 'b', 'production')
  assert.equal(client.getQueryData(['project', 'b']), undefined)
})
