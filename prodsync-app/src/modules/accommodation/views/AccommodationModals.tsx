import { useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Building2, Car, Check, Loader2, Plus, Search, Sparkles, Users } from 'lucide-react'
import { FormField as AppFormField, AppModal, ConfirmAppModal } from '@/components/shared/AppModal'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS as FORM_INPUT,
  FORM_SELECT_CLASS as FORM_SELECT,
  FORM_TEXTAREA_CLASS as FORM_TEXTAREA,
} from '@/components/shared/formClasses'
import type {
  AccommodationHotel,
  BookingStatus,
  CreateAccommodationHotelInput,
  CreateHotelAllocationInput,
  DispatchVehicleInput,
  HotelAllocation,
  OccupancyType,
  TravelSyncItem,
  UpdateAccommodationHotelInput,
  UpdateHotelAllocationInput,
} from '@/modules/accommodation/types'
import { transportService } from '@/services/transport.service'
import { cn, formatCurrency } from '@/utils'

const DEPARTMENT_PRESETS = [
  'Actors',
  'Direction',
  'Production',
  'Camera',
  'Lighting & Grip',
  'Art & Set',
  'Wardrobe & Makeup',
  'Sound',
  'Transport',
  'Food & Beverages',
  'Locations',
] as const

const BOOKING_STATUS_OPTIONS: Array<{ value: BookingStatus; label: string }> = [
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'checked_in', label: 'Checked In' },
  { value: 'checked_out', label: 'Checked Out' },
  { value: 'cancelled', label: 'Cancelled' },
]

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10)
}

function daysBetween(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0
  const start = new Date(`${startDate}T00:00:00Z`).getTime()
  const end = new Date(`${endDate}T00:00:00Z`).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0
  return Math.max(1, Math.round((end - start) / 86_400_000))
}

function datesOverlap(startA: string, endA: string, startB: string, endB: string) {
  return startA <= endB && startB <= endA
}

/* -------------------------------------------------------------------------- */
/*  Hotel Directory Add/Edit Modal                                            */
/* -------------------------------------------------------------------------- */

interface HotelModalProps {
  open: boolean
  projectId: string
  hotel: AccommodationHotel | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (payload: CreateAccommodationHotelInput | { id: string; input: UpdateAccommodationHotelInput }) => void
}

function HotelModalInner({
  projectId,
  hotel,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: Omit<HotelModalProps, 'open'>) {
  const [hotelName, setHotelName] = useState(hotel?.hotelName ?? '')
  const [city, setCity] = useState(hotel?.city ?? '')
  const [address, setAddress] = useState(hotel?.address ?? '')
  const [contactPerson, setContactPerson] = useState(hotel?.contactPerson ?? '')
  const [contactNumber, setContactNumber] = useState(hotel?.phone ?? hotel?.contactNumber ?? '')
  const [nightlyRate, setNightlyRate] = useState(
    hotel?.nightlyRate != null && hotel.nightlyRate > 0 ? String(hotel.nightlyRate) : '',
  )
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const cleanName = hotelName.trim()
    const cleanCity = city.trim()
    const cleanAddress = address.trim()
    if (!cleanName || !cleanCity || !cleanAddress) {
      setValidationError('Hotel name, city, and street address are required.')
      return
    }
    setValidationError(null)

    const rateNumber = nightlyRate.trim() ? Number(nightlyRate) : 0
    const cleanPhone = contactNumber.trim() || undefined
    const base = {
      projectId,
      hotelName: cleanName,
      city: cleanCity,
      address: cleanAddress,
      contactPerson: contactPerson.trim() || undefined,
      contactNumber: cleanPhone,
      phone: cleanPhone,
      nightlyRate: Number.isFinite(rateNumber) && rateNumber >= 0 ? rateNumber : 0,
    }

    if (hotel) {
      onSubmit({ id: hotel.id, input: base })
    } else {
      onSubmit(base)
    }
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <AppFormField label="Hotel Name" required>
        <input
          type="text"
          value={hotelName}
          onChange={(e) => setHotelName(e.target.value)}
          placeholder="e.g., Taj Santacruz"
          className={FORM_INPUT}
          autoFocus
        />
      </AppFormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="City" required>
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g., Mumbai"
            className={FORM_INPUT}
          />
        </AppFormField>

        <AppFormField label="Standard Nightly Rate" hint="Optional default tariff">
          <input
            type="number"
            min={0}
            step="100"
            value={nightlyRate}
            onChange={(e) => setNightlyRate(e.target.value)}
            placeholder="e.g., 4500"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>
      </div>

      <AppFormField label="Street Address" required>
        <input
          type="text"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Chhatrapati Shivaji International Airport Road, Santacruz East"
          className={FORM_INPUT}
        />
      </AppFormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Desk / Liaison Contact">
          <input
            type="text"
            value={contactPerson}
            onChange={(e) => setContactPerson(e.target.value)}
            placeholder="e.g., Vikram Nair"
            className={FORM_INPUT}
          />
        </AppFormField>

        <AppFormField label="Phone Number">
          <input
            type="tel"
            value={contactNumber}
            onChange={(e) => setContactNumber(e.target.value)}
            placeholder="+91 98200 11223"
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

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
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
          <span>{isSubmitting ? 'Saving...' : hotel ? 'Save Hotel' : 'Add Hotel'}</span>
        </button>
      </div>
    </form>
  )
}

export function HotelDirectoryModal(props: HotelModalProps) {
  return (
    <AppModal
      open={props.open}
      onClose={props.onClose}
      kicker="Hotel Directory"
      title={props.hotel ? `Edit ${props.hotel.hotelName}` : 'Add Partner Hotel'}
      subtitle="Directory hotels sync pickup addresses and default tariffs into room bookings."
      maxWidthClassName="max-w-lg"
      isSubmitting={props.isSubmitting}
    >
      <HotelModalInner
        key={`${props.hotel?.id ?? 'new'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        hotel={props.hotel}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Allocate / Edit Room Modal (Directory Combobox + Inline Create + Twin)    */
/* -------------------------------------------------------------------------- */

interface AllocateRoomModalProps {
  open: boolean
  projectId: string
  allocation: HotelAllocation | null
  hotels: AccommodationHotel[]
  allocations: HotelAllocation[]
  crewSuggestions?: string[]
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (
    payload: CreateHotelAllocationInput | { id: string; input: UpdateHotelAllocationInput },
  ) => void
}

function AllocateRoomModalInner({
  projectId,
  allocation,
  hotels,
  allocations,
  crewSuggestions = [],
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: Omit<AllocateRoomModalProps, 'open'>) {
  const today = todayIsoDate()
  const matchedInitialHotel =
    hotels.find(
      (h) =>
        (allocation?.hotelId && h.id === allocation.hotelId) ||
        (allocation?.hotelName && h.hotelName.toLowerCase() === allocation.hotelName.toLowerCase()),
    ) ?? hotels[0]

  const [personName, setPersonName] = useState(allocation?.personName ?? '')
  const [roleTitle, setRoleTitle] = useState(allocation?.roleTitle ?? '')
  const [department, setDepartment] = useState(allocation?.department ?? 'Actors')

  // Directory-backed hotel combobox + inline hotel builder state
  const [creatingInlineHotel, setCreatingInlineHotel] = useState(hotels.length === 0 && !allocation)
  const [hotelSearch, setHotelSearch] = useState('')
  const [hotelDropdownOpen, setHotelDropdownOpen] = useState(false)
  const [selectedHotelId, setSelectedHotelId] = useState<string>(
    allocation?.hotelId ?? matchedInitialHotel?.id ?? '',
  )
  const [hotelName, setHotelName] = useState(
    allocation?.hotelName ?? matchedInitialHotel?.hotelName ?? '',
  )
  const [inlineHotelCity, setInlineHotelCity] = useState('')
  const [inlineHotelAddress, setInlineHotelAddress] = useState('')
  const [inlineHotelPhone, setInlineHotelPhone] = useState('')

  const [roomNumber, setRoomNumber] = useState(allocation?.roomNumber ?? '')
  const [occupancyType, setOccupancyType] = useState<OccupancyType>(
    allocation?.occupancyType ?? 'single',
  )
  const [checkInDate, setCheckInDate] = useState(allocation?.checkInDate ?? today)
  const [checkOutDate, setCheckOutDate] = useState(allocation?.checkOutDate ?? today)
  const [nightlyRate, setNightlyRate] = useState(
    allocation?.nightlyRate != null
      ? String(allocation.nightlyRate)
      : matchedInitialHotel?.nightlyRate
        ? String(matchedInitialHotel.nightlyRate)
        : '',
  )
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(
    allocation?.bookingStatus ?? 'confirmed',
  )
  const [notes, setNotes] = useState(allocation?.notes ?? '')
  const [validationError, setValidationError] = useState<string | null>(null)

  const filteredHotels = useMemo(() => {
    const q = hotelSearch.trim().toLowerCase()
    if (!q) return hotels
    return hotels.filter((h) =>
      `${h.hotelName} ${h.city} ${h.address}`.toLowerCase().includes(q),
    )
  }, [hotels, hotelSearch])

  const roomConflictInfo = useMemo(() => {
    const targetHotel = hotelName.trim().toLowerCase()
    const targetRoom = roomNumber.trim().toLowerCase()
    if (!targetHotel || !targetRoom || !checkInDate || !checkOutDate) {
      return { blockingError: null as string | null, roommate: null as HotelAllocation | null }
    }

    const overlaps = allocations.filter(
      (item) =>
        item.id !== allocation?.id &&
        item.hotelName.trim().toLowerCase() === targetHotel &&
        item.roomNumber.trim().toLowerCase() === targetRoom &&
        ['confirmed', 'checked_in'].includes(item.bookingStatus) &&
        datesOverlap(checkInDate, checkOutDate, item.checkInDate, item.checkOutDate),
    )

    if (overlaps.length === 0) {
      return { blockingError: null, roommate: null }
    }

    const allTwin =
      occupancyType === 'twin' &&
      overlaps.every((item) => (item.occupancyType ?? 'single') === 'twin')

    if (allTwin && overlaps.length === 1) {
      return { blockingError: null, roommate: overlaps[0] }
    }

    if (allTwin && overlaps.length >= 2) {
      return {
        blockingError: `Twin room ${roomNumber} already has 2 guests assigned for overlapping dates.`,
        roommate: null,
      }
    }

    return {
      blockingError: `${overlaps[0]?.personName ?? 'Another guest'} is already assigned to Room ${roomNumber} for these dates.`,
      roommate: null,
    }
  }, [allocations, allocation?.id, checkInDate, checkOutDate, hotelName, occupancyType, roomNumber])

  const nightsCount = daysBetween(checkInDate, checkOutDate)
  const numericRate = nightlyRate.trim() ? Number(nightlyRate) : 0
  const estimatedStayCost = nightsCount > 0 && Number.isFinite(numericRate) ? nightsCount * numericRate : 0

  const handleSelectDirectoryHotel = (hotel: AccommodationHotel) => {
    setCreatingInlineHotel(false)
    setSelectedHotelId(hotel.id)
    setHotelName(hotel.hotelName)
    setHotelSearch('')
    setHotelDropdownOpen(false)
    if (!nightlyRate.trim() && hotel.nightlyRate && hotel.nightlyRate > 0) {
      setNightlyRate(String(hotel.nightlyRate))
    }
  }

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!personName.trim() || !hotelName.trim() || !roomNumber.trim()) {
      setValidationError('Guest name, hotel, and room number are required.')
      return
    }
    if (checkOutDate < checkInDate) {
      setValidationError('Check-out date cannot be earlier than check-in date.')
      return
    }
    if (roomConflictInfo.blockingError) {
      setValidationError(roomConflictInfo.blockingError)
      return
    }
    setValidationError(null)

    const rateVal = nightlyRate.trim() && Number.isFinite(Number(nightlyRate))
      ? Number(nightlyRate)
      : undefined

    const payload: CreateHotelAllocationInput = {
      projectId,
      hotelId: !creatingInlineHotel && selectedHotelId ? selectedHotelId : undefined,
      inlineHotel: creatingInlineHotel
        ? {
            hotelName: hotelName.trim(),
            city: inlineHotelCity.trim() || undefined,
            address: inlineHotelAddress.trim() || undefined,
            phone: inlineHotelPhone.trim() || undefined,
            contactNumber: inlineHotelPhone.trim() || undefined,
            nightlyRate: rateVal ?? 0,
          }
        : undefined,
      personName: personName.trim(),
      roleTitle: roleTitle.trim() || undefined,
      department: department.trim() || undefined,
      hotelName: hotelName.trim(),
      roomNumber: roomNumber.trim(),
      occupancyType,
      nightlyRate: rateVal,
      checkInDate,
      checkOutDate,
      bookingStatus,
      notes: notes.trim() || undefined,
    }

    if (allocation) {
      onSubmit({ id: allocation.id, input: payload })
    } else {
      onSubmit(payload)
    }
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Guest / Crew Name" required>
          <input
            type="text"
            list="accom-crew-suggestions"
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            placeholder="e.g., Arjun Mehta"
            className={FORM_INPUT}
            autoFocus
          />
          {crewSuggestions.length > 0 ? (
            <datalist id="accom-crew-suggestions">
              {crewSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          ) : null}
        </AppFormField>

        <AppFormField label="Role / Designation">
          <input
            type="text"
            value={roleTitle}
            onChange={(e) => setRoleTitle(e.target.value)}
            placeholder="e.g., Director of Photography"
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Department">
          <select
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
            className={FORM_SELECT}
          >
            {DEPARTMENT_PRESETS.map((dept) => (
              <option key={dept} value={dept}>
                {dept}
              </option>
            ))}
          </select>
        </AppFormField>

        <AppFormField label="Booking Status">
          <select
            value={bookingStatus}
            onChange={(e) => setBookingStatus(e.target.value as BookingStatus)}
            className={FORM_SELECT}
          >
            {BOOKING_STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </AppFormField>
      </div>

      {/* Directory-Backed Hotel Picker + Inline Creation */}
      <div className="space-y-2.5 border-y border-[color:var(--app-hairline)] py-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[color:var(--app-text-secondary)]">
            Hotel Selection <span className="text-[color:var(--app-accent)]">*</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setCreatingInlineHotel((curr) => !curr)
              setHotelDropdownOpen(false)
              if (!creatingInlineHotel) {
                setSelectedHotelId('')
                setHotelName('')
              } else if (hotels[0]) {
                handleSelectDirectoryHotel(hotels[0])
              }
            }}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-[color:var(--app-accent-soft-text)] hover:underline"
          >
            {creatingInlineHotel ? (
              <>
                <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Pick from directory ({hotels.length})</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Create new hotel</span>
              </>
            )}
          </button>
        </div>

        {!creatingInlineHotel ? (
          <div className="relative">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[color:var(--app-muted)]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="text"
                value={hotelDropdownOpen ? hotelSearch : hotelName}
                onFocus={() => {
                  setHotelDropdownOpen(true)
                  setHotelSearch('')
                }}
                onChange={(e) => {
                  setHotelDropdownOpen(true)
                  setHotelSearch(e.target.value)
                }}
                placeholder="Search directory hotels..."
                className={cn(FORM_INPUT, 'pl-8 pr-9')}
              />
              {hotelName ? (
                <Check
                  className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-[color:var(--app-accent-soft-text)]"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              ) : null}
            </div>

            {hotelDropdownOpen ? (
              <div className="mt-1.5 max-h-44 overflow-y-auto rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-1 shadow-xl settings-scrollbar">
                {filteredHotels.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingInlineHotel(true)
                      setHotelName(hotelSearch.trim())
                      setHotelDropdownOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] font-medium text-[color:var(--app-accent-soft-text)] hover:bg-[color:var(--app-surface-hover)]"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Add &ldquo;{hotelSearch.trim() || 'New Hotel'}&rdquo; to directory</span>
                  </button>
                ) : (
                  filteredHotels.map((hotel) => {
                    const isSelected = hotel.id === selectedHotelId
                    return (
                      <button
                        key={hotel.id}
                        type="button"
                        onClick={() => handleSelectDirectoryHotel(hotel)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[12.5px] transition-colors',
                          isSelected
                            ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                            : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)]',
                        )}
                      >
                        <span className="min-w-0 truncate">
                          <span className="font-medium">{hotel.hotelName}</span>
                          {hotel.city ? (
                            <span className="ml-1.5 text-[11.5px] text-[color:var(--app-muted)]">
                              · {hotel.city}
                            </span>
                          ) : null}
                        </span>
                        <span className="shrink-0 text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                          {hotel.nightlyRate && hotel.nightlyRate > 0
                            ? `${formatCurrency(hotel.nightlyRate)}/n`
                            : 'Directory'}
                        </span>
                      </button>
                    )
                  })
                )}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] p-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <AppFormField label="New Hotel Name" required>
                <input
                  type="text"
                  value={hotelName}
                  onChange={(e) => setHotelName(e.target.value)}
                  placeholder="e.g., Hyatt Centric"
                  className={FORM_INPUT}
                />
              </AppFormField>
              <AppFormField label="City">
                <input
                  type="text"
                  value={inlineHotelCity}
                  onChange={(e) => setInlineHotelCity(e.target.value)}
                  placeholder="e.g., Mumbai"
                  className={FORM_INPUT}
                />
              </AppFormField>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <AppFormField label="Hotel Phone">
                <input
                  type="tel"
                  value={inlineHotelPhone}
                  onChange={(e) => setInlineHotelPhone(e.target.value)}
                  placeholder="+91 98200 11223"
                  className={FORM_INPUT}
                />
              </AppFormField>
              <AppFormField label="Street Address">
                <input
                  type="text"
                  value={inlineHotelAddress}
                  onChange={(e) => setInlineHotelAddress(e.target.value)}
                  placeholder="Optional street address"
                  className={FORM_INPUT}
                />
              </AppFormField>
            </div>
          </div>
        )}
      </div>

      {/* Occupancy Type + Room Number + Rate */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <AppFormField label="Occupancy">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
            {(['single', 'twin', 'suite'] as const).map((type) => {
              const active = occupancyType === type
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setOccupancyType(type)}
                  className={cn(
                    'h-8 rounded-md text-[12px] font-medium capitalize transition-colors',
                    active
                      ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                      : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                  )}
                >
                  {type}
                </button>
              )
            })}
          </div>
        </AppFormField>

        <AppFormField label="Room Number" required>
          <input
            type="text"
            value={roomNumber}
            onChange={(e) => setRoomNumber(e.target.value)}
            placeholder="e.g., 402"
            className={FORM_INPUT}
          />
        </AppFormField>

        <AppFormField label="Nightly Rate">
          <input
            type="number"
            min={0}
            step="100"
            value={nightlyRate}
            onChange={(e) => setNightlyRate(e.target.value)}
            placeholder="e.g., 4500"
            className={cn(FORM_INPUT, 'tabular-nums')}
          />
        </AppFormField>
      </div>

      {roomConflictInfo.roommate ? (
        <div className="flex items-center gap-2 border-l-2 border-emerald-500 bg-emerald-500/[0.07] px-3 py-2 text-[12.5px] text-emerald-700 dark:text-emerald-300">
          <Users className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>
            Twin Room Sharing: Room {roomNumber} pairs with{' '}
            <strong>{roomConflictInfo.roommate.personName}</strong>.
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Check-In Date" required>
          <input
            type="date"
            value={checkInDate}
            onChange={(e) => setCheckInDate(e.target.value)}
            className={FORM_INPUT}
          />
        </AppFormField>
        <AppFormField label="Check-Out Date" required>
          <input
            type="date"
            value={checkOutDate}
            min={checkInDate}
            onChange={(e) => setCheckOutDate(e.target.value)}
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      <AppFormField label="Stay Notes">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Early check-in, breakfast included, quiet wing..."
          rows={2}
          className={cn(FORM_TEXTAREA, 'min-h-[68px] py-2')}
        />
      </AppFormField>

      {/* Tier-3 Live Stay Cost & Conflict Banner */}
      {nightsCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12px]">
          <span className="flex items-center gap-1.5 text-[color:var(--app-text-secondary)]">
            <Sparkles className="h-3.5 w-3.5 text-[color:var(--app-accent)]" strokeWidth={1.75} />
            <span>
              {nightsCount} {nightsCount === 1 ? 'night' : 'nights'} · {occupancyType} room
            </span>
          </span>
          <span className="font-semibold tabular-nums text-[color:var(--app-text)]">
            {estimatedStayCost > 0 ? `Est. ${formatCurrency(estimatedStayCost)}` : 'Tariff pending'}
          </span>
        </div>
      ) : null}

      {roomConflictInfo.blockingError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {roomConflictInfo.blockingError}
        </div>
      ) : null}

      {displayError && displayError !== roomConflictInfo.blockingError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting || Boolean(roomConflictInfo.blockingError)}
          className={FORM_BTN_PRIMARY}
        >
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
          <span>
            {isSubmitting ? 'Saving...' : allocation ? 'Save Allocation' : 'Allocate Room'}
          </span>
        </button>
      </div>
    </form>
  )
}

export function AllocateRoomModal(props: AllocateRoomModalProps) {
  return (
    <AppModal
      open={props.open}
      onClose={props.onClose}
      kicker="Room Allocation"
      title={props.allocation ? `Edit · ${props.allocation.personName}` : 'Allocate Room'}
      subtitle="Link a directory hotel, choose occupancy, and prevent room overbooking."
      maxWidthClassName="max-w-xl"
      isSubmitting={props.isSubmitting}
    >
      <AllocateRoomModalInner
        key={`${props.allocation?.id ?? 'new'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        allocation={props.allocation}
        hotels={props.hotels}
        allocations={props.allocations}
        crewSuggestions={props.crewSuggestions}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Extend Stay Modal                                                         */
/* -------------------------------------------------------------------------- */

interface ExtendStayModalProps {
  open: boolean
  projectId: string
  allocation: HotelAllocation | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (payload: { id: string; input: UpdateHotelAllocationInput }) => void
}

function ExtendStayModalInner({
  projectId,
  allocation,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: Omit<ExtendStayModalProps, 'open'>) {
  const [nextCheckout, setNextCheckout] = useState(allocation?.checkOutDate ?? todayIsoDate())
  const [extensionNotes, setExtensionNotes] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  if (!allocation) return null

  const extraDays =
    nextCheckout > allocation.checkOutDate ? daysBetween(allocation.checkOutDate, nextCheckout) : 0
  const extraCost =
    extraDays > 0 && allocation.nightlyRate ? extraDays * allocation.nightlyRate : 0

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (nextCheckout < allocation.checkInDate) {
      setValidationError('Extended checkout date cannot precede check-in.')
      return
    }
    setValidationError(null)
    const mergedNotes = [allocation.notes, 'Extended stay', extensionNotes.trim()]
      .filter(Boolean)
      .join(' · ')
    onSubmit({
      id: allocation.id,
      input: {
        projectId,
        checkOutDate: nextCheckout,
        notes: mergedNotes,
        bookingStatus:
          allocation.bookingStatus === 'cancelled' ? 'confirmed' : allocation.bookingStatus,
      },
    })
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12.5px] text-[color:var(--app-text-secondary)]">
        <span className="font-medium text-[color:var(--app-text)]">{allocation.personName}</span> ·{' '}
        {allocation.hotelName} Room {allocation.roomNumber} · Current checkout:{' '}
        <span className="tabular-nums">{allocation.checkOutDate}</span>
      </div>

      <AppFormField label="New Check-Out Date" required>
        <input
          type="date"
          value={nextCheckout}
          min={allocation.checkInDate}
          onChange={(e) => setNextCheckout(e.target.value)}
          className={FORM_INPUT}
          autoFocus
        />
      </AppFormField>

      {extraDays > 0 ? (
        <p className="text-[12px] tabular-nums text-[color:var(--app-text-secondary)]">
          +{extraDays} {extraDays === 1 ? 'night' : 'nights'}
          {extraCost > 0 ? ` · Est. +${formatCurrency(extraCost)}` : ''}
        </p>
      ) : null}

      <AppFormField label="Extension Reason / Approval Note">
        <textarea
          value={extensionNotes}
          onChange={(e) => setExtensionNotes(e.target.value)}
          placeholder="Night shoot extension, travel reschedule..."
          rows={2}
          className={cn(FORM_TEXTAREA, 'min-h-[68px] py-2')}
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
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
          <span>{isSubmitting ? 'Saving...' : 'Update Check-Out'}</span>
        </button>
      </div>
    </form>
  )
}

export function ExtendStayModal(props: ExtendStayModalProps) {
  return (
    <AppModal
      open={props.open && Boolean(props.allocation)}
      onClose={props.onClose}
      kicker="Stay Extension"
      title={props.allocation ? `Extend Stay · ${props.allocation.personName}` : 'Extend Stay'}
      maxWidthClassName="max-w-md"
      isSubmitting={props.isSubmitting}
    >
      <ExtendStayModalInner
        key={`${props.allocation?.id ?? 'none'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        allocation={props.allocation}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Dispatch Pickup Vehicle Modal                                             */
/* -------------------------------------------------------------------------- */

interface DispatchVehicleModalProps {
  open: boolean
  projectId: string
  target: {
    allocationId: string
    personName: string
    hotelName: string
    pickupLocation?: string | null
    dropLocation?: string | null
    callTime?: string | null
  } | null
  isSubmitting: boolean
  serverError: string | null
  onClose: () => void
  onSubmit: (allocationId: string, input: DispatchVehicleInput) => void
}

function DispatchVehicleModalInner({
  projectId,
  target,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: Omit<DispatchVehicleModalProps, 'open'>) {
  const { data: vehicles = [], isLoading: isLoadingVehicles } = useQuery({
    queryKey: ['transport-vehicles', projectId],
    queryFn: () => transportService.getVehicles(projectId),
    enabled: Boolean(projectId),
    staleTime: 15_000,
  })

  const sortedVehicles = useMemo(
    () =>
      [...vehicles]
        .filter((v) => v.status !== 'maintenance')
        .sort((a, b) => {
          if (a.status === 'idle' && b.status !== 'idle') return -1
          if (a.status !== 'idle' && b.status === 'idle') return 1
          return a.name.localeCompare(b.name)
        }),
    [vehicles],
  )

  const [vehicleId, setVehicleId] = useState('')
  const [pickupTime, setPickupTime] = useState(target?.callTime ?? '')
  const [origin, setOrigin] = useState(target?.pickupLocation ?? target?.hotelName ?? '')
  const [destination, setDestination] = useState(target?.dropLocation ?? '')
  const [notes, setNotes] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)

  const effectiveVehicleId = vehicleId || sortedVehicles[0]?.id || ''

  if (!target) return null

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!effectiveVehicleId) {
      setValidationError('Select an available vehicle to dispatch.')
      return
    }
    setValidationError(null)
    onSubmit(target.allocationId, {
      projectId,
      vehicleId: effectiveVehicleId,
      pickupTime: pickupTime.trim() || undefined,
      origin: origin.trim() || undefined,
      destination: destination.trim() || undefined,
      notes: notes.trim() || undefined,
    })
  }

  const displayError = validationError ?? serverError

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="border-l-2 border-[color:var(--app-accent)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12.5px] text-[color:var(--app-text-secondary)]">
        <span className="font-medium text-[color:var(--app-text)]">{target.personName}</span> ·{' '}
        {target.hotelName}
      </div>

      <AppFormField label="Select Fleet Vehicle" required>
        {isLoadingVehicles ? (
          <div className="flex h-9 items-center gap-2 rounded-lg border border-[color:var(--app-border)] px-3 text-[12.5px] text-[color:var(--app-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>Loading available fleet...</span>
          </div>
        ) : sortedVehicles.length === 0 ? (
          <div className="rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-3 py-2 text-[12.5px] text-[color:var(--app-muted)]">
            No vehicles available in Transport &amp; Logistics. Add a vehicle in Transport first.
          </div>
        ) : (
          <select
            value={effectiveVehicleId}
            onChange={(e) => setVehicleId(e.target.value)}
            className={FORM_SELECT}
          >
            {sortedVehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} {v.registrationNumber ? `(${v.registrationNumber})` : ''} ·{' '}
                {v.status === 'idle' ? 'Idle' : v.status}
                {v.assignedDriverName ? ` · ${v.assignedDriverName}` : ''}
              </option>
            ))}
          </select>
        )}
      </AppFormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Pickup Location">
          <input
            type="text"
            value={origin}
            onChange={(e) => setOrigin(e.target.value)}
            placeholder="Hotel lobby / airport gate"
            className={FORM_INPUT}
          />
        </AppFormField>
        <AppFormField label="Drop Location">
          <input
            type="text"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="Shoot base / studio"
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <AppFormField label="Pickup / Call Time">
          <input
            type="text"
            value={pickupTime}
            onChange={(e) => setPickupTime(e.target.value)}
            placeholder="e.g., 06:30 AM"
            className={FORM_INPUT}
          />
        </AppFormField>
        <AppFormField label="Driver Instructions">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Wait at North Gate"
            className={FORM_INPUT}
          />
        </AppFormField>
      </div>

      {displayError ? (
        <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] text-red-500 dark:text-red-400">
          {displayError}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2.5 pt-2">
        <button type="button" onClick={onClose} disabled={isSubmitting} className={FORM_BTN_SECONDARY}>
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting || sortedVehicles.length === 0}
          className={FORM_BTN_PRIMARY}
        >
          {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Car className="h-3.5 w-3.5" aria-hidden="true" />}
          <span>{isSubmitting ? 'Dispatching...' : 'Dispatch Vehicle'}</span>
        </button>
      </div>
    </form>
  )
}

export function DispatchVehicleModal(props: DispatchVehicleModalProps) {
  return (
    <AppModal
      open={props.open && Boolean(props.target)}
      onClose={props.onClose}
      kicker="Transport Sync"
      title={props.target ? `Dispatch Pickup · ${props.target.personName}` : 'Dispatch Vehicle'}
      subtitle="Creates a linked pickup trip in Transport & Logistics automatically."
      maxWidthClassName="max-w-lg"
      isSubmitting={props.isSubmitting}
    >
      <DispatchVehicleModalInner
        key={`${props.target?.allocationId ?? 'none'}-${props.open ? 'open' : 'closed'}`}
        projectId={props.projectId}
        target={props.target}
        isSubmitting={props.isSubmitting}
        serverError={props.serverError}
        onClose={props.onClose}
        onSubmit={props.onSubmit}
      />
    </AppModal>
  )
}

/* -------------------------------------------------------------------------- */
/*  Delete Confirmation Wrapper                                               */
/* -------------------------------------------------------------------------- */

export function DeleteAllocationConfirmModal({
  allocation,
  isSubmitting,
  errorMessage,
  onClose,
  onConfirm,
}: {
  allocation: HotelAllocation | null
  isSubmitting: boolean
  errorMessage?: string | null
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <ConfirmAppModal
      open={Boolean(allocation)}
      title="Remove Room Allocation"
      message={
        allocation
          ? `Remove ${allocation.personName}'s assignment from Room ${allocation.roomNumber} at ${allocation.hotelName}? Any open reminders for this stay will also be cleared.`
          : ''
      }
      confirmLabel="Remove Allocation"
      tone="danger"
      isSubmitting={isSubmitting}
      errorMessage={errorMessage}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  )
}

export type DispatchPickupTarget = NonNullable<DispatchVehicleModalProps['target']>
export type { TravelSyncItem }
