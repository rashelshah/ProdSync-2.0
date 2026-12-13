import type {
  CreateLocationInput,
  LocationPermissionStatus,
  LocationPermissionType,
  LocationRiskLevel,
  LocationStatus,
  LocationType,
} from '../types'
import { formatDate } from '@/utils'

export const LOCATION_TYPES: LocationType[] = [
  'government',
  'private',
  'studio',
  'outdoor',
  'indoor',
]

export const RISK_LEVELS: LocationRiskLevel[] = ['low', 'medium', 'high']

export const LOCATION_STATUS_OPTIONS: Array<{ value: LocationStatus; label: string }> = [
  { value: 'draft', label: 'Draft' },
  { value: 'recce_complete', label: 'Recce Complete' },
  { value: 'permissions_pending', label: 'Permissions Pending' },
  { value: 'shoot_ready', label: 'Shoot Ready' },
  { value: 'completed', label: 'Completed' },
]

export const PERMISSION_STATUS_OPTIONS: Array<{ value: LocationPermissionStatus; label: string }> = [
  { value: 'pending', label: 'Pending' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'expired', label: 'Expired' },
]

export const PERMISSION_CHECKLIST: Array<{
  key: string
  permissionType: LocationPermissionType
  label: string
  defaultAssignedLabel?: string
}> = [
  { key: 'police', permissionType: 'police_permission', label: 'Police Permission' },
  { key: 'corporation', permissionType: 'corporation_approval', label: 'Corporation Approval' },
  { key: 'traffic', permissionType: 'traffic_department', label: 'Traffic Clearance' },
  { key: 'private-owner', permissionType: 'private_owner_agreement', label: 'Private Property Consent' },
  { key: 'fire', permissionType: 'fire_department', label: 'Fire Safety Clearance' },
  { key: 'drone', permissionType: 'custom', label: 'Drone Permission', defaultAssignedLabel: 'Drone Permission' },
  { key: 'environment', permissionType: 'environmental_clearance', label: 'Environmental Clearance' },
]

export const DOCUMENT_CATEGORY_OPTIONS = [
  { value: 'noc', label: 'NOC / Clearance' },
  { value: 'agreement', label: 'Owner Agreement' },
  { value: 'permission', label: 'Authority Permit' },
  { value: 'insurance', label: 'Insurance' },
  { value: 'other', label: 'Other' },
] as const

export function labelizeLocationText(value: string) {
  return value
    .split('_')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function formatShootDateRange(start?: string | null, end?: string | null) {
  if (!start && !end) return 'Shoot dates not set'
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`
  return formatDate(start ?? end ?? new Date().toISOString())
}

export function isWithinProjectShootRange(
  date: string | null | undefined,
  start?: string | null,
  end?: string | null,
) {
  if (!date) return true
  if (start && date < start) return false
  if (end && date > end) return false
  return true
}

export function normalizePermissionLabel(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function locationStatusVariant(status: LocationStatus) {
  switch (status) {
    case 'completed':
      return 'completed' as const
    case 'shoot_ready':
      return 'approved' as const
    case 'permissions_pending':
      return 'pending' as const
    case 'recce_complete':
      return 'active' as const
    default:
      return 'stable' as const
  }
}

export function riskStatusVariant(riskLevel: LocationRiskLevel) {
  switch (riskLevel) {
    case 'high':
      return 'rejected' as const
    case 'medium':
      return 'warning' as const
    default:
      return 'approved' as const
  }
}

export function permissionStatusVariant(status: LocationPermissionStatus) {
  switch (status) {
    case 'approved':
      return 'approved' as const
    case 'submitted':
      return 'active' as const
    case 'rejected':
    case 'expired':
      return 'rejected' as const
    default:
      return 'pending' as const
  }
}

export function buildDirectionsUrl(latitude: number | null, longitude: number | null) {
  if (latitude == null || longitude == null) return null
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${latitude},${longitude}`)}`
}

export function createDefaultLocationDraft(projectId: string): CreateLocationInput {
  return {
    projectId,
    name: '',
    address: '',
    latitude: undefined,
    longitude: undefined,
    locationType: 'private',
    shootStartDate: '',
    shootEndDate: '',
    riskLevel: 'medium',
    status: 'draft',
    notes: '',
  }
}

function readUint16(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 2 > view.byteLength) return 0
  return view.getUint16(offset, littleEndian)
}

function readUint32(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset < 0 || offset + 4 > view.byteLength) return 0
  return view.getUint32(offset, littleEndian)
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number | null {
  if (offset < 0 || offset + 8 > view.byteLength) return null
  const num = view.getUint32(offset, littleEndian)
  const den = view.getUint32(offset + 4, littleEndian)
  if (den === 0) return null
  return num / den
}

function parseGpsCoordinateDms(
  view: DataView,
  tiffStart: number,
  valueOffset: number,
  littleEndian: boolean,
): number | null {
  const absOffset = tiffStart + valueOffset
  const deg = readRational(view, absOffset, littleEndian)
  const min = readRational(view, absOffset + 8, littleEndian)
  const sec = readRational(view, absOffset + 16, littleEndian)
  if (deg === null || min === null || sec === null) return null
  const decimal = deg + min / 60 + sec / 3600
  return Number.isFinite(decimal) ? decimal : null
}

/**
 * Lightweight browser-native JPEG EXIF APP1 GPS parser (zero external bundle cost).
 * Returns `{ latitude, longitude }` or `null` cleanly for files without GPS EXIF headers.
 */
export async function extractExifGpsFromFile(
  file: File,
): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const headerSlice = await file.slice(0, 128 * 1024).arrayBuffer()
    const view = new DataView(headerSlice)
    if (view.byteLength < 12 || view.getUint16(0, false) !== 0xffd8) {
      return null
    }

    let offset = 2
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset, false)
      offset += 2

      if (marker === 0xffda || marker === 0xffd9) break
      if (marker === 0xffe1) {
        // Check "Exif\0\0"
        if (offset + 8 > view.byteLength) return null
        const exifHeader =
          String.fromCharCode(
            view.getUint8(offset + 2),
            view.getUint8(offset + 3),
            view.getUint8(offset + 4),
            view.getUint8(offset + 5),
          )
        if (exifHeader === 'Exif') {
          const tiffStart = offset + 8
          if (tiffStart + 8 > view.byteLength) return null
          const byteOrder = view.getUint16(tiffStart, false)
          const littleEndian = byteOrder === 0x4949
          if (!littleEndian && byteOrder !== 0x4d4d) return null

          const ifd0Offset = readUint32(view, tiffStart + 4, littleEndian)
          const ifd0Abs = tiffStart + ifd0Offset
          const entryCount = readUint16(view, ifd0Abs, littleEndian)

          let gpsIfdRelOffset: number | null = null
          for (let i = 0; i < entryCount; i += 1) {
            const entryOffset = ifd0Abs + 2 + i * 12
            if (entryOffset + 12 > view.byteLength) break
            const tag = readUint16(view, entryOffset, littleEndian)
            if (tag === 0x8825) {
              gpsIfdRelOffset = readUint32(view, entryOffset + 8, littleEndian)
              break
            }
          }

          if (gpsIfdRelOffset === null) return null
          const gpsIfdAbs = tiffStart + gpsIfdRelOffset
          const gpsEntries = readUint16(view, gpsIfdAbs, littleEndian)

          let latRef = 'N'
          let lngRef = 'E'
          let latVal: number | null = null
          let lngVal: number | null = null

          for (let i = 0; i < gpsEntries; i += 1) {
            const entryOffset = gpsIfdAbs + 2 + i * 12
            if (entryOffset + 12 > view.byteLength) break
            const tag = readUint16(view, entryOffset, littleEndian)
            const count = readUint32(view, entryOffset + 4, littleEndian)
            const valOffset = readUint32(view, entryOffset + 8, littleEndian)

            if (tag === 0x0001) {
              latRef = String.fromCharCode(view.getUint8(entryOffset + 8)).toUpperCase()
            } else if (tag === 0x0002 && count === 3) {
              latVal = parseGpsCoordinateDms(view, tiffStart, valOffset, littleEndian)
            } else if (tag === 0x0003) {
              lngRef = String.fromCharCode(view.getUint8(entryOffset + 8)).toUpperCase()
            } else if (tag === 0x0004 && count === 3) {
              lngVal = parseGpsCoordinateDms(view, tiffStart, valOffset, littleEndian)
            }
          }

          if (latVal !== null && lngVal !== null) {
            const latitude = Number((latRef === 'S' ? -latVal : latVal).toFixed(5))
            const longitude = Number((lngRef === 'W' ? -lngVal : lngVal).toFixed(5))
            if (
              Math.abs(latitude) <= 90 &&
              Math.abs(longitude) <= 180 &&
              (latitude !== 0 || longitude !== 0)
            ) {
              return { latitude, longitude }
            }
          }
          return null
        }
      }

      const segmentLength = view.getUint16(offset, false)
      if (segmentLength < 2) break
      offset += segmentLength
    }
  } catch {
    return null
  }
  return null
}
