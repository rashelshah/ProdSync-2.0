import { apiFetch, readApiJson } from '@/lib/api'
import type {
  AccommodationAlert,
  AccommodationHotel,
  BookingStatus,
  CreateAccommodationHotelInput,
  CreateHotelAllocationInput,
  DispatchVehicleInput,
  HotelAllocation,
  HotelReminder,
  TravelSyncItem,
  UpdateAccommodationHotelInput,
  UpdateHotelAllocationInput,
} from '@/modules/accommodation/types'

function withProjectId(projectId: string) {
  return `projectId=${encodeURIComponent(projectId)}`
}

export const accommodationService = {
  async getHotels(projectId: string): Promise<AccommodationHotel[]> {
    const response = await apiFetch(`/accommodation/hotels?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ hotels?: AccommodationHotel[]; items?: AccommodationHotel[] }>(response)
    return payload.items ?? payload.hotels ?? []
  },

  async createHotel(input: CreateAccommodationHotelInput): Promise<AccommodationHotel> {
    const response = await apiFetch('/accommodation/hotels', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ hotel: AccommodationHotel }>(response)
    return payload.hotel
  },

  async updateHotel(id: string, input: UpdateAccommodationHotelInput): Promise<AccommodationHotel> {
    const response = await apiFetch(`/accommodation/hotels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ hotel: AccommodationHotel }>(response)
    return payload.hotel
  },

  async getAllocations(projectId: string): Promise<HotelAllocation[]> {
    const response = await apiFetch(`/accommodation/allocations?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ allocations?: HotelAllocation[]; items?: HotelAllocation[] }>(response)
    return payload.items ?? payload.allocations ?? []
  },

  async createAllocation(input: CreateHotelAllocationInput): Promise<HotelAllocation> {
    const response = await apiFetch('/accommodation/allocations', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ allocation: HotelAllocation }>(response)
    return payload.allocation
  },

  async updateAllocation(id: string, input: UpdateHotelAllocationInput): Promise<HotelAllocation> {
    const response = await apiFetch(`/accommodation/allocations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ allocation: HotelAllocation }>(response)
    return payload.allocation
  },

  async updateAllocationStatus(
    id: string,
    input: { projectId: string; bookingStatus: BookingStatus; remarks?: string },
  ): Promise<HotelAllocation> {
    const response = await apiFetch(`/accommodation/allocations/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    const payload = await readApiJson<{ allocation: HotelAllocation }>(response)
    return payload.allocation
  },

  async dispatchVehicle(
    allocationId: string,
    input: DispatchVehicleInput,
  ): Promise<{
    allocation: HotelAllocation
    trip: { id: string; vehicle_id: string; origin: string | null; destination: string | null; status: string }
    vehicle: { id: string; name: string; registrationNumber: string | null }
  }> {
    const response = await apiFetch(`/accommodation/allocations/${encodeURIComponent(allocationId)}/dispatch-vehicle`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return readApiJson(response)
  },

  async deleteAllocation(projectId: string, id: string): Promise<void> {
    const response = await apiFetch(`/accommodation/allocations/${encodeURIComponent(id)}?${withProjectId(projectId)}`, {
      method: 'DELETE',
    })
    await readApiJson<{ ok: boolean }>(response)
  },

  async getReminders(projectId: string): Promise<HotelReminder[]> {
    const response = await apiFetch(`/accommodation/reminders?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ reminders: HotelReminder[] }>(response)
    return payload.reminders ?? []
  },

  async getTravelSync(projectId: string): Promise<TravelSyncItem[]> {
    const response = await apiFetch(`/accommodation/travel-sync?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ travel: TravelSyncItem[] }>(response)
    return payload.travel ?? []
  },

  async getAlerts(projectId: string): Promise<AccommodationAlert[]> {
    const response = await apiFetch(`/accommodation/alerts?${withProjectId(projectId)}`)
    const payload = await readApiJson<{ alerts: AccommodationAlert[] }>(response)
    return payload.alerts ?? []
  },
}
