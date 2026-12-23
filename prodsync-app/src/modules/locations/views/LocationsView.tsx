import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clapperboard,
  FileCheck2,
  FolderOpen,
  History,
  Images,
  LayoutDashboard,
  MapPin,
  MoveRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { ConfirmAppModal } from '@/components/shared/AppModal'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
} from '@/components/shared/formClasses'
import { ErrorState, PageLoader } from '@/components/system/SystemStates'
import { isProducerUser } from '@/features/auth/role-capabilities'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { formatPageEighths, formatSceneShortCode } from '@/modules/screenplay/types'
import { locationsService } from '@/services/locations.service'
import { screenplayService } from '@/services/screenplay.service'
import type {
  CreateLocationCommentInput,
  CreateLocationInput,
  CreateLocationPermissionInput,
  CreateLocationTimelineInput,
  LocationRecord,
  PaginatedLocationDocuments,
  PaginatedLocationMedia,
  UpdateLocationInput,
  UpsertLocationAmenityInput,
} from '../types'
import {
  CreateLocationModal,
  type LocationCreateMode,
} from '../components/CreateLocationModal'
import { LocationAmenitiesTab } from '../components/LocationAmenitiesTab'
import { LocationDocumentsTab } from '../components/LocationDocumentsTab'
import { LocationHistoryDrawer } from '../components/LocationHistoryDrawer'
import {
  LocationOverviewTab,
  type LocationDetailTabId,
} from '../components/LocationOverviewTab'
import { LocationPermissionsTab } from '../components/LocationPermissionsTab'
import { LocationScoutingTab } from '../components/LocationScoutingTab'
import { LocationsPlayCardGrid } from '../components/LocationsPlayCardGrid'

function parseLocationTab(value: string | null): LocationDetailTabId {
  if (
    value === 'scouting' ||
    value === 'permissions' ||
    value === 'amenities' ||
    value === 'documents'
  ) {
    return value
  }
  return 'overview'
}

export function LocationsView() {
  const queryClient = useQueryClient()
  const projectUser = useProjectUser()
  const {
    activeProjectId,
    activeProject,
    isLoadingProjectContext,
    isErrorProjectContext,
  } = useResolvedProjectContext()
  const [searchParams, setSearchParams] = useSearchParams()

  const selectedLocationId = searchParams.get('locationId')
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const rawTab = searchParams.get('tab')
  const activeTab = parseLocationTab(rawTab)

  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [createInitialMode, setCreateInitialMode] = useState<LocationCreateMode>('capture')
  const [editingLocation, setEditingLocation] = useState<LocationRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<LocationRecord | null>(null)
  const [historyDrawerOverride, setHistoryDrawerOverride] = useState<boolean | null>(null)
  const historyDrawerOpen = historyDrawerOverride ?? rawTab === 'timeline'

  const canManage = Boolean(
    isProducerUser(projectUser) || projectUser?.projectRoleTitle === 'Production Manager',
  )
  const canUploadMedia = Boolean(projectUser)
  const canComment = Boolean(projectUser)
  const currency = activeProject?.currency ?? 'INR'

  const locationsQuery = useQuery({
    queryKey: ['locations', activeProjectId, 'all'],
    queryFn: () =>
      locationsService.getLocations(activeProjectId!, {
        page: 1,
        pageSize: 100,
      }),
    enabled: Boolean(activeProjectId),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  })

  const detailQuery = useQuery({
    queryKey: ['location-detail', activeProjectId, selectedLocationId],
    queryFn: () => locationsService.getLocation(activeProjectId!, selectedLocationId!),
    enabled: Boolean(activeProjectId && selectedLocationId),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  })

  const mediaQuery = useQuery<PaginatedLocationMedia>({
    queryKey: ['location-media', activeProjectId, selectedLocationId],
    queryFn: () => locationsService.getMedia(activeProjectId!, selectedLocationId!, 1, 100),
    enabled: Boolean(activeProjectId && selectedLocationId),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  })

  const documentsQuery = useQuery<PaginatedLocationDocuments>({
    queryKey: ['location-documents', activeProjectId, selectedLocationId],
    queryFn: () => locationsService.getDocuments(activeProjectId!, selectedLocationId!, 1, 100),
    enabled: Boolean(activeProjectId && selectedLocationId),
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  })

  const selectedLocation = detailQuery.data?.location ?? null

  const [nearbyForceRefresh, setNearbyForceRefresh] = useState(false)

  const nearbyOverpassQuery = useQuery({
    queryKey: [
      'location-nearby-overpass',
      activeProjectId,
      selectedLocationId,
      selectedLocation?.latitude,
      selectedLocation?.longitude,
      nearbyForceRefresh,
    ],
    queryFn: () =>
      locationsService.getLocationNearbyOverpassAmenities(activeProjectId!, selectedLocationId!, {
        refresh: nearbyForceRefresh,
      }),
    enabled: Boolean(
      activeProjectId &&
        selectedLocationId &&
        activeTab === 'amenities' &&
        selectedLocation?.latitude != null &&
        selectedLocation?.longitude != null,
    ),
    staleTime: 30 * 60 * 1000,
  })

  const invalidateLocationData = async (locationId?: string | null) => {
    const targetLocId = locationId ?? selectedLocationId
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['locations', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['location-detail', activeProjectId, targetLocId] }),
      queryClient.invalidateQueries({ queryKey: ['location-media', activeProjectId, targetLocId] }),
      queryClient.invalidateQueries({ queryKey: ['location-documents', activeProjectId, targetLocId] }),
      queryClient.invalidateQueries({ queryKey: ['locations-dashboard', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['locations-reports', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['activity', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['alerts', activeProjectId] }),
      queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', activeProjectId] }),
    ])
  }

  const createLocationMutation = useMutation({
    mutationFn: async (payload: {
      values: CreateLocationInput
      imageFile?: File | null
      imageLatitude?: number
      imageLongitude?: number
      imageNotes?: string
    }) => {
      const created = await locationsService.createLocation(payload.values)
      if (payload.imageFile) {
        const uploaded = await locationsService.uploadMedia(
          created.location.id,
          {
            projectId: payload.values.projectId,
            notes: payload.imageNotes,
            latitude: payload.imageLatitude,
            longitude: payload.imageLongitude,
            uploadTime: new Date().toISOString(),
          },
          payload.imageFile,
        )
        await locationsService.updateLocation(created.location.id, {
          projectId: payload.values.projectId,
          coverMediaId: uploaded.id,
        })
      }
      return created
    },
    onSuccess: async (result) => {
      await invalidateLocationData(result.location.id)
      setCreateModalOpen(false)
      setEditingLocation(null)
      setSearchParams((params) => {
        params.set('locationId', result.location.id)
        params.set('tab', 'overview')
        return params
      })
      showSuccess('Location created.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not create location.')),
  })

  const updateLocationMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: UpdateLocationInput }) =>
      locationsService.updateLocation(id, values),
    onSuccess: async (result) => {
      await invalidateLocationData(result.location.id)
      setCreateModalOpen(false)
      setEditingLocation(null)
      showSuccess('Location updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not update location.')),
  })

  const deleteLocationMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) =>
      locationsService.deleteLocation(projectId, id),
    onSuccess: async () => {
      const deletedId = deleteTarget?.id
      await invalidateLocationData(deletedId)
      setDeleteTarget(null)
      if (selectedLocationId === deletedId) {
        setSearchParams((params) => {
          params.delete('locationId')
          params.delete('tab')
          return params
        })
      }
      showSuccess('Location deleted.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not delete location.')),
  })

  const uploadMediaMutation = useMutation({
    mutationFn: (payload: {
      locationId: string
      projectId: string
      file?: File
      files?: File[]
      notes?: string
      latitude?: number
      longitude?: number
    }) => {
      const target = payload.files && payload.files.length > 0 ? payload.files : payload.file!
      return locationsService.uploadMedia(
        payload.locationId,
        {
          projectId: payload.projectId,
          notes: payload.notes,
          latitude: payload.latitude,
          longitude: payload.longitude,
          uploadTime: new Date().toISOString(),
        },
        target,
      )
    },
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Recce media uploaded.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not upload media.')),
  })

  const deleteMediaMutation = useMutation({
    mutationFn: (mediaId: string) =>
      locationsService.deleteMedia(activeProjectId!, selectedLocationId!, mediaId),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Media removed.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not remove media.')),
  })

  const uploadDocumentMutation = useMutation({
    mutationFn: (payload: {
      locationId: string
      projectId: string
      file: File
      category: string
      permissionId?: string
      notes?: string
    }) =>
      locationsService.uploadDocument(
        payload.locationId,
        {
          projectId: payload.projectId,
          category: payload.category,
          permissionId: payload.permissionId,
          notes: payload.notes,
        },
        payload.file,
      ),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Document uploaded.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not upload document.')),
  })

  const deleteDocumentMutation = useMutation({
    mutationFn: (documentId: string) =>
      locationsService.deleteDocument(activeProjectId!, selectedLocationId!, documentId),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Document deleted.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not delete document.')),
  })

  const createPermissionMutation = useMutation({
    mutationFn: (values: CreateLocationPermissionInput) =>
      locationsService.createPermission(selectedLocationId!, values),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Permit updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not save permit.')),
  })

  const updatePermissionMutation = useMutation({
    mutationFn: ({
      permissionId,
      values,
    }: {
      permissionId: string
      values: Partial<CreateLocationPermissionInput> & { projectId: string }
    }) => locationsService.updatePermission(selectedLocationId!, permissionId, values),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Permit updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not update permit.')),
  })

  const deletePermissionMutation = useMutation({
    mutationFn: (permissionId: string) =>
      locationsService.deletePermission(activeProjectId!, selectedLocationId!, permissionId),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Permit deleted.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not delete permit.')),
  })

  const upsertAmenityMutation = useMutation({
    mutationFn: (values: UpsertLocationAmenityInput) =>
      locationsService.upsertAmenity(selectedLocationId!, values),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Nearby spot saved.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not save spot.')),
  })

  const togglePinAmenityMutation = useMutation({
    mutationFn: ({ amenityId, pinned }: { amenityId: string; pinned: boolean }) =>
      locationsService.updateAmenity(selectedLocationId!, amenityId, {
        projectId: activeProjectId!,
        pinnedToCallSheet: pinned,
      }),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Call sheet pin updated.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not update call sheet pin.')),
  })

  const deleteAmenityMutation = useMutation({
    mutationFn: (amenityId: string) =>
      locationsService.deleteAmenity(activeProjectId!, selectedLocationId!, amenityId),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Custom spot removed.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not remove spot.')),
  })

  const createTimelineMutation = useMutation({
    mutationFn: (values: CreateLocationTimelineInput) =>
      locationsService.createTimeline(selectedLocationId!, values),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Milestone logged.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not add milestone.')),
  })

  const createCommentMutation = useMutation({
    mutationFn: (values: CreateLocationCommentInput) =>
      locationsService.createComment(selectedLocationId!, values),
    onSuccess: async () => {
      await invalidateLocationData()
      showSuccess('Note posted.')
    },
    onError: (err) => showError(resolveErrorMessage(err, 'Could not add note.')),
  })

  const mediaCount = mediaQuery.data?.pagination.total ?? selectedLocation?.metrics.mediaCount ?? 0
  const documentCount = documentsQuery.data?.pagination.total ?? selectedLocation?.metrics.documentCount ?? 0
  const activePermissionsCount =
    detailQuery.data?.permissions.filter((p) => !p.deletedAt).length ??
    selectedLocation?.metrics.permissionCount ??
    0

  const detailTabs = useMemo(
    () => [
      { id: 'overview' as const, label: 'Overview', icon: LayoutDashboard },
      { id: 'scouting' as const, label: 'Scouting Gallery', icon: Images, count: mediaCount },
      { id: 'permissions' as const, label: 'Permissions', icon: FileCheck2, count: activePermissionsCount },
      { id: 'amenities' as const, label: 'Nearby Amenities', icon: MapPin },
      { id: 'documents' as const, label: 'Documents', icon: FolderOpen, count: documentCount },
    ],
    [activePermissionsCount, documentCount, mediaCount],
  )

  const locations = useMemo(() => locationsQuery.data?.data ?? [], [locationsQuery.data?.data])
  const filteredLocations = useMemo(
    () =>
      urlSceneId
        ? locations.filter(
            loc => loc.sceneId === urlSceneId || (loc.sceneIds?.includes(urlSceneId) ?? false),
          )
        : locations,
    [locations, urlSceneId],
  )

  const screenplayScenesQuery = useQuery({
    queryKey: ['screenplay-scenes', activeProjectId ?? 'none'],
    queryFn: () => screenplayService.listScenes(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 60_000,
    retry: 1,
  })

  const screenplayScenes = useMemo(
    () => (screenplayScenesQuery.data?.scenes ?? []).filter(s => s.status !== 'omitted'),
    [screenplayScenesQuery.data?.scenes],
  )

  const { scriptLocationsSummary, companyMoveNotice, reshootHoldLocations } = useMemo(() => {
    const ordered = [...screenplayScenes].sort((a, b) => a.sortOrder - b.sortOrder)
    const currentWorking = ordered.find(s => s.status === 'in_progress') ?? null
    const upNextCandidates = ordered.filter(
      s => s.id !== currentWorking?.id && s.status !== 'wrapped',
    )
    const upNext = currentWorking
      ? upNextCandidates.find(s => s.sortOrder > currentWorking.sortOrder) ?? upNextCandidates[0] ?? null
      : upNextCandidates[0] ?? null

    let companyMove: string | null = null
    if (currentWorking && upNext) {
      const locA = (currentWorking.locationName ?? currentWorking.slugline).trim().toUpperCase()
      const locB = (upNext.locationName ?? upNext.slugline).trim().toUpperCase()
      if (locA && locB && locA !== locB) {
        companyMove = `Upcoming company move: ${formatSceneShortCode(upNext.sceneNumber)} moves to ${upNext.slugline}`
      }
    }

    const reshootSceneIds = new Set(ordered.filter(s => s.status === 'reshoot').map(s => s.id))
    const reshootVenues = locations.filter(
      loc =>
        (loc.sceneId && reshootSceneIds.has(loc.sceneId))
        || (loc.sceneIds?.some(sid => reshootSceneIds.has(sid)) ?? false),
    )

    const groups = new Map<
      string,
      {
        key: string
        label: string
        intExt: Set<string>
        sceneIds: string[]
        sceneCodes: string[]
        totalEighths: number
        dayCount: number
        nightCount: number
        hasReshoot: boolean
      }
    >()

    for (const scene of ordered) {
      const rawLoc = (scene.locationName ?? scene.slugline).trim()
      const normKey = rawLoc.toUpperCase()
      if (!normKey) continue
      const existing = groups.get(normKey) ?? {
        key: normKey,
        label: rawLoc,
        intExt: new Set<string>(),
        sceneIds: [],
        sceneCodes: [],
        totalEighths: 0,
        dayCount: 0,
        nightCount: 0,
        hasReshoot: false,
      }
      if (scene.intExt && scene.intExt !== 'UNKNOWN') existing.intExt.add(scene.intExt)
      existing.sceneIds.push(scene.id)
      existing.sceneCodes.push(formatSceneShortCode(scene.sceneNumber))
      existing.totalEighths += Math.max(1, scene.pageEighths)
      const tod = (scene.timeOfDay ?? '').toUpperCase()
      if (tod.includes('NIGHT') || tod.includes('DUSK') || tod.includes('EVENING')) {
        existing.nightCount += 1
      } else {
        existing.dayCount += 1
      }
      if (scene.status === 'reshoot') existing.hasReshoot = true
      groups.set(normKey, existing)
    }

    const summary = Array.from(groups.values()).map(group => {
      const matchedVenue = locations.find(
        loc =>
          (loc.sceneId && group.sceneIds.includes(loc.sceneId))
          || (loc.sceneIds?.some(sid => group.sceneIds.includes(sid)) ?? false)
          || loc.name.trim().toUpperCase() === group.key,
      )
      return {
        ...group,
        intExtLabel: Array.from(group.intExt).join('/') || 'LOC',
        matchedVenue: matchedVenue ?? null,
      }
    })

    return {
      scriptLocationsSummary: summary,
      companyMoveNotice: companyMove,
      reshootHoldLocations: reshootVenues,
    }
  }, [locations, screenplayScenes])

  if (isLoadingProjectContext || !activeProjectId) {
    return <PageLoader open message="Loading locations workspace..." />
  }

  if (isErrorProjectContext) {
    return <ErrorState message="Unable to load the current project." />
  }

  const openCreateModal = (mode: LocationCreateMode = 'capture') => {
    setEditingLocation(null)
    setCreateInitialMode(mode)
    setCreateModalOpen(true)
  }

  const openEditModal = (loc: LocationRecord) => {
    setEditingLocation(loc)
    setCreateModalOpen(true)
  }

  const navigateToLocation = (locationId: string, tab: LocationDetailTabId = 'overview') => {
    setSearchParams((params) => {
      params.set('locationId', locationId)
      params.set('tab', tab)
      return params
    })
  }

  const handleBackToIndex = () => {
    setSearchParams((params) => {
      params.delete('locationId')
      params.delete('tab')
      return params
    })
  }

  return (
    <div className="page-shell page-shell-narrow">
      {!selectedLocationId ? (
        <>
          <PageHeader
            eyebrow="SCOUTING & CLEARANCES"
            title="Locations"
            subtitle="Scout locations, track authority permits, and coordinate on-set readiness."
            actions={
              canManage ? (
                <button
                  type="button"
                  onClick={() => openCreateModal('capture')}
                  className={FORM_BTN_PRIMARY}
                >
                  <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  <span>Add Location</span>
                </button>
              ) : null
            }
          />

          <TaperedDivider />

          <ScreenplayFilterBanner
            projectId={activeProjectId}
            sceneId={urlSceneId}
            fromScreenplay={fromScreenplay}
            matchCount={filteredLocations.length}
            entityLabel="locations"
            onClearSceneFilter={() => {
              const next = new URLSearchParams(searchParams)
              next.delete('scene')
              next.delete('from')
              setSearchParams(next, { replace: true })
            }}
          />

          {(companyMoveNotice || reshootHoldLocations.length > 0) ? (
            <div className="space-y-2 py-2">
              {companyMoveNotice ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-amber-500 bg-amber-500/[0.06] px-3.5 py-2 text-[12.5px] text-[color:var(--app-text)]">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <MoveRight className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                    <span>{companyMoveNotice}</span>
                  </span>
                  <Link
                    to={`/projects/${activeProjectId}/screenplay?tab=timeline`}
                    className="text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                  >
                    View Timeline
                  </Link>
                </div>
              ) : null}
              {reshootHoldLocations.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-l-orange-500 bg-orange-500/[0.06] px-3.5 py-2 text-[12.5px] text-[color:var(--app-text)]">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-500" aria-hidden="true" />
                    <span>
                      Reshoot flagged · Hold venue:{' '}
                      {reshootHoldLocations.map(loc => loc.name).join(', ')}
                    </span>
                  </span>
                </div>
              ) : null}
            </div>
          ) : null}

          {!urlSceneId && scriptLocationsSummary.length > 0 ? (
            <section className="space-y-2.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-[color:var(--app-muted)]">
                  <Clapperboard className="h-3.5 w-3.5 text-[color:var(--app-accent)]" aria-hidden="true" />
                  <span>Script Locations Summary ({scriptLocationsSummary.length})</span>
                </span>
                <span className="text-[11.5px] text-[color:var(--app-muted)]">
                  {scriptLocationsSummary.filter(item => item.matchedVenue).length} of {scriptLocationsSummary.length} scouted
                </span>
              </div>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {scriptLocationsSummary.slice(0, 6).map(item => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-2 px-1 py-2 text-[12px] transition-colors hover:bg-[color:var(--app-surface-hover)]"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="rounded bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[color:var(--app-text-secondary)]">
                        {item.intExtLabel}
                      </span>
                      <span className="truncate font-medium text-[color:var(--app-text)]">
                        {item.label}
                      </span>
                      <span className="text-[11px] text-[color:var(--app-muted)]">
                        {item.sceneIds.length} {item.sceneIds.length === 1 ? 'scene' : 'scenes'} · {formatPageEighths(item.totalEighths)} · {item.dayCount} Day / {item.nightCount} Night
                      </span>
                      {item.hasReshoot ? (
                        <span className="rounded bg-orange-500/15 px-1.5 py-0.5 text-[10.5px] font-medium text-orange-600 dark:text-orange-400">
                          Reshoot · Hold
                        </span>
                      ) : null}
                    </div>
                    <div className="shrink-0">
                      {item.matchedVenue ? (
                        <button
                          type="button"
                          onClick={() => navigateToLocation(item.matchedVenue!.id, 'overview')}
                          className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-emerald-600 transition-colors hover:underline dark:text-emerald-400"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>{item.matchedVenue.name}</span>
                        </button>
                      ) : canManage ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLocation(null)
                            setCreateInitialMode('capture')
                            setCreateModalOpen(true)
                          }}
                          className="cursor-pointer text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                        >
                          Scout Venue
                        </button>
                      ) : (
                        <span className="text-[11px] text-[color:var(--app-muted)]">Unassigned</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <TaperedDivider />
            </section>
          ) : null}

          {locationsQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-64 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]"
                />
              ))}
            </div>
          ) : locationsQuery.isError ? (
            <ErrorState message="Failed to load project locations." />
          ) : (
            <LocationsPlayCardGrid
              locations={filteredLocations}
              canManage={canManage}
              onSelectLocation={(id) => navigateToLocation(id, 'overview')}
              onCreateLocation={() => openCreateModal('capture')}
              onEditLocation={openEditModal}
              onDeleteLocation={setDeleteTarget}
            />
          )}
        </>
      ) : (
        <>
          {/* Detail Header + Breadcrumb */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleBackToIndex}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[color:var(--app-muted)] transition-colors hover:text-[color:var(--app-text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>All Locations</span>
            </button>

            <PageHeader
              eyebrow="LOCATION WORKSPACE"
              title={selectedLocation?.name ?? 'Loading location...'}
              subtitle={selectedLocation?.address ?? ''}
              actions={
                selectedLocation ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setHistoryDrawerOverride(true)}
                      className={FORM_BTN_SECONDARY}
                    >
                      <History className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>History</span>
                    </button>
                    {canManage ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(selectedLocation)}
                          className={FORM_BTN_SECONDARY}
                        >
                          <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(selectedLocation)}
                          aria-label={`Delete ${selectedLocation.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:border-red-500/40 hover:bg-[color:var(--app-danger-soft)] hover:text-red-500"
                        >
                          <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </>
                ) : null
              }
            />
          </div>

          {/* 5-Tab Workspace Navigation */}
          <ModuleTabs
            tabs={detailTabs}
            activeTab={activeTab}
            onChange={(tab) => navigateToLocation(selectedLocationId, tab)}
            ariaLabel="Location detail sections"
            idPrefix="location-detail"
          />

          {/* Active Tab Workspace */}
          {detailQuery.isLoading || !detailQuery.data || !selectedLocation ? (
            <div className="space-y-4 py-6">
              <div className="h-48 animate-pulse rounded-xl bg-[color:var(--app-surface-recessed)]" />
            </div>
          ) : detailQuery.isError ? (
            <ErrorState message="Could not load location details." />
          ) : (
            <div
              id={`location-detail-panel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`location-detail-tab-${activeTab}`}
            >
              {activeTab === 'overview' && (
                <LocationOverviewTab
                  detail={detailQuery.data}
                  currency={currency}
                  mediaCount={mediaCount}
                  documentCount={documentCount}
                  onNavigateTab={(tab) => navigateToLocation(selectedLocationId, tab)}
                  onOpenHistory={() => setHistoryDrawerOverride(true)}
                />
              )}

              {activeTab === 'scouting' && (
                <LocationScoutingTab
                  projectId={activeProjectId}
                  locationId={selectedLocationId}
                  coverMediaId={selectedLocation.coverMediaId}
                  mediaItems={mediaQuery.data?.data ?? []}
                  isLoading={mediaQuery.isLoading}
                  canUpload={canUploadMedia}
                  canManage={canManage}
                  isUploading={uploadMediaMutation.isPending}
                  isDeleting={deleteMediaMutation.isPending}
                  isSettingCover={updateLocationMutation.isPending}
                  onUploadMedia={(payload) => uploadMediaMutation.mutateAsync(payload)}
                  onDeleteMedia={(mediaId) => deleteMediaMutation.mutateAsync(mediaId)}
                  onSetCoverPhoto={async (mediaId) => {
                    await updateLocationMutation.mutateAsync({
                      id: selectedLocationId,
                      values: { projectId: activeProjectId, coverMediaId: mediaId },
                    })
                  }}
                />
              )}

              {activeTab === 'permissions' && (
                <LocationPermissionsTab
                  projectId={activeProjectId}
                  locationId={selectedLocationId}
                  currency={currency}
                  permissions={detailQuery.data.permissions}
                  documents={documentsQuery.data?.data ?? []}
                  canManage={canManage}
                  isSavingPermission={
                    createPermissionMutation.isPending || updatePermissionMutation.isPending
                  }
                  isUploadingDoc={uploadDocumentMutation.isPending}
                  isDeletingPermission={deletePermissionMutation.isPending}
                  onCreatePermission={(values) => createPermissionMutation.mutateAsync(values)}
                  onUpdatePermission={(permissionId, values) =>
                    updatePermissionMutation.mutateAsync({ permissionId, values })
                  }
                  onDeletePermission={(permissionId) =>
                    deletePermissionMutation.mutateAsync(permissionId)
                  }
                  onUploadDocument={(payload) => uploadDocumentMutation.mutateAsync(payload)}
                />
              )}

              {activeTab === 'amenities' && (
                <LocationAmenitiesTab
                  projectId={activeProjectId}
                  location={selectedLocation}
                  savedAmenities={detailQuery.data.amenities}
                  nearbySuggestions={nearbyOverpassQuery.data?.amenities ?? []}
                  nearbyHotels={nearbyOverpassQuery.data?.hotels ?? []}
                  isDiscovering={nearbyOverpassQuery.isFetching}
                  canManage={canManage}
                  attribution={nearbyOverpassQuery.data?.attribution}
                  notice={nearbyOverpassQuery.data?.notice}
                  isSavingAmenity={
                    upsertAmenityMutation.isPending || togglePinAmenityMutation.isPending
                  }
                  onSaveAmenity={(values) => upsertAmenityMutation.mutateAsync(values)}
                  onTogglePinAmenity={(amenityId, pinned) =>
                    togglePinAmenityMutation.mutateAsync({ amenityId, pinned })
                  }
                  onDeleteAmenity={(amenityId) => deleteAmenityMutation.mutateAsync(amenityId)}
                  onRefreshNearby={() => {
                    if (!nearbyForceRefresh) {
                      setNearbyForceRefresh(true)
                    } else {
                      void nearbyOverpassQuery.refetch()
                    }
                  }}
                />
              )}

              {activeTab === 'documents' && (
                <LocationDocumentsTab
                  projectId={activeProjectId}
                  locationId={selectedLocationId}
                  documents={documentsQuery.data?.data ?? []}
                  permissions={detailQuery.data.permissions}
                  isLoading={documentsQuery.isLoading}
                  canManage={canManage}
                  isUploading={uploadDocumentMutation.isPending}
                  isDeleting={deleteDocumentMutation.isPending}
                  onUploadDocument={(payload) => uploadDocumentMutation.mutateAsync(payload)}
                  onDeleteDocument={(documentId) => deleteDocumentMutation.mutateAsync(documentId)}
                />
              )}
            </div>
          )}

          {/* Header-Triggered History & Crew Notes Drawer */}
          {selectedLocation && detailQuery.data ? (
            <LocationHistoryDrawer
              key={selectedLocation.id}
              open={historyDrawerOpen}
              onClose={() => {
                setHistoryDrawerOverride(false)
                if (rawTab === 'timeline') {
                  navigateToLocation(selectedLocationId, 'overview')
                }
              }}
              projectId={activeProjectId}
              locationName={selectedLocation.name}
              timeline={detailQuery.data.timeline}
              comments={detailQuery.data.comments}
              canManage={canManage}
              canComment={canComment}
              isCreatingTimeline={createTimelineMutation.isPending}
              isCreatingComment={createCommentMutation.isPending}
              onCreateTimeline={(values) => createTimelineMutation.mutate(values)}
              onCreateComment={(values) => createCommentMutation.mutate(values)}
            />
          ) : null}
        </>
      )}

      {/* Unified Create / Edit Location Modal */}
      {createModalOpen ? (
        <CreateLocationModal
          key={editingLocation?.id ?? `new-${createInitialMode}`}
          open={createModalOpen}
          projectId={activeProjectId}
          editingLocation={editingLocation}
          initialMode={createInitialMode}
          projectStartDate={activeProject?.startDate}
          projectEndDate={activeProject?.endDate}
          isSubmitting={createLocationMutation.isPending || updateLocationMutation.isPending}
          onClose={() => {
            if (!createLocationMutation.isPending && !updateLocationMutation.isPending) {
              setCreateModalOpen(false)
              setEditingLocation(null)
            }
          }}
          onSubmitCreate={(payload) => createLocationMutation.mutate(payload)}
          onSubmitUpdate={(payload) => updateLocationMutation.mutate(payload)}
        />
      ) : null}

      {/* Confirm Delete Location Modal */}
      <ConfirmAppModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Location"
        message={`Remove "${deleteTarget?.name ?? ''}" and its media, permits, amenities, and documents?`}
        confirmLabel="Delete Location"
        tone="danger"
        isSubmitting={deleteLocationMutation.isPending}
        onConfirm={() => {
          if (!deleteTarget) return
          deleteLocationMutation.mutate({
            projectId: deleteTarget.projectId,
            id: deleteTarget.id,
          })
        }}
      />
    </div>
  )
}
