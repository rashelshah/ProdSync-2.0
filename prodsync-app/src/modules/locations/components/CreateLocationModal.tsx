import { useRef, useState } from 'react'
import { Camera, Link2, Loader2, LocateFixed, MapPin, Search, Upload } from 'lucide-react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import { MultiSceneSelect } from '@/components/shared/SceneSelect'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import { locationsService, type LocationResolutionRecord } from '@/services/locations.service'
import { showError } from '@/lib/toast'
import { cn } from '@/utils'
import type {
  CreateLocationInput,
  LocationRecord,
  LocationRiskLevel,
  LocationSearchSuggestion,
  LocationStatus,
  LocationType,
  UpdateLocationInput,
} from '../types'
import {
  createDefaultLocationDraft,
  extractExifGpsFromFile,
  formatShootDateRange,
  isWithinProjectShootRange,
  labelizeLocationText,
  LOCATION_STATUS_OPTIONS,
  LOCATION_TYPES,
  RISK_LEVELS,
} from '../utils/exifGps'
import { LocationPreviewMap } from './LocationPreviewMap'

export type LocationCreateMode = 'capture' | 'upload' | 'drop'

interface CreateLocationModalProps {
  open: boolean
  projectId: string
  editingLocation: LocationRecord | null
  initialMode?: LocationCreateMode
  projectStartDate?: string | null
  projectEndDate?: string | null
  isSubmitting: boolean
  onClose: () => void
  onSubmitCreate: (payload: {
    values: CreateLocationInput
    imageFile?: File | null
    imageLatitude?: number
    imageLongitude?: number
    imageNotes?: string
  }) => void
  onSubmitUpdate: (payload: { id: string; values: UpdateLocationInput }) => void
}

function buildInitialDraft(projectId: string, editingLocation: LocationRecord | null): CreateLocationInput {
  if (!editingLocation) {
    return createDefaultLocationDraft(projectId)
  }
  return {
    projectId: editingLocation.projectId,
    name: editingLocation.name,
    address: editingLocation.address,
    latitude: editingLocation.latitude ?? undefined,
    longitude: editingLocation.longitude ?? undefined,
    locationType: editingLocation.locationType,
    shootStartDate: editingLocation.shootStartDate ?? '',
    shootEndDate: editingLocation.shootEndDate ?? '',
    riskLevel: editingLocation.riskLevel,
    status: editingLocation.status,
    notes: editingLocation.notes ?? '',
    sceneId: editingLocation.sceneId ?? null,
    sceneIds: editingLocation.sceneIds ?? (editingLocation.sceneId ? [editingLocation.sceneId] : []),
    sceneLabel: editingLocation.sceneLabel ?? null,
  }
}

export function CreateLocationModal({
  open,
  projectId,
  editingLocation,
  initialMode = 'capture',
  projectStartDate,
  projectEndDate,
  isSubmitting,
  onClose,
  onSubmitCreate,
  onSubmitUpdate,
}: CreateLocationModalProps) {
  const [mode, setMode] = useState<LocationCreateMode>(initialMode)
  const [draft, setDraft] = useState<CreateLocationInput>(() =>
    buildInitialDraft(projectId, editingLocation),
  )
  const [recceFile, setRecceFile] = useState<File | null>(null)
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'fetching' | 'ready' | 'error'>('idle')
  const [gpsMessage, setGpsMessage] = useState('')
  const [linkOrSearchInput, setLinkOrSearchInput] = useState('')
  const [searchResults, setSearchResults] = useState<LocationSearchSuggestion[]>([])
  const [searchProvider, setSearchProvider] = useState<'osm' | 'mapbox_fallback' | null>(null)
  const [isResolving, setIsResolving] = useState(false)
  const [resolvedHint, setResolvedHint] = useState<LocationResolutionRecord | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const searchAbortRef = useRef<AbortController | null>(null)
  const resolveAbortRef = useRef<AbortController | null>(null)

  const isEditing = Boolean(editingLocation)

  const handleFetchDeviceGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error')
      setGpsMessage('GPS is not supported in this browser. Search or pin manually.')
      return
    }

    setGpsStatus('fetching')
    setGpsMessage('Locking high-accuracy coordinates...')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(5))
        const lng = Number(pos.coords.longitude.toFixed(5))
        setDraft((prev) => ({ ...prev, latitude: lat, longitude: lng }))
        try {
          const resolvedAddress = await locationsService.reverseGeocodeLocation(projectId, lat, lng)
          setDraft((prev) => ({
            ...prev,
            latitude: lat,
            longitude: lng,
            address: prev.address.trim() ? prev.address : resolvedAddress,
          }))
          setGpsStatus('ready')
          setGpsMessage(`GPS locked at ${lat.toFixed(4)}, ${lng.toFixed(4)}`)
        } catch {
          setGpsStatus('ready')
          setGpsMessage(`GPS locked (${lat.toFixed(4)}, ${lng.toFixed(4)}). Add address details.`)
        }
      },
      (err) => {
        setGpsStatus('error')
        setGpsMessage(err.message || 'Unable to read GPS signal. Step outdoors or search address.')
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    )
  }

  const handlePhotoSelect = async (file: File | null) => {
    setRecceFile(file)
    if (!file) return

    const coords = await extractExifGpsFromFile(file)
    if (!coords) {
      setGpsStatus('idle')
      setGpsMessage('No embedded GPS tag in this photo. Click the map or search an address.')
      return
    }

    setGpsStatus('fetching')
    setGpsMessage('Found EXIF GPS coordinates in photo — resolving address...')
    setDraft((prev) => ({ ...prev, latitude: coords.latitude, longitude: coords.longitude }))
    try {
      const address = await locationsService.reverseGeocodeLocation(
        projectId,
        coords.latitude,
        coords.longitude,
      )
      setDraft((prev) => ({
        ...prev,
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: address || prev.address,
      }))
      setGpsStatus('ready')
      setGpsMessage(`Extracted EXIF GPS (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`)
    } catch {
      setGpsStatus('ready')
      setGpsMessage(`Extracted EXIF GPS (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)})`)
    }
  }

  const handleSearchChange = (query: string) => {
    // Nominatim Usage Policy: explicit Search/Enter only — never fire autocomplete on keystrokes
    setLinkOrSearchInput(query)
    if (!query.trim()) {
      setSearchResults([])
      setSearchProvider(null)
    }
  }

  const tryParseLocalCoordsOrUrl = (raw: string): { latitude: number; longitude: number } | null => {
    const direct = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/)
    if (direct) {
      const lat = Number(direct[1])
      const lng = Number(direct[2])
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { latitude: Number(lat.toFixed(5)), longitude: Number(lng.toFixed(5)) }
      }
    }
    const gmapsAt = raw.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
    if (gmapsAt) {
      const lat = Number(gmapsAt[1])
      const lng = Number(gmapsAt[2])
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { latitude: Number(lat.toFixed(5)), longitude: Number(lng.toFixed(5)) }
      }
    }
    return null
  }

  const handleResolveLinkOrCoords = async () => {
    const trimmed = linkOrSearchInput.trim()
    if (!trimmed) {
      showError('Paste a Maps URL, coordinates, or place query.')
      return
    }

    const localCoords = tryParseLocalCoordsOrUrl(trimmed)
    if (localCoords) {
      setSearchResults([])
      setSearchProvider('osm')
      setDraft((prev) => ({
        ...prev,
        latitude: localCoords.latitude,
        longitude: localCoords.longitude,
        address: prev.address.trim() || `${localCoords.latitude}, ${localCoords.longitude}`,
      }))
      setResolvedHint({
        projectId,
        input: trimmed,
        address: `${localCoords.latitude}, ${localCoords.longitude}`,
        latitude: localCoords.latitude,
        longitude: localCoords.longitude,
        source: 'coordinates',
        resolvedUrl: /^https?:\/\//i.test(trimmed) ? trimmed : null,
      })
      return
    }

    if (/^https?:\/\//i.test(trimmed)) {
      resolveAbortRef.current?.abort()
      const ctrl = new AbortController()
      resolveAbortRef.current = ctrl
      setIsResolving(true)
      try {
        const resolved = await locationsService.resolveLocationInput(projectId, trimmed, ctrl.signal)
        setResolvedHint(resolved)
        setSearchResults([])
        setDraft((prev) => ({
          ...prev,
          address: resolved.address || prev.address,
          latitude: resolved.latitude ?? prev.latitude,
          longitude: resolved.longitude ?? prev.longitude,
        }))
      } catch (error) {
        showError(error instanceof Error ? error.message : 'Could not resolve that location link.')
      } finally {
        setIsResolving(false)
      }
      return
    }

    if (trimmed.length < 3) {
      showError('Enter at least 3 characters to search a location.')
      return
    }

    searchAbortRef.current?.abort()
    const ctrl = new AbortController()
    searchAbortRef.current = ctrl
    setIsResolving(true)
    try {
      const results = await locationsService.searchLocationSuggestions(projectId, trimmed, ctrl.signal)
      if (!ctrl.signal.aborted) {
        setSearchResults(results)
        const usesMapbox = results.some((r) => r.source === 'mapbox_fallback')
        setSearchProvider(usesMapbox ? 'mapbox_fallback' : 'osm')
        if (results.length === 0) {
          showError('No matching addresses found. Click the map below to drop a pin manually.')
        }
      }
    } catch (error) {
      if (!ctrl.signal.aborted) {
        showError(error instanceof Error ? error.message : 'Could not search this address. Drop a pin on the map manually.')
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setIsResolving(false)
      }
    }
  }

  const handleMapClickCoordinates = async (coords: { latitude: number; longitude: number }) => {
    setDraft((prev) => ({ ...prev, latitude: coords.latitude, longitude: coords.longitude }))
    try {
      const address = await locationsService.reverseGeocodeLocation(
        projectId,
        coords.latitude,
        coords.longitude,
      )
      setDraft((prev) => ({
        ...prev,
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: prev.address.trim() ? prev.address : address,
      }))
    } catch {
      // Keep coordinates even if reverse geocode fails
    }
  }

  const handleSubmit = () => {
    if (!draft.name.trim()) {
      setValidationError('Location name is required.')
      return
    }
    if (!draft.address.trim()) {
      setValidationError('Location address is required.')
      return
    }
    if (draft.shootStartDate && draft.shootEndDate && draft.shootEndDate < draft.shootStartDate) {
      setValidationError('Shoot end date cannot be earlier than shoot start date.')
      return
    }
    if (
      !isWithinProjectShootRange(draft.shootStartDate, projectStartDate, projectEndDate) ||
      !isWithinProjectShootRange(draft.shootEndDate, projectStartDate, projectEndDate)
    ) {
      setValidationError(`Shoot dates must fall within ${formatShootDateRange(projectStartDate, projectEndDate)}.`)
      return
    }

    setValidationError(null)
    if (isEditing && editingLocation) {
      onSubmitUpdate({
        id: editingLocation.id,
        values: {
          projectId,
          name: draft.name.trim(),
          address: draft.address.trim(),
          latitude: draft.latitude,
          longitude: draft.longitude,
          locationType: draft.locationType,
          shootStartDate: draft.shootStartDate || undefined,
          shootEndDate: draft.shootEndDate || undefined,
          riskLevel: draft.riskLevel,
          status: draft.status,
          notes: draft.notes?.trim() || undefined,
          sceneId: draft.sceneId ?? null,
          sceneIds: draft.sceneIds ?? (draft.sceneId ? [draft.sceneId] : []),
          sceneLabel: draft.sceneLabel?.trim() || null,
        },
      })
      return
    }

    onSubmitCreate({
      values: {
        ...draft,
        projectId,
        name: draft.name.trim(),
        address: draft.address.trim(),
        shootStartDate: draft.shootStartDate || undefined,
        shootEndDate: draft.shootEndDate || undefined,
        notes: draft.notes?.trim() || undefined,
        sceneId: draft.sceneId ?? null,
        sceneIds: draft.sceneIds ?? (draft.sceneId ? [draft.sceneId] : []),
        sceneLabel: draft.sceneLabel?.trim() || null,
      },
      imageFile: recceFile,
      imageLatitude: draft.latitude,
      imageLongitude: draft.longitude,
      imageNotes: draft.notes?.trim() || undefined,
    })
  }

  const modeTabs: Array<{ id: LocationCreateMode; label: string; icon: typeof Camera }> = [
    { id: 'capture', label: 'On-Set Capture', icon: Camera },
    { id: 'upload', label: 'Upload Recce Photo', icon: Upload },
    { id: 'drop', label: 'Paste Link / Search', icon: Link2 },
  ]

  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker={isEditing ? 'EDIT LOCATION' : 'NEW PRODUCTION LOCATION'}
      title={isEditing ? `Update ${editingLocation?.name ?? 'Location'}` : 'Add Shooting Location'}
      subtitle={
        isEditing
          ? 'Update coordinates, schedule dates, risk tier, and readiness notes.'
          : 'Capture GPS on set, extract coordinates from a recce photo, or search by address.'
      }
      maxWidthClassName="max-w-[820px]"
      isSubmitting={isSubmitting}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>
              {isSubmitting
                ? isEditing
                  ? 'Saving...'
                  : 'Creating...'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Location'}
            </span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!isEditing ? (
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-1">
            {modeTabs.map((item) => {
              const Icon = item.icon
              const active = mode === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setMode(item.id)}
                  className={cn(
                    'flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap',
                    active
                      ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Pane: Acquisition Input + Interactive Map Preview */}
          <div className="space-y-3 lg:col-span-5">
            {!isEditing && mode === 'capture' ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={isSubmitting || gpsStatus === 'fetching'}
                  onClick={handleFetchDeviceGps}
                  className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface)] px-3 text-[12.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)] disabled:opacity-55"
                >
                  {gpsStatus === 'fetching' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--app-accent)]" />
                  ) : (
                    <LocateFixed className="h-3.5 w-3.5 text-[color:var(--app-accent)]" />
                  )}
                  <span>{gpsStatus === 'fetching' ? 'Fetching GPS...' : 'Fetch Current Device GPS'}</span>
                </button>

                <FormField label="Set Reference Photo (Optional)">
                  <FileUploadDropzone
                    file={recceFile}
                    onChange={(file) => void handlePhotoSelect(file)}
                    helperText="Camera photo automatically logs visual reference"
                    disabled={isSubmitting}
                  />
                </FormField>
              </div>
            ) : null}

            {!isEditing && mode === 'upload' ? (
              <div className="space-y-2">
                <FormField label="Geotagged Recce Photo">
                  <FileUploadDropzone
                    file={recceFile}
                    onChange={(file) => void handlePhotoSelect(file)}
                    helperText="Reads EXIF GPS tags from JPEG/JPG photos automatically"
                    disabled={isSubmitting}
                  />
                </FormField>
              </div>
            ) : null}

            {(isEditing || mode === 'drop') ? (
              <div className="space-y-2">
                <FormField label={isEditing ? 'Search / Relocate Address' : 'Search Address or Paste Maps Link'}>
                  <div className="relative flex gap-1.5">
                    <div className="relative flex-1">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={linkOrSearchInput}
                        disabled={isSubmitting}
                        onChange={(e) => handleSearchChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleResolveLinkOrCoords()
                          }
                        }}
                        placeholder="City, landmark, Google Maps URL, or lat,lng"
                        className={cn(FORM_INPUT_CLASS, 'pl-8')}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isSubmitting || isResolving}
                      onClick={() => void handleResolveLinkOrCoords()}
                      className={cn(FORM_BTN_SECONDARY, 'px-3 text-xs')}
                    >
                      {isResolving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Search'}
                    </button>
                  </div>
                </FormField>

                {searchResults.length > 0 ? (
                  <div className="space-y-1">
                    <div className="max-h-40 divide-y divide-[color:var(--app-hairline)] overflow-y-auto rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] settings-scrollbar">
                      {searchResults.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setDraft((prev) => ({
                              ...prev,
                              name: prev.name.trim() ? prev.name : item.label,
                              address: item.address,
                              latitude: item.latitude,
                              longitude: item.longitude,
                            }))
                            setLinkOrSearchInput(item.address)
                            setSearchResults([])
                          }}
                          className="flex w-full items-start gap-2 px-3 py-2 text-left transition-colors hover:bg-[color:var(--app-surface-muted)]"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--app-accent)]" />
                          <div className="min-w-0">
                            <p className="truncate text-[12.5px] font-medium text-[color:var(--app-text)]">
                              {item.label}
                            </p>
                            <p className="truncate text-[11px] text-[color:var(--app-muted)]">{item.address}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                    <p className="text-right text-[10.5px] text-[color:var(--app-muted)]">
                      {searchProvider === 'mapbox_fallback' ? '© Mapbox' : '© OpenStreetMap contributors'}
                    </p>
                  </div>
                ) : null}

                {resolvedHint ? (
                  <p className="border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-2.5 py-1.5 text-[11.5px] text-[color:var(--app-text-secondary)]">
                    Pinned: {resolvedHint.address}
                  </p>
                ) : null}
              </div>
            ) : null}

            {gpsMessage ? (
              <p
                className={cn(
                  'border-l-2 px-2.5 py-1.5 text-[11.5px]',
                  gpsStatus === 'error'
                    ? 'border-red-500/80 bg-[color:var(--app-danger-soft)] text-red-500 dark:text-red-400'
                    : 'border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] text-[color:var(--app-text-secondary)]',
                )}
              >
                {gpsMessage}
              </p>
            ) : null}

            <LocationPreviewMap
              latitude={draft.latitude}
              longitude={draft.longitude}
              name={draft.name || 'New Location Pin'}
              address={draft.address}
              heightClassName="h-[205px]"
              interactive
              onSelectCoordinates={(coords) => void handleMapClickCoordinates(coords)}
            />
          </div>

          {/* Right Pane: Structured Form Fields */}
          <div className="space-y-3.5 lg:col-span-7">
            <FormField label="Location Name" required>
              <input
                type="text"
                value={draft.name}
                disabled={isSubmitting}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g., Film City Studio 4, Worli Seaface"
                className={FORM_INPUT_CLASS}
              />
            </FormField>

            <FormField label="Address" required>
              <input
                type="text"
                value={draft.address}
                disabled={isSubmitting}
                onChange={(e) => setDraft((prev) => ({ ...prev, address: e.target.value }))}
                placeholder="Full street address or landmark"
                className={FORM_INPUT_CLASS}
              />
            </FormField>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FormField label="Type" required>
                <AppSelect
                  value={draft.locationType}
                  disabled={isSubmitting}
                  ariaLabel="Location Type"
                  onChange={(value) =>
                    setDraft((prev) => ({ ...prev, locationType: value as LocationType }))
                  }
                  options={LOCATION_TYPES.map((type) => ({
                    value: type,
                    label: labelizeLocationText(type),
                  }))}
                />
              </FormField>

              <FormField label="Risk Level" required>
                <AppSelect
                  value={draft.riskLevel}
                  disabled={isSubmitting}
                  ariaLabel="Risk Level"
                  onChange={(value) =>
                    setDraft((prev) => ({ ...prev, riskLevel: value as LocationRiskLevel }))
                  }
                  options={RISK_LEVELS.map((level) => ({
                    value: level,
                    label: labelizeLocationText(level),
                  }))}
                />
              </FormField>

              <FormField label="Status" required>
                <AppSelect
                  value={draft.status}
                  disabled={isSubmitting}
                  ariaLabel="Status"
                  onChange={(value) =>
                    setDraft((prev) => ({ ...prev, status: value as LocationStatus }))
                  }
                  options={LOCATION_STATUS_OPTIONS}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Shoot Start Date">
                <input
                  type="date"
                  min={projectStartDate ?? undefined}
                  max={projectEndDate ?? undefined}
                  value={draft.shootStartDate ?? ''}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, shootStartDate: e.target.value }))
                  }
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
              <FormField label="Shoot End Date">
                <input
                  type="date"
                  min={projectStartDate ?? undefined}
                  max={projectEndDate ?? undefined}
                  value={draft.shootEndDate ?? ''}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, shootEndDate: e.target.value }))
                  }
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Latitude">
                <input
                  type="number"
                  step="0.00001"
                  value={draft.latitude ?? ''}
                  disabled={isSubmitting}
                  placeholder="e.g., 19.1136"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      latitude: e.target.value ? Number(e.target.value) : undefined,
                    }))
                  }
                  className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
                />
              </FormField>
              <FormField label="Longitude">
                <input
                  type="number"
                  step="0.00001"
                  value={draft.longitude ?? ''}
                  disabled={isSubmitting}
                  placeholder="e.g., 72.8697"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      longitude: e.target.value ? Number(e.target.value) : undefined,
                    }))
                  }
                  className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
                />
              </FormField>
            </div>

            <FormField label="Linked Scenes" hint="Optional multi-scene link">
              <MultiSceneSelect
                projectId={projectId}
                values={draft.sceneIds ?? (draft.sceneId ? [draft.sceneId] : [])}
                sceneLabel={draft.sceneLabel ?? ''}
                disabled={isSubmitting}
                placeholder="Select or add linked scenes..."
                onChange={(selection) =>
                  setDraft((prev) => ({
                    ...prev,
                    sceneIds: selection.sceneIds,
                    sceneId: selection.sceneId,
                    sceneLabel: selection.sceneLabel || null,
                  }))
                }
              />
            </FormField>

            <FormField label="Recce Notes">
              <textarea
                value={draft.notes ?? ''}
                disabled={isSubmitting}
                onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Sound constraints, generator parking, sun direction..."
                className={cn(FORM_TEXTAREA_CLASS, 'min-h-[72px]')}
              />
            </FormField>
          </div>
        </div>

        {validationError ? (
          <div
            role="alert"
            className="border-l-2 border-red-500 bg-[color:var(--app-danger-soft)] px-3.5 py-2 text-xs font-medium text-red-500 dark:text-red-400"
          >
            {validationError}
          </div>
        ) : null}
      </div>
    </AppModal>
  )
}
