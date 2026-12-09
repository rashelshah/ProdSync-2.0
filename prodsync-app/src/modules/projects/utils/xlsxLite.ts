/**
 * Zero-dependency browser/Node-22+ OOXML (.xlsx) & CSV/TSV workbook reader.
 * Uses native DecompressionStream('deflate-raw') to unzip Excel workbooks
 * and parses workbook.xml, sharedStrings.xml, and worksheet XML.
 */

export interface LiteWorkbookSheet {
  name: string
  rowCount: number
  /** Sparse array: rows[n] is spreadsheet row n + 1 (blank rows are holes), so indexes match Excel row numbers. */
  rows: unknown[][]
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&') // last, so "&amp;lt;" decodes to "&lt;" and not "<"
}

function colLettersToIndex(letters: string): number {
  let idx = 0
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64)
  }
  return Math.max(0, idx - 1)
}

function attr(attrs: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1]
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(compressed.byteLength)
  copy.set(compressed)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  const inflatedBuffer = await new Response(stream).arrayBuffer()
  return new Uint8Array(inflatedBuffer)
}

async function unzipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const decoder = new TextDecoder('utf-8')
  const files = new Map<string, string>()

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1
  const minOffset = Math.max(0, bytes.length - 65557)
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid .xlsx archive: ZIP End of Central Directory not found.')
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true)
  let cdOffset = view.getUint32(eocdOffset + 16, true)

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break
    const method = view.getUint16(cdOffset + 10, true)
    const compressedSize = view.getUint32(cdOffset + 20, true)
    const nameLen = view.getUint16(cdOffset + 28, true)
    const extraLen = view.getUint16(cdOffset + 30, true)
    const commentLen = view.getUint16(cdOffset + 32, true)
    const localHeaderOffset = view.getUint32(cdOffset + 42, true)
    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen))
    cdOffset += 46 + nameLen + extraLen + commentLen

    // Only inflate XML/rels entries needed for spreadsheet parsing
    if (!fileName.endsWith('.xml') && !fileName.endsWith('.rels')) continue
    if (compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      throw new Error('This workbook uses ZIP64 and is too large to import. Export the budget tab as .csv instead.')
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true)
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const slice = bytes.subarray(dataStart, dataStart + compressedSize)

    if (method === 0) {
      files.set(fileName, decoder.decode(slice))
    } else if (method === 8) {
      const inflated = await inflateRaw(slice)
      files.set(fileName, decoder.decode(inflated))
    }
  }

  return files
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return []
  const strings: string[] = []
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g
  let siMatch: RegExpExecArray | null
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const body = siMatch[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '') // drop phonetic runs
    let combined = ''
    let tMatch: RegExpExecArray | null
    tRegex.lastIndex = 0
    while ((tMatch = tRegex.exec(body)) !== null) {
      combined += decodeXmlEntities(tMatch[1])
    }
    strings.push(combined)
  }
  return strings
}

const MAX_ROW_NUMBER = 1_048_576

function parseWorksheetRows(xml: string, sharedStrings: string[]): unknown[][] {
  const rows: unknown[][] = []
  // A row is either <row .../> (empty, styled) or <row ...>cells</row>; the self-closing form
  // must be matched explicitly or it swallows the next row's cells.
  const rowRegex = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
  let rowMatch: RegExpExecArray | null
  let fallbackRowIdx = 0

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowNumber = Number(attr(rowMatch[1], 'r'))
    const rowIdx = Number.isInteger(rowNumber) && rowNumber >= 1 && rowNumber <= MAX_ROW_NUMBER ? rowNumber - 1 : fallbackRowIdx
    fallbackRowIdx = rowIdx + 1

    const rowContent = rowMatch[2] ?? ''
    const rowArr: unknown[] = []
    let cellMatch: RegExpExecArray | null
    cellRegex.lastIndex = 0

    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1]
      const body = cellMatch[2] ?? ''
      const refMatch = /\br="([A-Z]+)\d+"/.exec(attrs)
      const cellType = attr(attrs, 't') ?? 'n'
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]) : rowArr.length

      let value: unknown = ''
      if (cellType === 'inlineStr') {
        const tMatches = Array.from(body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g))
        value = tMatches.map(m => decodeXmlEntities(m[1])).join('')
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)
        if (vMatch) {
          const raw = decodeXmlEntities(vMatch[1])
          if (cellType === 's') {
            value = sharedStrings[Number(raw)] ?? ''
          } else if (cellType === 'b') {
            value = raw === '1'
          } else if (cellType === 'str' || cellType === 'e' || cellType === 'd') {
            value = raw
          } else {
            const num = Number(raw)
            value = raw.trim() !== '' && Number.isFinite(num) ? num : raw
          }
        }
      }

      while (rowArr.length < colIdx) rowArr.push('')
      rowArr[colIdx] = value
    }

    if (rowArr.some(c => String(c ?? '').trim() !== '')) {
      rows[rowIdx] = rowArr
    }
  }

  return rows
}

function detectDelimiter(text: string): string {
  // Count candidate delimiters outside quotes on the first non-empty line.
  const line = text.split(/\r\n|\n|\r/).find(l => l.trim()) ?? ''
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let inQuotes = false
  for (const ch of line) {
    if (ch === '"') inQuotes = !inQuotes
    else if (!inQuotes && ch in counts) counts[ch]++
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]
  return count > 0 ? best : ','
}

export function parseCsvText(input: string, delimiter?: string): unknown[][] {
  const text = input.replace(/^\uFEFF/, '')
  const delim = delimiter ?? detectDelimiter(text)
  const rows: unknown[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  let rowIndex = 0

  const endRow = () => {
    row.push(cell.trim())
    // Keep blank lines as holes so row indexes match the source file.
    if (row.some(Boolean)) rows[rowIndex] = row
    rowIndex++
    row = []
    cell = ''
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === delim) {
      row.push(cell.trim())
      cell = ''
    } else if (ch === '\r' && next === '\n') {
      endRow()
      i++
    } else if (ch === '\n' || ch === '\r') {
      endRow()
    } else {
      cell += ch
    }
  }

  if (cell !== '' || row.length > 0) endRow()
  return rows
}

export async function readSpreadsheetBuffer(buffer: ArrayBuffer, fileName: string): Promise<LiteWorkbookSheet[]> {
  const lower = fileName.toLowerCase()
  const bytes = new Uint8Array(buffer)
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04
  const isOle = bytes.length >= 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0

  if (isOle) {
    throw new Error('Legacy .xls and password-protected workbooks are not supported. Save the file as .xlsx or .csv and try again.')
  }

  if (!isZip) {
    if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) {
      throw new Error('This file is not a valid .xlsx workbook. Re-save it from Excel/Sheets, or export as .csv.')
    }
    let text = new TextDecoder('utf-8').decode(bytes)
    if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(bytes)
    const rows = parseCsvText(text)
    const cleanName = fileName.replace(/\.(csv|tsv|txt)$/i, '') || 'Sheet1'
    if (rows.length === 0) throw new Error('The file is empty.')
    return [{ name: cleanName, rowCount: rows.length, rows }]
  }

  const entries = await unzipEntries(buffer)
  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'))
  const workbookXml = entries.get('xl/workbook.xml') ?? ''
  const relsXml = entries.get('xl/_rels/workbook.xml.rels') ?? ''

  const relTargets = new Map<string, string>()
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(m[1], 'Id')
    const rawTarget = attr(m[1], 'Target')
    if (!id || !rawTarget) continue
    const target = rawTarget.replace(/^\/+/, '')
    relTargets.set(id, target.startsWith('xl/') ? target : `xl/${target}`)
  }

  const sheets: LiteWorkbookSheet[] = []
  for (const m of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const rawName = attr(m[1], 'name')
    const rId = attr(m[1], 'r:id')
    if (!rawName || !rId) continue
    const targetPath = relTargets.get(rId)
    if (!targetPath) continue
    const sheetXml = entries.get(targetPath)
    if (!sheetXml) continue
    const rows = parseWorksheetRows(sheetXml, sharedStrings)
    sheets.push({ name: decodeXmlEntities(rawName), rowCount: rows.length, rows })
  }

  if (sheets.length === 0) {
    throw new Error('No readable worksheets were found inside this .xlsx workbook.')
  }

  return sheets
}
