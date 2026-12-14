import { HttpError } from './httpError'

export type DetectedFileSignature = 'jpeg' | 'png' | 'webp' | 'heic' | 'pdf' | 'unknown'

const DANGEROUS_TEXT_PREFIXES = [
  '<svg',
  '<?xml',
  '<!doctype',
  '<html',
  '<script',
  'function ',
  'import ',
  '#!/',
]

export function detectMagicSignature(rawBytes: Uint8Array): DetectedFileSignature {
  const buffer = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes)
  if (!buffer || buffer.length < 4) return 'unknown'

  // Reject executable headers (PE/MZ, ELF, Mach-O)
  if ((buffer[0] === 0x4d && buffer[1] === 0x5a) || (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46)) {
    return 'unknown'
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg'
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png'
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp'
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'pdf'
  }

  // HEIC / HEIF ISO BMFF container (....ftypheic / ftypheix / ftypmif1 / ftypmsf1)
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase()
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return 'heic'
    }
  }

  return 'unknown'
}

function hasDangerousTextPayload(rawBytes: Uint8Array): boolean {
  const buffer = Buffer.isBuffer(rawBytes) ? rawBytes : Buffer.from(rawBytes)
  const snippet = buffer.subarray(0, 256).toString('utf8').trimStart().toLowerCase()
  return DANGEROUS_TEXT_PREFIXES.some(prefix => snippet.startsWith(prefix))
}

export interface FileValidationOptions {
  allowedKinds?: DetectedFileSignature[]
  maxImageBytes?: number
  maxPdfBytes?: number
}

export interface FileValidationItemResult {
  fileName: string
  valid: boolean
  detectedKind: DetectedFileSignature
  error?: string
}

export function validateUploadedFile(
  file: Express.Multer.File,
  options: FileValidationOptions = {},
): FileValidationItemResult {
  const {
    allowedKinds = ['jpeg', 'png', 'webp', 'heic'],
    maxImageBytes = 10 * 1024 * 1024,
    maxPdfBytes = 15 * 1024 * 1024,
  } = options

  const name = file.originalname || 'file'
  if (!file.buffer || file.buffer.length === 0) {
    return { fileName: name, valid: false, detectedKind: 'unknown', error: `${name}: file is empty.` }
  }

  if (hasDangerousTextPayload(file.buffer)) {
    return {
      fileName: name,
      valid: false,
      detectedKind: 'unknown',
      error: `${name}: active markup or script content is not allowed.`,
    }
  }

  const detectedKind = detectMagicSignature(file.buffer)
  if (detectedKind === 'unknown' || !allowedKinds.includes(detectedKind)) {
    return {
      fileName: name,
      valid: false,
      detectedKind,
      error: `${name}: invalid or unsupported file signature (${detectedKind}).`,
    }
  }

  const limit = detectedKind === 'pdf' ? maxPdfBytes : maxImageBytes
  if (file.size > limit) {
    const mb = Math.round(limit / (1024 * 1024))
    return {
      fileName: name,
      valid: false,
      detectedKind,
      error: `${name}: exceeds the ${mb}MB maximum file size.`,
    }
  }

  return { fileName: name, valid: true, detectedKind }
}

export function assertValidUploadedFiles(
  files: Express.Multer.File[],
  options: FileValidationOptions = {},
): FileValidationItemResult[] {
  const results = files.map(file => validateUploadedFile(file, options))
  const invalid = results.filter(r => !r.valid)
  if (invalid.length > 0) {
    throw new HttpError(400, invalid.map(item => item.error).join(' '), {
      fileErrors: invalid,
    })
  }
  return results
}
