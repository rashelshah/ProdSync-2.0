import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Fuel,
  Loader2,
  MapPin,
  Navigation,
  ScanText,
  ShieldAlert,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { FormField as AppFormField, AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { StatusBadge } from '@/components/shared/StatusBadge'
import {
  FORM_BTN_DANGER,
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS as FORM_INPUT,
  FORM_TEXTAREA_CLASS as FORM_TEXTAREA,
} from '@/components/shared/formClasses'
import type {
  CreateVehicleInput,
  EndTripInput,
  FuelLogInput,
  FuelLogUI,
  FuelReceiptOcrResult,
  LocationPoint,
  ReviewFuelInput,
  StartTripInput,
  TransportDriver,
  TripUI,
  UpdateVehicleInput,
  Vehicle,
  VehicleStatus,
} from '@/modules/transport/types'
import {
  getCurrentDeviceLocation,
  reverseGeocode,
  searchDestinationSuggestions,
  type LocationSuggestion,
} from '@/modules/transport/location-intelligence'
import { localDate } from '@/modules/transport/live-tracking'
import { scanReceiptWithPreprocessing } from '@/modules/transport/utils/receiptOcrClient'
import { cn, formatCurrency, formatDate } from '@/utils'

const VEHICLE_TYPE_PRESETS = [
  { value: 'caravan', label: 'Caravan / Vanity' },
  { value: 'artist_car', label: 'Artist Car' },
  { value: 'camera_van', label: 'Camera Van' },
  { value: 'utility', label: 'Utility / Prop Truck' },
  { value: 'bus', label: 'Crew Bus / Shuttle' },
  { value: 'car', label: 'Production Car' },
] as const

const TRIP_PURPOSE_PRESETS = [
  'Cast Pickup',
  'Gear & Camera Drop',
  'Location Recce',
  'Set Shuttle',
  'Supply Run',
] as const

/* -------------------------------------------------------------------------- */
/*  Add / Edit Vehicle Modal                                                  */
/* -------------------------------------------------------------------------- */

function VehicleModalInner({
  projectId,
  vehicle,
  drivers,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  projectId: string
  vehicle: Vehicle | null
  drivers: TransportDriver[]
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (payload: CreateVehicleInput | { id: string; input: UpdateVehicleInput }) => void
}) {
  const isPreset = VEHICLE_TYPE_PRESETS.some((p) => p.value === vehicle?.vehicleType)
  const [name, setName] = useState(vehicle?.name ?? '')
  const [selectedType, setSelectedType] = useState<string>(
    vehicle?.vehicleType ? (isPreset ? vehicle.vehicleType : '__custom__') : 'artist_car',
  )
  const [customType, setCustomType] = useState(vehicle && !isPreset ? vehicle.vehicleType : '')
  const [registrationNumber, setRegistrationNumber] = useState(vehicle?.registrationNumber ?? '')
  const [status, setStatus] = useState<VehicleStatus>(vehicle?.status ?? 'idle')
  const [capacity, setCapacity] = useState(vehicle?.capacity != null ? String(vehicle.capacity) : '')
  const [assignedDriverUserId, setAssignedDriverUserId] = useState(vehicle?.assignedDriverUserId ?? '')
  const [baseLocation, setBaseLocation] = useState(vehicle?.baseLocation ?? '')
  const [lastOdometer, setLastOdometer] = useState(
    vehicle?.lastOdometer != null && vehicle.lastOdometer > 0 ? String(vehicle.lastOdometer) : '',
  )
  const [notes, setNotes] = useState(vehicle?.notes ?? '')
  const [validationError, setValidationError] = useState<string | null>(null)

  const effectiveType = selectedType === '__custom__' ? customType.trim() : selectedType

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || !effectiveType) {
      setValidationError('Vehicle name and vehicle type are required.')
      return
    }
    setValidationError(null)

    const payload: CreateVehicleInput = {
      projectId,
      name: name.trim(),
      vehicleType: effectiveType,
      registrationNumber: registrationNumber.trim() || undefined,
      status,
      capacity: capacity.trim() ? Number(capacity) : undefined,
      assignedDriverUserId: assignedDriverUserId || null,
      baseLocation: baseLocation.trim() || undefined,
      lastOdometer: lastOdometer.trim() ? Math.round(Number(lastOdometer)) : undefined,
      notes: notes.trim() || undefined,
    }

    if (vehicle) {
      // Left out, a field keeps its value. Sent empty, it is cleared.
      onSubmit({
        id: vehicle.id,
        input: {
          ...payload,
          registrationNumber: registrationNumber.trim(),
          capacity: payload.capacity ?? null,
          baseLocation: baseLocation.trim(),
          notes: notes.trim(),
        },
      })
    } else {
      onSubmit(payload)
    }
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Vehicle Name" required>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g., Innova Hycross #2"
            className={FORM_INPUT}
            autoFocus
          />
        </AppFormField>

        <AppFormField label="Registration Number">
          <input
            type="text"
            value={registrationNumber}
            onChange={(e) => setRegistrationNumber(e.target.value)}
            placeholder="e.g., MH-02-AB-4410"
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Vehicle Type" required>
          <AppSelect
            value={selectedType}
            onChange={setSelectedType}
            ariaLabel="Vehicle Type"
            options={[
              ...VEHICLE_TYPE_PRESETS.map((preset) => ({ value: preset.value, label: preset.label })),
              { value: '__custom__', label: 'Custom type...' },
            ]}
          />
        </AppFormField>

        <AppFormField label="Operational Status">
          <AppSelect
            value={status}
            onChange={(value) => setStatus(value as VehicleStatus)}
            ariaLabel="Operational Status"
            options={[
              { value: 'idle', label: 'Idle (Standby)' },
              { value: 'active', label: 'Active On Set' },
              { value: 'maintenance', label: 'In Maintenance' },
              { value: 'exception', label: 'Exception / Hold' },
            ]}
          />
        </AppFormField>
      </div>

      {selectedType === '__custom__' ? (
        <AppFormField label="Custom Vehicle Type" required>
          <input
            type="text"
            value={customType}
            onChange={(e) => setCustomType(e.target.value)}
            placeholder="e.g., Generator Van, Grip Truck"
            className={FORM_INPUT}
          />
        </AppFormField>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Assigned Driver">
          <AppSelect
            value={assignedDriverUserId}
            onChange={setAssignedDriverUserId}
            ariaLabel="Assigned Driver"
            options={[
              { value: '', label: 'Unassigned' },
              ...drivers.map((d) => ({ value: d.userId, label: d.fullName })),
              // Someone who left the project, or whose role changed, is still the one assigned.
              ...(vehicle?.assignedDriverUserId && !drivers.some((d) => d.userId === vehicle.assignedDriverUserId)
                ? [{ value: vehicle.assignedDriverUserId, label: vehicle.assignedDriverName ?? 'Current driver' }]
                : []),
            ]}
          />
        </AppFormField>

        <AppFormField label="Current Odometer (km)">
          <input
            type="number"
            min={0}
            value={lastOdometer}
            onChange={(e) => setLastOdometer(e.target.value)}
            placeholder="e.g., 42500"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Base / Hub Location">
          <input
            type="text"
            value={baseLocation}
            onChange={(e) => setBaseLocation(e.target.value)}
            placeholder="e.g., Film City Studio 4"
            className={FORM_INPUT}
          />
        </AppFormField>

        <AppFormField label="Passenger / Load Capacity">
          <input
            type="number"
            min={0}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            placeholder="e.g., 7"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>
      </div>

      <AppFormField label="Fleet Notes">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          placeholder="Permit details, fasting shifts, gear rack specs..."
          className={cn(FORM_TEXTAREA, 'min-h-[64px] py-2')}
        />
      </AppFormField>

      {displayError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button type="submit" disabled={isSubmitting} className={FORM_BTN_PRIMARY}>
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          <span>{isSubmitting ? 'Saving...' : vehicle ? 'Save Vehicle' : 'Add Vehicle'}</span>
        </button>
      </div>
    </form>
  )
}

export function AddEditVehicleModal({
  open,
  projectId,
  vehicle,
  drivers,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  open: boolean
  projectId: string
  vehicle: Vehicle | null
  drivers: TransportDriver[]
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (payload: CreateVehicleInput | { id: string; input: UpdateVehicleInput }) => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Fleet Registry"
      title={vehicle ? `Edit · ${vehicle.name}` : 'Add Fleet Vehicle'}
      subtitle="Configure vehicle category, driver assignment, and baseline odometer."
      maxWidthClassName="max-w-lg"
      isSubmitting={isSubmitting}
    >
      <VehicleModalInner
        key={`${vehicle?.id ?? 'new'}-${open ? 'open' : 'closed'}`}
        projectId={projectId}
        vehicle={vehicle}
        drivers={drivers}
        isSubmitting={isSubmitting}
        serverError={serverError}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Start Trip Modal                                                          */
/* -------------------------------------------------------------------------- */

function StartTripModalInner({
  projectId,
  vehicles,
  drivers,
  initialVehicle,
  isDriver,
  currentUserId,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  projectId: string
  vehicles: Vehicle[]
  drivers: TransportDriver[]
  initialVehicle: Vehicle | null
  isDriver: boolean
  currentUserId: string
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: StartTripInput) => void
}) {
  const defaultVehicle = initialVehicle ?? vehicles[0] ?? null
  const [vehicleId, setVehicleId] = useState(defaultVehicle?.id ?? '')
  const [driverId, setDriverId] = useState(
    isDriver ? currentUserId : defaultVehicle?.assignedDriverUserId ?? '',
  )
  const [origin, setOrigin] = useState(defaultVehicle?.baseLocation ?? '')
  const [destination, setDestination] = useState('')
  const [destinationPoint, setDestinationPoint] = useState<LocationPoint | null>(null)
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([])
  const [searchingDest, setSearchingDest] = useState(false)
  const [purpose, setPurpose] = useState<string>('Cast Pickup')
  const [sceneId, setSceneId] = useState<string | null>(null)
  const [sceneLabel, setSceneLabel] = useState('')
  const [odometerKm, setOdometerKm] = useState(
    defaultVehicle?.lastOdometer ? String(defaultVehicle.lastOdometer) : '',
  )
  const [coords, setCoords] = useState<{ latitude?: number; longitude?: number }>({})
  const [gpsStatusMsg, setGpsStatusMsg] = useState<string>('')
  const [detectingGps, setDetectingGps] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleDetectLocation = async () => {
    setDetectingGps(true)
    setGpsStatusMsg('Acquiring GPS fix...')
    try {
      const point = await getCurrentDeviceLocation()
      setCoords({ latitude: point.latitude, longitude: point.longitude })
      const resolved = await reverseGeocode(projectId, point)
      setOrigin(resolved)
      setGpsStatusMsg('GPS fixed & address resolved.')
    } catch (err) {
      setGpsStatusMsg(err instanceof Error ? err.message : 'GPS unavailable — enter start address manually.')
    } finally {
      setDetectingGps(false)
    }
  }

  useEffect(() => {
    const q = destination.trim()
    if (q.length < 2 || (destinationPoint?.address && q === destinationPoint.address)) {
      setSuggestions([])
      return
    }

    let cancelled = false
    setSearchingDest(true)
    const timer = window.setTimeout(() => {
      void searchDestinationSuggestions(projectId, q)
        .then((res) => {
          if (!cancelled) setSuggestions(res)
        })
        .catch(() => {
          if (!cancelled) setSuggestions([])
        })
        .finally(() => {
          if (!cancelled) setSearchingDest(false)
        })
    }, 280)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [destination, destinationPoint, projectId])

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!vehicleId) {
      setValidationError('Select a vehicle to dispatch.')
      return
    }
    if (!origin.trim() && (coords.latitude == null || coords.longitude == null)) {
      setValidationError('Provide a pickup address or detect GPS location first.')
      return
    }
    setValidationError(null)

    onSubmit({
      projectId,
      vehicleId,
      driverId: driverId || undefined,
      startLocation: {
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: origin.trim() || undefined,
      },
      destinationLocation: destinationPoint ?? undefined,
      origin: origin.trim() || undefined,
      destination: destination.trim() || undefined,
      purpose: purpose.trim() || undefined,
      sceneId: sceneId ?? null,
      sceneLabel: sceneLabel.trim() || null,
      odometerKm: odometerKm.trim() ? Number(odometerKm) : undefined,
    })
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Vehicle" required>
          <AppSelect
            value={vehicleId}
            onChange={(id) => {
              setVehicleId(id)
              const matched = vehicles.find((v) => v.id === id)
              if (!isDriver) setDriverId(matched?.assignedDriverUserId ?? '')
              setOdometerKm(matched?.lastOdometer ? String(matched.lastOdometer) : '')
              if (coords.latitude == null && origin === (vehicles.find((v) => v.id === vehicleId)?.baseLocation ?? '')) {
                setOrigin(matched?.baseLocation ?? '')
              }
            }}
            ariaLabel="Vehicle"
            options={vehicles.map((v) => ({
              value: v.id,
              label: `${v.name}${v.registrationNumber ? ` (${v.registrationNumber})` : ''}`,
            }))}
          />
        </AppFormField>

        {!isDriver ? (
          <AppFormField label="Driver">
            <AppSelect
              value={driverId}
              onChange={setDriverId}
              ariaLabel="Driver"
              options={[
                { value: '', label: 'Assigned or Self' },
                ...drivers.map((d) => ({ value: d.userId, label: d.fullName })),
              ]}
            />
          </AppFormField>
        ) : (
          <AppFormField label="Opening Odometer (km)">
            <input
              type="number"
              min={0}
              step="any"
              value={odometerKm}
              onChange={(e) => setOdometerKm(e.target.value)}
              placeholder="e.g., 42510"
              className={cn(FORM_INPUT, 'tabular-nums')}
            />
          </AppFormField>
        )}
      </div>

      <AppFormField label="Pickup / Origin Location" required>
        <div className="flex gap-2">
          <input
            type="text"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="Studio 4 / Airport Terminal 2"
            className={cn(FORM_INPUT, 'flex-1')}
          />
          <button
            type="button"
            disabled={detectingGps}
            onClick={() => void handleDetectLocation()}
            className={FORM_BTN_SECONDARY}
          >
            {detectingGps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MapPin className="h-3.5 w-3.5 text-[color:var(--app-accent)]" />
            )}
            <span>Detect</span>
          </button>
        </div>
        {gpsStatusMsg ? (
          <p className="mt-1 text-[11.5px] text-[color:var(--app-muted)]">{gpsStatusMsg}</p>
        ) : null}
      </AppFormField>

      <AppFormField label="Destination (Optional)">
        <div className="relative">
          <input
            type="text"
            value={destination}
            onChange={(e) => {
              setDestination(e.target.value)
              setDestinationPoint(null)
            }}
            placeholder="Search set, hotel, or drop address..."
            className={FORM_INPUT}
          />
          {searchingDest ? (
            <Loader2 className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-[color:var(--app-muted)]" />
          ) : null}
          {suggestions.length > 0 ? (
            <div className="mt-1 max-h-36 overflow-y-auto rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-1 shadow-xl settings-scrollbar">
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setDestination(s.label)
                    setDestinationPoint({
                      latitude: s.location.latitude,
                      longitude: s.location.longitude,
                      address: s.label,
                    })
                    setSuggestions([])
                  }}
                  className="block w-full rounded-md px-2.5 py-2 text-left text-[12px] text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)]"
                >
                  {s.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </AppFormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Trip Purpose">
          <AppSelect
            value={purpose}
            onChange={setPurpose}
            ariaLabel="Trip Purpose"
            options={TRIP_PURPOSE_PRESETS.map((p) => ({ value: p, label: p }))}
          />
        </AppFormField>

        {!isDriver ? (
          <AppFormField label="Opening Odometer (km)">
            <input
              type="number"
              min={0}
              step="any"
              value={odometerKm}
              onChange={(e) => setOdometerKm(e.target.value)}
              placeholder="e.g., 42510"
              className={cn(FORM_INPUT, 'tabular-nums')}
            />
          </AppFormField>
        ) : null}
      </div>

      <AppFormField label="Linked Scene" hint="Optional screenplay link">
        <SceneSelect
          projectId={projectId}
          value={sceneId}
          sceneLabel={sceneLabel}
          disabled={isSubmitting}
          placeholder="Select or enter scene..."
          onChange={(selection) => {
            setSceneId(selection.sceneId)
            setSceneLabel(selection.sceneLabel || selection.sceneNumber)
          }}
        />
      </AppFormField>

      {displayError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button type="submit" disabled={isSubmitting} className={FORM_BTN_PRIMARY}>
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Navigation className="h-3.5 w-3.5" />}
          <span>{isSubmitting ? 'Starting...' : 'Start Trip'}</span>
        </button>
      </div>
    </form>
  )
}

export function StartTripModal(props: {
  open: boolean
  projectId: string
  vehicles: Vehicle[]
  drivers: TransportDriver[]
  initialVehicle: Vehicle | null
  isDriver: boolean
  currentUserId: string
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: StartTripInput) => void
}) {
  return (
    <AppModal
      open={props.open}
      onClose={props.onClose}
      kicker="Dispatch & Tracking"
      title="Start Production Trip"
      subtitle="Live tracking starts by itself once the trip begins. Keep the app open on the driver's phone."
      maxWidthClassName="max-w-lg"
      isSubmitting={props.isSubmitting}
    >
      <StartTripModalInner
        key={`${props.initialVehicle?.id ?? 'default'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        vehicles={props.vehicles}
        drivers={props.drivers}
        initialVehicle={props.initialVehicle}
        isDriver={props.isDriver}
        currentUserId={props.currentUserId}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  End Trip Modal                                                            */
/* -------------------------------------------------------------------------- */

function EndTripModalInner({
  projectId,
  trip,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  projectId: string
  trip: TripUI | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: EndTripInput) => void
}) {
  const [destination, setDestination] = useState(trip?.destination ?? '')
  // Left for the driver to read off the dashboard. A filled-in guess would be submitted as if it were a reading.
  const [odometerKm, setOdometerKm] = useState('')
  const [remarks, setRemarks] = useState('')
  const [coords, setCoords] = useState<{ latitude?: number; longitude?: number }>({})
  const [detectingGps, setDetectingGps] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  if (!trip) return null

  const numericOdo = odometerKm.trim() ? Number(odometerKm) : NaN
  const computedDistance =
    trip.startOdometerKm != null && Number.isFinite(numericOdo)
      ? numericOdo - trip.startOdometerKm
      : null

  const handleDetectEnd = async () => {
    setDetectingGps(true)
    try {
      const point = await getCurrentDeviceLocation()
      setCoords({ latitude: point.latitude, longitude: point.longitude })
      const resolved = await reverseGeocode(projectId, point)
      setDestination(resolved)
      setValidationError(null)
    } catch (err) {
      setValidationError(`${err instanceof Error ? err.message : 'GPS is unavailable.'} You can type the address instead.`)
    } finally {
      setDetectingGps(false)
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!Number.isFinite(numericOdo) || numericOdo < 0) {
      setValidationError('Enter a valid closing odometer reading.')
      return
    }
    if (trip.startOdometerKm != null && numericOdo < trip.startOdometerKm) {
      setValidationError(`Closing odometer cannot be lower than start reading (${trip.startOdometerKm} km).`)
      return
    }
    if (!destination.trim() && (coords.latitude == null || coords.longitude == null)) {
      setValidationError('Enter final drop address or detect GPS location.')
      return
    }
    setValidationError(null)

    onSubmit({
      projectId,
      tripId: trip.id,
      odometerKm: numericOdo,
      destination: destination.trim() || undefined,
      remarks: remarks.trim() || undefined,
      endLocation: {
        latitude: coords.latitude,
        longitude: coords.longitude,
        address: destination.trim() || undefined,
      },
    })
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12.5px] text-[color:var(--app-text-secondary)]">
        <span className="font-medium text-[color:var(--app-text)]">{trip.vehicleName}</span> · From{' '}
        {trip.origin ?? 'Start Base'}
        {trip.startOdometerKm != null ? ` · Start Odo ${trip.startOdometerKm.toLocaleString()} km` : ''}
      </div>

      <AppFormField label="Drop / Wrap Location" required>
        <div className="flex gap-2">
          <input
            type="text"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="e.g., Film City Base"
            className={cn(FORM_INPUT, 'flex-1')}
          />
          <button
            type="button"
            disabled={detectingGps}
            onClick={() => void handleDetectEnd()}
            className={FORM_BTN_SECONDARY}
          >
            {detectingGps ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <MapPin className="h-3.5 w-3.5 text-[color:var(--app-accent)]" />
            )}
            <span>Detect</span>
          </button>
        </div>
      </AppFormField>

      <AppFormField label="Closing Odometer (km)" required>
        <input
          type="number"
          min={trip.startOdometerKm ?? 0}
          step="any"
          value={odometerKm}
          onChange={(e) => setOdometerKm(e.target.value)}
          placeholder={trip.startOdometerKm != null ? `Started at ${trip.startOdometerKm}` : 'e.g., 42548'}
          className={cn(FORM_INPUT, 'tabular-nums')}
          autoFocus
        />
      </AppFormField>

      {computedDistance != null && computedDistance >= 0 ? (
        <p className="text-[12px] tabular-nums text-[color:var(--app-text-secondary)]">
          Logged trip distance: <strong className="text-[color:var(--app-text)]">{computedDistance} km</strong>
        </p>
      ) : null}

      <AppFormField label="Wrap Remarks">
        <textarea
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          rows={2}
          placeholder="Tolls paid, traffic delay, overnight parking..."
          className={cn(FORM_TEXTAREA, 'min-h-[64px] py-2')}
        />
      </AppFormField>

      {displayError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button type="submit" disabled={isSubmitting} className={FORM_BTN_PRIMARY}>
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
          <span>{isSubmitting ? 'Completing...' : 'Complete Trip'}</span>
        </button>
      </div>
    </form>
  )
}

export function EndTripModal(props: {
  open: boolean
  projectId: string
  trip: TripUI | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: EndTripInput) => void
}) {
  return (
    <AppModal
      open={props.open && Boolean(props.trip)}
      onClose={props.onClose}
      kicker="Trip Wrap"
      title={props.trip ? `End Trip · ${props.trip.vehicleName}` : 'End Trip'}
      maxWidthClassName="max-w-md"
      isSubmitting={props.isSubmitting}
    >
      <EndTripModalInner
        key={`${props.trip?.id ?? 'none'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        trip={props.trip}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Log Fuel Modal (Canvas Preprocess + Receipt OCR + Mileage Guardrail)      */
/* -------------------------------------------------------------------------- */

function LogFuelModalInner({
  projectId,
  vehicles,
  trips,
  fuelLogs,
  initialVehicle,
  initialTrip,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: {
  projectId: string
  vehicles: Vehicle[]
  trips: TripUI[]
  fuelLogs: FuelLogUI[]
  initialVehicle: Vehicle | null
  initialTrip: TripUI | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: FuelLogInput) => void
}) {
  const defaultVehicle = initialVehicle ?? vehicles[0] ?? null
  const [vehicleId, setVehicleId] = useState(defaultVehicle?.id ?? '')
  const [tripId, setTripId] = useState(initialTrip?.id ?? '')
  const [fuelType, setFuelType] = useState('diesel')
  const [logDate, setLogDate] = useState(localDate())
  const latestFile = useRef<File | null>(null)
  const [liters, setLiters] = useState('')
  const [cost, setCost] = useState('')
  const [odometerReading, setOdometerReading] = useState('')
  const [notes, setNotes] = useState('')
  const [receiptImage, setReceiptImage] = useState<File | null>(null)
  const [odometerImage, setOdometerImage] = useState<File | null>(null)
  const [ocrStage, setOcrStage] = useState<'idle' | 'preprocessing' | 'scanning' | 'done'>('idle')
  const [ocrResult, setOcrResult] = useState<FuelReceiptOcrResult | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === vehicleId) ?? null,
    [vehicleId, vehicles],
  )
  const lastOdometer = selectedVehicle?.lastOdometer ?? 0

  const numOdo = odometerReading.trim() ? Number(odometerReading) : null
  const numLiters = liters.trim() ? Number(liters) : null
  const numCost = cost.trim() ? Number(cost) : null

  const odometerRollback =
    numOdo != null && Number.isFinite(numOdo) && lastOdometer > 0 && numOdo < lastOdometer

  // From fill to fill, as the server works it out. The last reading may come from a trip, not from a fill.
  const previousFillKm = Math.max(
    0,
    ...fuelLogs
      .filter((log) => log.vehicleId === vehicleId)
      .map((log) => log.odometerKm ?? 0)
      .filter((km) => numOdo != null && km <= numOdo),
  )
  const previewMileage =
    numOdo != null && numLiters != null && numLiters > 0 && previousFillKm > 0 && numOdo > previousFillKm
      ? Number(((numOdo - previousFillKm) / numLiters).toFixed(2))
      : null

  const abnormalMileage = previewMileage != null && (previewMileage < 3 || previewMileage > 35)

  const handleReceiptChange = async (file: File | null) => {
    latestFile.current = file
    setReceiptImage(file)
    setValidationError(null)
    setOcrResult(null)
    if (!file) {
      setOcrStage('idle')
      return
    }

    const res = await scanReceiptWithPreprocessing({
      projectId,
      file,
      manualCost: numCost ?? undefined,
      manualLiters: numLiters ?? undefined,
      onProgress: (stage) => latestFile.current === file && setOcrStage(stage),
    })
    // The photo was changed while this one was being read.
    if (latestFile.current !== file) return

    setOcrResult(res)
    // Auto-populate blank numeric/date inputs cleanly without wiping manual entries
    const { amount, liters: litres, date } = res
    if (amount != null) setCost((typed) => typed.trim() || String(amount))
    if (litres != null) setLiters((typed) => typed.trim() || String(litres))
    if (date && date <= localDate()) setLogDate(date)
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!vehicleId) {
      setValidationError('Select a vehicle.')
      return
    }
    if (!receiptImage) {
      setValidationError('Upload the fuel receipt image to continue.')
      return
    }
    if (!numLiters || !Number.isFinite(numLiters) || numLiters <= 0) {
      setValidationError('Enter a valid positive fuel quantity in liters.')
      return
    }
    if (odometerRollback) {
      setValidationError(
        `Odometer reading (${numOdo} km) cannot be lower than vehicle's last reading (${lastOdometer} km).`,
      )
      return
    }
    setValidationError(null)

    const amountMismatch =
      ocrResult?.amount != null &&
      numCost != null &&
      Math.abs(ocrResult.amount - numCost) > Math.max(1, numCost * 0.08)

    onSubmit({
      projectId,
      vehicleId,
      tripId: tripId || undefined,
      logDate,
      fuelType,
      liters: numLiters,
      cost: numCost != null && Number.isFinite(numCost) && numCost > 0 ? numCost : undefined,
      odometerKm: numOdo ?? undefined,
      odometerReading: numOdo != null ? Math.round(numOdo) : undefined,
      ocrStatus: !ocrResult
        ? 'pending'
        : ocrResult.status === 'unreadable'
          ? 'unreadable'
          : amountMismatch || ocrResult.status === 'mismatch'
            ? 'mismatch'
            : 'verified',
      ocrExtractedJson: ocrResult
        ? {
            amount: ocrResult.amount,
            liters: ocrResult.liters,
            date: ocrResult.date,
            confidence: ocrResult.confidence,
            rawSnippet: ocrResult.rawSnippet,
          }
        : null,
      notes: notes.trim() || undefined,
      receiptImage,
      odometerImage: odometerImage ?? undefined,
    })
  }

  const displayError = validationError ?? serverError
  const vehicleTrips = trips.filter((t) => !vehicleId || t.vehicleId === vehicleId).slice(0, 10)

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Vehicle" required hint={lastOdometer > 0 ? `Last: ${lastOdometer.toLocaleString()} km` : undefined}>
          <AppSelect
            value={vehicleId}
            onChange={(id) => {
              setVehicleId(id)
              setTripId('')
            }}
            ariaLabel="Vehicle"
            options={vehicles.map((v) => ({
              value: v.id,
              label: `${v.name}${v.registrationNumber ? ` (${v.registrationNumber})` : ''}`,
            }))}
          />
        </AppFormField>

        <AppFormField label="Linked Trip (Optional)">
          <AppSelect
            value={tripId}
            onChange={setTripId}
            ariaLabel="Linked Trip"
            options={[
              { value: '', label: 'General Fuel Refill' },
              ...vehicleTrips.map((t) => ({
                value: t.id,
                label: `${formatDate(t.startTime)} · ${t.origin ?? 'Trip'} (${t.status})`,
              })),
            ]}
          />
        </AppFormField>
      </div>

      {/* Receipt Dropzone w/ Live Canvas Preprocess + Tesseract Scan */}
      <AppFormField label="Fuel Pump Receipt" required hint="Auto-scanned for amount & liters">
        <FileUploadDropzone
          file={receiptImage}
          onChange={(file) => {
            void handleReceiptChange(file)
          }}
          maxSizeMb={8}
          helperText="Receipt photo up to 8 MB (PNG, JPG, WEBP) · enhanced automatically for blurry prints"
        />

        {ocrStage === 'preprocessing' || ocrStage === 'scanning' ? (
          <div className="mt-2 flex items-center gap-2 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12px] text-[color:var(--app-text-secondary)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--app-accent)]" />
            <span>
              {ocrStage === 'preprocessing'
                ? 'Enhancing receipt contrast...'
                : 'Scanning receipt values with OCR...'}
            </span>
          </div>
        ) : ocrResult ? (
          <div
            className={cn(
              'mt-2 flex flex-wrap items-center justify-between gap-2 border-l-2 px-3 py-2 text-[12px]',
              ocrResult.status === 'unreadable'
                ? 'border-warn-fill/80 bg-warn-fill/[0.06] text-[color:var(--app-text-secondary)]'
                : ocrResult.status === 'mismatch'
                  ? 'border-warn-fill bg-warn-fill/10 text-warn'
                  : 'border-emerald-500 bg-emerald-500/[0.06] text-emerald-700 dark:text-emerald-300',
            )}
          >
            <span className="flex items-center gap-1.5">
              <ScanText className="h-3.5 w-3.5 shrink-0" />
              {ocrResult.status === 'unreadable'
                ? 'Receipt text unclear — non-blocking, queued for manual audit.'
                : `OCR read: ${ocrResult.amount != null ? formatCurrency(ocrResult.amount) : '—'} · ${ocrResult.liters != null ? `${ocrResult.liters}L` : '—'}`}
            </span>
            <span className="text-[11px] uppercase tracking-wider opacity-80">{ocrResult.status}</span>
          </div>
        ) : null}
      </AppFormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <AppFormField label="Liters" required>
          <input
            type="number"
            min={0.1}
            step="0.01"
            value={liters}
            onChange={(e) => setLiters(e.target.value)}
            placeholder="e.g., 35.5"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>

        <AppFormField label="Total Cost">
          <input
            type="number"
            min={1}
            step="0.01"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            placeholder="e.g., 3420"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>

        <AppFormField label="Odometer (km)" hint="For mileage" error={odometerRollback ? `Must be >= ${lastOdometer}` : null}>
          <input
            type="number"
            min={0}
            step="any"
            value={odometerReading}
            onChange={(e) => setOdometerReading(e.target.value)}
            placeholder={lastOdometer > 0 ? String(lastOdometer + 150) : 'e.g., 42680'}
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>
      </div>

      {previewMileage != null ? (
        <div
          className={cn(
            'flex items-center justify-between border-l-2 px-3 py-2 text-[12px] tabular-nums',
            abnormalMileage
              ? 'border-warn-fill bg-warn-fill/10 text-warn'
              : 'border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] text-[color:var(--app-text-secondary)]',
          )}
        >
          <span>
            Computed Mileage: <strong className="text-[color:var(--app-text)]">{previewMileage} km/L</strong>
          </span>
          {abnormalMileage ? (
            <span className="text-[11px] font-medium uppercase">Outside 3–35 km/L norm</span>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Fuel Type">
          <AppSelect
            value={fuelType}
            onChange={setFuelType}
            ariaLabel="Fuel Type"
            options={[
              { value: 'diesel', label: 'Diesel' },
              { value: 'petrol', label: 'Petrol' },
              { value: 'cng', label: 'CNG' },
              { value: 'ev', label: 'EV Charge' },
            ]}
          />
        </AppFormField>

        <AppFormField label="Fill Date">
          <input
            type="date"
            value={logDate}
            max={localDate()}
            onChange={(e) => setLogDate(e.target.value)}
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      <AppFormField label="Odometer Dashboard Photo (Optional)">
        <FileUploadDropzone
          file={odometerImage}
          onChange={setOdometerImage}
          maxSizeMb={8}
          helperText="Optional meter photo for cross-checking mileage"
        />
      </AppFormField>

      <AppFormField label="Station / Notes">
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="IndianOil Highway Pump · full tank"
          className={FORM_INPUT}
        />
      </AppFormField>

      {displayError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button type="submit" disabled={isSubmitting || odometerRollback} className={FORM_BTN_PRIMARY}>
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Fuel className="h-3.5 w-3.5" />}
          <span>{isSubmitting ? 'Uploading...' : 'Submit Fuel Log'}</span>
        </button>
      </div>
    </form>
  )
}

export function LogFuelModal(props: {
  open: boolean
  projectId: string
  vehicles: Vehicle[]
  trips: TripUI[]
  fuelLogs: FuelLogUI[]
  initialVehicle: Vehicle | null
  initialTrip: TripUI | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (input: FuelLogInput) => void
}) {
  return (
    <AppModal
      open={props.open}
      onClose={props.onClose}
      kicker="Fuel & Expense"
      title="Log Fuel & Scan Receipt"
      subtitle="Receipt contrast is enhanced client-side before OCR extraction."
      maxWidthClassName="max-w-xl"
      isSubmitting={props.isSubmitting}
    >
      <LogFuelModalInner
        key={`${props.initialVehicle?.id ?? 'default'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        vehicles={props.vehicles}
        trips={props.trips}
        fuelLogs={props.fuelLogs}
        initialVehicle={props.initialVehicle}
        initialTrip={props.initialTrip}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Side-by-Side OCR Receipt Diff Inspector Modal                             */
/* -------------------------------------------------------------------------- */

function OcrDiffInspectorInner({
  projectId,
  log,
  canReview,
  isSubmitting,
  serverError,
  onReview,
}: {
  projectId: string
  log: FuelLogUI
  canReview: boolean
  isSubmitting: boolean
  serverError: string | null
  onReview: (id: string, input: ReviewFuelInput) => void
}) {
  const [zoom, setZoom] = useState<1 | 1.5 | 2>(1)
  const [photoTab, setPhotoTab] = useState<'receipt' | 'odometer'>('receipt')
  const [approvalNote, setApprovalNote] = useState(log.approvalNote ?? '')

  const activeImageUrl = photoTab === 'odometer' && log.odometerUrl ? log.odometerUrl : log.receiptUrl
  const extracted = log.ocrExtractedJson
  const amountDelta =
    log.cost != null && extracted?.amount != null ? log.cost - extracted.amount : null
  const litersDelta =
    extracted?.liters != null ? Number((log.liters - extracted.liters).toFixed(2)) : null

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Zoomable Receipt / Odometer Image Viewer */}
        <div className="flex flex-col space-y-2.5 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPhotoTab('receipt')}
                className={cn(
                  'h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors',
                  photoTab === 'receipt'
                    ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'border-[color:var(--app-border)] text-[color:var(--app-muted)]',
                )}
              >
                Receipt
              </button>
              {log.odometerUrl ? (
                <button
                  type="button"
                  onClick={() => setPhotoTab('odometer')}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors',
                    photoTab === 'odometer'
                      ? 'border-[color:var(--app-accent-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'border-[color:var(--app-border)] text-[color:var(--app-muted)]',
                  )}
                >
                  Odometer
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setZoom((z) => (z === 2 ? 1.5 : 1))}
                disabled={zoom === 1}
                aria-label="Zoom out"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] disabled:opacity-40"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[36px] text-center text-[11px] tabular-nums text-[color:var(--app-muted)]">
                {zoom}x
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => (z === 1 ? 1.5 : 2))}
                disabled={zoom === 2}
                aria-label="Zoom in"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] disabled:opacity-40"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              {activeImageUrl ? (
                <a
                  href={activeImageUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Open image in new tab"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
            </div>
          </div>

          <div className="h-[340px] overflow-auto rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-bg)] p-2 settings-scrollbar">
            {activeImageUrl ? (
              <img
                src={activeImageUrl}
                alt="Fuel audit proof"
                style={{ transform: `scale(${zoom})`, transformOrigin: 'top left' }}
                className="max-w-full rounded-lg transition-transform duration-150"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-[12.5px] text-[color:var(--app-muted)]">
                Image preview unavailable
              </div>
            )}
          </div>
        </div>

        {/* Right: Field-by-Field Diff & Fraud Audit */}
        <div className="flex flex-col justify-between space-y-4 lg:col-span-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[14px] font-semibold text-[color:var(--app-text)]">
                  {log.vehicleName}
                </p>
                <p className="text-[12px] text-[color:var(--app-muted)]">
                  Logged by {log.loggedByName ?? 'Driver'} · {formatDate(log.logDate)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <StatusBadge
                  variant={
                    log.ocrStatus === 'verified' || log.ocrStatus === 'overridden'
                      ? 'active'
                      : log.ocrStatus === 'mismatch'
                        ? 'flagged'
                        : 'warning'
                  }
                  label={`OCR: ${log.ocrStatus ?? 'pending'}`}
                />
                {log.fraudStatus !== 'NORMAL' ? (
                  <StatusBadge variant="flagged" label={log.fraudStatus} />
                ) : null}
              </div>
            </div>

            {log.anomalyFlags && log.anomalyFlags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 border-l-2 border-red-500 bg-red-500/10 px-3 py-2">
                {log.anomalyFlags.map((flag) => (
                  <span
                    key={flag}
                    className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-500 dark:text-red-400"
                  >
                    <AlertTriangle className="h-3 w-3" />
                    {flag.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
            ) : null}

            {/* Comparison Table */}
            <div className="overflow-hidden border-y border-[color:var(--app-border)]">
              <table className="w-full text-[12.5px]">
                <thead>
                  <tr className="border-b border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)] text-[10.5px] uppercase tracking-wider text-[color:var(--app-muted)]">
                    <th className="px-3 py-2 text-left font-medium">Field</th>
                    <th className="px-3 py-2 text-right font-medium">Driver</th>
                    <th className="px-3 py-2 text-right font-medium">OCR Read</th>
                    <th className="px-3 py-2 text-right font-medium">Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[color:var(--app-hairline)]">
                  <tr>
                    <td className="px-3 py-2.5 text-[color:var(--app-text-secondary)]">Amount</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums text-[color:var(--app-text)]">
                      {log.cost != null ? formatCurrency(log.cost) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[color:var(--app-muted)]">
                      {extracted?.amount != null ? formatCurrency(extracted.amount) : 'Unreadable'}
                    </td>
                    <td
                      className={cn(
                        'px-3 py-2.5 text-right font-medium tabular-nums',
                        amountDelta != null && Math.abs(amountDelta) > 10
                          ? 'text-red-500'
                          : 'text-[color:var(--app-muted)]',
                      )}
                    >
                      {amountDelta != null ? formatCurrency(amountDelta) : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 text-[color:var(--app-text-secondary)]">Volume (L)</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums text-[color:var(--app-text)]">
                      {log.liters} L
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[color:var(--app-muted)]">
                      {extracted?.liters != null ? `${extracted.liters} L` : 'Unreadable'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[color:var(--app-muted)]">
                      {litersDelta != null ? `${litersDelta} L` : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 text-[color:var(--app-text-secondary)]">Odometer</td>
                    <td className="px-3 py-2.5 text-right font-medium tabular-nums text-[color:var(--app-text)]">
                      {log.odometerReading ?? log.odometerKm ?? '—'} km
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[color:var(--app-muted)]">
                      {log.calculatedMileage ? `${log.calculatedMileage} km/L` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[color:var(--app-muted)]">
                      {log.calculatedMileage && (log.calculatedMileage < 3 || log.calculatedMileage > 35)
                        ? 'Outlier'
                        : 'Normal'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {extracted?.rawSnippet ? (
              <div className="border-l-2 border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[11.5px] text-[color:var(--app-muted)]">
                <p className="font-medium uppercase tracking-wider text-[10px]">OCR Raw Text</p>
                <p className="mt-1 line-clamp-3 font-mono">{extracted.rawSnippet}</p>
              </div>
            ) : null}

            <AppFormField label="Audit / Override Note">
              <input
                type="text"
                value={approvalNote}
                readOnly={!canReview}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder="Verified paper slip in hand / Flagged duplicate receipt..."
                className={FORM_INPUT}
              />
            </AppFormField>

            {serverError ? (
              <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
                {serverError}
              </div>
            ) : null}
          </div>

          {canReview ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[color:var(--app-hairline)] pt-3">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                onReview(log.id, {
                  projectId,
                  status: 'fraud',
                  auditStatus: 'fraud',
                  approvalNote: approvalNote.trim() || undefined,
                })
              }
              className={FORM_BTN_DANGER}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>Flag Fraud</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                onReview(log.id, {
                  projectId,
                  status: 'overridden',
                  auditStatus: 'overridden',
                  ocrStatus: 'overridden',
                  approvalNote: approvalNote.trim() || 'Manual override approved',
                })
              }
              className={FORM_BTN_SECONDARY}
            >
              <span>Approve Override</span>
            </button>

            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                onReview(log.id, {
                  projectId,
                  status: 'verified',
                  auditStatus: 'verified',
                  ocrStatus: 'verified',
                  approvalNote: approvalNote.trim() || undefined,
                })
              }
              className={FORM_BTN_PRIMARY}
            >
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
              <span>Approve Verified</span>
            </button>
          </div> : null}
        </div>
      </div>
    </div>
  )
}

export function OcrReceiptAuditModal({
  projectId,
  log,
  canReview,
  isSubmitting,
  serverError,
  onClose,
  onReview,
}: {
  projectId: string
  log: FuelLogUI | null
  canReview: boolean
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onReview: (id: string, input: ReviewFuelInput) => void
}) {
  return (
    <AppModal
      open={Boolean(log)}
      onClose={onClose}
      kicker="Receipt Diff Inspector"
      title={log ? `Audit Fuel Log · ${log.vehicleName}` : 'Audit Fuel Log'}
      subtitle="Compare uploaded receipt imagery directly against driver-submitted totals."
      maxWidthClassName="max-w-4xl"
      isSubmitting={isSubmitting}
    >
      {log ? (
        <OcrDiffInspectorInner
          key={log.id}
          projectId={projectId}
          log={log}
          canReview={canReview}
          isSubmitting={isSubmitting}
          serverError={serverError}
          onReview={onReview}
        />
      ) : null}
    </AppModal>
  )
}
