import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { crc32, deflateRawSync } from 'node:zlib'
import { readSpreadsheetBuffer, parseCsvText } from '@/modules/projects/utils/xlsxLite'
import {
  buildProdSyncImportBundle,
  commitBudgetImport,
  commitBudgetImportIntoProject,
  parseBudgetSheetRows,
  parseNumberCell,
  parseSheetSafely,
  pickBestSheet,
} from '@/modules/projects/utils/budgetSheetParser'
import { normalizeCrewPlanningDepartments, summarizeCrewPlanningDepartments } from '@/modules/projects/planningTemplates'

// ---------- helpers ----------

/** Minimal ZIP writer (deflate) so tests can build real .xlsx bytes without any dependency. */
function zip(files) {
  const chunks = []
  const central = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBuf = Buffer.from(name)
    const raw = Buffer.from(text)
    const data = deflateRawSync(raw)
    const crc = crc32(raw)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    chunks.push(local, nameBuf, data)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(8, 10)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(data.length, 20)
    cd.writeUInt32LE(raw.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBuf)
    offset += 30 + nameBuf.length + data.length
  }
  const cdBuf = Buffer.concat(central)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(Object.keys(files).length, 8)
  eocd.writeUInt16LE(Object.keys(files).length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  const out = Buffer.concat([...chunks, cdBuf, eocd])
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)
}

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Build an .xlsx from { sheetName: rows } where rows is an array of arrays (strings => shared strings, numbers => numeric). */
function xlsx(sheets, { inline = false } = {}) {
  const shared = []
  const sstIndex = s => { let i = shared.indexOf(s); if (i < 0) { shared.push(s); i = shared.length - 1 } return i }
  const colName = i => String.fromCharCode(65 + i)
  const sheetXml = rows => {
    const body = rows.map((row, r) => {
      if (row === null) return `<row r="${r + 1}" spans="1:6" ht="15"/>` // empty styled row
      const cells = row.map((v, c) => {
        const ref = `${colName(c)}${r + 1}`
        if (v === '' || v == null) return `<c r="${ref}" s="1"/>` // self-closing empty cell
        if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`
        return inline ? `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>` : `<c r="${ref}" t="s"><v>${sstIndex(v)}</v></c>`
      }).join('')
      return `<row r="${r + 1}">${cells}</row>`
    }).join('')
    return `<?xml version="1.0"?><worksheet><sheetData>${body}</sheetData></worksheet>`
  }
  const names = Object.keys(sheets)
  const files = {
    '[Content_Types].xml': '<Types/>',
    'xl/workbook.xml': `<workbook><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    // Target before Id on purpose: attribute order must not matter.
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((n, i) => `<Relationship Type="x" Target="worksheets/sheet${i + 1}.xml" Id="rId${i + 1}"/>`).join('')}</Relationships>`,
  }
  names.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(sheets[n]) })
  if (!inline) files['xl/sharedStrings.xml'] = `<sst>${shared.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`
  return zip(files)
}

const PRESTIGE_V4 = [
  ['Prestige Ad-Film (3 minutes)'],
  ['Particulars', 'Type', '', 'Nos', 'Days', 'Total'],
  ['Pre Production'],
  ['Concept & Ideation', 'Lump Sum', '₹10,000', '1', '1', '₹10,000'],
  ['Screenplay & Dialogues', 'Lump Sum', '', '1', '1', ''],
  ['Story Boarding', 'Lump Sum', '', '1', '1', ''],
  ['Actors'],
  ['Guest Family - Husband', 'Daily', '₹7,500', '1', '2', '₹15,000'],
  ['Guest Family - Wife', 'Daily', '₹7,500', '1', '2', '₹15,000'],
  ['Guest Family - Daughter', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Guest Family - Grandmother', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Guest Family - Grandmother 2', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Host Family - Husband', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Host Family - Wife', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Host Family - Son', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Host Family - Grandfather', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Host Family - Grandmother', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Extras', 'Daily', '₹1,500', '10', '1', '₹15,000'],
  ['Crew'],
  ['Director', 'Daily', '₹20,000', '1', '2', '₹40,000'],
  ['Associate Director', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Asst Director', 'Daily', '₹3,000', '1', '2', '₹6,000'],
  ['Cinematographer', 'Daily', '₹15,000', '1', '2', '₹30,000'],
  ['Associate Cinematographer', 'Daily', '₹3,000', '1', '2', '₹6,000'],
  ['Camera Assistant', 'Daily', '₹2,500', '1', '2', '₹5,000'],
  ['Light Officers', 'Daily', '₹2,500', '6', '3', '₹45,000'],
  ['Art Director', 'Daily', '₹5,000', '1', '2', '₹10,000'],
  ['Set Asst', 'Daily', '₹2,500', '2', '2', '₹10,000'],
  ['Costume Designer', 'Daily', '₹5,000', '1', '3', '₹15,000'],
  ['Costume Assistant', 'Daily', '₹2,500', '1', '2', '₹5,000'],
  ['Make up Artist', 'Daily', '₹7,500', '1', '3', '₹22,500'],
  ['Make up Assistant', 'Daily', '₹0', '1', '2', '₹0'],
  ['Production Helper', 'Daily', '₹2,500', '2', '2', '₹10,000'],
  ['Hires & Purchases'],
  ['Art Setups / Props', 'Lump Sum', '₹20,000', '1', '1', '₹20,000'],
  ['Costume & Accessories', 'Lump Sum', '₹20,000', '1', '1', '₹20,000'],
  ['Lighting Hire', 'Daily', '₹15,000', '1', '2', '₹30,000'],
  ['Drone', 'Daily', '₹15,000', '1', '1', '₹15,000'],
  ['Generator Fuel', 'Daily', '₹4,000', '1', '2', '₹8,000'],
  ['4K Camera & Accessories', 'Daily', '₹2,500', '1', '2', '₹5,000'],
  ['Lens & Filters', 'Daily', '₹4,000', '1', '2', '₹8,000'],
  ['Camera Monitors', 'Daily', '₹750', '1', '2', '₹1,500'],
  ['Gimbal', 'Daily', '₹1,500', '1', '2', '₹3,000'],
  ['Wireless Video Transmission', 'Daily', '₹750', '1', '2', '₹1,500'],
  ['Audio Rec & Lapel Mics', 'Daily', '₹1,000', '1', '2', '₹2,000'],
  ['Production Expenses'],
  ['Local Transport for Lead Actors', 'Daily', '₹1,000', '10', '2', '₹20,000'],
  ['Local Transport for Extras', 'Daily', '₹200', '10', '1', '₹2,000'],
  ['Local Transport for Crew', 'Daily', '₹0', '21', '2', '₹0'],
  ['Food & Beverages for Actors', 'Daily', '₹500', '10', '2', '₹10,000'],
  ['Food & Beverages for Extras', 'Daily', '₹300', '10', '1', '₹3,000'],
  ['Food & Beverages for Crew', 'Daily', '₹500', '21', '2', '₹21,000'],
  ['Post Production'],
  ['Editing', 'Lump Sum', '₹15,000', '1', '1', '₹15,000'],
  ['VFX', 'Lump Sum', '₹10,000', '1', '1', '₹10,000'],
  ['Sound Design', 'Lump Sum', '₹20,000', '1', '1', '₹20,000'],
  ['Music', 'Lump Sum', '₹20,000', '1', '1', '₹20,000'],
  ['Dubbing', 'Lump Sum', '₹10,000', '1', '1', '₹10,000'],
  ['DI', 'Lump Sum', '₹15,000', '1', '1', '₹15,000'],
  ['Production Fee', 'Lump Sum', '₹1,50,000', '1', '1', '₹1,50,000'],
  ['', '', '', '', 'Budget', '₹7,59,500'],
]

const allocOf = bundle => Object.fromEntries(bundle.budgetAllocations.map(a => [a.department, a.allocatedAmount]))

// ---------- number cells ----------

test('parseNumberCell understands Indian grouping, currency tokens, parentheses and blanks', () => {
  assert.equal(parseNumberCell('₹7,59,500'), 759500)
  assert.equal(parseNumberCell('Rs. 5,000/-'), 5000)
  assert.equal(parseNumberCell('$1,234.50'), 1234.5)
  assert.equal(parseNumberCell('(500)'), -500)
  assert.equal(parseNumberCell('-20'), -20)
  assert.equal(parseNumberCell(12.5), 12.5)
  assert.equal(parseNumberCell('₹0'), 0)
  assert.equal(parseNumberCell(''), null)
  assert.equal(parseNumberCell('Daily'), null)
  assert.equal(parseNumberCell('10 pax'), null) // free text is not silently coerced
  assert.equal(parseNumberCell(undefined), null)
})

// ---------- xlsx reader ----------

test('reads a real zipped .xlsx: shared strings, sparse columns, empty styled rows, attribute order, multi-tab', async () => {
  const buf = xlsx({
    'V1': [['Item', 'Amount'], ['A & B <x>', 100]],
    'V2': [['Item', '', 'Amount'], null, ['Gap row', '', 250], null, null, ['After gap', '', 75]],
  })
  const sheets = await readSpreadsheetBuffer(buf, 'wb.xlsx')
  assert.deepEqual(sheets.map(s => s.name), ['V1', 'V2'])
  assert.deepEqual(sheets[0].rows[1], ['A & B <x>', 100])
  // blank cell in the middle keeps later columns in place; empty styled rows must not swallow the next row
  assert.equal(sheets[1].rows[2][2], 250)
  assert.equal(sheets[1].rows[2][0], 'Gap row')
  assert.equal(sheets[1].rows[5][0], 'After gap')
  assert.equal(sheets[1].rows[5][2], 75)
})

test('reads inline-string workbooks (no sharedStrings.xml)', async () => {
  const sheets = await readSpreadsheetBuffer(xlsx({ S: [['Item', 'Amount'], ['Drone', 15000]] }, { inline: true }), 'x.xlsx')
  assert.deepEqual(sheets[0].rows[1], ['Drone', 15000])
})

test('rejects legacy .xls / password-protected files and bad .xlsx with a clear message', async () => {
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]).buffer
  await assert.rejects(readSpreadsheetBuffer(ole, 'old.xls'), /Legacy \.xls/)
  await assert.rejects(readSpreadsheetBuffer(new TextEncoder().encode('not a zip').buffer, 'broken.xlsx'), /not a valid \.xlsx/)
  await assert.rejects(readSpreadsheetBuffer(new ArrayBuffer(0), 'empty.csv'), /empty/)
})

// ---------- CSV reader ----------

test('CSV: quotes, embedded commas/newlines, BOM, CRLF, semicolon and tab delimiters', async () => {
  assert.deepEqual(parseCsvText('﻿Name,Amt\r\n"Lights, big","₹1,50,000"\r\n"multi\nline",5\r\n'), [
    ['Name', 'Amt'], ['Lights, big', '₹1,50,000'], ['multi\nline', '5'],
  ])
  assert.deepEqual(parseCsvText('Item;Amount\nDrone;15000'), [['Item', 'Amount'], ['Drone', '15000']])
  assert.deepEqual(parseCsvText('Item\tAmount\nDrone\t15000'), [['Item', 'Amount'], ['Drone', '15000']])
  const [sheet] = await readSpreadsheetBuffer(new TextEncoder().encode('Item\tAmount\nDrone\t15000').buffer, 'budget.tsv')
  assert.equal(sheet.name, 'budget')
  assert.deepEqual(sheet.rows[1], ['Drone', '15000'])
})

// ---------- parser: the client's real Prestige V4 workings ----------

test('Prestige V4 reconciles exactly to ₹7,59,500 with the playbook department split', async () => {
  const sheets = await readSpreadsheetBuffer(xlsx({ 'V1': [['Old'], ['x', 1]], 'V4': PRESTIGE_V4 }), 'Production Workings for Prestige.xlsx')
  const { sheet, preview } = pickBestSheet(sheets, 'Production Workings for Prestige.xlsx')
  assert.equal(sheet.name, 'V4')
  assert.equal(preview.projectName, 'Prestige Ad-Film (3 minutes)')
  assert.equal(preview.currency, 'INR')
  assert.equal(preview.detectedGrandTotal, 759500)
  assert.equal(preview.client, '') // no client-specific defaults baked in
  assert.equal(preview.productionHouse, '')
  assert.equal(preview.location, '')
  assert.deepEqual(preview.warnings, [])

  const b = buildProdSyncImportBundle(preview)
  assert.equal(b.totals.grandTotal, 759500)
  assert.equal(b.totals.crewCost, 214500)
  assert.equal(b.totals.crewCount, 21)
  assert.equal(b.totals.castCost, 125000)
  assert.equal(b.totals.crewCost + b.totals.castCost + b.totals.expenseCost, 759500)
  assert.equal(b.createProjectInput.budgetUSD, 759500)
  assert.deepEqual(allocOf(b), { transport: 22000, crew: 214500, camera: 74000, art: 20000, wardrobe: 20000, post: 90000, production: 319000 })
  const pct = b.budgetAllocations.reduce((s, a) => s + a.allocatedPercentage, 0)
  assert.equal(Math.round(pct * 100) / 100, 100)
  assert.equal(b.budgetAllocations.find(a => a.department === 'production').allocatedPercentage, 42.01)
  assert.equal(b.budgetAllocations.find(a => a.department === 'crew').allocatedPercentage, 28.24)
})

test('bundle: sections only for imported data, budget_review left open, no hard-coded client data', () => {
  const b = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const types = b.planningSections.map(s => s.sectionType)
  assert.deepEqual(types, ['project_information', 'crew_planning', 'cast_planning', 'expense_planning', 'budget_review'])
  assert.equal(b.planningSections.find(s => s.sectionType === 'budget_review').isCompleted, false)
  assert.equal(b.planningSections[0].payload.planningInitialized, true)
  assert.equal(b.createProjectInput.productionHouse, '')
  assert.equal(b.createProjectInput.location, '')
  assert.deepEqual(b.createProjectInput.enabledDepartments, [])
  // expense payload totals match what the wizard computes: qty * rate * days (buffer 0)
  const exp = b.planningSections.find(s => s.sectionType === 'expense_planning').payload
  const wizardTotal = exp.departments.flatMap(d => d.items).reduce((s, i) => s + i.qty * i.rate * Math.max(1, i.numberOfDays), 0)
  assert.equal(wizardTotal, b.totals.expenseCost)
  assert.ok(exp.departments.flatMap(d => d.items).every(i => i.numberOfDays >= 1))

  // A sheet with expenses only must not overwrite the crew/cast wizard templates with empty sections.
  const only = buildProdSyncImportBundle(parseBudgetSheetRows([['Item', 'Amount'], ['Drone hire', 5000]], 'S'))
  assert.deepEqual(only.planningSections.map(s => s.sectionType), ['project_information', 'expense_planning', 'budget_review'])
})

test('crew payload round-trips through the wizard loader with the same cost', () => {
  const b = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const payload = b.planningSections.find(s => s.sectionType === 'crew_planning').payload
  const loaded = normalizeCrewPlanningDepartments(JSON.parse(JSON.stringify(payload)))
  const summary = summarizeCrewPlanningDepartments(loaded)
  assert.equal(summary.estimatedCost, b.totals.crewCost)
  assert.equal(summary.estimatedCrew, 21)
  assert.ok(loaded.every(d => d.roles.length > 0 && d.roles.every(r => r.isPlanned)))
})

// ---------- parser: layouts the sample doesn't cover ----------

test('subtotal / total rows are skipped, never double counted; grand total is detected', () => {
  const p = parseBudgetSheetRows([
    ['Item', 'Qty', 'Rate', 'Days', 'Total Cost'],
    ['Crew'],
    ['Director', 1, 20000, 2, 40000],
    ['Gaffer', 1, 5000, 2, 10000],
    ['Total Crew', '', '', '', 50000],
    ['Camera'],
    ['Lens hire', 1, 3000, 1, 3000],
    ['Sub Total - Camera', '', '', '', 3000],
    ['Grand Total', '', '', '', 53000],
  ], 'S')
  assert.equal(p.lines.length, 3)
  assert.equal(p.detectedGrandTotal, 53000)
  assert.equal(buildProdSyncImportBundle(p).totals.grandTotal, 53000)
})

test('"Total Cost" header is the line total, not the rate (derives the rate from total / (qty × days))', () => {
  const p = parseBudgetSheetRows([['Description', 'Nos', 'Days', 'Total Cost'], ['Drone', 2, 3, 30000]], 'S')
  assert.equal(p.lines[0].rate, 5000)
  assert.equal(p.lines[0].total, 30000)
})

test('sheet total wins when it disagrees with rate × qty × days (budget still reconciles)', () => {
  const p = parseBudgetSheetRows([['Item', 'Rate', 'Qty', 'Days', 'Amount'], ['Discounted hire', 1000, 2, 3, 5000], ['Plain', 100, 1, 1, 100]], 'S')
  assert.equal(p.lines[0].total, 5000)
  assert.equal(p.lines[0].qty * p.lines[0].rate * p.lines[0].days, 5000)
  assert.match(p.lines[0].notes, /≠ total/)
  assert.equal(buildProdSyncImportBundle(p).totals.grandTotal, 5100)
  assert.equal(p.warnings.length, 1)
})

test('explicit 0 qty stays 0 (does not become 1); blank qty/days default to 1', () => {
  const p = parseBudgetSheetRows([['Item', 'Rate', 'Qty', 'Days', 'Total'], ['Cancelled', 500, 0, 2, 0], ['Blank qty', 700, '', '', '']], 'S')
  assert.equal(p.lines[0].total, 0)
  assert.equal(p.lines[1].total, 700)
  assert.equal(p.lines[1].qty, 1)
})

test('fractional / zero days are folded into a lump sum so the wizard (min 1 day) shows the same total', () => {
  const p = parseBudgetSheetRows([['Item', 'Rate', 'Qty', 'Days', 'Total'], ['Half day shoot', 10000, 1, 0.5, 5000]], 'S')
  assert.equal(p.lines[0].days, 1)
  assert.equal(p.lines[0].total, 5000)
  assert.equal(p.lines[0].qty * p.lines[0].rate * p.lines[0].days, 5000)
})

test('negative amounts are imported as 0 with a warning instead of corrupting allocations', () => {
  const p = parseBudgetSheetRows([['Item', 'Amount'], ['Hire', 1000], ['Discount', '(200)']], 'S')
  assert.equal(p.lines.find(l => l.particulars === 'Discount').total, 0)
  assert.ok(p.warnings.some(w => /negative/.test(w)))
  assert.ok(buildProdSyncImportBundle(p).budgetAllocations.every(a => a.allocatedAmount >= 0))
})

test('headerless 2-column CSV (Item,Amount style) and decimals', async () => {
  const [sheet] = await readSpreadsheetBuffer(new TextEncoder().encode('Lighting,"₹12,500.75"\nCatering,8000\n').buffer, 'quick.csv')
  const p = parseBudgetSheetRows(sheet.rows, sheet.name, 'quick.csv')
  assert.equal(p.lines.length, 2)
  assert.equal(buildProdSyncImportBundle(p).totals.grandTotal, 20500.75)
  assert.equal(p.projectName, 'quick')
})

test('Department column and unknown section names are respected; USD/EUR detected; repeated header rows ignored', () => {
  const p = parseBudgetSheetRows([
    ['Department', 'Item', 'Price', 'Total'],
    ['Camera', 'Lens', 100, 100],
    ['Transport', 'Van', 200, 200],
    ['Department', 'Item', 'Price', 'Total'],
    ['Marketing', 'Posters ($)', 50, 50],
  ], 'S')
  assert.equal(p.currency, 'USD')
  assert.deepEqual(p.lines.map(l => l.departmentName), ['Camera & Assets', 'Transport & Logistics', 'Miscellaneous'])
  assert.equal(p.lines.length, 3)

  const q = parseBudgetSheetRows([['Item', 'Amount'], ['Marketing'], ['Posters', 400]], 'S')
  assert.equal(q.lines.length, 1) // "Marketing" is a section header even though it matches no known keyword
  assert.equal(q.lines[0].sourceSection, 'Marketing')
})

test('classification uses whole words (Scarf is not a car, Steadicam is not tea)', () => {
  const p = parseBudgetSheetRows([['Item', 'Amount'], ['Scarf', 10], ['Steadicam rental', 20], ['Cable', 30], ['Van rental', 40]], 'S')
  assert.deepEqual(p.lines.map(l => l.departmentName), ['Miscellaneous', 'Miscellaneous', 'Miscellaneous', 'Transport & Logistics'])
})

test('sheet with nothing usable reports it instead of throwing', () => {
  const p = parseBudgetSheetRows([['hello world']], 'S')
  assert.equal(p.lines.length, 0)
  assert.ok(p.warnings.length > 0)
})

test('allocation percentages never exceed 100% and amounts never exceed the budget, even with awkward splits', () => {
  const rows = [['Item', 'Amount']]
  for (let i = 0; i < 7; i++) rows.push([['Van', 'Lens', 'Props', 'Costume', 'Editing', 'Location permit', 'Hotel'][i], 100 / 3 + i])
  const b = buildProdSyncImportBundle(parseBudgetSheetRows(rows, 'S'))
  const pct = b.budgetAllocations.reduce((s, a) => s + a.allocatedPercentage, 0)
  const amt = b.budgetAllocations.reduce((s, a) => s + a.allocatedAmount, 0)
  assert.ok(pct <= 100.01 && pct >= 99.99, `pct=${pct}`)
  assert.ok(amt <= b.createProjectInput.budgetUSD + 0.01, `amt=${amt}`)
})

// ---------- commit orchestration ----------

function fakeApi({ failOn } = {}) {
  const calls = []
  return {
    calls,
    createProject: async input => { calls.push(['create', input.name]); return { id: 'p1', name: input.name, currency: input.currency } },
    savePlanningSection: async (id, s) => { calls.push(['section', s.sectionType]); if (failOn === s.sectionType) throw new Error('db down') },
    saveBudgetAllocations: async () => { calls.push(['alloc']); if (failOn === 'alloc') throw new Error('Total allocation cannot exceed the project budget.') },
    deleteProject: async id => { calls.push(['delete', id]); if (failOn === 'delete') throw new Error('nope') },
  }
}

test('commit: creates project, saves every section in order, then allocations', async () => {
  const api = fakeApi()
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const created = await commitBudgetImport(bundle, api)
  assert.equal(created.id, 'p1')
  assert.deepEqual(api.calls.map(c => c[0] + (c[1] ? `:${c[1]}` : '')), [
    'create:Prestige Ad-Film (3 minutes)', 'section:project_information', 'section:crew_planning', 'section:cast_planning',
    'section:expense_planning', 'section:budget_review', 'alloc',
  ])
})

test('commit: a failure after creation deletes the half-built project and says so', async () => {
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  for (const failOn of ['expense_planning', 'alloc']) {
    const api = fakeApi({ failOn })
    await assert.rejects(commitBudgetImport(bundle, api), /rolled back/)
    assert.deepEqual(api.calls.at(-1), ['delete', 'p1'])
  }
  const api = fakeApi({ failOn: 'delete' })
  api.savePlanningSection = async () => { throw new Error('db down') }
  await assert.rejects(commitBudgetImport(bundle, api), /could not be removed automatically/)
})

test('commit: refuses to create anything when the selected lines add up to 0', async () => {
  const preview = parseBudgetSheetRows([['Item', 'Amount'], ['Hire', 100]], 'S')
  preview.lines.forEach(l => { l.included = false })
  const api = fakeApi()
  await assert.rejects(commitBudgetImport(buildProdSyncImportBundle(preview), api), /Nothing to import/)
  assert.equal(api.calls.length, 0)
})

// ---------- random budget workbook (generated by tests/fixtures/generate_random_budget.py) ----------

const fixture = name => { const b = readFileSync(new URL(`./fixtures/${name}`, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }
const expected = JSON.parse(readFileSync(new URL('./fixtures/random-budget.expected.json', import.meta.url), 'utf8'))

for (const file of ['random-budget.xlsx', 'random-budget.csv']) {
  test(`random budget ${file}: totals and 7-department split match the independently computed answer`, async () => {
    const sheets = await readSpreadsheetBuffer(fixture(file), file)
    const { sheet, preview } = pickBestSheet(sheets, file)
    if (file.endsWith('xlsx')) assert.equal(sheet.name, 'Final Budget') // not the cover or the older draft tab
    assert.equal(preview.projectName, expected.projectName)
    assert.equal(preview.lines.length, expected.lineCount)
    assert.deepEqual(preview.warnings, [])
    const b = buildProdSyncImportBundle(preview)
    assert.equal(b.totals.grandTotal, expected.grandTotal)
    assert.equal(b.totals.crewCost, expected.crewCost)
    assert.equal(b.totals.castCost, expected.castCost)
    assert.equal(b.totals.crewCount, expected.crewCount)
    assert.deepEqual(allocOf(b), expected.allocations)
    // subtotal and grand-total rows must never be imported as items
    assert.ok(preview.lines.every(l => !/total/i.test(l.particulars)))
  })
}

// ---------- import into an existing project ----------

function existingFake({ failOn, existingSections } = {}) {
  const calls = []
  const project = { id: 'p9', name: 'Night Shift', currency: 'INR', budgetUSD: 400000, ownerId: 'u1', projectPhase: 'pre_production', projectType: 'Feature', productionHouse: 'Acme', client: 'Zed', director: 'Dee', startDate: '2026-02-01', endDate: '2026-03-01', language: 'Tamil', location: 'Chennai', description: 'old plan' }
  const sections = existingSections ?? [
    { sectionType: 'project_information', payload: { name: 'Night Shift', planningInitialized: true, foo: 'keep' }, isCompleted: true, isSkipped: false, updatedAt: 't' },
    { sectionType: 'crew_planning', payload: { departments: [{ id: 'old-crew' }] }, isCompleted: true, isSkipped: false, updatedAt: 't' },
    { sectionType: 'cast_planning', payload: { categories: [{ id: 'old-cast' }] }, isCompleted: false, isSkipped: false, updatedAt: 't' },
    { sectionType: 'expense_planning', payload: { departments: [{ id: 'old-exp' }] }, isCompleted: true, isSkipped: false, updatedAt: 't' },
    { sectionType: 'budget_review', payload: {}, isCompleted: false, isSkipped: false, updatedAt: null }, // never saved
  ]
  const oldAlloc = [{ department: 'crew', allocatedAmount: 100000, allocatedPercentage: 25 }, { department: 'camera', allocatedAmount: 50000, allocatedPercentage: 12.5 }]
  let writes = 0
  return {
    calls,
    getProjectPlanning: async () => ({ project, sections }),
    getBudgetAllocations: async () => oldAlloc,
    savePlanningSection: async (id, s) => {
      calls.push(['section', id, s.sectionType, s])
      writes++
      if (failOn && writes === failOn) throw new Error('db down')
    },
    saveBudgetAllocations: async (id, a) => { calls.push(['alloc', id, a]) },
  }
}

test('existing project: replaces budget + planning, keeps every project field, writes in a safe order', async () => {
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const api = existingFake()
  await commitBudgetImportIntoProject(bundle, 'p9', api)
  assert.deepEqual(api.calls.map(c => c[0] + ':' + (c[0] === 'section' ? c[2] : '')), [
    'section:project_information', 'section:crew_planning', 'section:cast_planning', 'section:expense_planning', 'section:budget_review', 'alloc:',
  ])
  const info = api.calls[0][3]
  assert.equal(info.payload.budgetUSD, 759500)
  // nothing but the budget changes on the project record
  for (const [k, v] of Object.entries({ name: 'Night Shift', projectType: 'Feature', productionHouse: 'Acme', client: 'Zed', director: 'Dee', startDate: '2026-02-01', endDate: '2026-03-01', language: 'Tamil', location: 'Chennai', description: 'old plan', projectPhase: 'pre_production', currency: 'INR', foo: 'keep' })) {
    assert.equal(info.payload[k], v, k)
  }
  assert.equal(info.isCompleted, true)
  // the old planning is gone, replaced by the import
  const crew = api.calls[1][3].payload
  assert.equal(crew.estimatedCost, 214500)
  assert.ok(!JSON.stringify(api.calls).includes('old-exp'))
  assert.equal(api.calls[5][2].reduce((s, a) => s + a.allocatedAmount, 0), 759500)
  // budget_review keeps its previous completion flag
  assert.equal(api.calls[4][3].isCompleted, false)
})

test('existing project: sections the sheet has no rows for are reset, so budget == sum of planning', async () => {
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows([['Item', 'Amount'], ['Drone hire', 5000]], 'S'))
  const api = existingFake()
  await commitBudgetImportIntoProject(bundle, 'p9', api)
  const by = Object.fromEntries(api.calls.filter(c => c[0] === 'section').map(c => [c[2], c[3]]))
  assert.equal(by.cast_planning.payload.estimatedCost, 0)
  assert.deepEqual(by.cast_planning.payload.categories, [])
  assert.equal(by.cast_planning.isCompleted, false)
  assert.equal(by.crew_planning.payload.estimatedCost, 0)
  assert.ok(by.crew_planning.payload.departments.length > 5, 'crew falls back to the preset roster, not an empty list')
  assert.equal(by.expense_planning.payload.estimatedCost, 5000)
  assert.equal(by.project_information.payload.budgetUSD, 5000)
  const planned = by.crew_planning.payload.estimatedCost + by.cast_planning.payload.estimatedCost + by.expense_planning.payload.estimatedCost
  assert.equal(planned, by.project_information.payload.budgetUSD)
})

test('existing project: a failure part-way restores the old budget, planning and allocations', async () => {
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const api = existingFake({ failOn: 4 }) // 4th section write (expense_planning) throws
  await assert.rejects(commitBudgetImportIntoProject(bundle, 'p9', api), /restored to how it was: db down/)
  const restore = api.calls.slice(4) // after the 3 successful writes + the failed one
  const restored = restore.filter(c => c[0] === 'section').map(c => c[2])
  assert.deepEqual(restored, ['project_information', 'crew_planning', 'cast_planning', 'expense_planning']) // budget_review was never saved: skipped
  assert.equal(restore[0][3].payload.budgetUSD, 400000) // old live budget, not the stale payload
  assert.deepEqual(restore.find(c => c[0] === 'section' && c[2] === 'expense_planning')[3].payload, { departments: [{ id: 'old-exp' }] })
  assert.equal(restore.find(c => c[0] === 'section' && c[2] === 'cast_planning')[3].isCompleted, false)
  const lastAlloc = restore.at(-1)
  assert.equal(lastAlloc[0], 'alloc')
  assert.deepEqual(lastAlloc[2], [{ department: 'crew', allocatedAmount: 100000, allocatedPercentage: 25 }, { department: 'camera', allocatedAmount: 50000, allocatedPercentage: 12.5 }])
})

test('existing project: allocation failure also restores; a failed restore says so honestly', async () => {
  const bundle = buildProdSyncImportBundle(parseBudgetSheetRows(PRESTIGE_V4, 'V4', 'p.xlsx'))
  const api = existingFake()
  let allocCalls = 0
  api.saveBudgetAllocations = async (id, a) => { api.calls.push(['alloc', id, a]); if (++allocCalls === 1) throw new Error('Total allocation cannot exceed the project budget.') }
  await assert.rejects(commitBudgetImportIntoProject(bundle, 'p9', api), /restored to how it was: Total allocation/)
  assert.equal(allocCalls, 2)

  const broken = existingFake({ failOn: 2 })
  const realSave = broken.savePlanningSection
  let n = 0
  broken.savePlanningSection = async (...args) => { if (++n >= 2) throw new Error('db down'); return realSave(...args) }
  await assert.rejects(commitBudgetImportIntoProject(bundle, 'p9', broken), /could not be fully restored/)
})

test('existing project: refuses a zero-total import before touching anything', async () => {
  const preview = parseBudgetSheetRows([['Item', 'Amount'], ['Hire', 100]], 'S')
  preview.lines.forEach(l => { l.included = false })
  const api = existingFake()
  await assert.rejects(commitBudgetImportIntoProject(buildProdSyncImportBundle(preview), 'p9', api), /Nothing to import/)
  assert.equal(api.calls.length, 0)
})

// ---------- regression: "Invalid array length" on sheets whose headers are not recognised ----------

test('unrecognised headers + blank rows (holes) no longer throw "Invalid array length"; falls back to name + right-most amount', async () => {
  // Real exports have blank rows, which the reader keeps as holes so Excel row numbers stay correct.
  const buf = xlsx({ Sheet1: [['Sl No', 'Work Item', 'Cost (Rs)'], null, [1, 'Camera hire', 25000], null, [2, 'Lights', 15000], null, null, [3, 'Catering', 8000]] })
  const [sheet] = await readSpreadsheetBuffer(buf, 'b.xlsx')
  assert.ok(Object.keys(sheet.rows).length < sheet.rows.length, 'test needs real holes')
  const p = parseBudgetSheetRows(sheet.rows, sheet.name, 'b.xlsx')
  assert.equal(buildProdSyncImportBundle(p).totals.grandTotal, 48000)
  assert.deepEqual(p.lines.map(l => l.particulars), ['Camera hire', 'Lights', 'Catering'])
  assert.ok(p.warnings.some(w => /headers were not recognised/.test(w)))
})

test('parser never throws on odd sheets: sparse rows, wide rows, NaN/Infinity/null cells, far-away stray cells', () => {
  const odd = []
  odd[3] = ['Item', null, undefined, NaN, Infinity, true, 1e21]
  odd[9] = new Array(3000).fill('x')
  odd[600000] = ['stray']
  assert.doesNotThrow(() => buildProdSyncImportBundle(parseBudgetSheetRows(odd, 'S', 'f.xlsx')))
  assert.doesNotThrow(() => parseBudgetSheetRows([], 'S'))
  assert.doesNotThrow(() => parseBudgetSheetRows([[], [], []], 'S'))
})

test('one unreadable tab cannot block the others', () => {
  const bad = { name: 'Broken', rowCount: 1, rows: Object.assign([['x']], { slice() { throw new RangeError('boom') } }) }
  const good = { name: 'Good', rowCount: 2, rows: [['Item', 'Amount'], ['Drone', 100]] }
  assert.match(parseSheetSafely(bad).warnings[0], /could not be read \(boom\)/)
  const { sheet, preview } = pickBestSheet([bad, good])
  assert.equal(sheet.name, 'Good')
  assert.equal(preview.lines.length, 1)
})

// ---------- regression: "Film Pre-Production Budget" template (bracketed units, formula totals without cached values, % row) ----------

test('template with "Budget Item / Estimated Unit Cost (₹) / Estimated Total (₹)", blank formula totals and a Contingency (%) row', async () => {
  const H = ['Category', 'Budget Item', 'Description / Assumption', 'Qty', 'Unit', 'Estimated Unit Cost (₹)', 'Estimated Total (₹)', 'Notes / Vendor']
  const buf = xlsx({
    'Pre-Production Budget': [
      ['FILM PRE-PRODUCTION BUDGET'],
      ['Editable planning estimate • Currency: INR (₹)'],
      null,
      ['Project / Film Title', ''],
      null,
      H,
      ['Development & Research', 'Screenplay writing', 'Drafting', 1, 'Project', 50000, '', ''],
      ['Creative & Key Crew', 'Casting director', 'Casting', 1, 'Project', 25000, '', ''],
      ['Creative & Key Crew', 'Assistant director team', 'AD prep', 2, 'Person', 15000, '', ''],
      ['Locations & Permissions', 'Location scouting', 'Scouts', 4, 'Days', 5000, '', ''],
      ['Art, Costume & Makeup Prep', 'Costume design & fittings', 'Fittings', 1, 'Lump sum', 20000, '', ''],
      ['Other', 'Free item', 'Zero allowance', 1, 'Lump sum', 0, '', ''],
      null,
      ['SUBTOTAL', '', '', '', '', '', ''],
      ['Contingency (%)', '', '', '', '', 10, ''],
      ['TOTAL PRE-PRODUCTION BUDGET', '', '', '', '', '', ''],
    ],
  })
  const [sheet] = await readSpreadsheetBuffer(buf, 'Film_Pre_Production_Budget.xlsx')
  const p = parseBudgetSheetRows(sheet.rows, sheet.name, 'x.xlsx')
  assert.deepEqual(p.warnings, [])
  // 50000 + 25000 + 2*15000 + 4*5000 + 20000 + 0 = 145000; +10% = 159500
  assert.equal(p.lines.length, 7)
  const b = buildProdSyncImportBundle(p)
  assert.equal(b.totals.grandTotal, 159500)
  assert.equal(p.lines.find(l => l.particulars === 'Location scouting').total, 20000)
  assert.equal(p.lines.find(l => l.particulars === 'Location scouting').sourceSection, 'Locations & Permissions')
  assert.equal(p.lines.find(l => /Contingency/.test(l.particulars)).total, 14500)
  assert.equal(p.lines.find(l => l.particulars === 'Casting director').departmentName, 'Crew & Wages')
  assert.equal(p.lines.find(l => /Costume/.test(l.particulars)).departmentName, 'Wardrobe & Makeup')
  const pct = b.budgetAllocations.reduce((a, x) => a + x.allocatedPercentage, 0)
  assert.equal(Math.round(pct * 100) / 100, 100)
})
