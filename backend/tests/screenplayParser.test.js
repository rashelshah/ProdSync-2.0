// Keeps this test off any shared Redis; the cache falls back to memory.
process.env.REDIS_URL = ''
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const path = require('node:path')
const AdmZip = require('adm-zip')

require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

const { parseUploadedScriptFile } = require('../src/modules/screenplay/screenplay.parser.ts')
const { computeSceneContentHash } = require('../src/modules/screenplay/screenplayAiBudget.service.ts')
const { acquireCacheLock, deleteCacheKey, incrementCacheCounter } = require('../src/services/cache.service.ts')
const { createFieldCipher } = require('../src/utils/fieldEncryption.ts')

function buildMinimalPdfBuffer(textOperators) {
  const streamBody = textOperators
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += obj
  }
  const xrefStart = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

function buildMinimalDocxBuffer(paragraphs, extraFiles = {}) {
  const zip = new AdmZip()
  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>'
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>'
  const bodyXml = paragraphs
    .map(p => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`)
    .join('')
  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${bodyXml}</w:body>` +
    '</w:document>'

  zip.addFile('[Content_Types].xml', Buffer.from(contentTypes, 'utf8'))
  zip.addFile('_rels/.rels', Buffer.from(rels, 'utf8'))
  zip.addFile('word/document.xml', Buffer.from(documentXml, 'utf8'))
  for (const [name, content] of Object.entries(extraFiles)) {
    zip.addFile(name, Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8'))
  }
  return zip.toBuffer()
}

test('parses valid .fountain screenplay accurately and strips injected HTML', async () => {
  const sample = [
    '# Act 1',
    '',
    'INT. ABANDONED WAREHOUSE - NIGHT #4A#',
    '',
    'Rain hammers the rusted skylight.<script>alert(1)</script>',
    '',
    'ARJUN',
    'Stay close to the pillar.',
    '',
    'MAYA',
    '(whispering)',
    'Did you hear footsteps?',
    '',
    'EXT. HARBOR PIER - DAWN #5#',
    '',
    'Mist rolls over the empty fishing boats.',
  ].join('\n')

  const result = await parseUploadedScriptFile({
    originalname: 'harbor_draft.fountain',
    buffer: Buffer.from(sample, 'utf8'),
  })

  assert.equal(result.fileFormat, 'fountain')
  assert.equal(result.scenes.length, 2)
  assert.equal(result.scenes[0].sceneNumber, '4A')
  assert.equal(result.scenes[0].intExt, 'INT')
  assert.equal(result.scenes[0].locationName, 'ABANDONED WAREHOUSE')
  assert.equal(result.scenes[0].timeOfDay, 'NIGHT')
  assert.equal(result.scenes[0].actLabel, 'Act 1')
  assert.deepEqual(result.scenes[0].characters, ['ARJUN', 'MAYA'])
  assert.ok(!result.scenes[0].body.includes('<script>'))
  assert.equal(result.scenes[1].sceneNumber, '5')
  assert.equal(result.scenes[1].intExt, 'EXT')
})

test('parses valid Final Draft .fdx XML and rejects DOCTYPE/XXE payloads', async () => {
  const fdx = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="4">
  <Content>
    <Paragraph Type="Scene Heading" Number="12">
      <Text>INT. POLICE PRECINCT - DAY</Text>
    </Paragraph>
    <Paragraph Type="Action">
      <Text>Detectives crowd around the evidence board.</Text>
    </Paragraph>
    <Paragraph Type="Character">
      <Text>INSPECTOR RAO</Text>
    </Paragraph>
    <Paragraph Type="Dialogue">
      <Text>Lock down the perimeter before noon.</Text>
    </Paragraph>
  </Content>
</FinalDraft>`

  const parsed = await parseUploadedScriptFile({
    originalname: 'precinct.fdx',
    buffer: Buffer.from(fdx, 'utf8'),
  })
  assert.equal(parsed.fileFormat, 'fdx')
  assert.equal(parsed.scenes.length, 1)
  assert.equal(parsed.scenes[0].sceneNumber, '12')
  assert.equal(parsed.scenes[0].intExt, 'INT')
  assert.equal(parsed.scenes[0].locationName, 'POLICE PRECINCT')
  assert.equal(parsed.scenes[0].timeOfDay, 'DAY')
  assert.deepEqual(parsed.scenes[0].characters, ['INSPECTOR RAO'])

  const xxeFdx = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><FinalDraft><Content><Paragraph Type="Scene Heading"><Text>&xxe;</Text></Paragraph></Content></FinalDraft>`
  await assert.rejects(
    () =>
      parseUploadedScriptFile({
        originalname: 'evil.fdx',
        buffer: Buffer.from(xxeFdx, 'utf8'),
      }),
    err => err.statusCode === 400,
  )
})

test('parses valid .docx screenplay and blocks macro or traversal payloads', async () => {
  const validDocx = buildMinimalDocxBuffer([
    'INT. CAFE - MORNING',
    'Steam rises from two espresso cups.',
    'PRIYA',
    'We leave at six.',
  ])

  const parsed = await parseUploadedScriptFile({
    originalname: 'cafe.docx',
    buffer: validDocx,
  })
  assert.equal(parsed.fileFormat, 'docx')
  assert.equal(parsed.scenes.length, 1)
  assert.equal(parsed.scenes[0].intExt, 'INT')
  assert.deepEqual(parsed.scenes[0].characters, ['PRIYA'])

  const macroDocx = buildMinimalDocxBuffer(['INT. OFFICE - DAY'], {
    'word/vbaProject.bin': 'macro-payload',
  })
  await assert.rejects(
    () =>
      parseUploadedScriptFile({
        originalname: 'macro.docx',
        buffer: macroDocx,
      }),
    err => err.statusCode === 400,
  )

  const traversalZip = new AdmZip()
  traversalZip.addFile('../../etc/passwd', Buffer.from('root:x:0:0:', 'utf8'))
  await assert.rejects(
    () =>
      parseUploadedScriptFile({
        originalname: 'traversal.docx',
        buffer: traversalZip.toBuffer(),
      }),
    err => err.statusCode === 400,
  )
})

test('parses valid text-based .pdf and blocks fake PDFs, JS PDFs, and scanned PDFs', async () => {
  const validPdf = buildMinimalPdfBuffer(
    'BT\n/F1 12 Tf\n72 720 Td\n(INT. STUDIO CORRIDOR - NIGHT) Tj\n0 -18 Td\n(An eerie silence settles over the empty stage.) Tj\n0 -18 Td\n(VIKRAM) Tj\n0 -18 Td\n(Keep rolling.) Tj\nET',
  )

  const parsed = await parseUploadedScriptFile({
    originalname: 'studio.pdf',
    buffer: validPdf,
  })
  assert.equal(parsed.fileFormat, 'pdf')
  assert.equal(parsed.totalPages, 1)
  assert.equal(parsed.scenes.length, 1)
  assert.equal(parsed.scenes[0].slugline, 'INT. STUDIO CORRIDOR - NIGHT')
  assert.deepEqual(parsed.scenes[0].characters, ['VIKRAM'])

  const jsPdf = Buffer.from('%PDF-1.4\n1 0 obj << /OpenAction 2 0 R /JavaScript (app.alert(1)) >> endobj', 'latin1')
  await assert.rejects(
    () => parseUploadedScriptFile({ originalname: 'js.pdf', buffer: jsPdf }),
    err => err.statusCode === 400,
  )

  await assert.rejects(
    () => parseUploadedScriptFile({ originalname: 'fake.pdf', buffer: Buffer.from('MZ\x90\x00not a pdf', 'latin1') }),
    err => err.statusCode === 400,
  )

  const scannedEmptyPdf = buildMinimalPdfBuffer('BT\nET')
  await assert.rejects(
    () => parseUploadedScriptFile({ originalname: 'scanned.pdf', buffer: scannedEmptyPdf }),
    err => err.statusCode === 422,
  )
})

test('rejects unsupported file formats such as .zip, .exe, .docm, and .celtx', async () => {
  for (const name of ['archive.zip', 'payload.exe', 'macro.docm', 'legacy.celtx']) {
    await assert.rejects(
      () => parseUploadedScriptFile({ originalname: name, buffer: Buffer.from('hello world', 'utf8') }),
      err => err.statusCode === 400,
    )
  }
})

test('encrypts script_scenes.encrypted_body and scene_director_notes.encrypted_note at rest', () => {
  const key = crypto.randomBytes(32).toString('base64')
  const cipher = createFieldCipher(key)

  const rawScene = {
    id: 'sc-1',
    slugline: 'INT. WAREHOUSE - NIGHT',
    encrypted_body: 'VIKRAM enters quietly carrying a silver briefcase.',
  }
  const encryptedScene = cipher.encryptRow('script_scenes', rawScene)
  assert.match(encryptedScene.encrypted_body, /^enc:v1:/)
  assert.ok(!JSON.stringify(encryptedScene).includes('silver briefcase'))
  assert.deepEqual(cipher.decryptDeep(encryptedScene), rawScene)

  const rawNote = {
    id: 'note-1',
    shot_number: '4A',
    encrypted_note: 'Push in on 50mm anamorphic as Vikram stops by the doorway.',
  }
  const encryptedNote = cipher.encryptRow('scene_director_notes', rawNote)
  assert.match(encryptedNote.encrypted_note, /^enc:v1:/)
  assert.ok(!JSON.stringify(encryptedNote).includes('50mm anamorphic'))
  assert.deepEqual(cipher.decryptDeep(encryptedNote), rawNote)
})

test('computes deterministic SHA-256 scene content hashes for AI delta detection', () => {
  const baseScene = {
    slugline: 'INT. HARBOR DOCK - NIGHT',
    intExt: 'INT',
    locationName: 'HARBOR DOCK',
    timeOfDay: 'NIGHT',
    pageEighths: 12,
    characters: ['MAYA', 'ARJUN'],
    body: 'Rain pours down while Arjun checks the shipping manifest.',
  }
  const hashA = computeSceneContentHash(baseScene)
  const hashSameDifferentOrderChars = computeSceneContentHash({
    ...baseScene,
    characters: ['ARJUN', 'MAYA'],
  })
  const hashModifiedBody = computeSceneContentHash({
    ...baseScene,
    body: 'Rain pours down while Arjun loads a silent generator onto the pier.',
  })

  assert.equal(hashA.length, 64)
  assert.equal(hashA, hashSameDifferentOrderChars)
  assert.notEqual(hashA, hashModifiedBody)
})

test('enforces single-flight Redis/in-memory lock and daily counter limits', async () => {
  const testLockKey = `ai:budget:lock:test-${Date.now()}`
  const first = await acquireCacheLock(testLockKey, 'job-1', 60)
  const second = await acquireCacheLock(testLockKey, 'job-2', 60)
  assert.equal(first, true)
  assert.equal(second, false)
  await deleteCacheKey(testLockKey)
  const third = await acquireCacheLock(testLockKey, 'job-3', 60)
  assert.equal(third, true)
  await deleteCacheKey(testLockKey)

  const testCounterKey = `ai:budget:daily:test-${Date.now()}`
  assert.equal(await incrementCacheCounter(testCounterKey, 60), 1)
  assert.equal(await incrementCacheCounter(testCounterKey, 60), 2)
  assert.equal(await incrementCacheCounter(testCounterKey, 60), 3)
  await deleteCacheKey(testCounterKey)
})
