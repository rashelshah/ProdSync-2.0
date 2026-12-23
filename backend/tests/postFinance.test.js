// Post Production Phase 4: vendor quotes, POs, invoices, daily claims and shift logs. `npm test` in backend/.
// The sums and steps the database itself holds to are checked in database/checks/048_post_finance.sql.
const assert = require('node:assert/strict')
const http = require('node:http')
const { after, before, beforeEach, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const [LAB, OTHER_LAB, SONGS, TRUCKS] = ['Grading Lab', 'Other Lab', 'Song House', 'Truck Co'].map(id)
const EP1 = id('ep 1')

const member = (project_id, name, role, post_role = null, vendor_id = null) => ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const PEOPLE = [
  member(A, 'owner', 'executive_producer'),
  member(A, 'line producer', 'line_producer'),
  member(A, 'supervisor', 'post_member', 'post_supervisor'),
  member(A, 'assistant', 'post_member', 'assistant_post_head'),
  member(A, 'di head', 'post_member', 'di_producer'),
  member(A, 'music head', 'post_member', 'music_supervisor'),
  member(A, 'data head', 'post_member', 'lead_data_manager'),
  member(A, 'colorist', 'post_member', 'di_colorist'),
  member(A, 'runner', 'post_member', 'post_runner'),
  member(A, 'mixer', 'post_member', 'mixing_engineer'),
  member(A, 'lab', 'post_member', 'di_vendor', LAB),
  member(A, 'other lab', 'post_member', 'di_vendor', OTHER_LAB),
  member(A, 'songs', 'post_member', 'music_vendor', SONGS),
  member(A, 'trucks', 'post_member', 'outdoor_vendor', TRUCKS),
  member(A, 'qc', 'post_member', 'qc_operator'),
  member(A, 'director', 'post_member', 'director'),
  member(A, 'ott exec', 'post_member', 'ott_post_executive'),
  member(A, 'accountant', 'post_member', 'post_accountant'),
  member(A, 'ott auditor', 'post_member', 'external_ott_auditor'),
  member(A, 'driver', 'driver'),
  member(B, 'b owner', 'executive_producer'),
  member(B, 'b supervisor', 'post_member', 'post_supervisor'),
]
const vendor = (key, name, post_vendor_type) => ({ id: key, project_id: A, name, post_vendor_type, deleted_at: null, phone: '99999', bank_upi_ref: 'secret-upi' })
const project = (key, owner) => ({ id: key, owner_id: id(owner), name: 'P', is_archived: false, project_phase: 'production', budget: 9_000_000, currency_code: 'INR', post_po_limit: 0 })
const db = {
  project_members: PEOPLE,
  users: [...new Set(PEOPLE.map(row => row.user_id))].map(key => ({ id: key, email: `${key}@test.dev`, full_name: Object.keys(names).find(name => names[name] === key) })),
  post_units: [{ id: EP1, project_id: A, kind: 'episode', number: 1, title: 'Pilot', deleted_at: null }],
  post_flags: [], post_invites: [],
  __unique: {
    post_orders: row => (row.po_number ? `${row.project_id} ${row.po_number}` : null),
    post_quotes: row => `${row.order_id} ${row.version}`,
    post_invoices: row => (['rejected', 'withdrawn'].includes(row.status) ? null : `${row.vendor_id} ${row.number.toLowerCase()}`),
  },
}
beforeEach(() => {
  db.projects = [project(A, 'owner'), project(B, 'b owner')]
  db.project_vendors = [vendor(LAB, 'Grading Lab', 'di_vendor'), vendor(OTHER_LAB, 'Other Lab', 'di_vendor'), vendor(SONGS, 'Song House', 'music_vendor'), vendor(TRUCKS, 'Truck Co', 'outdoor_vendor'), vendor(id('caterer'), 'Caterer', null)]
  db.budget_allocations = [{ project_id: A, department: 'post', allocated_amount: 1_000_000 }, { project_id: A, department: 'camera', allocated_amount: 7_777_777 }]
  for (const table of ['post_orders', 'post_quotes', 'post_invoices', 'post_claims', 'post_audit_logs']) db[table] = []
})

let server, base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  server = http.createServer(loadApp(db))
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function call(as, method, url, body, projectId = A) {
  const form = body instanceof FormData
  const response = await fetch(`${base}/api/projects/${projectId}/post${url}`, {
    method, headers: { Authorization: `Bearer ${id(as)}`, ...(body && !form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body),
  })
  const raw = await response.text()
  let parsed = null
  try { parsed = JSON.parse(raw) } catch { /* not json */ }
  return { status: response.status, body: parsed, raw }
}
const ok = (result, status = 200) => { assert.equal(result.status, status, result.raw); return result.body }
const refused = (result, status, words) => { assert.equal(result.status, status, result.raw); if (words) assert.match(result.body.error, words) }

// ─── Shorthand ───────────────────────────────────────────────────────────────

let count = 0
const PDF = '%PDF-1.4 document'
const form = (fields, file = PDF, name = 'bill.pdf') => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) data.append(key, String(value))
  if (file) data.append('file', new Blob([file], { type: 'application/pdf' }), name)
  return data
}
const files = () => Object.keys(db.__storage?.files ?? {}).length

const order = key => db.post_orders.find(row => row.id === key)
const request = async (extra = {}, as = 'supervisor') => ok(await call(as, 'POST', '/finance/orders', { vendorId: LAB, title: `Grade ${++count}`, ...extra }), 201).id
const quote = (as, key, amount = 100_000, extra = {}) => call(as, 'POST', `/finance/orders/${key}/quotes`, form({ version: order(key)?.version ?? 0, seen: order(key)?.updated_at ?? '', amount, ...extra }, extra.file ?? null))
const step = (as, key, action, extra = {}) => call(as, 'POST', `/finance/orders/${key}/decision`, { action, status: order(key)?.status ?? 'requested', version: order(key)?.version ?? 0, note: 'Because', ...extra })
const pending = async (amount, extra = {}) => { const key = await request(extra); ok(await quote('lab', key, amount), 201); ok(await step('di head', key, 'send')); return key }
const issued = async (amount = 100_000) => { const key = await pending(amount); ok(await step('owner', key, 'approve')); return key }

const invoice = key => db.post_invoices.find(row => row.id === key)
const bill = (as, key, extra = {}, file = PDF) => call(as, 'POST', `/finance/orders/${key}/invoices`, form({ number: `INV-${++count}`, invoiceDate: '2026-12-01', amount: 40_000, gst: 7_200, ...extra }, file))
const billed = async (key, extra) => ok(await bill('lab', key, extra), 201).id
const act = (as, key, action, extra = {}) => call(as, 'POST', `/finance/invoices/${key}/decision`, { action, status: invoice(key)?.status ?? 'submitted', note: 'Because', ...extra })
const finance = async as => ok(await call(as, 'GET', '/finance'))

const claim = key => db.post_claims.find(row => row.id === key)
const send = (as, extra = {}, file = PDF) => call(as, 'POST', '/overheads/claims', form({ kind: 'food', claimedOn: '2026-12-01', description: `Dinner ${++count}`, amount: 850, ...extra }, file, 'receipt.pdf'))
const sent = async (as = 'colorist', extra, file) => ok(await send(as, extra, file), 201).id
const settle = (as, key, action, extra = {}) => call(as, 'POST', `/overheads/claims/${key}/decision`, { action, status: claim(key)?.status ?? 'submitted', version: claim(key)?.version ?? 1, note: 'Because', ...extra })
const claims = async (as, view = 'open') => ok(await call(as, 'GET', `/overheads/claims?view=${view}`))

// ─── Orders ──────────────────────────────────────────────────────────────────

test('from request to paid, with a different person at every step', async () => {
  const key = await request({ unitId: EP1, brief: 'Grade the pilot', dueDate: '2027-01-05' }, 'di head')
  assert.equal((await finance('lab')).orders[0].waitsForYou, true)
  ok(await quote('lab', key, 100_000, { validUntil: '2099-01-01', note: 'Two weeks', file: PDF }), 201)
  ok(await step('di head', key, 'send'))
  ok(await step('owner', key, 'approve'))
  const issuedOrder = ok(await call('lab', 'GET', `/finance/orders/${key}`))
  assert.deepEqual([issuedOrder.order.poNumber, issuedOrder.order.status, issuedOrder.order.amount, issuedOrder.order.canInvoice, issuedOrder.order.unitLabel], ['PO-001', 'approved', 100_000, true, 'Episode 1: Pilot'])
  assert.match(issuedOrder.quotes[0].file.url, /^https:/)

  const billKey = await billed(key)
  ok(await act('di head', billKey, 'verify'))
  ok(await act('supervisor', billKey, 'approve'))
  ok(await act('supervisor', billKey, 'pay', { paidOn: '2026-12-20', tds: 800, reference: 'UTR123' }))
  const paid = ok(await call('lab', 'GET', `/finance/invoices/${billKey}`)).invoice
  assert.deepEqual([paid.status, paid.total, paid.tds, paid.paidOn, paid.paymentReference], ['paid', 47_200, 800, '2026-12-20', 'UTR123'])
  const steps = db.post_audit_logs.map(entry => `${entry.actor_name} ${entry.action} ${entry.entity_label}`)
  assert.equal(steps.length, 8)
  assert.ok(db.post_audit_logs.every(entry => entry.area === 'finance' && entry.department === 'di'))
  assert.ok(!JSON.stringify(db.post_audit_logs).includes('UTR123'), 'the reference is encrypted on the invoice, so the log must not repeat it')
})

test('a vendor sees nothing of another vendor, the budget, the limit or who decides', async () => {
  db.projects[0].post_po_limit = 55_555
  const mine = await pending(100_000)
  const theirs = await request({ vendorId: OTHER_LAB, title: 'Rival grade' })
  ok(await quote('other lab', theirs, 90_000), 201)
  const seen = await finance('lab')
  assert.deepEqual(seen.orders.map(row => row.id), [mine])
  assert.deepEqual([seen.summary, seen.limit, seen.vendors, seen.units, seen.canRequest, seen.canExport], [null, null, [], [], false, false])
  const raw = JSON.stringify(seen) + (await call('lab', 'GET', `/finance/orders/${mine}`)).raw
  for (const secret of ['Rival', 'Other Lab', '90000', '1000000', '55555', 'needsProducer', 'requestedBy', 'supervisor', 'secret-upi']) assert.ok(!raw.includes(secret), secret)
  for (const url of [`/finance/orders/${theirs}`]) refused(await call('lab', 'GET', url), 404)
  refused(await quote('lab', theirs), 404)
  refused(await step('lab', mine, 'cancel'), 403)
  refused(await call('lab', 'POST', '/finance/orders', { vendorId: LAB, title: 'x' }), 403)

  ok(await step('owner', mine, 'approve'))
  const other = theirs
  ok(await step('di head', other, 'send')); ok(await step('owner', other, 'approve'))
  const theirBill = ok(await bill('other lab', other), 201).id
  refused(await call('lab', 'GET', `/finance/invoices/${theirBill}`), 404)
  refused(await act('lab', theirBill, 'withdraw'), 404)
  refused(await bill('lab', other), 404)
  assert.deepEqual((await finance('lab')).invoices, [])
})

test('who may open vendor money at all', async () => {
  await issued()
  for (const as of ['colorist', 'qc', 'ott exec', 'driver']) assert.equal((await call(as, 'GET', '/finance')).status, 403, as)
  refused(await call('b supervisor', 'GET', '/finance'), 403)
  assert.equal((await finance('di head')).orders.length, 1)
  assert.equal((await finance('music head')).orders.length, 0, 'another department')
  // The Post budget and nothing else of the project's money.
  for (const [as, sees] of [['owner', true], ['supervisor', true], ['line producer', true], ['director', true], ['accountant', true], ['ott auditor', false], ['di head', false]]) {
    const seen = await finance(as)
    assert.equal(seen.summary !== null, sees, as)
    if (sees) assert.equal(seen.summary.budget, 1_000_000)
    assert.ok(!JSON.stringify(seen).includes('7777777') && !JSON.stringify(seen).includes('9000000'), as)
  }
  assert.equal((await finance('ott auditor')).orders.length, 1, 'outside auditors read the POs themselves')
})

test('an order from another project cannot be reached', async () => {
  const key = await request()
  refused(await call('b supervisor', 'GET', `/finance/orders/${key}`, undefined, B), 404)
  refused(await call('b supervisor', 'POST', '/finance/orders', { vendorId: LAB, title: 'x' }, B), 400, /vendor/)
})

test('above the limit only the Executive Producer approves, and only they set it', async () => {
  const key = await pending(50_000)
  refused(await step('supervisor', key, 'approve'), 403, /above the limit/)
  refused(await step('line producer', key, 'approve'), 403, /above the limit/)
  for (const as of ['director', 'di head', 'accountant']) refused(await step(as, key, 'approve'), 403)
  for (const as of ['supervisor', 'line producer', 'director', 'accountant', 'lab']) refused(await call(as, 'PUT', '/finance/limit', { limit: 1 }), 403)
  ok(await call('owner', 'PUT', '/finance/limit', { limit: 50_000 }))
  assert.equal((await finance('supervisor')).orders[0].canApprove, true)
  ok(await step('supervisor', key, 'approve'))
  refused(await step('supervisor', await pending(50_000.01), 'approve'), 403, /above the limit/)
  assert.match(JSON.stringify(db.post_audit_logs), /PO approval limit/)
  for (const limit of [-1, 'abc', null, 1e15]) refused(await call('owner', 'PUT', '/finance/limit', { limit }), 400)
})

test('nobody approves a quote they entered or sent for approval', async () => {
  ok(await call('owner', 'PUT', '/finance/limit', { limit: 900_000 }))
  const entered = await request()
  ok(await quote('supervisor', entered, 1000), 201)
  ok(await step('di head', entered, 'send'))
  refused(await step('supervisor', entered, 'approve'), 403, /Someone else/)
  ok(await step('assistant', entered, 'approve'))
  const forwarded = await request()
  ok(await quote('lab', forwarded, 1000), 201)
  ok(await step('supervisor', forwarded, 'send'))
  refused(await step('supervisor', forwarded, 'approve'), 403, /Someone else/)
  const seen = (await finance('supervisor')).orders.find(row => row.id === forwarded)
  assert.deepEqual([seen.canApprove, seen.ownWork], [false, true])
})

test('a quote can be revised until it is sent for approval, and every version is kept', async () => {
  const key = await request()
  ok(await quote('lab', key, 100_000), 201)
  ok(await quote('lab', key, 95_000.5), 201)
  ok(await step('di head', key, 'send_back', { note: 'Include the trailer' }))
  assert.equal((await finance('lab')).orders[0].note, 'Include the trailer')
  ok(await quote('lab', key, 99_000), 201)
  ok(await step('di head', key, 'send'))
  refused(await quote('lab', key, 1), 409, /no longer open/)
  const seen = ok(await call('supervisor', 'GET', `/finance/orders/${key}`))
  assert.deepEqual(seen.quotes.map(row => [row.version, row.amount]), [[3, 99_000], [2, 95_000.5], [1, 100_000]])
  assert.equal(seen.order.amount, 99_000)
  // The approver can still ask for better.
  ok(await step('owner', key, 'send_back'))
  assert.equal(order(key).status, 'requested')
})

test('a decision made on an older quote does not count', async () => {
  const key = await request()
  ok(await quote('lab', key, 100_000), 201)
  ok(await quote('lab', key, 200_000), 201)
  refused(await step('di head', key, 'send', { version: 1 }), 409, /changed while/)
  refused(await step('di head', key, 'send', { status: 'requested' }), 409)
  refused(await quote('lab', key, 1, { version: 0 }), 409)
  refused(await step('owner', key, 'approve'), 409)
})

test('an expired quote can be neither sent nor approved', async () => {
  refused(await quote('lab', await request(), 100, { validUntil: '2020-01-01' }), 400, /expired/)
  const key = await pending(100_000)
  order(key).valid_until = '2020-01-01'
  assert.equal((await finance('owner')).orders[0].canApprove, false)
  refused(await step('owner', key, 'approve'), 409, /expired/)
  ok(await step('owner', key, 'send_back'))
})

test('what was asked can change until the vendor has quoted', async () => {
  const key = await request()
  ok(await call('di head', 'PATCH', `/finance/orders/${key}`, { title: 'New title', unitId: EP1 }))
  for (const as of ['music head', 'lab', 'owner', 'accountant']) assert.ok([403, 404].includes((await call(as, 'PATCH', `/finance/orders/${key}`, { title: 'x' })).status), as)
  ok(await quote('lab', key), 201)
  refused(await call('supervisor', 'PATCH', `/finance/orders/${key}`, { brief: 'And the trailer' }), 409, /already quoted/)
})

test('a head asks only their own department\'s vendors, and nobody asks a vendor outside Post', async () => {
  refused(await call('di head', 'POST', '/finance/orders', { vendorId: SONGS, title: 'x' }), 400, /vendor/)
  refused(await call('supervisor', 'POST', '/finance/orders', { vendorId: id('caterer'), title: 'x' }), 400, /vendor/)
  refused(await call('supervisor', 'POST', '/finance/orders', { vendorId: LAB, title: 'x', unitId: id('nowhere') }), 400, /episode/)
  assert.deepEqual((await finance('di head')).vendors.map(row => row.name), ['Grading Lab', 'Other Lab'])
  refused(await step('music head', await pending(10), 'cancel'), 404)
})

test('cancelling: a reason is needed, the vendor is not told it, and it is final', async () => {
  const key = await pending(100_000)
  refused(await step('di head', key, 'cancel', { note: ' ' }), 400, /Say why/)
  ok(await step('di head', key, 'cancel', { note: 'Other Lab is cheaper' }))
  assert.ok(!(await call('lab', 'GET', `/finance/orders/${key}`)).raw.includes('cheaper'))
  assert.match(JSON.stringify(db.post_audit_logs), /Other Lab is cheaper/)
  for (const action of ['send', 'approve', 'send_back', 'cancel']) refused(await step('owner', key, action), 409)
  refused(await quote('lab', key), 409)
  // An issued PO is for a Post admin or the producer to cancel.
  const po = await issued()
  refused(await step('di head', po, 'cancel'), 403)
  ok(await step('supervisor', po, 'cancel'))
  refused(await bill('lab', po), 409, /not open/)
})

test('PO numbers follow each other within a project, also when one is taken', async () => {
  const keys = [await pending(1), await pending(2), await pending(3)]
  const results = await Promise.all(keys.map(key => step('owner', key, 'approve')))
  results.forEach(result => ok(result))
  assert.deepEqual(keys.map(key => order(key).po_number).sort(), [1, 2, 3])
})

test('amounts: odd input is refused in plain words', async () => {
  const key = await request()
  for (const amount of ['', 'abc', '-5', '1.234', '1e5', 'NaN', 'Infinity', '99999999999', '1,000', '0x10', '0', '0.00']) refused(await quote('lab', key, amount), 400, /amount/i)
  ok(await quote('lab', key, '0.01'), 201)
  assert.equal(order(key).amount, 0.01)
})

test('a vendor who left: the head still sees the order, and a Post admin can finish it', async () => {
  const key = await issued()
  db.project_vendors.find(row => row.id === LAB).post_vendor_type = null
  assert.equal((await finance('di head')).orders.length, 1)
  const billKey = ok(await bill('supervisor', key), 201).id
  refused(await act('supervisor', billKey, 'verify'), 403, /Someone else/)
  ok(await act('di head', billKey, 'verify'))
  refused(await act('supervisor', billKey, 'approve'), 403, /Someone else/)
  ok(await act('owner', billKey, 'approve'))
})

// ─── Invoices ────────────────────────────────────────────────────────────────

test('invoices never add up to more than the PO, and rejected ones free their share', async () => {
  const key = await issued(100_000)
  const first = await billed(key, { amount: 60_000, gst: 0 })
  refused(await bill('lab', key, { amount: 40_000.01 }), 409, /left to bill on the PO \(INR 40,000\.00\)/)
  const second = await billed(key, { amount: 40_000, gst: 0 })
  assert.equal((await finance('supervisor')).orders[0].canCancel, false, 'not while something is billed on it')
  assert.deepEqual([(await finance('lab')).orders[0].left, (await finance('lab')).orders[0].canInvoice], [0, false])
  ok(await act('di head', second, 'reject'))
  ok(await act('lab', first, 'withdraw'))
  assert.equal((await finance('lab')).orders[0].left, 100_000)
  ok(await bill('lab', key, { amount: 100_000 }), 201)
})

test('an invoice needs its document, a number and sensible dates, and refusals leave no file behind', async () => {
  const key = await issued()
  const stored = files()
  refused(await bill('lab', key, {}, null), 400, /Attach the invoice/)
  refused(await bill('lab', key, {}, 'just text'), 400)
  refused(await bill('lab', key, { number: ' ' }), 400, /invoice number/)
  refused(await bill('lab', key, { invoiceDate: '' }), 400)
  refused(await bill('lab', key, { invoiceDate: '2026-02-31' }), 400, /valid date/)
  refused(await bill('lab', key, { dueDate: '2026-11-30' }), 400, /due date/)
  refused(await bill('lab', key, { invoiceDate: '2099-01-01' }), 400, /future/)
  refused(await bill('lab', key, { gst: 40_001 }), 400, /tax/)
  refused(await bill('lab', key, { amount: 0 }), 400, /amount/)
  await billed(key, { number: 'GL-1', amount: 100, gst: 0 })
  refused(await bill('lab', key, { number: 'gl-1', amount: 100, gst: 0 }), 409, /already sent/)
  assert.equal(files(), stored + 1)
})

test('a rejected number can be sent again', async () => {
  const key = await issued()
  const first = await billed(key, { number: 'GL-9' })
  refused(await act('di head', first, 'reject', { note: '' }), 400, /what is wrong/)
  ok(await act('di head', first, 'reject', { note: 'Wrong GST' }))
  assert.equal((await finance('lab')).invoices[0].note, 'Wrong GST')
  ok(await bill('lab', key, { number: 'GL-9' }), 201)
})

test('checking, approving and paying: right people, right order, two pairs of eyes', async () => {
  const key = await billed(await issued())
  refused(await act('supervisor', key, 'approve'), 409)
  refused(await act('supervisor', key, 'pay', { paidOn: '2026-12-20' }), 409)
  refused(await act('music head', key, 'verify'), 404)
  for (const as of ['lab', 'accountant', 'director', 'owner']) refused(await act(as, key, 'verify'), 403)
  ok(await act('supervisor', key, 'verify'))
  refused(await act('supervisor', key, 'approve'), 403, /Someone else/)
  for (const as of ['di head', 'lab', 'accountant', 'director']) refused(await act(as, key, 'approve'), 403)
  refused(await act('lab', key, 'withdraw'), 409)
  ok(await act('owner', key, 'approve'))
  refused(await act('owner', key, 'pay', { paidOn: '2026-12-20' }), 403)
  refused(await act('supervisor', key, 'pay'), 400, /day it was paid/)
  refused(await act('supervisor', key, 'pay', { paidOn: '2099-01-01' }), 400, /future/)
  refused(await act('supervisor', key, 'pay', { paidOn: '2026-12-20', tds: 47_200.01 }), 400, /deducted/)
  ok(await act('supervisor', key, 'pay', { paidOn: '2026-12-20' }))
  for (const action of ['reject', 'pay', 'approve', 'verify']) refused(await act('supervisor', key, action, { paidOn: '2026-12-20' }), 409)
})

test('an approval given by mistake can be taken back until the invoice is paid', async () => {
  const po = await issued()
  const key = await billed(po)
  ok(await act('di head', key, 'verify')); ok(await act('supervisor', key, 'approve'))
  refused(await act('di head', key, 'reject'), 403)
  ok(await act('assistant', key, 'reject', { note: 'Approved the wrong one' }))
  assert.equal((await finance('lab')).orders[0].left, 100_000)
})

test('the Post summary adds up', async () => {
  const po = await issued(100_000)
  const paid = await billed(po, { amount: 30_000, gst: 5_400 })
  ok(await act('di head', paid, 'verify')); ok(await act('supervisor', paid, 'approve')); ok(await act('supervisor', paid, 'pay', { paidOn: '2026-12-20', tds: 600 }))
  const approved = await billed(po, { amount: 20_000, gst: 3_600 })
  ok(await act('di head', approved, 'verify')); ok(await act('supervisor', approved, 'approve'))
  await billed(po, { amount: 10_000, gst: 0 })
  const meal = await sent('colorist', { amount: 850.5 }); ok(await settle('di head', meal, 'verify')); ok(await settle('supervisor', meal, 'lock'))
  await sent('colorist', { amount: 9_999 })
  assert.deepEqual((await finance('supervisor')).summary, { budget: 1_000_000, committed: 50_000, toPay: 23_600, paid: 35_400, overheads: 850.5, left: 890_149.5 })
  db.budget_allocations = []
  assert.deepEqual([(await finance('owner')).summary.budget, (await finance('owner')).summary.left], [null, null])
})

test('exports are for those who read everything, are logged, and cannot run formulas', async () => {
  const po = await issued()
  await billed(po, { number: '=1+1' })
  for (const as of ['lab', 'di head']) refused(await call(as, 'GET', '/finance/export?list=orders'), 403)
  const orders = await call('ott auditor', 'GET', '/finance/export?list=orders')
  assert.match(orders.raw, /PO-001.*Grading Lab.*100000\.00.*40000\.00/)
  const invoices = await call('accountant', 'GET', '/finance/export?list=invoices')
  assert.match(invoices.raw, /"'=1\+1"/)
  refused(await call('accountant', 'GET', '/finance/export?list=everything'), 400)
  assert.equal(db.post_audit_logs.filter(entry => entry.action === 'exported').length, 2)
})

// ─── Daily claims ────────────────────────────────────────────────────────────

test('a receipt goes from crew to department head to Post admin', async () => {
  const key = await sent('colorist')
  assert.equal((await claims('di head')).claims[0].waitsForYou, true)
  refused(await settle('supervisor', key, 'lock'), 409, /department head/)
  ok(await settle('di head', key, 'verify'))
  refused(await settle('di head', key, 'lock'), 403)
  ok(await settle('supervisor', key, 'lock'))
  const mine = (await claims('colorist', '2026-12')).claims[0]
  assert.deepEqual([mine.status, mine.canEdit, mine.lockedBy, mine.verifiedBy], ['locked', false, 'supervisor', 'di head'])
  assert.deepEqual((await claims('colorist')).claims, [], 'nothing left open')
  assert.match(ok(await call('colorist', 'GET', `/overheads/claims/${key}`)).receipt.url, /^https:/)
})

test('everyone sees only the claims they should', async () => {
  const mine = await sent('colorist')
  const other = await sent('mixer')
  const outdoor = await sent('trucks', { kind: 'outdoor' })
  const seenBy = async as => (await claims(as)).claims.map(row => row.id).sort()
  assert.deepEqual(await seenBy('colorist'), [mine])
  assert.deepEqual(await seenBy('di head'), [mine])
  assert.deepEqual(await seenBy('data head'), [outdoor])
  assert.deepEqual(await seenBy('trucks'), [outdoor])
  assert.deepEqual(await seenBy('lab'), [])
  for (const as of ['supervisor', 'accountant', 'ott auditor']) assert.deepEqual(await seenBy(as), [mine, other, outdoor].sort(), as)
  for (const as of ['mixer', 'lab', 'music head', 'director', 'owner']) refused(await call(as, 'GET', `/overheads/claims/${mine}`), 404)
  for (const as of ['qc', 'ott exec', 'driver']) refused(await call(as, 'GET', '/overheads/claims'), 403)
})

test('executives read a summary and no single claim', async () => {
  await sent('colorist', { description: 'Secret dinner', amount: 100.1 })
  await sent('mixer', { amount: 200.2 })
  await sent('runner', { kind: 'shift', startsAt: '22:00', endsAt: '06:30' }, null)
  for (const as of ['owner', 'director']) {
    const seen = await claims(as)
    assert.equal(seen.claims, null)
    assert.ok(!JSON.stringify(seen).includes('Secret'))
    assert.deepEqual(seen.summary.map(row => [row.kind, row.count, row.amount, row.hours]), [['food', 2, 300.3, null], ['shift', 1, 0, 8.5]])
  }
})

test('each role sends in its own kinds, and heads and admins send in none', async () => {
  refused(await send('colorist', { kind: 'outdoor' }), 403)
  refused(await send('trucks', { kind: 'food' }), 403)
  for (const as of ['di head', 'supervisor', 'accountant', 'director', 'qc']) refused(await send(as), 403)
  for (const kind of ['nope', 'constructor', '']) refused(await send('colorist', { kind }), 400)
  assert.deepEqual((await claims('colorist')).kinds.map(kind => kind.key), ['food', 'conveyance', 'runner', 'shift'])
  assert.deepEqual((await claims('trucks')).kinds.map(kind => kind.key), ['outdoor'])
})

test('a claim needs a receipt or a reason, trips need both ends, shifts need times', async () => {
  const stored = files()
  refused(await send('colorist', {}, null), 400, /receipt/)
  refused(await send('colorist', {}, 'not a receipt'), 400)
  refused(await send('colorist', { amount: 0 }), 400, /amount/)
  refused(await send('colorist', { description: ' ' }), 400, /what it was for/)
  refused(await send('colorist', { claimedOn: '2099-01-01' }), 400, /future/)
  refused(await send('colorist', { claimedOn: '0000-01-01' }), 400, /valid date/)
  refused(await send('runner', { kind: 'runner', fromPlace: 'Set' }), 400, /started and ended/)
  for (const times of [{}, { startsAt: '9:00', endsAt: '18:00' }, { startsAt: '24:00', endsAt: '18:00' }, { startsAt: '09:00', endsAt: '09:00' }]) refused(await send('runner', { kind: 'shift', ...times }), 400, /shift/)
  assert.equal(files(), stored)
  ok(await send('runner', { kind: 'conveyance', fromPlace: 'Set', toPlace: 'Studio', noReceiptReason: 'Auto rickshaw' }, null), 201)
  // What does not belong to the kind is not kept.
  const shift = claim(await sent('runner', { kind: 'shift', startsAt: '09:00', endsAt: '18:15', amount: 5000, fromPlace: 'x' }))
  assert.deepEqual([shift.amount, shift.from_place, shift.file_path], [0, '', null])
})

test('a claim sent back is corrected and checked again from the start', async () => {
  const key = await sent('colorist', { amount: 850 })
  refused(await settle('di head', key, 'return', { note: '' }), 400, /what is wrong/)
  ok(await settle('di head', key, 'return', { note: 'The bill says 580' }))
  assert.equal((await claims('colorist')).claims[0].waitsForYou, true)
  const fix = (as, extra = {}, file = null) => call(as, 'POST', `/overheads/claims/${key}`, form({ kind: 'food', claimedOn: '2026-12-01', description: 'Dinner', amount: 580, version: claim(key).version, ...extra }, file))
  refused(await fix('mixer'), 404)
  refused(await fix('di head'), 403)
  refused(await fix('colorist', { version: 9 }), 409)
  ok(await fix('colorist'))
  assert.deepEqual([claim(key).status, claim(key).version, claim(key).amount, claim(key).file_name], ['submitted', 2, 580, 'receipt.pdf'])
  // What the head has open is no longer what is there.
  refused(await settle('di head', key, 'verify', { version: 1 }), 409, /changed while/)
  ok(await settle('di head', key, 'verify'))
  refused(await fix('colorist'), 409, /already verified/)
  refused(await call('colorist', 'DELETE', `/overheads/claims/${key}`), 409)
  assert.match(JSON.stringify(db.post_audit_logs), /"from":"850\.00","to":"580\.00"/)
})

test('without a department head a Post admin locks directly, and the trail says so', async () => {
  const key = await sent('mixer')
  assert.equal((await claims('supervisor')).claims[0].canLock, true)
  ok(await settle('supervisor', key, 'lock'))
  assert.match(JSON.stringify(db.post_audit_logs.at(-1).details), /no department head/)
})

test('nobody checks their own claim, even after a change of role', async () => {
  const key = await sent('colorist')
  const row = db.project_members.find(entry => entry.user_id === id('colorist'))
  row.post_role = 'di_producer'
  refused(await settle('colorist', key, 'verify'), 403, /your own claim/)
  row.post_role = 'post_supervisor'
  claim(key).status = 'verified'
  refused(await settle('colorist', key, 'lock'), 403, /your own claim/)
  row.post_role = 'di_colorist'
})

test('only a Post admin unlocks, with a reason, and the claim starts over', async () => {
  const key = await sent('colorist')
  ok(await settle('di head', key, 'verify')); ok(await settle('supervisor', key, 'lock'))
  for (const as of ['di head', 'colorist', 'accountant', 'owner']) assert.ok([403, 404].includes((await settle(as, key, 'unlock')).status), as)
  refused(await settle('supervisor', key, 'unlock', { note: '' }), 400, /Say why/)
  ok(await settle('supervisor', key, 'unlock', { note: 'Wrong amount' }))
  assert.deepEqual([claim(key).status, claim(key).locked_by_name, claim(key).verified_by_name], ['returned', null, null])
})

test('the same receipt handed in twice is pointed out to those who check, not to crew', async () => {
  await sent('colorist', {}, '%PDF-1.4 the very same bill')
  const again = await sent('colorist', {}, '%PDF-1.4 the very same bill')
  assert.equal(ok(await call('di head', 'GET', `/overheads/claims/${again}`)).sameReceipt.length, 1)
  assert.equal(ok(await call('colorist', 'GET', `/overheads/claims/${again}`)).sameReceipt.length, 0)
})

test('months: the last day counts, the next month does not', async () => {
  for (const day of ['2026-02-28', '2026-03-01', '2024-02-29']) await sent('colorist', { claimedOn: day })
  assert.deepEqual((await claims('supervisor', '2026-02')).claims.map(row => row.claimedOn), ['2026-02-28'])
  assert.deepEqual((await claims('supervisor', '2024-02')).claims.map(row => row.claimedOn), ['2024-02-29'])
  for (const view of ['2026-13', '2026', "'", '2026-2', '0000-01']) refused(await call('supervisor', 'GET', `/overheads/claims?view=${view}`), 400, /month/)
})

test('claims export: admins and auditors, with the reason when there is no receipt', async () => {
  await sent('colorist', { description: '@SUM(1)', noReceiptReason: 'Lost' }, null)
  for (const as of ['colorist', 'di head', 'director', 'trucks']) refused(await call(as, 'GET', '/overheads/export?view=2026-12'), 403)
  assert.match((await call('accountant', 'GET', '/overheads/export?view=2026-12')).raw, /"'@SUM\(1\)".*"850\.00","No: Lost"/)
})

test('auditors flag vendor money and claims but change neither', async () => {
  const po = await pending(100)
  const key = await sent('colorist')
  for (const area of ['finance', 'overheads']) ok(await call('ott auditor', 'POST', '/flags', { area, note: 'This looks odd' }), 201)
  refused(await step('accountant', po, 'approve'), 403)
  refused(await settle('accountant', key, 'verify'), 403)
})

test('a head reads the money trail of their own department only', async () => {
  await issued()
  ok(await call('owner', 'PUT', '/finance/limit', { limit: 5 }))
  const seen = async as => ok(await call(as, 'GET', '/audit')).entries.filter(entry => entry.area === 'finance').length
  assert.deepEqual([await seen('music head'), await seen('di head'), await seen('supervisor'), await seen('ott exec'), await seen('qc')], [0, 4, 5, 0, 0])
})

// ─── Found while trying to break it ──────────────────────────────────────────

test('crew who become the only head do not leave their own claims stuck', async () => {
  const key = await sent('colorist')
  const row = name => db.project_members.find(entry => entry.user_id === id(name) && entry.project_id === A)
  row('di head').post_role = 'di_colorist'
  row('colorist').post_role = 'di_producer'
  try {
    refused(await settle('colorist', key, 'verify'), 403, /your own claim/)
    assert.equal((await claims('supervisor')).claims[0].canLock, true)
    // With a second head it goes to them, as usual.
    row('di head').post_role = 'di_producer'
    refused(await settle('supervisor', key, 'lock'), 409, /department head/)
    ok(await settle('di head', key, 'verify'))
    ok(await settle('supervisor', key, 'lock'))
  } finally {
    row('di head').post_role = 'di_producer'
    row('colorist').post_role = 'di_colorist'
  }
})

test('a claim sent back to someone who has left can be cleared by a Post admin, but not one still waiting', async () => {
  const key = await sent('colorist')
  refused(await call('supervisor', 'DELETE', `/overheads/claims/${key}`), 409, /Send it back/)
  ok(await settle('di head', key, 'return'))
  for (const as of ['di head', 'accountant']) refused(await call(as, 'DELETE', `/overheads/claims/${key}`), 403)
  for (const as of ['mixer', 'owner']) refused(await call(as, 'DELETE', `/overheads/claims/${key}`), 404)
  assert.equal((await claims('supervisor')).claims[0].canRemove, true)
  ok(await call('supervisor', 'DELETE', `/overheads/claims/${key}`))
  assert.deepEqual((await claims('supervisor', 'all')).claims, [])
})

test('someone who moved from a vendor to the crew cannot rewrite the vendor\'s claim as theirs', async () => {
  const key = await sent('trucks', { kind: 'outdoor' })
  const row = db.project_members.find(entry => entry.user_id === id('trucks'))
  Object.assign(row, { post_role: 'post_runner', vendor_id: null })
  try {
    refused(await call('trucks', 'POST', `/overheads/claims/${key}`, form({ kind: 'food', claimedOn: '2026-12-01', description: 'x', amount: 1, version: 1 })), 403)
    refused(await call('trucks', 'DELETE', `/overheads/claims/${key}`), 403)
  } finally { Object.assign(row, { post_role: 'outdoor_vendor', vendor_id: TRUCKS }) }
})

test('an episode with an open vendor order stays; one with only an issued PO can go, and the PO keeps its name', async () => {
  const unit = db.post_units.find(row => row.id === EP1)
  for (const table of ['post_tasks', 'post_deliverables', 'post_clearances', 'post_cues']) db[table] ??= []
  const key = await request({ unitId: EP1 })
  refused(await call('supervisor', 'DELETE', `/units/${EP1}`), 409, /1 open vendor order item\. Move, omit, cancel/)
  ok(await quote('lab', key), 201); ok(await step('di head', key, 'send')); ok(await step('owner', key, 'approve'))
  try {
    ok(await call('supervisor', 'DELETE', `/units/${EP1}`))
    assert.equal((await finance('lab')).orders[0].unitLabel, 'Episode 1: Pilot (removed)')
    assert.deepEqual((await finance('supervisor')).units, [], 'but nothing new can be ordered for it')
    refused(await call('supervisor', 'POST', '/finance/orders', { vendorId: LAB, title: 'x', unitId: EP1 }), 400, /no longer exists/)
    assert.match((await call('accountant', 'GET', '/finance/export?list=orders')).raw, /Episode 1: Pilot \(removed\)/)
  } finally { unit.deleted_at = null }
})

test('a quote for work that was described differently when the vendor read it does not count', async () => {
  const key = await request({ brief: 'Grade the pilot' })
  const read = (await finance('lab')).orders[0].updatedAt
  ok(await call('di head', 'PATCH', `/finance/orders/${key}`, { brief: 'Grade the pilot and the trailer' }))
  refused(await quote('lab', key, 100, { seen: read }), 409, /then quote/)
  refused(await quote('lab', key, 100, { seen: undefined }), 400)
  ok(await quote('lab', key, 150), 201)
})

test('all claims at once, however old', async () => {
  await sent('colorist', { claimedOn: '2019-05-04' })
  await sent('mixer', { claimedOn: '2026-12-01' })
  assert.equal((await claims('supervisor', 'all')).claims.length, 2)
  assert.equal((await claims('colorist', 'all')).claims.length, 1)
  assert.match((await call('accountant', 'GET', '/overheads/export?view=all')).raw, /2019-05-04/)
})

// For the few tests that change rows behind the app's back, which nothing in the real app does.
const rowsChanged = () => require('../src/modules/post/post.cache').postChanged(A)

test('a quote that expires while waiting stays on the list of whoever has to ask for a new one', async () => {
  const key = await request()
  ok(await quote('lab', key), 201)
  order(key).valid_until = '2020-01-01'
  assert.equal((await finance('di head')).orders[0].waitsForYou, true)
  Object.assign(order(key), { status: 'pending', sent_by: id('di head') })
  await rowsChanged()
  const [seen] = (await finance('owner')).orders
  assert.deepEqual([seen.canApprove, seen.canSendBack, seen.waitsForYou], [false, true, true])
  assert.equal((await finance('di head')).orders[0].waitsForYou, false)
  assert.equal((await finance('lab')).orders[0].waitsForYou, false)
})
