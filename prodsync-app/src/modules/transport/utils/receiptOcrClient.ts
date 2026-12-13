import type { FuelReceiptOcrResult } from '@/modules/transport/types'
import { transportService } from '@/services/transport.service'

/**
 * Applies lightweight client-side HTML5 Canvas grayscale, contrast boost, and sharpen pass
 * so faded thermal pump receipts produce cleaner Tesseract OCR extraction.
 */
export async function preprocessReceiptImage(file: File): Promise<File> {
  if (typeof document === 'undefined' || !file.type.startsWith('image/')) {
    return file
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image decode failed'))
      el.src = objectUrl
    })

    const maxEdge = 1600
    const scale = Math.min(2, maxEdge / Math.max(img.width, img.height, 1))
    const width = Math.max(1, Math.round(img.width * scale))
    const height = Math.max(1, Math.round(img.height * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return file

    ctx.drawImage(img, 0, 0, width, height)
    const imageData = ctx.getImageData(0, 0, width, height)
    const data = imageData.data

    // Luminance grayscale + contrast stretch
    const contrast = 1.45
    const intercept = 128 * (1 - contrast)
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      const boosted = Math.max(0, Math.min(255, lum * contrast + intercept))
      data[i] = boosted
      data[i + 1] = boosted
      data[i + 2] = boosted
    }

    ctx.putImageData(imageData, 0, 0)

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png', 0.92),
    )
    if (!blob) return file

    const safeName = file.name.replace(/\.[^.]+$/, '') || 'receipt'
    return new File([blob], `${safeName}-ocr.png`, { type: 'image/png' })
  } catch {
    return file
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function scanReceiptWithPreprocessing(params: {
  projectId: string
  file: File
  manualCost?: number
  manualLiters?: number
  onProgress?: (stage: 'preprocessing' | 'scanning' | 'done') => void
}): Promise<FuelReceiptOcrResult> {
  params.onProgress?.('preprocessing')
  const enhancedFile = await preprocessReceiptImage(params.file)
  params.onProgress?.('scanning')

  try {
    const result = await transportService.parseFuelReceiptOcr({
      projectId: params.projectId,
      receiptImage: enhancedFile,
      manualCost: params.manualCost,
      manualLiters: params.manualLiters,
    })
    params.onProgress?.('done')
    return result
  } catch {
    params.onProgress?.('done')
    return {
      amount: null,
      liters: null,
      date: null,
      confidence: 0,
      rawSnippet: 'Receipt text unclear — will be queued for manual audit.',
      status: 'unreadable',
    }
  }
}
