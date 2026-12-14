import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BedDouble,
  Check,
  ExternalLink,
  Fuel,
  Hospital,
  Loader2,
  MapPin,
  Pin,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
} from 'lucide-react'
import { AppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { TablePagination } from '@/components/shared/TablePagination'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { EmptyState } from '@/components/system/SystemStates'
import { usePagination } from '@/hooks/usePagination'
import { showError, showSuccess, resolveErrorMessage } from '@/lib/toast'
import { accommodationService } from '@/services/accommodation.service'
import { locationsService } from '@/services/locations.service'
import { cn } from '@/utils'
import type {
  LocationAmenityRecord,
  LocationAmenityType,
  LocationRecord,
  NearbyAmenitySuggestion,
  NearbyHotelSuggestion,
  UpsertLocationAmenityInput,
} from '../types'
import { buildDirectionsUrl } from '../utils/exifGps'

type AmenityFilterCategory = 'all' | LocationAmenityType

const GOOGLE_MAPS_LINKS: Array<{
  id: LocationAmenityType
  label: string
  term: string
  icon: typeof Hospital
}> = [
  { id: 'hospital', label: 'Hospitals', term: 'hospital', icon: Hospital },
  { id: 'police_station', label: 'Police', term: 'police station', icon: Shield },
  { id: 'petrol_bunk', label: 'Fuel', term: 'petrol pump', icon: Fuel },
  { id: 'hotel', label: 'Hotels', term: 'hotel', icon: BedDouble },
]

function GoogleMapsQuickLinks({
  latitude,
  longitude,
}: {
  latitude: number | null | undefined
  longitude: number | null | undefined
}) {
  if (
    typeof latitude !== 'number' ||
    !Number.isFinite(latitude) ||
    typeof longitude !== 'number' ||
    !Number.isFinite(longitude)
  ) {
    return null
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[11px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
        Google Maps
      </span>
      {GOOGLE_MAPS_LINKS.map((item) => {
        const Icon = item.icon
        const href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${item.term} near ${latitude},${longitude}`,
        )}`
        return (
          <a
            key={item.id}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-2.5 text-[11.5px] font-medium text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-accent)] hover:text-[color:var(--app-accent-soft-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[color:var(--app-accent)]"
          >
            <Icon className="h-3 w-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{item.label}</span>
            <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" aria-hidden="true" />
          </a>
        )
      })}
    </div>
  )
}

const CATEGORY_META: Array<{
  type: LocationAmenityType
  label: string
  singular: string
  icon: typeof Hospital
}> = [
  { type: 'hospital', label: 'Hospitals', singular: 'Hospital', icon: Hospital },
  { type: 'police_station', label: 'Police', singular: 'Police Station', icon: Shield },
  { type: 'petrol_bunk', label: 'Fuel', singular: 'Fuel Station', icon: Fuel },
  { type: 'hotel', label: 'Hotels & Stays', singular: 'Hotel & Stay', icon: BedDouble },
]

interface MergedAmenityItem {
  key: string
  savedId?: string
  amenityType: LocationAmenityType
  name: string
  address: string
  phoneNumber: string | null
  distanceKm: number | null
  latitude: number | null
  longitude: number | null
  mapLink: string | null
  source: 'manual' | 'osm_overpass' | 'osm' | 'mapbox' | 'mapbox_fallback'
  pinnedToCallSheet: boolean
}

export function LocationAmenitiesTab({
  projectId,
  location,
  savedAmenities,
  nearbySuggestions,
  nearbyHotels,
  isDiscovering,
  canManage,
  isSavingAmenity,
  attribution,
  notice,
  onSaveAmenity,
  onTogglePinAmenity,
  onDeleteAmenity,
  onRefreshNearby,
}: {
  projectId: string
  location: LocationRecord
  savedAmenities: LocationAmenityRecord[]
  nearbySuggestions: NearbyAmenitySuggestion[]
  nearbyHotels: NearbyHotelSuggestion[]
  isDiscovering: boolean
  canManage: boolean
  isSavingAmenity: boolean
  attribution?: string
  notice?: string
  onSaveAmenity: (values: UpsertLocationAmenityInput) => Promise<unknown>
  onTogglePinAmenity: (amenityId: string, pinned: boolean) => Promise<unknown>
  onDeleteAmenity: (amenityId: string) => Promise<unknown>
  onRefreshNearby: () => void
}) {
  const queryClient = useQueryClient()
  const [category, setCategory] = useState<AmenityFilterCategory>('all')
  const [customModalOpen, setCustomModalOpen] = useState(false)
  const [customType, setCustomType] = useState<LocationAmenityType>('hospital')
  const [customName, setCustomName] = useState('')
  const [customAddress, setCustomAddress] = useState('')
  const [customPhone, setCustomPhone] = useState('')
  const [customDistance, setCustomDistance] = useState('')
  const [customPinned, setCustomPinned] = useState(false)
  const [addingHotelKey, setAddingHotelKey] = useState<string | null>(null)
  const [addedHotelsLocal, setAddedHotelsLocal] = useState<Set<string>>(() => new Set())

  const hotelsQ = useQuery({
    queryKey: ['hotels', projectId],
    queryFn: () => accommodationService.getHotels(projectId),
    enabled: Boolean(projectId),
    staleTime: 30_000,
  })

  const existingHotelNames = useMemo(() => {
    const names = new Set<string>()
    for (const h of hotelsQ.data ?? []) {
      names.add(h.hotelName.trim().toLowerCase())
    }
    for (const localName of addedHotelsLocal) {
      names.add(localName.trim().toLowerCase())
    }
    return names
  }, [addedHotelsLocal, hotelsQ.data])

  const mergedItems = useMemo<MergedAmenityItem[]>(() => {
    const byKey = new Map<string, MergedAmenityItem>()

    for (const item of savedAmenities) {
      const normalizedName = (item.name ?? 'Unnamed Spot').trim().toLowerCase()
      const key = `${item.amenityType}:${normalizedName}`
      byKey.set(key, {
        key: item.id,
        savedId: item.id,
        amenityType: item.amenityType,
        name: item.name ?? 'Saved Spot',
        address: item.address ?? 'Address not provided',
        phoneNumber: item.phoneNumber,
        distanceKm: item.distanceKm,
        latitude: item.latitude,
        longitude: item.longitude,
        mapLink: item.mapLink,
        source: item.source,
        pinnedToCallSheet: Boolean(item.pinnedToCallSheet),
      })
    }

    for (const item of nearbySuggestions) {
      const normalizedName = item.name.trim().toLowerCase()
      const key = `${item.amenityType}:${normalizedName}`
      if (byKey.has(key)) continue
      byKey.set(key, {
        key: `sug-${item.id}`,
        amenityType: item.amenityType,
        name: item.name,
        address: item.address,
        phoneNumber: item.phoneNumber,
        distanceKm: item.distanceKm,
        latitude: item.latitude,
        longitude: item.longitude,
        mapLink: item.mapLink,
        source: item.source ?? 'osm_overpass',
        pinnedToCallSheet: false,
      })
    }

    for (const hotel of nearbyHotels) {
      const normalizedName = hotel.name.trim().toLowerCase()
      const key = `hotel:${normalizedName}`
      if (byKey.has(key)) continue
      byKey.set(key, {
        key: `hot-${hotel.id}`,
        amenityType: 'hotel',
        name: hotel.name,
        address: hotel.address,
        phoneNumber: hotel.phoneNumber,
        distanceKm: hotel.distanceKm,
        latitude: hotel.latitude,
        longitude: hotel.longitude,
        mapLink: hotel.mapLink,
        source: hotel.source ?? 'osm_overpass',
        pinnedToCallSheet: false,
      })
    }

    return Array.from(byKey.values()).sort((a, b) => {
      if (a.pinnedToCallSheet !== b.pinnedToCallSheet) {
        return a.pinnedToCallSheet ? -1 : 1
      }
      return (a.distanceKm ?? 999) - (b.distanceKm ?? 999)
    })
  }, [nearbyHotels, nearbySuggestions, savedAmenities])

  const filteredCategoryItems = useMemo(
    () => (category === 'all' ? [] : mergedItems.filter((item) => item.amenityType === category)),
    [category, mergedItems],
  )

  const {
    page,
    pageSize,
    totalItems,
    paginatedItems,
    setPage,
    setPageSize,
  } = usePagination({
    items: filteredCategoryItems,
    defaultPageSize: 5,
    resetKey: category,
  })

  if (location.latitude == null || location.longitude == null) {
    return (
      <div className="py-12">
        <EmptyState
          icon="location_off"
          title="Coordinates required for nearby lookup"
          description="Pin GPS coordinates on this location to surface nearby hospitals, police stations, fuel pumps, and hotels."
        />
      </div>
    )
  }

  const handleTogglePin = async (item: MergedAmenityItem) => {
    if (!canManage) return
    if (item.savedId) {
      await onTogglePinAmenity(item.savedId, !item.pinnedToCallSheet)
      return
    }
    await onSaveAmenity({
      projectId,
      amenityType: item.amenityType,
      name: item.name,
      address: item.address,
      phoneNumber: item.phoneNumber,
      distanceKm: item.distanceKm ?? undefined,
      latitude: item.latitude ?? undefined,
      longitude: item.longitude ?? undefined,
      mapLink: item.mapLink,
      pinnedToCallSheet: true,
      source: item.source === 'mapbox_fallback' ? 'mapbox' : item.source,
    })
  }

  const handleAddToHotelDirectory = async (item: MergedAmenityItem) => {
    if (!canManage || existingHotelNames.has(item.name.trim().toLowerCase())) return
    setAddingHotelKey(item.key)
    try {
      await accommodationService.createHotel({
        projectId,
        hotelName: item.name,
        address: item.address,
        phone: item.phoneNumber ?? undefined,
        contactNumber: item.phoneNumber ?? undefined,
        latitude: item.latitude ?? undefined,
        longitude: item.longitude ?? undefined,
      })
      setAddedHotelsLocal((prev) => new Set(prev).add(item.name))
      await queryClient.invalidateQueries({ queryKey: ['hotels', projectId] })
      showSuccess(`${item.name} added to Accommodation Hotel Directory.`)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not add hotel to Accommodation directory.'))
    } finally {
      setAddingHotelKey(null)
    }
  }

  const handleCreateCustomSpot = async () => {
    if (!customName.trim()) return
    await onSaveAmenity({
      projectId,
      amenityType: customType,
      name: customName.trim(),
      address: customAddress.trim() || null,
      phoneNumber: customPhone.trim() || null,
      distanceKm: customDistance.trim() ? Math.max(0, Number(customDistance) || 0) : undefined,
      pinnedToCallSheet: customPinned,
      source: 'manual',
    })
    setCustomModalOpen(false)
    setCustomName('')
    setCustomAddress('')
    setCustomPhone('')
    setCustomDistance('')
    setCustomPinned(false)
  }

  const renderItemRow = (item: MergedAmenityItem) => {
    const directions = buildDirectionsUrl(item.latitude, item.longitude) ?? item.mapLink
    const isHotel = item.amenityType === 'hotel'
    const isInDirectory = isHotel && existingHotelNames.has(item.name.trim().toLowerCase())

    return (
      <div
        key={item.key}
        className="flex flex-col gap-2.5 border-b border-[color:var(--app-hairline)] py-3 transition-colors last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
              {item.name}
            </p>
            {item.pinnedToCallSheet ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[color:var(--app-accent-soft-text)]">
                <Pin className="h-2.5 w-2.5" />
                Call Sheet
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
            {item.address}
            {item.phoneNumber ? ` · ${item.phoneNumber}` : ''}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {item.distanceKm != null ? (
            <span className="mr-1 rounded-md border border-[color:var(--app-border)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
              {item.distanceKm.toFixed(1)} km
            </span>
          ) : null}

          {directions ? (
            <a
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Directions</span>
            </a>
          ) : null}

          {canManage ? (
            <button
              type="button"
              disabled={isSavingAmenity}
              onClick={() => void handleTogglePin(item)}
              className={cn(
                'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11.5px] font-medium transition-colors',
                item.pinnedToCallSheet
                  ? 'border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                  : 'border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
              )}
            >
              <Pin className="h-3 w-3" />
              <span>{item.pinnedToCallSheet ? 'Pinned' : 'Pin to Call Sheet'}</span>
            </button>
          ) : null}

          {isHotel && canManage ? (
            isInDirectory ? (
              <span className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/[0.08] px-2 text-[11px] font-medium text-emerald-600 dark:text-emerald-300">
                <Check className="h-3 w-3" />
                In Directory
              </span>
            ) : (
              <button
                type="button"
                disabled={addingHotelKey === item.key}
                onClick={() => void handleAddToHotelDirectory(item)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-2 text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)] transition-colors hover:brightness-110 disabled:opacity-55"
              >
                {addingHotelKey === item.key ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Plus className="h-3 w-3" />
                )}
                <span>Add to Hotel Directory</span>
              </button>
            )
          ) : null}

          {canManage && item.savedId && item.source === 'manual' ? (
            <button
              type="button"
              onClick={() => void onDeleteAmenity(item.savedId!)}
              aria-label={`Remove ${item.name}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-[color:var(--app-muted)] hover:border-red-500/30 hover:bg-[color:var(--app-danger-soft)] hover:text-red-500"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Category Switcher + Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
          <button
            type="button"
            onClick={() => setCategory('all')}
            className={cn(
              'h-7 shrink-0 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
              category === 'all'
                ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
            )}
          >
            All Categories
          </button>
          {CATEGORY_META.map((cat) => {
            const Icon = cat.icon
            const active = category === cat.type
            const count = mergedItems.filter((item) => item.amenityType === cat.type).length
            return (
              <button
                key={cat.type}
                type="button"
                onClick={() => setCategory(cat.type)}
                className={cn(
                  'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  active
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{cat.label}</span>
                <span className="text-[10.5px] tabular-nums opacity-75">{count}</span>
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isDiscovering}
            onClick={() => {
              locationsService.clearNearbyCaches(projectId, {
                id: location.id,
                latitude: location.latitude ?? undefined,
                longitude: location.longitude ?? undefined,
              })
              onRefreshNearby()
            }}
            className={cn(FORM_BTN_SECONDARY, 'h-8 px-3 text-xs')}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', isDiscovering && 'animate-spin')} />
            <span>Refresh Lookup</span>
          </button>

          {canManage ? (
            <button
              type="button"
              onClick={() => {
                setCustomType(category === 'all' ? 'hospital' : category)
                setCustomModalOpen(true)
              }}
              className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-xs')}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Custom Spot</span>
            </button>
          ) : null}
        </div>
      </div>

      <GoogleMapsQuickLinks
        latitude={location.latitude}
        longitude={location.longitude}
      />

      {/* Category View */}
      {category === 'all' ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
          {CATEGORY_META.map((cat) => {
            const Icon = cat.icon
            const catItems = mergedItems.filter((item) => item.amenityType === cat.type)
            const topThree = catItems.slice(0, 3)

            return (
              <div key={cat.type} className="min-w-0 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon className="h-4 w-4 text-[color:var(--app-accent)]" strokeWidth={1.75} />
                    <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
                      {cat.label}
                    </h3>
                  </div>
                  {catItems.length > 3 ? (
                    <button
                      type="button"
                      onClick={() => setCategory(cat.type)}
                      className="text-[11.5px] font-medium text-[color:var(--app-accent-soft-text)] hover:underline"
                    >
                      View all ({catItems.length})
                    </button>
                  ) : null}
                </div>
                <TaperedDivider />

                {topThree.length === 0 ? (
                  <p className="py-4 text-[12.5px] text-[color:var(--app-muted)]">
                    {isDiscovering
                      ? `Searching nearby ${cat.label.toLowerCase()}...`
                      : `No nearby ${cat.label.toLowerCase()} surfaced automatically.`}
                  </p>
                ) : (
                  <div>{topThree.map((item) => renderItemRow(item))}</div>
                )}
              </div>
            )
          })}
        </div>
      ) : filteredCategoryItems.length === 0 ? (
        <div className="py-10 text-center">
          <MapPin className="mx-auto h-6 w-6 text-[color:var(--app-muted)]" />
          <p className="mt-2 text-sm font-medium text-[color:var(--app-text)]">
            No spots found for this category
          </p>
          <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">
            Add a verified contact manually for production call sheets.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div>{paginatedItems.map((item) => renderItemRow(item))}</div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={totalItems}
            onPageChange={setPage}
            onPageSizeChange={(next) => {
              setPageSize(next)
              setPage(1)
            }}
            itemLabel="spots"
          />
        </div>
      )}

      {notice ? (
        <div className="border-l-2 border-amber-500/70 bg-amber-500/[0.06] px-3 py-2 text-[12px] text-amber-700 dark:text-amber-300">
          {notice}
        </div>
      ) : null}

      <p className="pt-1 text-right text-[11px] text-[color:var(--app-muted)]">
        {attribution || 'Data © OpenStreetMap contributors'}
      </p>

      {/* Add Custom Spot Modal */}
      <AppModal
        open={customModalOpen}
        onClose={() => !isSavingAmenity && setCustomModalOpen(false)}
        kicker="NEARBY AMENITIES"
        title="Add Nearby Emergency or Stay Spot"
        subtitle="Log verified emergency contacts or crew accommodation near the location."
        isSubmitting={isSavingAmenity}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCustomModalOpen(false)}
              disabled={isSavingAmenity}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSavingAmenity || !customName.trim()}
              onClick={() => void handleCreateCustomSpot()}
              className={FORM_BTN_PRIMARY}
            >
              {isSavingAmenity ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>{isSavingAmenity ? 'Saving...' : 'Save Spot'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Category" required>
            <AppSelect
              value={customType}
              disabled={isSavingAmenity}
              ariaLabel="Amenity category"
              onChange={(v) => setCustomType(v as LocationAmenityType)}
              options={CATEGORY_META.map((c) => ({ value: c.type, label: c.singular }))}
            />
          </FormField>

          <FormField label="Spot Name" required>
            <input
              type="text"
              value={customName}
              disabled={isSavingAmenity}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g., Kokilaben Dhirubhai Ambani Hospital"
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Address">
            <input
              type="text"
              value={customAddress}
              disabled={isSavingAmenity}
              onChange={(e) => setCustomAddress(e.target.value)}
              placeholder="Street, area, landmark"
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Emergency / Desk Phone">
              <input
                type="text"
                value={customPhone}
                disabled={isSavingAmenity}
                onChange={(e) => setCustomPhone(e.target.value)}
                placeholder="+91 ..."
                className={FORM_INPUT_CLASS}
              />
            </FormField>

            <FormField label="Distance (km)">
              <input
                type="number"
                step="0.1"
                min="0"
                value={customDistance}
                disabled={isSavingAmenity}
                onChange={(e) => setCustomDistance(e.target.value)}
                placeholder="e.g., 1.8"
                className={cn(FORM_INPUT_CLASS, 'tabular-nums')}
              />
            </FormField>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-[color:var(--app-text)]">
            <input
              type="checkbox"
              checked={customPinned}
              disabled={isSavingAmenity}
              onChange={(e) => setCustomPinned(e.target.checked)}
              className="h-4 w-4 rounded accent-[color:var(--app-accent)]"
            />
            <span>Pin directly to Location Call Sheet</span>
          </label>
        </div>
      </AppModal>
    </div>
  )
}
