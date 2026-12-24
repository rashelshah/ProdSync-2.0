import type { PostAreas } from '@/types'

export type PostTabId = 'overview' | 'delivery' | 'legal' | 'finance' | 'claims' | 'units' | 'pipeline' | 'media' | 'team' | 'vendors' | 'audit' | 'flags'

/** Only what the API will answer for this role. */
export function postTabsFor(me: PostAreas): PostTabId[] {
  const { setup, media, pipeline, deliverables, legal, finance, overheads, audit } = me.areas
  return [
    ...(deliverables && me.tier !== 'vendor' ? ['overview' as const] : []),
    ...(pipeline && me.tier !== 'vendor' ? ['units' as const] : []),
    ...(pipeline ? ['pipeline' as const] : []),
    ...(media ? ['media' as const] : []),
    ...(deliverables ? ['delivery' as const] : []),
    ...(legal ? ['legal' as const] : []),
    ...(finance ? ['finance' as const] : []),
    ...(overheads ? ['claims' as const] : []),
    ...(setup ? ['team' as const] : []),
    ...(setup && me.tier !== 'dept_head' ? ['vendors' as const] : []),
    ...(audit ? ['audit' as const] : []),
    ...(setup?.includes('manage') || audit?.includes('flag') ? ['flags' as const] : []),
  ]
}

export const TAB_LABELS: Record<PostTabId, string> = {
  overview: 'Overview',
  units: 'Episodes & Reels',
  pipeline: 'Edit & Finishing',
  media: 'Footage & Drives',
  delivery: 'Delivery & QC',
  legal: 'Rights & Music',
  finance: 'POs & Invoices',
  claims: 'Claims & Shifts',
  team: 'Team',
  vendors: 'Vendors',
  audit: 'Audit Trail',
  flags: 'Flags',
}

export type PostModuleId = 'post-overview' | 'post-pipeline' | 'post-media' | 'post-delivery' | 'post-legal' | 'post-finance' | 'post-team'

/** Post Production's places in the sidebar (in chronological studio workflow order), and the tabs on each page. */
export const POST_MODULES: { routeId: PostModuleId; path: string; label: string; icon: string; exact: true; tabs: PostTabId[] }[] = [
  { routeId: 'post-overview', path: '/post', label: 'Post Overview', icon: 'speed', exact: true, tabs: ['overview', 'units'] },
  { routeId: 'post-media', path: '/post/media', label: 'Footage & Drives', icon: 'hard_drive', exact: true, tabs: ['media'] },
  { routeId: 'post-pipeline', path: '/post/pipeline', label: 'Edit & Finishing', icon: 'movie_edit', exact: true, tabs: ['pipeline'] },
  { routeId: 'post-delivery', path: '/post/delivery', label: 'Delivery & QC', icon: 'inventory', exact: true, tabs: ['delivery'] },
  { routeId: 'post-legal', path: '/post/legal', label: 'Rights & Music', icon: 'balance', exact: true, tabs: ['legal'] },
  { routeId: 'post-finance', path: '/post/finance', label: 'Post Finance', icon: 'receipt_long', exact: true, tabs: ['finance', 'claims'] },
  { routeId: 'post-team', path: '/post/team', label: 'Crew & Vendors', icon: 'groups', exact: true, tabs: ['team', 'vendors', 'audit', 'flags'] },
]

/** One module as this person has it, or null when it holds nothing for them. With a single tab it goes by that tab's name. */
export function postModuleFor(me: PostAreas | null | undefined, routeId: string) {
  const module = POST_MODULES.find(item => item.routeId === routeId)
  if (!module || !me) return null
  const visible = postTabsFor(me)
  const tabs = module.tabs.filter(tab => visible.includes(tab))
  return tabs.length > 0 ? { ...module, tabs, label: tabs.length === 1 ? TAB_LABELS[tabs[0]] : module.label } : null
}

/** Where a Post address leads: the page to show, or the address to go to instead. Also takes links from when Post was one page. */
export function resolvePostPage(me: PostAreas, pathname: string, wantedTab: string | null) {
  const modules = POST_MODULES.flatMap(item => postModuleFor(me, item.routeId) ?? [])
  const path = pathname.replace(/\/+$/, '')
  const here = modules.find(item => item.path === path)
  const owner = modules.find(item => item.tabs.some(tab => tab === wantedTab))
  if (owner && owner !== here) return { goTo: `${owner.path}?tab=${wantedTab}` }
  if (here) return { module: here, tab: here.tabs.find(tab => tab === wantedTab) ?? here.tabs[0] }
  // The front door is open to everyone in Post, also to vendors, who have no overview.
  const isClosed = path !== '/post' && POST_MODULES.some(item => item.path === path)
  return isClosed ? { closed: true as const } : { goTo: modules[0]?.path ?? null }
}
