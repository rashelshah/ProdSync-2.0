import { infiniteQueryOptions, keepPreviousData, queryOptions, type QueryClient } from '@tanstack/react-query'
import { postTabsFor, type PostTabId } from '@/modules/post/tabs'
import { postService, type PostArea } from '@/services/post.service'
import { postDeliveryService, postLegalService } from '@/services/postDelivery.service'
import { postClaimsService, postFinanceService } from '@/services/postFinance.service'
import { postMediaService, postPipelineService, type PipelineFilters, type PipelinePage, type PostRoll } from '@/services/postWork.service'

export const NO_FILTERS: PipelineFilters = { stage: '', status: '', unitId: '', mine: '', search: '' }

// What was loaded is shown at once and kept for half an hour; after half a minute, opening the tab also checks for changes behind it.
const KEPT = { staleTime: 30_000, gcTime: 30 * 60_000 }

/** Every page of a list, so that filters, counts and badges are about all of it. */
export async function everyPage<K extends string, T extends { id: string }, P extends Record<K, T[]> & { total: number }>(key: K, load: (offset: number) => Promise<P>): Promise<P> {
  const first = await load(0)
  const size = first[key].length
  if (size === 0 || size >= first.total) return first
  const rest = await Promise.all(Array.from({ length: Math.ceil(first.total / size) - 1 }, (_, index) => load((index + 1) * size)))
  // Something added in between moves the pages along, so the same one can come twice.
  const rows = [...new Map([first, ...rest].flatMap(page => page[key]).map(row => [row.id, row] as const)).values()]
  return { ...first, [key]: rows, total: rows.length }
}

/** Links to private files expire after a while, so an open drawer asks for new ones in time. */
export const LINKS_LAST = 15 * 60_000

/** What each tab opens with. Shared by the tabs and by the loading ahead, so both mean the same data. */
export const postQueries = {
  overview: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'overview'], queryFn: () => postService.overview(projectId) }),
  progress: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'progress'], queryFn: () => postDeliveryService.progress(projectId) }),
  units: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'units'], queryFn: () => postService.units(projectId) }),
  /** All the work, or all of your own: the list does not say which that is. Everything else is filtered on the page. */
  pipeline: (projectId: string, mine: PipelineFilters['mine'] = '') => queryOptions({
    ...KEPT, queryKey: ['post', projectId, 'pipeline', mine], queryFn: ({ signal }) => everyPage('tasks', offset => postPipelineService.list(projectId, { ...NO_FILTERS, mine }, offset, signal)),
  }),
  media: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'media'], queryFn: () => postMediaService.overview(projectId) }),
  awaitingIngest: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'awaiting-ingest'], queryFn: () => postMediaService.awaitingIngest(projectId) }),
  rolls: (projectId: string) => queryOptions({
    ...KEPT, queryKey: ['post', projectId, 'rolls'], queryFn: ({ signal }) => everyPage('rolls', offset => postMediaService.rolls(projectId, offset, signal)),
  }),
  deliverables: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'deliverables'], queryFn: () => postDeliveryService.list(projectId) }),
  deliverableIssues: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'deliverable-issues'], queryFn: () => postDeliveryService.issues(projectId) }),
  clearances: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'clearances'], queryFn: () => postLegalService.list(projectId) }),
  cues: (projectId: string, unitId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'cues', unitId], queryFn: () => postLegalService.cues(projectId, unitId) }),
  finance: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'finance'], queryFn: () => postFinanceService.all(projectId) }),
  claims: (projectId: string, view = 'open') => queryOptions({
    ...KEPT, queryKey: ['post', projectId, 'claims', view], queryFn: () => postClaimsService.list(projectId, view), placeholderData: keepPreviousData,
  }),
  team: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'team'], queryFn: () => postService.team(projectId) }),
  vendorSummary: (projectId: string, vendorId: string) => queryOptions({
    ...KEPT,
    queryKey: ['post', projectId, 'vendor-summary', vendorId],
    queryFn: () => postService.vendorSummary(projectId, vendorId),
  }),
  audit: (projectId: string, area: PostArea | '' = '') => infiniteQueryOptions({
    ...KEPT, queryKey: ['post', projectId, 'audit', area], queryFn: ({ pageParam, signal }) => postService.audit(projectId, area, pageParam, signal),
    initialPageParam: 0, getNextPageParam: page => page.nextOffset,
  }),
  flags: (projectId: string) => queryOptions({ ...KEPT, queryKey: ['post', projectId, 'flags'], queryFn: () => postService.flags(projectId) }),
}

const LOAD: Record<PostTabId, (client: QueryClient, projectId: string) => Promise<unknown>> = {
  overview: (client, id) => client.prefetchQuery(postQueries.progress(id)),
  units: (client, id) => client.prefetchQuery(postQueries.units(id)),
  pipeline: (client, id) => client.prefetchQuery(postQueries.pipeline(id)),
  media: async (client, id) => {
    // A vendor has drives, but no camera reports or script ingest queue to ask for.
    if ((await client.fetchQuery(postQueries.media(id)).catch(() => null))?.summary) {
      await Promise.all([
        client.prefetchQuery(postQueries.rolls(id)),
        client.prefetchQuery(postQueries.awaitingIngest(id)),
      ])
    }
  },
  delivery: (client, id) => Promise.all([
    client.prefetchQuery(postQueries.deliverables(id)),
    client.prefetchQuery(postQueries.deliverableIssues(id)),
  ]),
  legal: async (client, id) => {
    const unit = (await client.fetchQuery(postQueries.clearances(id)).catch(() => null))?.units[0]
    if (unit && client.getQueryData(postQueries.overview(id).queryKey)?.me.tier !== 'vendor') await client.prefetchQuery(postQueries.cues(id, unit.id))
  },
  finance: (client, id) => client.prefetchQuery(postQueries.finance(id)),
  claims: (client, id) => client.prefetchQuery(postQueries.claims(id)),
  team: (client, id) => client.prefetchQuery(postQueries.team(id)),
  vendors: (client, id) => client.prefetchQuery(postQueries.team(id)),
  audit: (client, id) => client.prefetchInfiniteQuery(postQueries.audit(id)),
  flags: (client, id) => client.prefetchQuery(postQueries.flags(id)),
}

/** Loads every tab this person has before they open it, a few at a time so the tab they are on goes first. Returns a way to stop. */
export function loadTabsAhead(client: QueryClient, projectId: string) {
  const me = client.getQueryData(postQueries.overview(projectId).queryKey)?.me
  const queue = me ? postTabsFor(me) : []
  const lane = async () => { for (let tab = queue.shift(); tab; tab = queue.shift()) await LOAD[tab](client, projectId) }
  for (let count = 0; count < 3; count += 1) void lane()
  return () => { queue.length = 0 }
}

/** For when someone is about to open a Post page: its code, who they are there, and what the page opens with. */
export async function loadPostAhead(client: QueryClient, projectId: string, tab: PostTabId) {
  void import('@/modules/post/views/PostView')
  await client.prefetchQuery(postQueries.overview(projectId))
  await LOAD[tab](client, projectId)
}

const has = (search: string, values: string[]) => { const term = search.trim().toLowerCase(); return !term || values.some(value => value.toLowerCase().includes(term)) }

/** The filtered list worked out from the full one. Only when the full one is all there. */
export function narrowTasks(all: PipelinePage | undefined, filters: PipelineFilters): PipelinePage | undefined {
  // The list does not say which work is your own.
  if (!all || all.total > all.tasks.length || filters.mine) return undefined
  const tasks = all.tasks.filter(task => (!filters.stage || task.stage === filters.stage) && (!filters.status || task.status === filters.status)
    && (!filters.unitId || task.unitId === filters.unitId) && has(filters.search, [task.code, task.title, task.sceneNumber ?? '']))
  return { ...all, tasks, total: tasks.length }
}

const ROLL_STATES: Record<string, (roll: PostRoll) => boolean> = {
  attention: roll => roll.san.state === 'mismatch' || roll.lto.state === 'mismatch' || roll.proxyStatus === 'failed',
  not_on_san: roll => roll.san.state !== 'verified',
  not_on_lto: roll => roll.lto.state !== 'verified',
  no_proxy: roll => roll.proxyStatus !== 'done',
}
export function narrowRolls(all: { rolls: PostRoll[]; total: number } | undefined, state: string, search: string) {
  if (!all || all.total > all.rolls.length) return undefined
  const rolls = all.rolls.filter(roll => (ROLL_STATES[state]?.(roll) ?? true) && has(search, [roll.roll, roll.camera, roll.scenes]))
  return { rolls, total: rolls.length }
}
