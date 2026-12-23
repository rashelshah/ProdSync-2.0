import type { PostOverview } from '@/services/post.service'

export type PostTabId = 'units' | 'pipeline' | 'media' | 'team' | 'vendors' | 'audit' | 'flags'

/** Only what the API will answer for this role. */
export function postTabsFor(me: Pick<PostOverview['me'], 'tier' | 'areas'>): PostTabId[] {
  const { setup, media, pipeline, audit } = me.areas
  return [
    ...(pipeline && me.tier !== 'vendor' ? ['units' as const] : []),
    ...(pipeline ? ['pipeline' as const] : []),
    ...(media ? ['media' as const] : []),
    ...(setup ? ['team' as const] : []),
    ...(setup && me.tier !== 'dept_head' ? ['vendors' as const] : []),
    ...(audit ? ['audit' as const] : []),
    ...(setup?.includes('manage') || audit?.includes('flag') ? ['flags' as const] : []),
  ]
}
