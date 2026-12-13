import type { OpenKpiItem } from '@/components/shared/DepartmentCanvas'
import type { LiveVehicleLocation, Vehicle } from '@/modules/transport/types'
import { formatCurrency } from '@/utils'

export function buildTransportKpiItems({
  vehicles,
  liveLocations,
  tripsToday,
  totalDistanceKm,
  fuelCost,
  pendingOcrCount,
  alertsCount,
  inTransit,
  idleVehicles,
  maintenanceVehicles,
}: {
  vehicles: Vehicle[]
  liveLocations: LiveVehicleLocation[]
  tripsToday: number
  totalDistanceKm: number
  fuelCost: number
  pendingOcrCount: number
  alertsCount: number
  inTransit: number
  idleVehicles: number
  maintenanceVehicles: number
}): OpenKpiItem[] {
  const gpsLiveCount = liveLocations.filter((l) => l.isActiveTrip || l.gpsStatus === 'live').length
  const gpsStaticCount = liveLocations.filter((l) => !l.isActiveTrip && l.gpsStatus === 'static').length
  const gpsStaleCount = liveLocations.filter((l) => l.gpsStatus === 'stale').length

  return [
    {
      id: 'fleet',
      label: 'Fleet Capacity',
      value: String(vehicles.length),
      subtext: `${inTransit} in transit · ${idleVehicles} idle${maintenanceVehicles > 0 ? ` · ${maintenanceVehicles} maint` : ''}`,
    },
    {
      id: 'trips',
      label: 'Active & Daily Trips',
      value: String(inTransit),
      subtext: `${tripsToday} trips today · ${Math.round(totalDistanceKm)} km`,
    },
    {
      id: 'gps',
      label: 'GPS Presence',
      value: String(gpsLiveCount + gpsStaticCount),
      subtext: `${gpsLiveCount} live · ${gpsStaticCount} static${gpsStaleCount > 0 ? ` · ${gpsStaleCount} stale` : ''}`,
      tone: gpsStaleCount > 0 ? 'warning' : 'default',
    },
    {
      id: 'fuel',
      label: 'Fuel & Audit Queue',
      value: formatCurrency(fuelCost),
      subtext: `${pendingOcrCount} pending OCR · ${alertsCount} alerts`,
      tone: alertsCount > 0 ? 'warning' : 'default',
    },
  ]
}
