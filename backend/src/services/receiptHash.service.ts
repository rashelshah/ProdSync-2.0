import { createHash } from 'node:crypto'
import { adminClient } from '../config/supabaseClient'
import { emitFinanceEvent } from '../realtime/socket'

export function sha256Buffer(buffer: Uint8Array): string {
  const hasher = createHash('sha256') as unknown as {
    update: (data: Uint8Array) => { digest: (encoding: 'hex') => string }
  }
  return hasher.update(buffer).digest('hex')
}

export interface RegisterReceiptInput {
  projectId: string
  userId?: string | null
  fileBuffer: Uint8Array
  department: 'food' | 'wardrobe' | 'locations' | 'transport' | 'art'
  recordId?: string | null
  amount?: number | null
  ocrStatus?: 'pending' | 'verified' | 'mismatch'
  ocrExtractedJson?: Record<string, unknown> | null
  storagePath?: string | null
  fileUrl?: string | null
}

export interface RegisterReceiptResult {
  sha256Hash: string
  isDuplicate: boolean
  existingDepartment: string | null
  existingRecordId: string | null
}

export async function checkAndRegisterReceipt(
  input: RegisterReceiptInput,
): Promise<RegisterReceiptResult> {
  const sha256Hash = sha256Buffer(input.fileBuffer)
  let existingDepartment: string | null = null
  let existingRecordId: string | null = null

  try {
    const { data: dupRow } = await adminClient
      .from('receipts')
      .select('source_department, source_record_id')
      .eq('project_id', input.projectId)
      .eq('sha256_hash', sha256Hash)
      .limit(1)
      .maybeSingle()

    if (dupRow) {
      const rec = dupRow as { source_department?: string | null; source_record_id?: string | null }
      existingDepartment = rec.source_department ?? 'another department'
      existingRecordId = rec.source_record_id ?? null

      emitFinanceEvent(input.projectId, 'budget_alert', {
        type: 'DUPLICATE_RECEIPT_ACROSS_DEPT',
        department: input.department,
        existingDepartment,
        existingRecordId,
        sha256Hash,
        amount: input.amount ?? 0,
        createdAt: new Date().toISOString(),
      })
    }

    await adminClient.from('receipts').insert({
      project_id: input.projectId,
      uploaded_by: input.userId ?? null,
      storage_path: input.storagePath ?? null,
      file_url: input.fileUrl ?? null,
      sha256_hash: sha256Hash,
      source_department: input.department,
      source_record_id: input.recordId ?? null,
      ocr_extracted_json: input.ocrExtractedJson ?? null,
      ocr_status: existingDepartment ? 'mismatch' : input.ocrStatus ?? 'pending',
      amount: input.amount ?? null,
    })
  } catch {
    // Non-fatal fallback if receipts table schema is older
  }

  return {
    sha256Hash,
    isDuplicate: Boolean(existingDepartment),
    existingDepartment,
    existingRecordId,
  }
}
