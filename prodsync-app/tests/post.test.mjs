import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { canAccessRoute, getDefaultAuthorizedPath, isPostOnly, rememberInvitePath, toProjectUser } from '../src/features/auth/access-rules.ts'
import { POST_MODULES, postModuleFor, postTabsFor, resolvePostPage, TAB_LABELS } from '../src/modules/post/tabs.ts'
import { getDefaultWorkspacePath, getPathAfterProjectSwitch, getPhaseNavItems } from '../src/features/workflow/projectWorkflow.ts'
import { awaitsSignature, changedFields, fileSize, isWebLink, KIND_TONES, money, optionalNumber, parseCodes, recentMonths, storageLevel, today, USUAL_DELIVERABLES } from '../src/modules/post/format.ts'
import { loadTabsAhead, narrowRolls, narrowTasks, NO_FILTERS, postQueries } from '../src/modules/post/queries.ts'
import { QueryClient } from '@tanstack/react-query'
import { CLEARANCE_KINDS, DELIVERABLE_KINDS } from '../../backend/src/utils/postDelivery.ts'
import { CLAIM_KINDS } from '../../backend/src/utils/postFinance.ts'
import { TASK_KINDS } from '../../backend/src/utils/postTasks.ts'
import { POST_ROLES, resolvePostAccess } from '../../backend/src/utils/postRoles.ts'
import { formatPostUnitTitle, getPostFormatMeta, getPostMilestoneTitle } from '../src/utils/postFormats.ts'

const store = new Map()
globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) } }
beforeEach(() => store.clear())

const userWith = modules => toProjectUser({ id: 'u1', name: 'Test' }, { accessRole: 'CREW', role: 'x', department: 'post', modules })

test('someone who is only in Post can open Post and their projects, nothing else', () => {
  const user = userWith(['post'])
  assert.equal(isPostOnly(user), true)
  const routes = ['dashboard', 'screenplay', 'projects', 'budget', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'post', 'settings']
  assert.deepEqual(routes.filter(route => canAccessRoute(user, route)), ['projects', 'post'])
})

test('crew who also work in Post are not treated as Post-only, nor is someone with no access yet', () => {
  assert.equal(isPostOnly(userWith(['camera', 'post'])), false)
  assert.equal(isPostOnly(userWith([])), false)
  assert.equal(isPostOnly(null), false)
  assert.equal(isPostOnly(undefined), false)
  assert.equal(canAccessRoute(userWith(['camera']), 'post'), false)
})

test('each role sees exactly its own tabs', () => {
  const work = ['overview', 'units', 'pipeline', 'media', 'delivery', 'legal']
  const money = ['finance', 'claims']
  const expected = {
    admin: [...work, ...money, 'team', 'vendors', 'audit', 'flags'],
    executive: [...work, ...money, 'team', 'vendors', 'audit'],
    auditor: [...work, ...money, 'team', 'vendors', 'audit', 'flags'],
    dept_head: [...work, ...money, 'team', 'audit'],
    crew: [...work.filter(tab => tab !== 'legal'), 'claims'],
    qc: [...work, 'audit'],
    vendor: ['pipeline', 'media', 'delivery', 'legal', 'finance', 'claims'],
  }
  for (const [key, role] of Object.entries(POST_ROLES)) {
    const projectRole = ['executive_producer', 'line_producer'].includes(key) ? key : 'post_member'
    const access = resolvePostAccess({ projectRole, postRole: key, vendorId: role.tier === 'vendor' ? 'v1' : null })
    assert.deepEqual(postTabsFor(access), key === 'ott_post_executive' ? [...work, 'audit'] : expected[role.tier], role.title)
  }
  const owner = resolvePostAccess({ projectRole: 'executive_producer', isOwner: true })
  assert.deepEqual(postTabsFor(owner), expected.admin, 'the owner can set everything up')
})

test('an invite survives signing in, including being asked for twice', () => {
  rememberInvitePath('/post/join/abc123', false)
  rememberInvitePath('/auth', false)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/abc123')
  rememberInvitePath('/post/join/abc123', true)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/abc123', 'opening it does not clear it yet')
  rememberInvitePath('/post', true)
  assert.equal(getDefaultAuthorizedPath(), '/projects', 'moving on does')
})

test('project invites are remembered too, the newest link wins, and signed-in visits store nothing', () => {
  rememberInvitePath('/join/first', false)
  rememberInvitePath('/post/join/second', false)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/second')
  store.clear()
  rememberInvitePath('/post/join/third', true)
  assert.equal(getDefaultAuthorizedPath(), '/projects')
})

test('a tampered or unrelated saved path never becomes a redirect', () => {
  for (const path of ['https://evil.test/join/x', '//evil.test/join/x', '/budget', '/post/join/', '/post/join/a/b', '/join', 'javascript:alert(1)', '']) {
    store.set('prodsync.pending_invite', path)
    assert.equal(getDefaultAuthorizedPath(), '/projects', path)
    rememberInvitePath(path, false)
    assert.equal(getDefaultAuthorizedPath(), '/projects', path)
  }
})

test('shot codes can be pasted one per line or with commas, in any mess', () => {
  assert.deepEqual(parseCodes(' VFX_010\r\n\nVFX_020, VFX_030,,\n '), ['VFX_010', 'VFX_020', 'VFX_030'])
  assert.deepEqual(parseCodes(' \n, '), [])
})

test('only real web addresses become links', () => {
  assert.ok(isWebLink('https://files.test/a.mov') && isWebLink('HTTP://files.test'))
  for (const link of ['javascript:alert(1)', ' https://x', 'data:text/html,x', '/Volumes/SAN/a.mov', '//evil.test', 'ftp://x']) assert.equal(isWebLink(link), false, link)
})

test('storage warns at 85% and alarms at 95%', () => {
  assert.deepEqual([[0, 100], [84.9, 100], [85, 100], [94.9, 100], [95, 100], [100, 100], [0, 0]].map(([used, capacity]) => storageLevel(used, capacity).tone), ['ok', 'ok', 'low', 'low', 'full', 'full', 'ok'])
})

test('forms send only what changed, and an empty number stays unknown', () => {
  assert.deepEqual(changedFields({ a: 1, b: null, c: 'x' }, { a: 1, b: 'new', c: '' }), { b: 'new', c: '' })
  assert.deepEqual([optionalNumber(''), optionalNumber(' '), optionalNumber('0'), optionalNumber('1.5')], [null, null, 0, 1.5])
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/)
})

test('the sign-off list holds only what this person can sign now and has not decided on yet', () => {
  const ready = { status: 'ready', blockers: [], network: null }
  const signed = { status: 'signed', blockers: [], network: null }
  assert.deepEqual(['production', 'network', null].map(as => awaitsSignature(ready, as)), [true, true, false])
  assert.deepEqual([awaitsSignature(signed, 'production'), awaitsSignature(signed, 'network')], [false, true])
  for (const status of ['not_ready', 'declined']) assert.equal(awaitsSignature({ ...ready, status, blockers: status === 'not_ready' ? ['x'] : [] }, 'production'), false)
  assert.equal(awaitsSignature({ ...ready, network: { current: true } }, 'network'), false)
  assert.equal(awaitsSignature({ ...ready, network: { current: false } }, 'network'), true, 'it changed since they signed')
})

test('the usual delivery list is one the server accepts as it is', () => {
  assert.ok(USUAL_DELIVERABLES.every(item => item.kind in DELIVERABLE_KINDS))
  assert.equal(new Set(USUAL_DELIVERABLES.map(item => item.name.toLowerCase())).size, USUAL_DELIVERABLES.length)
  assert.deepEqual([fileSize(10), fileSize(2048), fileSize(1.5 * 1024 * 1024)], ['1 KB', '2 KB', '1.5 MB'])
})

test('amounts show paise only when there are any', () => {
  assert.match(money(1500), /1,500$/)
  assert.match(money(1500.5), /1,500\.50$/)
  assert.match(money(0), /0$/)
})

test('the month list crosses the new year and never skips a short month', () => {
  const months = recentMonths(new Date(2026, 2, 31)).map(month => month.value)
  assert.equal(months.length, 12)
  assert.deepEqual([months[0], months[1], months[2], months[3], months[11]], ['2026-03', '2026-02', '2026-01', '2025-12', '2025-04'])
})

test('every kind of work, deliverable, licence and claim has its own tag colour', () => {
  for (const kind of [TASK_KINDS, DELIVERABLE_KINDS, CLEARANCE_KINDS, CLAIM_KINDS].flatMap(Object.keys)) if (kind !== 'other') assert.ok(KIND_TONES[kind], kind)
})

const task = (code, over = {}) => ({ code, title: '', sceneNumber: null, stage: 'vfx', status: 'approved', unitId: 'u1', ...over })
test('filters show at once what the server would send, and stay out of it when the list is not all there', () => {
  const tasks = [task('VFX_1'), task('ED-1', { stage: 'editorial', title: 'Reel cut', unitId: null }), task('VFX_2', { status: 'in_review', sceneNumber: '12A' })]
  const all = { tasks, total: 3 }
  const codes = filters => narrowTasks(all, { ...NO_FILTERS, ...filters })?.tasks.map(row => row.code)
  assert.deepEqual([codes({}), codes({ stage: 'vfx' }), codes({ stage: 'vfx', status: 'in_review' }), codes({ unitId: 'u1', search: ' vfx_1 ' }), codes({ search: '12a' }), codes({ search: 'reel' }), codes({ search: 'zz' })],
    [['VFX_1', 'ED-1', 'VFX_2'], ['VFX_1', 'VFX_2'], ['VFX_2'], ['VFX_1'], ['VFX_2'], ['ED-1'], []])
  assert.equal(narrowTasks(all, { ...NO_FILTERS, stage: 'vfx' }).total, 2)
  assert.equal(narrowTasks({ tasks, total: 101 }, NO_FILTERS), undefined)
  assert.equal(narrowTasks(all, { ...NO_FILTERS, mine: '1' }), undefined, 'the list does not say whose work it is')
  assert.equal(narrowTasks(undefined, NO_FILTERS), undefined)

  const roll = (name, san, lto, proxyStatus) => ({ roll: name, camera: 'A', scenes: '1, 2', san: { state: san }, lto: { state: lto }, proxyStatus })
  const rolls = { rolls: [roll('A1', 'verified', 'verified', 'done'), roll('A2', 'mismatch', 'none', 'pending'), roll('A3', 'verified', 'verified', 'failed')], total: 3 }
  const names = (state, search = '') => narrowRolls(rolls, state, search)?.rolls.map(row => row.roll)
  assert.deepEqual([names(''), names('attention'), names('not_on_san'), names('not_on_lto'), names('no_proxy'), names('', 'a3')], [['A1', 'A2', 'A3'], ['A2', 'A3'], ['A2'], ['A2'], ['A2', 'A3'], ['A3']])
  assert.equal(narrowRolls({ ...rolls, total: 101 }, '', ''), undefined)
})

test('loading ahead asks only for the tabs a role has, and stops when told to', async () => {
  const askedBy = async (title, reply = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const asked = []
    client.fetchQuery = client.prefetchQuery = async options => { asked.push(options.queryKey[2]); return reply[options.queryKey[2]] }
    client.prefetchInfiniteQuery = client.prefetchQuery
    client.setQueryData(postQueries.overview('p').queryKey, { me: resolvePostAccess({ projectRole: 'post_member', postRole: title, vendorId: title.endsWith('_vendor') ? 'v' : null }) })
    const stop = loadTabsAhead(client, 'p')
    if (reply.stop) stop()
    await new Promise(resolve => setTimeout(resolve, 20))
    return asked
  }
  const full = { media: { summary: {} }, clearances: { units: [{ id: 'u' }] } }
  const vendor = await askedBy('vfx_vendor', { media: { summary: null }, clearances: { units: [{ id: 'u' }] } })
  for (const key of ['rolls', 'cues', 'team', 'audit', 'flags', 'progress']) assert.ok(!vendor.includes(key), `a vendor must not ask for ${key}`)
  assert.ok(vendor.includes('pipeline'))
  const ott = await askedBy('ott_post_executive', full)
  for (const key of ['finance', 'claims', 'team']) assert.ok(!ott.includes(key), `an OTT executive must not ask for ${key}`)
  const supervisor = await askedBy('post_supervisor', full)
  for (const key of ['progress', 'units', 'pipeline', 'media', 'rolls', 'deliverables', 'clearances', 'cues', 'finance', 'claims', 'team', 'audit', 'flags']) assert.ok(supervisor.includes(key), key)
  assert.ok((await askedBy('post_supervisor', { ...full, stop: true })).length <= 3)
})

const accessOf = key => resolvePostAccess({ projectRole: ['executive_producer', 'line_producer'].includes(key) ? key : 'post_member', postRole: key, vendorId: POST_ROLES[key].tier === 'vendor' ? 'v1' : null })
const memberOf = (key, modules = ['post']) => ({ ...userWith(modules), post: accessOf(key) })
const producer = { ...memberOf('executive_producer', ['dashboard', 'screenplay', 'camera', 'crew', 'reports', 'approvals', 'settings', 'post']), role: 'EP' }
const postLabels = (user, phase) => getPhaseNavItems(user, phase).filter(item => item.routeId.startsWith('post')).map(item => item.label)
const ALL_SEVEN = ['Post Overview', 'Footage & Drives', 'Edit & Finishing', 'Delivery & QC', 'Rights & Music', 'Post Finance', 'Crew & Vendors']

test('Post modules follow the project status', () => {
  assert.deepEqual(postLabels(producer, 'planning'), [])
  assert.deepEqual(postLabels(producer, 'pre_production'), [])
  assert.deepEqual(postLabels(producer, 'production'), ['Footage & Drives', 'Edit & Finishing'])
  assert.deepEqual(postLabels(producer, 'post_production'), ALL_SEVEN)
  assert.deepEqual(postLabels(producer, 'completed'), ALL_SEVEN)
  assert.ok(!getPhaseNavItems(producer, 'post_production').some(item => item.routeId === 'crew'), 'the shoot modules make room')
})

test('people who are only in Post keep their modules whatever the status, and never see one their role has nothing in', () => {
  const expected = {
    vfx_vendor: ['Footage & Drives', 'Edit & Finishing', 'Delivery & QC', 'Rights & Music', 'Post Finance'],
    ott_post_executive: ['Post Overview', 'Footage & Drives', 'Edit & Finishing', 'Delivery & QC', 'Rights & Music', 'Audit Trail'],
  }
  for (const phase of ['planning', 'pre_production', 'production', 'post_production', 'completed', null]) {
    for (const [key, labels] of Object.entries(expected)) assert.deepEqual(postLabels(memberOf(key), phase), labels, `${key} in ${phase}`)
  }
  const byTier = tier => Object.keys(POST_ROLES).find(key => POST_ROLES[key].tier === tier)
  assert.deepEqual(postLabels(memberOf(byTier('crew')), 'planning'), ['Post Overview', 'Footage & Drives', 'Edit & Finishing', 'Delivery & QC', 'Claims & Shifts'])
  assert.deepEqual(postLabels(memberOf(byTier('qc')), 'planning'), ['Post Overview', 'Footage & Drives', 'Edit & Finishing', 'Delivery & QC', 'Rights & Music', 'Audit Trail'])
})

test('production formats adapt unit labels, milestone titles and deliverable presets', () => {
  assert.equal(formatPostUnitTitle({ kind: 'episode', number: 2, title: 'Pilot' }, 'ott_series'), 'Episode 2: Pilot')
  assert.equal(formatPostUnitTitle({ kind: 'reel', number: 3, title: '' }, 'feature_film'), 'Reel 3')
  assert.equal(formatPostUnitTitle({ kind: 'reel', number: 1, title: 'Hero' }, 'ad_commercial'), 'Master Cut 1: Hero')
  assert.equal(formatPostUnitTitle({ kind: 'reel', number: 4, title: '' }, 'short_reels'), 'Cut 4')
  assert.equal(getPostMilestoneTitle('final_delivery', 'feature_film'), 'Theatrical / DCP')
  assert.equal(getPostMilestoneTitle('picture_lock', 'ad_commercial'), 'Offline Lock')
  assert.ok(getPostFormatMeta('ad_commercial').presets.some(item => item.name === '30s TVC'))
  assert.ok(getPostFormatMeta('short_reels').presets.some(item => item.name === 'Captions SRT'))
})

test('no Post module opens without a Post role, nor when the server did not say what the role holds', () => {
  for (const { routeId } of POST_MODULES) {
    assert.equal(canAccessRoute(userWith(['camera']), routeId), false)
    assert.equal(canAccessRoute(userWith(['post']), routeId), false)
    assert.equal(canAccessRoute({ ...userWith(['camera']), post: accessOf('post_supervisor') }, routeId), false)
    assert.equal(canAccessRoute(null, routeId), false)
  }
  assert.equal(postModuleFor(accessOf('post_supervisor'), 'dashboard'), null)
})

test('every tab has exactly one module, and every role reaches each of its tabs by its old link', () => {
  assert.deepEqual(POST_MODULES.flatMap(item => item.tabs).sort(), Object.keys(TAB_LABELS).sort())
  for (const key of Object.keys(POST_ROLES)) {
    const me = accessOf(key)
    for (const tab of postTabsFor(me)) {
      const first = resolvePostPage(me, '/post', tab)
      const url = new URL(first.goTo ?? `/post?tab=${tab}`, 'http://x')
      const page = resolvePostPage(me, url.pathname, url.searchParams.get('tab'))
      assert.equal(page.tab, tab, `${key} ${tab}`)
    }
  }
})

test('an address leads to its page, the first page someone has, or a closed door, and never in circles', () => {
  const vendor = accessOf('vfx_vendor')
  assert.deepEqual(resolvePostPage(vendor, '/post', null), { goTo: '/post/media' })
  assert.deepEqual(resolvePostPage(vendor, '/post', 'team'), { goTo: '/post/media' }, 'a tab they may not see')
  assert.deepEqual(resolvePostPage(vendor, '/post/team', null), { closed: true })
  assert.deepEqual(resolvePostPage(vendor, '/post/typo', null), { goTo: '/post/media' })
  assert.equal(resolvePostPage(vendor, '/post/finance/', null).tab, 'finance')
  assert.deepEqual(resolvePostPage({ tier: 'crew', areas: {} }, '/post', null), { goTo: null })
  for (const key of Object.keys(POST_ROLES)) {
    for (const path of ['/post', '/post/typo', ...POST_MODULES.map(item => item.path)]) {
      for (const tab of [null, 'nonsense', ...Object.keys(TAB_LABELS)]) {
        let page = resolvePostPage(accessOf(key), path, tab)
        if (page.goTo) { const url = new URL(page.goTo, 'http://x'); page = resolvePostPage(accessOf(key), url.pathname, url.searchParams.get('tab')) }
        assert.ok(page.tab || page.closed, `${key} ${path} ${tab}`)
      }
    }
  }
})

test('opening or switching to a project lands on a page this person has there', () => {
  const vendor = memberOf('vfx_vendor')
  const project = { id: 'p2', projectPhase: 'production', budgetHidden: true }
  assert.equal(getDefaultWorkspacePath(vendor, 'planning'), '/post/media')
  assert.equal(getPathAfterProjectSwitch('/post/finance', project, vendor, false), '/post/finance')
  assert.equal(getPathAfterProjectSwitch('/post/team', project, vendor, false), '/post/media')
  assert.equal(getPathAfterProjectSwitch('/post', project, vendor, false), '/post/media')
  assert.equal(getPathAfterProjectSwitch('/post/legal', project, userWith(['camera']), false), '/camera')
})

test('every page of the app can be refreshed or opened by link on the live site, invites included', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const served = JSON.parse(read('../vercel.json')).rewrites.map(({ source }) => new RegExp(`^${source.replace('/:path*', '(/.+)?')}$`))
  const pages = [...read('../src/app/router/index.tsx').matchAll(/ path="(\/[^"]*)"/g)].map(([, path]) => path.replace('/:module?', '').replace('/*', '').replace(/:\w+/g, 'x'))
  assert.ok(pages.length > 25)
  for (const path of [...pages, ...POST_MODULES.map(item => item.path)]) assert.ok(served.some(source => source.test(path)), `${path} is missing from vercel.json`)
  assert.ok(!served.some(source => source.test('/no-such-page')), 'unknown addresses still get the 404 page')
})
