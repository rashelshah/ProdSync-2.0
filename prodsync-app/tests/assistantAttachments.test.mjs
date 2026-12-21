import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyFile, describeFiles, PROJECT_ACCEPT, saveWardrobePhotos, uploadAttachedScript } from '../src/features/assistant/attachments.ts'

const file = (name, size = 1000) => ({ name, size })
const photo = (name, preview = 'data:image/jpeg;base64,/9j/x') => ({ file: file(name), preview })
const P = 'project'

test('each file type is recognised, and the rest is refused with a reason', () => {
  for (const name of ['a.jpg', 'A.JPEG', 'a.png', 'a.webp', 'IMG_1.HEIC']) assert.deepEqual(classifyFile(file(name), true), { kind: 'photo' }, name)
  for (const name of ['s.pdf', 's.fdx', 's.fountain', 'My.Script.DOCX']) assert.deepEqual(classifyFile(file(name), true), { kind: 'script' }, name)
  for (const name of ['b.xlsx', 'b.xls', 'b.csv']) assert.deepEqual(classifyFile(file(name), false), { kind: 'sheet' }, name)
  assert.match(classifyFile(file('s.doc'), true).error, /\.docx or PDF/)
  for (const name of ['a.gif', 'a.svg', 'run.exe', 'noextension', 'script.pdf.exe', 'constructor']) assert.match(classifyFile(file(name), true).error, /cannot be attached/, name)
  for (const name of ['a.jpg', 's.pdf']) assert.match(classifyFile(file(name), false).error, /Open a project first/)
  assert.match(classifyFile(file('a.jpg', 0), true).error, /empty/)
  assert.match(classifyFile(file('a.jpg', 10 * 1024 * 1024 + 1), true).error, /10 MB/)
  assert.match(classifyFile(file('s.pdf', 15 * 1024 * 1024 + 1), true).error, /15 MB/)
  assert.deepEqual(classifyFile(file('s.pdf', 15 * 1024 * 1024), true), { kind: 'script' })
  for (const extension of ['.jpg', '.heic', '.pdf', '.fdx', '.fountain', '.docx', '.csv']) assert.ok(PROJECT_ACCEPT.split(',').includes(extension))
})

test('the assistant is told what is attached and what it cannot see', () => {
  assert.equal(describeFiles([], null), '')
  const text = describeFiles([photo('coat.jpg'), photo('x.heic', null)], file('Film.pdf', 4096))
  assert.match(text, /2 photos.*save_wardrobe_photos/)
  assert.match(text, /Photo 1: coat\.jpg\nPhoto 2: x\.heic \(this browser cannot show/)
  assert.match(text, /Film\.pdf, 4 KB.*upload_script/)
})

const wardrobe = (scenes = [{ id: 's4', sceneNumber: '4' }, { id: 's12', sceneNumber: '12A' }]) => {
  const saved = []
  return { saved, listScenes: async () => ({ scenes }), createContinuity: async input => { saved.push(input) } }
}

test('photos are saved to the right scene and character', async () => {
  const services = wardrobe()
  const photos = [photo('a.jpg'), photo('b.jpg'), photo('c.jpg')]
  const input = { scene_number: ' 12a ', character_name: ' Maya ', notes: 'Red coat' }
  assert.match(await saveWardrobePhotos(input, photos, P, services), /Saved 3 photos.*scene 12A, Maya/)
  assert.deepEqual({ ...services.saved[0], images: services.saved[0].images.map(f => f.name) }, {
    projectId: P, sceneNumber: '12A', sceneId: 's12', characterName: 'Maya', actorName: undefined, notes: 'Red coat', images: ['a.jpg', 'b.jpg', 'c.jpg'],
  })
  await saveWardrobePhotos({ ...input, photos: [3, 3, 1] }, photos, P, services)
  assert.deepEqual(services.saved[1].images.map(f => f.name), ['c.jpg', 'a.jpg'])
})

test('nothing is saved when something is missing or wrong', async () => {
  const services = wardrobe()
  const save = (input, photos = [photo('a.jpg')]) => saveWardrobePhotos({ scene_number: '4', character_name: 'Maya', ...input }, photos, P, services)
  await assert.rejects(save({}, []), /No photo is attached/)
  await assert.rejects(save({ scene_number: undefined }), /scene number and a character/)
  await assert.rejects(save({ character_name: '  ' }), /scene number and a character/)
  await assert.rejects(save({ scene_number: '99' }), /Scene 99 is not in the script.*4, 12A/)
  for (const photos of [[2], [0], [-1], ['x']]) await assert.rejects(save({ photos }), /Only photos 1 to 1/)
  assert.equal(services.saved.length, 0)
  // Without a script there is nothing to check the number against, as on the Wardrobe screen.
  const empty = wardrobe([])
  await saveWardrobePhotos({ scene_number: 7, character_name: 'Maya' }, [photo('a.jpg')], P, empty)
  assert.deepEqual([empty.saved[0].sceneNumber, empty.saved[0].sceneId], ['7', null])
})

const scripts = ({ scenes = 0, drafts = 0, outcome }) => {
  const uploads = []
  const runs = []
  return {
    uploads,
    runs,
    runAiBudget: async project => { runs.push(project); return { message: 'Reading 5 scenes.' } },
    listScripts: async () => ({ scripts: Array(drafts).fill({}) }),
    listScenes: async () => ({ scenes: Array(scenes).fill({}) }),
    uploadDraft: async (_project, payload, hasScenes) => { uploads.push({ ...payload, hasScenes }); return outcome ?? { uploaded: { summary: { totalScenes: 5 } }, unchanged: false } },
  }
}
const never = () => assert.fail('no review expected')

test('a first script is uploaded straight away', async () => {
  const service = scripts({})
  const result = await uploadAttachedScript({}, file('Film.pdf'), P, service, never)
  assert.equal(result.applied, true)
  assert.match(result.message, /Uploaded Draft 1: 5 scenes\./)
  assert.deepEqual([service.uploads[0].importMode, service.uploads[0].revisionColor, service.uploads[0].hasScenes], ['merge', 'white', false])
  await assert.rejects(uploadAttachedScript({}, null, P, service, never), /No script is attached/)
})

test('a new draft waits for the user\'s review, and a cancelled one is reported as not uploaded', async () => {
  const preview = { stagingId: 'x', summary: { conflictsCount: 2, newCount: 1, missingCount: 0, unchangedCount: 9 } }
  const service = scripts({ scenes: 11, drafts: 1, outcome: { review: preview } })
  const applied = await uploadAttachedScript({}, file('Film.pdf'), P, service, async shown => { assert.equal(shown, preview); return true })
  assert.deepEqual([applied.applied, service.uploads[0].draftLabel], [true, 'Draft 2'])
  const cancelled = await uploadAttachedScript({}, file('Film.pdf'), P, service, async () => false)
  assert.equal(cancelled.applied, false)
  assert.match(cancelled.message, /cancelled it, so nothing was uploaded/)
})

test('replacing all scenes needs a yes from the user, whatever the assistant claims', async () => {
  const service = scripts({ scenes: 11, drafts: 1 })
  const upload = (to, answer) => uploadAttachedScript({ mode: 'replace', run_ai_budget: true, confirmed_by_user: true }, file('Film.pdf'), P, to, never, answer)
  const refused = await upload(service, count => { assert.equal(count, 11); return false })
  assert.equal(refused.applied, false)
  assert.match(refused.message, /said no, so nothing was uploaded and all scenes were kept/)
  assert.deepEqual([service.uploads, service.runs], [[], []])
  assert.match((await upload(service, () => true)).message, /replacing the earlier scenes/)
  assert.equal(service.uploads[0].importMode, 'replace')
  // Nothing to replace: an ordinary first upload, with nothing to confirm.
  const empty = scripts({})
  await upload(empty, () => assert.fail('nothing to confirm'))
  assert.equal(empty.uploads[0].importMode, 'merge')
})

test('the AI budget runs only when asked, only after the upload, and a refusal is passed on', async () => {
  const review = { review: { stagingId: 'x', summary: { conflictsCount: 1, newCount: 0, missingCount: 0, unchangedCount: 0 } } }
  const upload = (service, input, applied = true) => uploadAttachedScript(input, file('Film.pdf'), P, service, async () => applied)
  const plain = scripts({})
  await upload(plain, {})
  assert.deepEqual(plain.runs, [])
  assert.match((await upload(plain, { run_ai_budget: true })).message, /AI budget: Reading 5 scenes\./)
  assert.deepEqual(plain.runs, [P])
  const reviewed = scripts({ scenes: 1, outcome: review })
  await upload(reviewed, { run_ai_budget: true }, false)
  assert.deepEqual(reviewed.runs, [])
  assert.match((await upload(reviewed, { run_ai_budget: true })).message, /AI budget: Reading/)
  const refused = { ...scripts({}), runAiBudget: async () => { throw new Error('Only producers.') } }
  const result = await upload(refused, { run_ai_budget: true })
  assert.deepEqual([result.applied, /did not start: Only producers\./.test(result.message)], [true, true])
})
