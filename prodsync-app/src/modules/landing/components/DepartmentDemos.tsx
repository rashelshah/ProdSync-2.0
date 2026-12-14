/** One real screen per department on sample data. Same rules as FeatureDemos: props in, local state only, no API. */
import { useState } from 'react'
import { OpenKpiStrip } from '@/components/shared/DepartmentCanvas'
import { PageHeader } from '@/components/shared/PageHeader'
import { showInfo } from '@/lib/toast'
import { RoomAllocationsTab } from '@/modules/accommodation/views/AccommodationWorkspaceTabs'
import { ActorsCallSheetsTab } from '@/modules/actors/components/ActorsWorkspaceTabs'
import { ArtPropsTab } from '@/modules/expenses/components/ArtWorkspaceTabs'
import { DailyMealBoardTab } from '@/modules/food-beverages/components/FoodBeveragesWorkspaceTabs'
import * as sample from '@/modules/landing/data/sampleDepartments'
import { BURN, BURN_KPIS, PROJECT, REPORT_DEPARTMENTS } from '@/modules/landing/data/sampleProject'
import { LocationPermissionsTab } from '@/modules/locations/components/LocationPermissionsTab'
import { BurnChart } from '@/modules/reports/components/BurnChart'
import { DepartmentBreakdown } from '@/modules/reports/components/DepartmentBreakdown'
import { WardrobeAccessoriesTab } from '@/modules/wardrobe/components/WardrobeWorkspaceTabs'

const needsProject = () => { showInfo('This is a sample project. Create your own to use this.', { id: 'landing-demo' }) }

/** No projectId: that keeps the schedule shift dialog, the one action here that calls the API, switched off. */
export function CastDemo() {
  return (
    <>
      <PageHeader eyebrow="Cast & Crowd" title="Actor & Juniors" />
      <ActorsCallSheetsTab projectName={PROJECT.name} groups={sample.CALL_SHEETS} canManageActors onCreateCallSheet={needsProject} />
    </>
  )
}

export function ArtDemo() {
  return (
    <>
      <PageHeader eyebrow="Art & Set Design" title="Art Department" />
      <ArtPropsTab props={sample.PROPS} canManagePropsAccess canRemoveProps={false} onOpenCreatePropModal={needsProject} onOpenEditPropModal={needsProject} onDeleteProp={needsProject} />
    </>
  )
}

export function WardrobeDemo() {
  const [items, setItems] = useState(sample.ACCESSORIES)
  return (
    <>
      <PageHeader eyebrow="Continuity & Wardrobe" title="Wardrobe & Makeup" />
      <WardrobeAccessoriesTab
        accessories={items}
        canManage
        togglingAccessoryId={null}
        onLogAccessory={needsProject}
        onToggleCustody={(item, status) => setItems(rows => rows.map(row => row.id === item.id ? { ...row, status, lastCheckinTime: new Date().toISOString() } : row))}
        onEditAccessory={needsProject}
      />
    </>
  )
}

export function LocationsDemo() {
  const readOnly = () => Promise.resolve(sample.PERMITS[0])
  return (
    <>
      <PageHeader eyebrow="LOCATION WORKSPACE" title="Old Harbour" />
      <LocationPermissionsTab
        projectId=""
        locationId="old-harbour"
        currency="INR"
        permissions={sample.PERMITS}
        documents={[]}
        canManage={false}
        isSavingPermission={false}
        isUploadingDoc={false}
        isDeletingPermission={false}
        onCreatePermission={readOnly}
        onUpdatePermission={readOnly}
        onDeletePermission={needsProject}
        onUploadDocument={readOnly}
      />
    </>
  )
}

export function StaysDemo() {
  const [stays, setStays] = useState(sample.STAYS)
  return (
    <>
      <PageHeader eyebrow="Crew Logistics" title="Accommodation & Travel" />
      <RoomAllocationsTab
        allocations={stays}
        hotels={[]}
        onAllocate={needsProject}
        onEdit={needsProject}
        onDelete={needsProject}
        onExtend={needsProject}
        onUpdateStatus={(stay, bookingStatus) => setStays(rows => rows.map(row => row.id === stay.id ? { ...row, bookingStatus } : row))}
        onDispatchVehicle={needsProject}
        isUpdatingId={null}
      />
    </>
  )
}

export function CateringDemo() {
  const [date, setDate] = useState(sample.TODAY)
  return (
    <>
      <PageHeader eyebrow="CATERING & MEAL OPS" title="Food & Beverages" />
      <DailyMealBoardTab
        projectId=""
        projectName={PROJECT.name}
        targetDate={date}
        todayIso={sample.TODAY}
        tomorrowIso={sample.TOMORROW}
        forecasts={sample.MEALS}
        canManage
        isAutoFilling={false}
        isCloningYesterday={false}
        onDateChange={setDate}
        onAutoFill={needsProject}
        onCloneYesterday={needsProject}
        onOpenQuickForecast={needsProject}
        onOpenLogServedFromForecast={needsProject}
      />
    </>
  )
}

export function ReportsDemo() {
  return (
    <>
      <PageHeader eyebrow="FINANCIAL & OPS INTELLIGENCE" title="Reports & Insights" />
      <OpenKpiStrip items={BURN_KPIS} />
      <div className="grid grid-cols-1 gap-6 pt-2 lg:grid-cols-2">
        <BurnChart data={BURN} currency="INR" timeframeLabel="All Time" />
        <DepartmentBreakdown departments={REPORT_DEPARTMENTS} totalBudget={PROJECT.budgetUSD} currency="INR" />
      </div>
    </>
  )
}
