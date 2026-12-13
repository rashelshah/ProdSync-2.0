import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTopsheet, parseCell, pasteBlock } from '@/modules/projects/utils/budgetSheetGrid'

const columns = [
  { key: 'item', label: 'Description', kind: 'text' },
  { key: 'qty', label: 'Qty', kind: 'number' },
  { key: 'total', label: 'Estimate', kind: 'total' },
  { key: 'days', label: 'Days', kind: 'number', min: 1 },
]

test('parseCell reads the ways people type money and rejects junk', () => {
  const money = { kind: 'money' }
  assert.equal(parseCell(money, '₹1,20,000.50'), 120000.5)
  assert.equal(parseCell(money, '1.200,50'), 1200.5)
  assert.equal(parseCell(money, '12,50'), 12.5)
  assert.equal(parseCell(money, '10%'), 10)
  assert.equal(parseCell(money, ''), 0)
  assert.equal(parseCell(money, 'abc'), undefined)
  assert.equal(parseCell({ kind: 'number', min: 1 }, '0'), undefined)
  assert.equal(parseCell({ kind: 'number', min: 1 }, ''), 1)
  assert.equal(parseCell({ kind: 'total' }, '5'), undefined)
})

test('pasteBlock fills visible rows, skips computed and invalid cells, and appends the overflow', () => {
  let next = 0
  const newLine = () => ({ id: `new-${next++}`, item: '', qty: 0, days: 1 })
  const lines = [
    { id: 'a', item: 'A', qty: 1, days: 1 },
    { id: 'hidden', item: 'H', qty: 9, days: 9 },
    { id: 'b', item: 'B', qty: 2, days: 2 },
  ]
  const result = pasteBlock(lines, ['a', 'b'], { line: 'b', col: 'item' }, columns, 'Lens\t4\t999\t3\r\nGimbal\tn/a\t\t2\r\n', newLine)
  assert.deepEqual(result, [
    lines[0],
    lines[1],
    { id: 'b', item: 'Lens', qty: 4, days: 3 },
    { id: 'new-0', item: 'Gimbal', qty: 0, days: 2 },
  ])
  assert.equal(result[0], lines[0])
})

test('buildTopsheet counts every unit of spend exactly once', () => {
  const spend = { crew: 100, camera: 40, art: 5, production: 30, transport: 0, wardrobe: 0, post: 0 }
  const [crew, cast, expense] = buildTopsheet({
    crew: [{ name: 'Camera', moduleKey: 'camera', lines: 1, estimate: 120 }],
    cast: [{ name: 'Leads', lines: 1, estimate: 50 }],
    expense: [
      { name: 'Camera', moduleKey: 'camera', lines: 2, estimate: 60 },
      { name: 'Camera B-unit', moduleKey: 'camera', lines: 1, estimate: 10 },
    ],
    spend,
  })
  assert.equal(crew.actual, 100)
  assert.equal(cast.actual, null)
  assert.deepEqual(expense.rows.map(row => row.actual), [40, null, 35])
  assert.equal(crew.actual + expense.actual, 175)
  assert.equal(expense.estimate, 70)

  const hidden = buildTopsheet({ crew: [], cast: [], expense: [{ name: 'Camera', moduleKey: 'camera', lines: 0, estimate: 0 }], spend: null })
  assert.deepEqual(hidden.map(section => section.actual), [null, null, null])
})
