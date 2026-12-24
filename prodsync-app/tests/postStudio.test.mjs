// What the Post pages share: dates, amounts, role names, timecodes and lists that come in pages.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { autoFormatTimecode, compactRoleBadge, formatCompactCurrency, formatExactCurrency, formatExactTimestamp, formatRelativeTime, formatTargetDate, isDateOverdue, rowOpens } from '../src/modules/post/studioHelpers.ts'
import { isClosed, money, today, VENDOR_SPECIALTIES } from '../src/modules/post/format.ts'
import { everyPage } from '../src/modules/post/queries.ts'
import { useProjectsStore } from '../src/features/projects/projects.store.ts'
import { TASK_STATUSES } from '../../backend/src/utils/postTasks.ts'
import { POST_ROLES } from '../../backend/src/utils/postRoles.ts'

// Most of the people using this are in India, where the day starts five and a half hours before it does in UTC.
process.env.TZ = 'Asia/Kolkata'

const plain = text => text.replace(/\s/g, ' ')
const RealDate = Date
const at = iso => { globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [iso])) } static now() { return new RealDate(iso).getTime() } } }
after(() => { globalThis.Date = RealDate })

test('a plain date is that day everywhere, a moment is the day it was here', () => {
  assert.equal(formatTargetDate('2026-11-28'), '28 Nov 2026')
  assert.equal(formatTargetDate('2026-11-28T20:00:00Z'), '29 Nov 2026', 'half past one at night here')
  assert.equal(formatTargetDate('2026-12-31T18:30:00.000Z'), '1 Jan 2027')
  assert.equal(formatExactTimestamp('2026-11-28T20:00:00Z'), '29 Nov 2026, 1:30 am', 'and both agree')
  for (const nothing of [null, undefined, '', 'soon']) assert.equal(formatTargetDate(nothing), '')
})

test('something is overdue from the day after its date, by the clock here', () => {
  at('2026-12-01T19:00:00Z')
  try {
    assert.equal(today(), '2026-12-02')
    assert.deepEqual(['2026-12-01', '2026-12-02', '2026-12-03', null].map(date => isDateOverdue(date)), [true, false, false, false])
    assert.equal(isDateOverdue('2020-01-01', true), false, 'nobody is late with what is done')
    assert.equal(formatRelativeTime('2026-12-01T18:59:30Z'), 'Just now')
    assert.equal(formatRelativeTime('2026-12-01T18:00:00Z'), 'Yesterday', 'an hour ago, on the other side of midnight')
  } catch (error) { globalThis.Date = RealDate; throw error }
  globalThis.Date = RealDate
})

test('work on hold, approved or omitted is not late, everything else can be', () => {
  const late = TASK_STATUSES.filter(status => isDateOverdue('2020-01-01', isClosed({ status })))
  assert.deepEqual(late, ['not_started', 'in_progress', 'in_review', 'changes_requested'])
})

test('role names are shortened by the whole title, so nobody gets another one\'s', () => {
  const short = Object.fromEntries(Object.entries(POST_ROLES).map(([key, role]) => [key, compactRoleBadge(role.title, role.external).short]))
  assert.deepEqual([short.executive_producer, short.supervising_sound_editor, short.ott_post_executive, short.sp_coordinator], ['EP', 'Sound Head', 'OTT Exec', 'S&P'])
  assert.equal(short.sound_vendor, 'Sound / Dubbing / Foley Studio', 'a studio, not the head of sound')
  assert.equal(short.external_ott_auditor, 'External OTT / Compliance Auditor', 'an auditor, not an executive')
  assert.equal(short.assistant_editor, 'Assistant Editor')
  const shared = Object.entries(short).filter(([, name], _, all) => all.filter(([, other]) => other === name).length > 1).map(([key]) => key)
  assert.deepEqual(shared.sort(), ['qc_operator', 'technical_qc_lead'], 'only the two QC roles share a badge')
  assert.equal(compactRoleBadge('VFX / Stock Footage House', true).detail, 'VFX / Stock Footage House · External')
})

test('every kind of vendor has its filter, and only one', () => {
  for (const [key, role] of Object.entries(POST_ROLES)) if (role.tier === 'vendor') assert.equal(VENDOR_SPECIALTIES.filter(item => item.key === role.department).length, 1, key)
})

test('amounts are in the currency of the project and keep their paise', () => {
  const show = (amount, currency) => { useProjectsStore.setState({ activeProjectCurrency: currency }); return [money(amount), formatExactCurrency(amount), formatCompactCurrency(amount)].map(plain) }
  assert.deepEqual(show(1500.5, 'INR'), ['₹1,500.50', '₹1,500.50', '₹1,500.50'])
  assert.deepEqual(show(1234567, 'INR'), ['₹12,34,567', '₹12,34,567', '₹12.3L'])
  assert.deepEqual(show(1500.5, 'EUR'), ['1.500,50 €', '1.500,50 €', '1.500,50 €'])
  assert.deepEqual([250_000.5, 2_500_000].map(amount => show(amount, 'EUR')[2]), ['250.001 €', '2,5 Mio. €'])
  assert.deepEqual(show(2_500_000, 'USD'), ['$2,500,000', '$2,500,000', '$2.5M'])
  for (const currency of ['EUR', 'USD']) for (const amount of [0, 9999, 10_000, 5e6]) assert.ok(show(amount, currency).every(text => !text.includes('₹')), `${amount} ${currency}`)
  useProjectsStore.setState({ activeProjectCurrency: 'INR' })
  assert.deepEqual([0, 9999, 10_000, 100_000, 10_000_000, 12_345_678, -250_000].map(amount => plain(formatCompactCurrency(amount))), ['₹0', '₹9,999', '₹10K', '₹1L', '₹1Cr', '₹1.23Cr', '-₹2.5L'])
  assert.match(formatCompactCurrency(NaN), /0/)
})

test('a timecode can be typed letter by letter, with or without drop-frame', () => {
  const type = text => [...text].reduce((value, letter) => autoFormatTimecode(value + letter), '')
  assert.equal(type('01020304'), '01:02:03:04')
  assert.equal(type('01:02:03:04'), '01:02:03:04')
  assert.equal(type('01:02:03;04'), '01:02:03;04')
  assert.equal(type('010203'), '01:02:03')
  assert.equal(autoFormatTimecode('01:02:03;04'), '01:02:03;04', 'pasted')
  assert.equal(autoFormatTimecode('01:02:03;0'), '01:02:03;0', 'and one letter deleted')
  assert.equal(autoFormatTimecode('abc'), '')
})

const rows = (from, to) => Array.from({ length: Math.max(0, to - from) }, (_, index) => ({ id: `r${from + index}` }))
const server = (total, size) => { const asked = []; return [asked, async offset => { asked.push(offset); return { rows: rows(offset, Math.min(total, offset + size)), total, units: ['u'] } }] }
test('long lists are fetched to the end, short ones in one go', async () => {
  for (const [total, size, requests] of [[0, 500, 1], [3, 500, 1], [500, 500, 1], [501, 500, 2], [1300, 500, 3], [260, 100, 3]]) {
    const [asked, load] = server(total, size)
    const all = await everyPage('rows', load)
    assert.deepEqual([all.rows.length, all.total, asked.length, all.units], [total, total, requests, ['u']], `${total} by ${size}`)
    assert.equal(new Set(all.rows.map(row => row.id)).size, total)
  }
})

test('a list that grows while it is fetched has nothing twice, and still counts as complete', async () => {
  const page = await everyPage('rows', async offset => (offset === 0 ? { rows: rows(0, 100), total: 150 } : { rows: rows(99, 150), total: 151 }))
  assert.deepEqual([page.rows.length, page.total], [150, 150])
})

test('when one page fails the list fails, instead of looking complete', async () => {
  await assert.rejects(everyPage('rows', async offset => { if (offset > 0) throw new Error('offline'); return { rows: rows(0, 100), total: 300 } }), /offline/)
})

test('rows open with the mouse, Enter and Space, and leave the buttons inside them alone', () => {
  let opened = 0
  const row = rowOpens(() => { opened += 1 })
  const press = (key, inside = false) => { const self = {}; row.onKeyDown({ key, currentTarget: self, target: inside ? {} : self, preventDefault() {} }) }
  row.onClick(); press('Enter'); press(' '); press('a'); press('Enter', true)
  assert.deepEqual([opened, row.tabIndex], [3, 0])
  assert.deepEqual(rowOpens(undefined), {}, 'a row that opens nothing is not a stop on the way')
})
