import path from 'node:path'
import AdmZip from 'adm-zip'
import { XMLParser } from 'fast-xml-parser'
import mammoth from 'mammoth'
import pdfParse from 'pdf-parse'
import { HttpError } from '../../utils/httpError'
import type { SceneIntExt, ScriptFileFormat } from './screenplay.types'

export const MAX_SCRIPT_FILE_BYTES = 15 * 1024 * 1024
export const MAX_PDF_PAGES = 300
export const MAX_DOCX_ENTRIES = 100
export const MAX_DOCX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024

const SUPPORTED_FORMATS = new Set<ScriptFileFormat>(['pdf', 'fdx', 'fountain', 'docx'])

const SECURITY_BLOCK_MESSAGE =
  'This file could not be verified as a safe screenplay document and was blocked for security.'
const UNSUPPORTED_FORMAT_MESSAGE =
  'Unsupported file format. Please upload a .pdf, .fdx, .fountain, or .docx screenplay.'
const FILE_TOO_LARGE_MESSAGE =
  'This file exceeds the 15 MB limit. Try exporting a compressed PDF or .fdx file.'
const SCANNED_PDF_MESSAGE =
  'This PDF appears to be scanned images without selectable text. Please export a text-based PDF, .fdx, or .fountain file instead.'

export interface ParsedSceneDraft {
  /** Always unique within the document. */
  sceneNumber: string
  /** The number printed in the script when another scene already uses it. */
  duplicateOfNumber: string | null
  sortOrder: number
  slugline: string
  intExt: SceneIntExt
  locationName: string | null
  timeOfDay: string | null
  actLabel: string | null
  characters: string[]
  pageEighths: number
  synopsis: string | null
  body: string
}

export interface ParsedScriptDocument {
  fileFormat: ScriptFileFormat
  totalPages: number
  scenes: ParsedSceneDraft[]
}

export function normalizeSceneNumberKey(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase().replace(/^(?:SCENE|SC)[\s.#-]*/, '').replace(/^0+(?=\d)/, '')
}

/** 4 -> 4B, 4C ... skipping every number already taken. */
export function nextUniqueSceneNumber(baseNumber: string, usedKeys: ReadonlySet<string>): string {
  const base = normalizeSceneNumberKey(baseNumber) || '1'
  const root = base.match(/^(\d+)[A-Z]*$/)?.[1] ?? base
  for (const suffix of 'BCDEFGHIJKLMNOPQRSTUVWXYZA') {
    if (!usedKeys.has(root + suffix)) return root + suffix
  }
  let counter = 2
  while (usedKeys.has(`${root}-${counter}`)) counter += 1
  return `${root}-${counter}`
}

/** Keeps printed numbers, numbers the unnumbered scenes, and gives repeated numbers a suffix (flagged for review). */
function assignSceneNumbers(printedNumbers: Array<string | null>) {
  const printedKeys = new Set(printedNumbers.map(normalizeSceneNumberKey).filter(Boolean))
  const used = new Set<string>()
  let autoIndex = 1
  return printedNumbers.map(printed => {
    const key = normalizeSceneNumberKey(printed)
    let sceneNumber = printed ?? ''
    let duplicateOfNumber: string | null = null
    if (!key) {
      while (printedKeys.has(String(autoIndex))) autoIndex += 1
      sceneNumber = String(autoIndex)
      autoIndex += 1
    } else if (used.has(key)) {
      duplicateOfNumber = sceneNumber
      sceneNumber = nextUniqueSceneNumber(sceneNumber, new Set([...used, ...printedKeys]))
    }
    used.add(normalizeSceneNumberKey(sceneNumber))
    return { sceneNumber, duplicateOfNumber }
  })
}

export function sanitizeScreenplayText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
}

function hasExecutableOrBinaryHeader(buffer: Buffer): boolean {
  if (buffer.length < 2) return false
  // PE/MZ executable
  if (buffer[0] === 0x4d && buffer[1] === 0x5a) return true
  // Shebang script
  if (buffer[0] === 0x23 && buffer[1] === 0x21) return true
  if (buffer.length >= 4) {
    // ELF
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return true
    // Mach-O / Java class
    const magic = buffer.readUInt32BE(0)
    if (magic === 0xfeedface || magic === 0xfeedfacf || magic === 0xcafebabe || magic === 0xcefaedfe || magic === 0xcffaedfe) {
      return true
    }
  }
  return false
}

export function detectRequestedScriptFormat(originalName: string): ScriptFileFormat {
  const ext = path.extname(originalName || '').toLowerCase().replace(/^\./, '')
  if (!SUPPORTED_FORMATS.has(ext as ScriptFileFormat)) {
    throw new HttpError(400, UNSUPPORTED_FORMAT_MESSAGE)
  }
  return ext as ScriptFileFormat
}

function assertSafePdf(buffer: Buffer) {
  if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  const latin1 = buffer.toString('latin1')
  // Reject password-encrypted PDFs and PDFs containing active JS/Launch/OpenAction vectors.
  if (/(?:^|[^A-Za-z])\/(?:Encrypt|JavaScript|JS|Launch|OpenAction)(?![A-Za-z])/.test(latin1)) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
}

function assertSafeDocxArchive(buffer: Buffer) {
  if (
    buffer.length < 4 ||
    buffer[0] !== 0x50 ||
    buffer[1] !== 0x4b ||
    buffer[2] !== 0x03 ||
    buffer[3] !== 0x04
  ) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  let zip: AdmZip
  try {
    zip = new AdmZip(buffer)
  } catch {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  const entries = zip.getEntries()
  if (entries.length === 0 || entries.length > MAX_DOCX_ENTRIES) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  let totalUncompressedSize = 0
  let hasWordDocumentXml = false

  for (const entry of entries) {
    const entryName = entry.entryName || ''
    const normalized = entryName.replace(/\\/g, '/')

    if (
      normalized.includes('..') ||
      normalized.startsWith('/') ||
      normalized.includes('\0') ||
      /^[a-zA-Z]:/.test(normalized)
    ) {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    const lower = normalized.toLowerCase()
    if (
      lower.includes('vbaproject.bin') ||
      lower.includes('vbadata.xml') ||
      lower.includes('/activex/') ||
      lower.endsWith('.exe') ||
      lower.endsWith('.dll') ||
      lower.endsWith('.js') ||
      lower.endsWith('.vbs')
    ) {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    const uncompressed = Math.max(0, Number(entry.header?.size ?? 0))
    const compressed = Math.max(0, Number(entry.header?.compressedSize ?? 0))
    totalUncompressedSize += uncompressed

    if (uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES || totalUncompressedSize > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    if (compressed > 0 && uncompressed > 1_000_000 && uncompressed / compressed > 100) {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    if (lower === 'word/document.xml') {
      hasWordDocumentXml = true
    }
  }

  if (!hasWordDocumentXml) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
}

function decodeStrictUtf8(buffer: Buffer): string {
  if (buffer.includes(0x00)) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
}

function assertSafeFdxXml(buffer: Buffer): string {
  const xml = decodeStrictUtf8(buffer).replace(/^\uFEFF/, '')
  const head = xml.trimStart()
  if (!head.startsWith('<?xml') && !head.startsWith('<FinalDraft')) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
  if (!/<FinalDraft\b/i.test(xml)) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
  return xml
}

function assertSafeFountain(buffer: Buffer): string {
  if (
    (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') ||
    (buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b) ||
    (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === 'RIFF')
  ) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  const text = decodeStrictUtf8(buffer).replace(/^\uFEFF/, '')
  const snippet = text.trimStart().slice(0, 256).toLowerCase()
  const forbiddenPrefixes = ['<!doctype', '<html', '<script', '<svg', '<?xml', '<finaldraft']
  if (forbiddenPrefixes.some(prefix => snippet.startsWith(prefix))) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }
  return text
}

const SLUGLINE_PREFIX_RE = /^(?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)(?:\s+|(?=[A-Z0-9]))/i
const TRANSITION_RE =
  /^(?:FADE IN:|FADE OUT\.?|FADE TO\b.*:|CUT TO:|SMASH CUT TO:|MATCH CUT TO:|DISSOLVE TO:|WIPE TO:|TIME CUT:|INTERCUT:|FLASHBACK:|BACK TO SCENE\.?|THE END\.?|CONTINUED:?|\(CONTINUED\)|MORE)$/i
const PAGE_MARKER_RE = /^(?:\d+\.?|\(?\s*CONT(?:'D|INUED)?\s*\)?)$/i
const ACT_MARKER_RE = /^(?:#{1,2}\s*)?(?:ACT\s+(?:[IVX]+|\d+|ONE|TWO|THREE|FOUR|FIVE)|PROLOGUE|EPILOGUE|TEASER|COLD OPEN)\b.*$/i

export function parseSluglineFields(rawSlugline: string): {
  slugline: string
  intExt: SceneIntExt
  locationName: string | null
  timeOfDay: string | null
} {
  const cleaned = sanitizeScreenplayText(rawSlugline).replace(/\s+/g, ' ').trim()
  const upper = cleaned.toUpperCase()

  let intExt: SceneIntExt = 'UNKNOWN'
  let remainder = cleaned

  const prefixMatch = cleaned.match(/^(INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)\s*(.*)$/i)
  if (prefixMatch) {
    const rawPrefix = prefixMatch[1].toUpperCase().replace(/\./g, '')
    if (rawPrefix === 'INT/EXT' || rawPrefix === 'EXT/INT' || rawPrefix === 'I/E') {
      intExt = 'INT/EXT'
    } else if (rawPrefix === 'INT') {
      intExt = 'INT'
    } else if (rawPrefix === 'EXT') {
      intExt = 'EXT'
    } else if (rawPrefix === 'EST') {
      intExt = 'EST'
    }
    remainder = prefixMatch[2].trim()
  }

  let locationName: string | null = null
  let timeOfDay: string | null = null

  if (remainder) {
    const parts = remainder.split(/\s+[-–—/]\s+/)
    if (parts.length >= 2) {
      timeOfDay = parts[parts.length - 1].trim().toUpperCase() || null
      locationName = parts.slice(0, -1).join(' - ').trim() || null
    } else {
      const trailingDash = remainder.match(/^(.*?)\s*-\s*([A-Za-z0-9\s/]+)$/)
      if (trailingDash && trailingDash[1].trim()) {
        locationName = trailingDash[1].trim()
        timeOfDay = trailingDash[2].trim().toUpperCase()
      } else {
        locationName = remainder
      }
    }
  }

  return {
    slugline: upper,
    intExt,
    locationName,
    timeOfDay,
  }
}

function normalizeCharacterCue(raw: string): string | null {
  const cleaned = sanitizeScreenplayText(raw)
    .replace(/^@/, '')
    .replace(/\^+$/, '')
    .replace(/\((?:V\.O\.|O\.S\.|O\.C\.|CONT'D|CONTINUED|OFF|VOICE OVER|FILTERED|PRE-LAP)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()

  if (!cleaned || cleaned.length < 2 || cleaned.length > 42) return null
  if (!/[A-Z]/.test(cleaned)) return null
  if (TRANSITION_RE.test(cleaned) || SLUGLINE_PREFIX_RE.test(cleaned) || PAGE_MARKER_RE.test(cleaned)) {
    return null
  }
  if (/[.!?;]$/.test(cleaned)) return null
  return cleaned
}

function isLikelyCharacterLine(
  line: string,
  prevLineBlank: boolean,
  nextLine: string | undefined,
  lineAfterNext?: string | undefined,
  prevLineTrimmed?: string | undefined,
): boolean {
  const trimmed = line.trim()
  if (!trimmed || trimmed.length > 45) return false
  if (trimmed.startsWith('(') || trimmed.startsWith('>') || trimmed.startsWith('.')) return false
  if (SLUGLINE_PREFIX_RE.test(trimmed) || TRANSITION_RE.test(trimmed) || PAGE_MARKER_RE.test(trimmed)) return false
  if (ACT_MARKER_RE.test(trimmed)) return false
  if (/[.!?:;]$/.test(trimmed)) return false

  let following = nextLine?.trim() ?? ''
  if (!following && lineAfterNext) {
    const afterTrimmed = lineAfterNext.trim()
    // Word (.docx) extraction separates paragraphs with a blank line; only accept as dialogue if mixed-case or parenthetical
    if (
      afterTrimmed &&
      !SLUGLINE_PREFIX_RE.test(afterTrimmed) &&
      !TRANSITION_RE.test(afterTrimmed) &&
      !ACT_MARKER_RE.test(afterTrimmed) &&
      (/[a-z]/.test(afterTrimmed) || afterTrimmed.startsWith('('))
    ) {
      following = afterTrimmed
    }
  }

  if (!following) return false
  if (SLUGLINE_PREFIX_RE.test(following)) return false

  const withoutParens = trimmed.replace(/\([^)]*\)/g, '').replace(/\^+$/, '').trim()
  if (!withoutParens || !/[A-Z]/.test(withoutParens)) return false
  // Must be uppercase screenplay cue (allow numbers, spaces, apostrophes, hyphens, periods in initials)
  const isUppercaseCue =
    withoutParens === withoutParens.toUpperCase() && /^[A-Z0-9\s.'\-/]+$/.test(withoutParens)
  if (!isUppercaseCue) return false

  if (prevLineBlank) return true

  // pdf-parse joins every rendered PDF line with a single newline (\n), omitting blank lines between paragraphs.
  // Allow single-spaced character cues when concise (<= 4 words), not preceded by another uppercase line, and followed by dialogue/parenthetical.
  const wordCount = withoutParens.split(/\s+/).filter(Boolean).length
  const prevWasUppercase =
    Boolean(prevLineTrimmed) &&
    prevLineTrimmed === prevLineTrimmed!.toUpperCase() &&
    !SLUGLINE_PREFIX_RE.test(prevLineTrimmed!)
  if (!prevWasUppercase && wordCount <= 4 && (/[a-z]/.test(following) || following.startsWith('('))) {
    return true
  }

  return false
}

function extractLeadingOrTrailingSceneHeading(rawLine: string): {
  sceneNumber: string | null
  heading: string
} | null {
  let line = rawLine.trim()
  if (!line) return null

  // Fountain forced heading: ".FLASHBACK - ROOFTOP" (must not start with "..")
  if (line.startsWith('.') && !line.startsWith('..') && line.length > 2) {
    let forced = line.slice(1).trim()
    let sceneNumber: string | null = null
    const hashNum = forced.match(/\s+#([A-Za-z0-9.-]+)#\s*$/)
    if (hashNum) {
      sceneNumber = hashNum[1].trim()
      forced = forced.slice(0, hashNum.index).trim()
    }
    return { sceneNumber, heading: forced }
  }

  // Extract trailing Fountain #SceneNumber# tag
  let trailingNumber: string | null = null
  const fountainNumMatch = line.match(/\s+#([A-Za-z0-9.-]+)#\s*$/)
  if (fountainNumMatch) {
    trailingNumber = fountainNumMatch[1].trim()
    line = line.slice(0, fountainNumMatch.index).trim()
  }

  // Extract optional leading scene number: "12A   INT. ROOM - DAY" or "12A. INT. ROOM - DAY"
  let leadingNumber: string | null = null
  const leadingMatch = line.match(/^(\d+[A-Za-z]?(?:\.\d+)?)\s*\.?\s+((?:INT\.?\/EXT\.?|EXT\.?\/INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?).*)$/i)
  if (leadingMatch) {
    leadingNumber = leadingMatch[1].trim()
    line = leadingMatch[2].trim()
  }

  if (!SLUGLINE_PREFIX_RE.test(line)) {
    return null
  }

  // Strip optional trailing duplicated scene number printed by Final Draft PDFs: "INT. ROOM - NIGHT   12A"
  if (!trailingNumber) {
    const trailingDupMatch = line.match(/^(.*?)\s{2,}(\d+[A-Za-z]?)\s*$/)
    if (trailingDupMatch) {
      trailingNumber = trailingDupMatch[2].trim()
      line = trailingDupMatch[1].trim()
    } else if (leadingNumber) {
      const sameAtEnd = line.match(new RegExp(`^(.*?)\\s+${leadingNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'))
      if (sameAtEnd) {
        line = sameAtEnd[1].trim()
      }
    }
  }

  return {
    sceneNumber: leadingNumber ?? trailingNumber ?? null,
    heading: line,
  }
}

function estimatePageEighths(bodyLines: string[]): number {
  const nonEmpty = bodyLines.filter(line => line.trim().length > 0)
  // Screenplay standard: roughly 52-55 lines per page = 8 eighths
  const wrappedLineCount = nonEmpty.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 60)), 0)
  const rawEighths = Math.round(((wrappedLineCount + Math.max(1, Math.floor(bodyLines.length / 4))) / 52) * 8)
  return Math.max(1, rawEighths)
}

function buildSynopsisFromLines(lines: string[], slugline: string): string | null {
  for (const raw of lines) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    if (trimmed.toUpperCase() === slugline.toUpperCase()) continue
    if (trimmed.startsWith('(') && trimmed.endsWith(')')) continue
    if (normalizeCharacterCue(trimmed) && trimmed === trimmed.toUpperCase()) continue
    if (TRANSITION_RE.test(trimmed)) continue
    const clean = trimmed.replace(/\s+/g, ' ')
    return clean.length > 140 ? `${clean.slice(0, 137)}...` : clean
  }
  return null
}

function parsePlainScreenplayLines(rawText: string, pdfNumPages?: number): ParsedScriptDocument & { totalPages: number } {
  const cleanText = sanitizeScreenplayText(rawText)
  const rawLines = cleanText.split('\n')

  let currentAct: string | null = null
  const draftScenes: Array<{
    printedNumber: string | null
    slugline: string
    intExt: SceneIntExt
    locationName: string | null
    timeOfDay: string | null
    actLabel: string | null
    characters: Set<string>
    actionLines: string[]
    bodyLines: string[]
  }> = []

  let current: (typeof draftScenes)[number] | null = null
  let inTitleBlock = true

  for (let i = 0; i < rawLines.length; i += 1) {
    const rawLine = rawLines[i]
    const trimmed = rawLine.trim()
    const prevBlank = i === 0 || rawLines[i - 1].trim() === ''
    const nextLine = rawLines[i + 1]

    if (inTitleBlock) {
      if (/^(?:title|credit|author|authors|source|draft date|contact|copyright|notes)\s*:/i.test(trimmed)) {
        continue
      }
      if (trimmed !== '') {
        inTitleBlock = false
      }
    }

    if (ACT_MARKER_RE.test(trimmed)) {
      currentAct = trimmed.replace(/^#+\s*/, '').trim()
      continue
    }

    const headingMatch = extractLeadingOrTrailingSceneHeading(trimmed)
    if (headingMatch) {
      if (current) {
        draftScenes.push(current)
      }

      const parsedSlug = parseSluglineFields(headingMatch.heading)
      current = {
        printedNumber: headingMatch.sceneNumber || null,
        slugline: parsedSlug.slugline,
        intExt: parsedSlug.intExt,
        locationName: parsedSlug.locationName,
        timeOfDay: parsedSlug.timeOfDay,
        actLabel: currentAct,
        characters: new Set<string>(),
        actionLines: [],
        bodyLines: [parsedSlug.slugline],
      }
      continue
    }

    if (!current) {
      continue
    }

    if (PAGE_MARKER_RE.test(trimmed)) {
      continue
    }

    // Forced Fountain character cue ("@McClane") or heuristic character cue
    if (trimmed.startsWith('@') && trimmed.length > 1) {
      const charName = normalizeCharacterCue(trimmed)
      if (charName) current.characters.add(charName)
      current.bodyLines.push(trimmed.slice(1).trim())
      continue
    }

    if (isLikelyCharacterLine(trimmed, prevBlank, nextLine, rawLines[i + 2], i > 0 ? rawLines[i - 1].trim() : undefined)) {
      const charName = normalizeCharacterCue(trimmed)
      if (charName) current.characters.add(charName)
      current.bodyLines.push(trimmed)
      continue
    }

    if (trimmed) {
      current.actionLines.push(trimmed)
    }
    current.bodyLines.push(trimmed)
  }

  if (current) {
    draftScenes.push(current)
  }

  if (draftScenes.length === 0) {
    throw new HttpError(
      422,
      'No screenplay scene headings (such as INT. or EXT.) were detected. Export a formatted screenplay or add scenes manually.',
    )
  }

  let rawEighths = draftScenes.map(scene => estimatePageEighths(scene.bodyLines))
  const sumRawEighths = rawEighths.reduce((sum, val) => sum + val, 0)

  // If PDF reports actual page count, calibrate eighths proportionally while keeping >= 1 per scene
  if (pdfNumPages && pdfNumPages > 0 && sumRawEighths > 0) {
    const targetTotalEighths = Math.max(draftScenes.length, pdfNumPages * 8)
    const ratio = targetTotalEighths / sumRawEighths
    if (ratio < 0.7 || ratio > 1.4) {
      rawEighths = rawEighths.map(val => Math.max(1, Math.round(val * ratio)))
    }
  }

  const totalEighths = rawEighths.reduce((sum, val) => sum + val, 0)
  const totalPages =
    pdfNumPages && pdfNumPages > 0
      ? Math.min(MAX_PDF_PAGES, pdfNumPages)
      : Math.max(1, Number((totalEighths / 8).toFixed(2)))

  const numbers = assignSceneNumbers(draftScenes.map(scene => scene.printedNumber))
  const scenes: ParsedSceneDraft[] = draftScenes.map((scene, index) => {
    const body = sanitizeScreenplayText(scene.bodyLines.join('\n').replace(/\n{3,}/g, '\n\n'))
    return {
      ...numbers[index],
      sortOrder: index + 1,
      slugline: scene.slugline,
      intExt: scene.intExt,
      locationName: scene.locationName,
      timeOfDay: scene.timeOfDay,
      actLabel: scene.actLabel,
      characters: Array.from(scene.characters),
      pageEighths: rawEighths[index] ?? 1,
      synopsis: buildSynopsisFromLines(scene.actionLines, scene.slugline),
      body,
    }
  })

  return {
    fileFormat: 'fountain',
    totalPages,
    scenes,
  }
}

function extractFdxText(node: unknown): string {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractFdxText).join('')
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>
    if ('#text' in obj) return String(obj['#text'] ?? '')
    if ('Text' in obj) return extractFdxText(obj.Text)
  }
  return ''
}

function parseFdxXml(xml: string): ParsedScriptDocument {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    processEntities: false,
    allowBooleanAttributes: true,
    trimValues: false,
  })

  let parsed: Record<string, unknown>
  try {
    parsed = parser.parse(xml) as Record<string, unknown>
  } catch {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  const finalDraft = parsed?.FinalDraft as Record<string, unknown> | undefined
  if (!finalDraft || typeof finalDraft !== 'object') {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  const content = finalDraft.Content as Record<string, unknown> | undefined
  const rawParagraphs = content?.Paragraph
  const paragraphs = Array.isArray(rawParagraphs)
    ? rawParagraphs
    : rawParagraphs
      ? [rawParagraphs]
      : []

  let currentAct: string | null = null
  const draftScenes: Array<{
    printedNumber: string | null
    slugline: string
    intExt: SceneIntExt
    locationName: string | null
    timeOfDay: string | null
    actLabel: string | null
    characters: Set<string>
    actionLines: string[]
    bodyLines: string[]
  }> = []

  let current: (typeof draftScenes)[number] | null = null

  for (const rawPara of paragraphs) {
    if (!rawPara || typeof rawPara !== 'object') continue
    const para = rawPara as Record<string, unknown>
    const paraType = String(para['@_Type'] ?? 'General').trim()
    const rawNum = para['@_Number'] != null ? String(para['@_Number']).trim() : ''
    const text = sanitizeScreenplayText(extractFdxText(para.Text)).replace(/\s+/g, ' ').trim()

    if (!text && paraType !== 'Scene Heading') continue

    if (paraType === 'Act' || paraType === 'New Act' || ACT_MARKER_RE.test(text)) {
      currentAct = text || currentAct
      continue
    }

    if (paraType === 'Scene Heading') {
      if (current) draftScenes.push(current)

      const parsedSlug = parseSluglineFields(text || `SCENE ${rawNum || draftScenes.length + 1}`)
      current = {
        printedNumber: rawNum || null,
        slugline: parsedSlug.slugline,
        intExt: parsedSlug.intExt,
        locationName: parsedSlug.locationName,
        timeOfDay: parsedSlug.timeOfDay,
        actLabel: currentAct,
        characters: new Set<string>(),
        actionLines: [],
        bodyLines: [parsedSlug.slugline],
      }
      continue
    }

    if (!current) continue

    if (paraType === 'Character') {
      const charName = normalizeCharacterCue(text)
      if (charName) current.characters.add(charName)
      current.bodyLines.push('')
      current.bodyLines.push(text.toUpperCase())
      continue
    }

    if (paraType === 'Action') {
      current.actionLines.push(text)
      current.bodyLines.push('')
      current.bodyLines.push(text)
      continue
    }

    if (paraType === 'Dialogue' || paraType === 'Parenthetical' || paraType === 'Transition' || paraType === 'Shot') {
      current.bodyLines.push(text)
      continue
    }

    current.bodyLines.push(text)
  }

  if (current) draftScenes.push(current)

  if (draftScenes.length === 0) {
    throw new HttpError(
      422,
      'No Scene Heading paragraphs were found in this .fdx file. Add scene headings or add scenes manually.',
    )
  }

  const numbers = assignSceneNumbers(draftScenes.map(scene => scene.printedNumber))
  const eighthsList = draftScenes.map(scene => estimatePageEighths(scene.bodyLines))
  const totalEighths = eighthsList.reduce((sum, v) => sum + v, 0)
  const totalPages = Math.max(1, Number((totalEighths / 8).toFixed(2)))

  return {
    fileFormat: 'fdx',
    totalPages,
    scenes: draftScenes.map((scene, index) => ({
      ...numbers[index],
      sortOrder: index + 1,
      slugline: scene.slugline,
      intExt: scene.intExt,
      locationName: scene.locationName,
      timeOfDay: scene.timeOfDay,
      actLabel: scene.actLabel,
      characters: Array.from(scene.characters),
      pageEighths: eighthsList[index] ?? 1,
      synopsis: buildSynopsisFromLines(scene.actionLines, scene.slugline),
      body: sanitizeScreenplayText(scene.bodyLines.join('\n').replace(/\n{3,}/g, '\n\n')),
    })),
  }
}

export async function parseUploadedScriptFile(file: {
  buffer?: Uint8Array
  originalname: string
  size?: number
}): Promise<ParsedScriptDocument> {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new HttpError(400, 'Uploaded script file is empty.')
  }

  const buffer = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer)
  const size = file.size ?? buffer.length
  if (size > MAX_SCRIPT_FILE_BYTES) {
    throw new HttpError(413, FILE_TOO_LARGE_MESSAGE)
  }

  const fileFormat = detectRequestedScriptFormat(file.originalname)

  if (hasExecutableOrBinaryHeader(buffer)) {
    throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
  }

  if (fileFormat === 'pdf') {
    assertSafePdf(buffer)
    let pdfData: { text?: string; numpages?: number }
    try {
      // pdf.js (v1.10 inside pdf-parse) must receive a standalone plain Uint8Array rather than a pooled Node Buffer view.
      const pdfBytes = Uint8Array.from(buffer) as unknown as Buffer
      pdfData = await pdfParse(pdfBytes, { max: MAX_PDF_PAGES })
    } catch {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    const extractedText = sanitizeScreenplayText(pdfData.text ?? '')
    if (extractedText.length < 20) {
      throw new HttpError(422, SCANNED_PDF_MESSAGE)
    }

    const parsed = parsePlainScreenplayLines(extractedText, pdfData.numpages)
    return {
      ...parsed,
      fileFormat: 'pdf',
    }
  }

  if (fileFormat === 'docx') {
    assertSafeDocxArchive(buffer)
    let rawText = ''
    try {
      const result = await mammoth.extractRawText({ buffer })
      rawText = sanitizeScreenplayText(result.value ?? '')
    } catch {
      throw new HttpError(400, SECURITY_BLOCK_MESSAGE)
    }

    if (rawText.length < 10) {
      throw new HttpError(422, 'No readable screenplay text was found inside this .docx document.')
    }

    const parsed = parsePlainScreenplayLines(rawText)
    return {
      ...parsed,
      fileFormat: 'docx',
    }
  }

  if (fileFormat === 'fdx') {
    const xml = assertSafeFdxXml(buffer)
    return parseFdxXml(xml)
  }

  // .fountain
  const fountainText = assertSafeFountain(buffer)
  if (sanitizeScreenplayText(fountainText).length < 10) {
    throw new HttpError(422, 'This .fountain script appears to be empty.')
  }

  const parsed = parsePlainScreenplayLines(fountainText)
  return {
    ...parsed,
    fileFormat: 'fountain',
  }
}
