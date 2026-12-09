import multer from 'multer'
import { HttpError } from '../utils/httpError'

const allowedMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
])

// Kept in memory only long enough to read the photo and save it to private storage.
export const transportUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 2,
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      callback(new HttpError(400, `Unsupported file type: ${file.mimetype}`))
      return
    }

    callback(null, true)
  },
})
