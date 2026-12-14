/** More of the same made-up production as sampleProject.ts, for the departments section. Nothing here is fetched or saved. */
import type { HotelAllocation } from '@/modules/accommodation/types'
import type { ActorCallSheetGroup } from '@/modules/actors/types'
import type { ArtProp } from '@/modules/expenses/types'
import type { FoodBeverageForecastRecord } from '@/modules/food-beverages/types'
import type { LocationPermissionRecord } from '@/modules/locations/types'
import type { WardrobeAccessoryItem } from '@/modules/wardrobe/types'

const projectId = ''
const now = new Date().toISOString()
/** Local calendar date, `offset` days from today. */
const day = (offset: number) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export const TODAY = day(0)
export const TOMORROW = day(1)

const CALLS: [offset: number, actorName: string, characterName: string, location: string, timeIn: string, timeOut: string, notes: string][] = [
  [0, 'Ananya Rao', 'Meera', 'Harbour Road', '06:30', '18:00', 'Scenes 24 and 25, wet look'],
  [0, 'Dev Malhotra', 'Inspector Rao', 'Harbour Road', '09:00', '18:00', 'Scene 31, stunt rehearsal first'],
  [0, 'Junior artists', 'Fish market crowd, 40', 'Harbour Road', '13:00', '22:00', 'Costumes from Wardrobe van'],
  [1, 'Ananya Rao', 'Meera', 'Old Harbour', '14:00', '02:00', 'Night shoot'],
]
export const CALL_SHEETS: ActorCallSheetGroup[] = [0, 1].map(offset => ({
  shootDate: day(offset),
  entries: CALLS.filter(call => call[0] === offset).map(([, actorName, characterName, location, timeIn, timeOut, notes], index) => ({
    id: `call-${offset}-${index}`, projectId, shootDate: day(offset), location, locationId: null, callType: 'standard', timeIn, timeOut, callTime: timeIn,
    actorName, characterName, assignments: [], notes, createdAt: now,
  })),
}))

const prop = (propName: string, category: string, sourcingType: ArtProp['sourcingType'], status: ArtProp['status'], vendorName: string | null, dueIn: number | null): ArtProp => ({
  id: propName, projectId, propName, category, sourcingType, status, vendorName, returnDueDate: dueIn === null ? null : day(dueIn), createdAt: now, isOverdue: dueIn !== null && dueIn < 0,
})
export const PROPS: ArtProp[] = [
  prop('Brass oil lamps, set of 6', 'set dressing', 'hired', 'in_use', 'Mylapore Antiques', 1),
  prop('Fishing nets and floats', 'set dressing', 'sourced', 'in_use', null, null),
  prop('1978 Ambassador', 'vehicle', 'hired', 'in_use', 'Retro Wheels', 4),
  prop('Rotary telephone', 'hand prop', 'hired', 'in_storage', 'Mylapore Antiques', -2),
  prop('Police wireless set', 'hand prop', 'hired', 'in_storage', 'Cine Props Co.', 6),
  prop('Market weighing scales', 'hand prop', 'sourced', 'in_storage', null, null),
]

const accessory = (itemName: string, category: WardrobeAccessoryItem['category'], assignedCharacter: string, status: WardrobeAccessoryItem['status']): WardrobeAccessoryItem => ({
  id: itemName, projectId, itemName, category, assignedCharacter, status, lastCheckinTime: null, createdAt: now,
})
export const ACCESSORIES: WardrobeAccessoryItem[] = [
  accessory('Temple necklace', 'jewellery', 'Meera', 'on_set'),
  accessory('Gold bangles, pair', 'jewellery', 'Meera', 'on_set'),
  accessory('Service wristwatch', 'accessory', 'Inspector Rao', 'in_use'),
  accessory('Jhumka earrings', 'jewellery', 'Amma', 'in_safe'),
  accessory('Silver anklets', 'jewellery', 'Meera', 'in_safe'),
  accessory('Wedding ring', 'jewellery', 'Amma', 'in_safe'),
]

const permit = (permissionType: LocationPermissionRecord['permissionType'], label: string, authorityName: string, status: LocationPermissionRecord['status'], daysRemaining: number | null, feeAmount: number): LocationPermissionRecord => ({
  id: label, locationId: 'old-harbour', permissionType, label, authorityName, authorityContact: null, status, issueDate: null,
  expiryDate: daysRemaining === null ? null : day(daysRemaining), daysRemaining, feeAmount, notes: null, createdAt: now, updatedAt: now, deletedAt: null, deletedBy: null,
})
export const PERMITS: LocationPermissionRecord[] = [
  permit('police_permission', 'Police Permission', 'Harbour police station', 'approved', 7, 5000),
  permit('corporation_approval', 'Corporation Approval', 'City corporation', 'approved', 41, 12000),
  permit('traffic_department', 'Traffic Clearance', 'Traffic department', 'submitted', null, 3500),
  permit('private_owner_agreement', 'Private Property Consent', 'Harbour trust', 'approved', 60, 40000),
  permit('fire_department', 'Fire Safety Clearance', 'Fire department', 'approved', 24, 2500),
  permit('custom', 'Drone Permission', 'Civil aviation office', 'pending', null, 0),
  permit('environmental_clearance', 'Environmental Clearance', 'Coastal zone authority', 'approved', 88, 8000),
]

const stay = (personName: string, roleTitle: string, department: string, hotelName: string, roomNumber: string, occupancyType: HotelAllocation['occupancyType'], bookingStatus: HotelAllocation['bookingStatus'], from: number, to: number): HotelAllocation => ({
  id: personName, projectId, personName, roleTitle, department, hotelName, roomNumber, occupancyType, bookingStatus, checkInDate: day(from), checkOutDate: day(to), notes: null, createdAt: now, updatedAt: now,
})
export const STAYS: HotelAllocation[] = [
  stay('Ananya Rao', 'Lead Artist', 'Cast', 'Seabreeze Residency', '501', 'suite', 'checked_in', -3, 9),
  stay('Vikram Shah', 'Director of Photography', 'Camera', 'Seabreeze Residency', '310', 'single', 'confirmed', 0, 12),
  stay('Arjun Das', 'Gaffer', 'Lighting', 'Harbour Inn', '204', 'twin', 'checked_in', -5, 6),
  stay('Joseph Raj', 'Grip', 'Camera', 'Harbour Inn', '204', 'twin', 'checked_in', -5, 6),
  stay('Leela Menon', 'Artist', 'Cast', 'Seabreeze Residency', '412', 'single', 'confirmed', 1, 4),
]

const meal = (department: string, mealPeriod: FoodBeverageForecastRecord['mealPeriod'], veg: number, nonVeg: number, jain: number, vendorName: string, offset = 0): FoodBeverageForecastRecord => ({
  id: `${offset}-${mealPeriod}-${department}`, projectId, forecastDate: day(offset), department, mealCount: veg + nonVeg + jain, expectedCrewCount: veg + nonVeg + jain,
  vegCount: veg, nonVegCount: nonVeg, eggCount: 0, jainCount: jain, veganCount: 0, medicalCount: 0, vendorName, vendorContactNumber: null, mealPeriod,
  isEstimated: offset > 0, status: offset > 0 ? 'estimated' : 'submitted', submittedBy: null, submittedByName: null, submittedAt: now, notes: null,
})
export const MEALS: FoodBeverageForecastRecord[] = [0, 1].flatMap(offset => [
  meal('production', 'breakfast', 62, 34, 0, 'Annapoorna Caterers', offset),
  meal('production', 'lunch', 58, 64, 4, 'Annapoorna Caterers', offset),
  meal('actors', 'lunch', 9, 5, 2, 'Green Leaf Kitchen', offset),
  meal('production', 'snacks', 70, 26, 0, 'Annapoorna Caterers', offset),
])
