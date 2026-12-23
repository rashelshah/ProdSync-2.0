import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2,
  Check,
  ChevronDown,
  FileCheck2,
  Film,
  Flag,
  Gauge,
  HardDrive,
  ListChecks,
  Loader2,
  PackageCheck,
  ReceiptIndianRupee,
  ReceiptText,
  Scale,
  ScrollText,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { useTheme } from '@/components/theme/ThemeProvider'
import { AccessRestricted } from '@/features/auth/access-control'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage } from '@/lib/toast'
import { AuditTab, FlagsTab } from '@/modules/post/components/AuditTabs'
import { ClaimsTab } from '@/modules/post/components/ClaimsTab'
import { DeliveryTab } from '@/modules/post/components/DeliveryTab'
import { FinanceTab } from '@/modules/post/components/FinanceTab'
import { LegalTab } from '@/modules/post/components/LegalTab'
import { MediaTab } from '@/modules/post/components/MediaTab'
import { OverviewTab, useNeedsActionCount } from '@/modules/post/components/OverviewTab'
import { TeamTab, VendorsTab } from '@/modules/post/components/PeopleTabs'
import { PipelineTab } from '@/modules/post/components/PipelineTab'
import { ButtonPopover, RolePill, TabPanelFade } from '@/modules/post/components/StudioPrimitives'
import { UnitsTab } from '@/modules/post/components/UnitsTab'
import { SMALL_BUTTON } from '@/modules/post/components/parts'
import { loadTabsAhead, postQueries } from '@/modules/post/queries'
import { postModuleFor, resolvePostPage, TAB_LABELS, type PostModuleId, type PostTabId } from '@/modules/post/tabs'
import { usePostAction } from '@/modules/post/usePostAction'
import { postService } from '@/services/post.service'
import { cn } from '@/utils'
import { getPostFormatMeta, PRODUCTION_FORMAT_OPTIONS, type ProductionFormat } from '@/utils/postFormats'

const ICONS: Record<PostTabId, LucideIcon> = {
  overview: Gauge,
  units: Film,
  pipeline: ListChecks,
  media: HardDrive,
  delivery: PackageCheck,
  legal: Scale,
  finance: ReceiptText,
  claims: ReceiptIndianRupee,
  team: UsersRound,
  vendors: Building2,
  audit: ScrollText,
  flags: Flag,
}

const TEAM_TAB_LABELS: Partial<Record<PostTabId, string>> = {
  audit: 'Audit Log',
}

const TAB_TOOLTIPS: Partial<Record<PostTabId, string>> = {
  team: 'In-house post staff, department heads, executives, and auditors.',
  vendors: 'External studios and facilities with isolated access to assigned work.',
  audit: 'Immutable log of changes across Post Production.',
  flags: 'Audit discrepancies raised for resolution.',
}

/** Every Post Production page. The address says which one. */
export function PostView() {
  const { activeProject } = useResolvedProjectContext()
  const projectId = activeProject?.id ?? ''
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { visibleNavItems } = useProjectWorkflow()
  const overviewQ = useQuery({ ...postQueries.overview(projectId), enabled: Boolean(projectId) })
  const client = useQueryClient()
  const loadedAt = overviewQ.dataUpdatedAt

  // Again after every change: that reloads the overview, and marks what the other tabs hold as out of date.
  useEffect(() => (loadedAt ? loadTabsAhead(client, projectId) : undefined), [client, projectId, loadedAt])

  const overview = overviewQ.data
  const page = overview ? resolvePostPage(overview.me, pathname, searchParams.get('tab')) : null
  const isOverviewModule = Boolean(page && !('closed' in page) && !('goTo' in page) && page.module.routeId === 'post-overview')
  const needsActionCount = useNeedsActionCount(
    projectId,
    overview ?? {
      me: { role: '', title: '', tier: 'crew', department: null, external: false, vendorName: null, areas: {} },
      openFlags: 0,
      assignableRoles: [],
    },
    Boolean(overview && isOverviewModule),
  )

  if (overviewQ.isLoading) return <LoadingState message="Loading Post Production..." />
  if (!overview) {
    return (
      <div className="page-shell">
        <ErrorState message={resolveErrorMessage(overviewQ.error, 'Could not load Post Production.')} retry={() => void overviewQ.refetch()} />
      </div>
    )
  }

  const { me, productionFormat } = overview
  const formatMeta = getPostFormatMeta(productionFormat ?? activeProject?.productionFormat)
  if (!page) return null
  if ('closed' in page) return <AccessRestricted />
  if ('goTo' in page) {
    return page.goTo ? (
      <Navigate to={page.goTo} replace />
    ) : (
      <div className="page-shell">
        <EmptyState icon="movie" title="Nothing assigned yet" description={`Work given to ${me.vendorName ?? 'you'} will appear here.`} />
      </div>
    )
  }

  const { module, tab } = page
  const canChangeFormat = Boolean(me.isOwner || me.tier === 'admin' || me.role === 'executive_producer')

  // While the shoot is on the sidebar leaves these two out, but someone has to add the first unit and the people who log the drives.
  const setup = me.areas.setup?.some(action => action === 'manage' || action === 'team')
    ? (['units', 'team'] as const).flatMap(target => {
        const item = postModuleFor(me, target === 'units' ? 'post-overview' : 'post-team')
        return item && item.path !== module.path && !visibleNavItems.some(nav => nav.routeId === item.routeId) ? [{ ...item, target }] : []
      })
    : []

  const jumpToModule = (moduleId: PostModuleId, query?: Record<string, string>) => {
    const target = postModuleFor(me, moduleId)
    if (!target) return
    const qs = query && Object.keys(query).length > 0 ? `?${new URLSearchParams(query).toString()}` : ''
    navigate(`${target.path}${qs}`)
  }

  // Unified top tab handling per module
  let topTabs: ModuleTabItem[] | null = null
  let activeTopTab = tab as string
  let handleTopTabChange: (next: string) => void = next => setSearchParams({ tab: next })

  if (module.routeId === 'post-overview') {
    const overviewView = tab === 'units' ? 'units' : searchParams.get('view') === 'actions' ? 'actions' : 'dashboard'
    activeTopTab = overviewView
    topTabs = [
      { id: 'dashboard', label: 'Dashboard', icon: Gauge, tooltip: 'Readiness, department health, ingest status, and milestones.' },
      { id: 'actions', label: 'Needs Action', icon: ListChecks, badge: needsActionCount || undefined, tooltip: 'Role-tailored queue of sign-offs, approvals, and open reviews.' },
      ...(module.tabs.includes('units')
        ? [{ id: 'units', label: formatMeta.unitPlural, icon: Film, tooltip: 'Manage structure units and milestone target dates.' }]
        : []),
    ]
    handleTopTabChange = next => {
      if (next === 'units') setSearchParams({ tab: 'units' })
      else if (next === 'actions') setSearchParams({ tab: 'overview', view: 'actions' })
      else setSearchParams({ tab: 'overview' })
    }
  } else if (module.routeId === 'post-finance') {
    const financeSection = tab === 'claims' ? 'claims' : searchParams.get('section') === 'invoices' ? 'invoices' : 'orders'
    activeTopTab = financeSection
    topTabs = [
      ...(module.tabs.includes('finance')
        ? [
            { id: 'orders', label: 'Quotes & POs', icon: ReceiptText, tooltip: 'Vendor quotes, purchase orders, and spending controls.' },
            { id: 'invoices', label: 'Invoices', icon: FileCheck2, tooltip: 'Submitted vendor bills, verification, and payment tracking.' },
          ]
        : []),
      ...(module.tabs.includes('claims')
        ? [{ id: 'claims', label: 'Daily Claims & Shifts', icon: ReceiptIndianRupee, tooltip: 'Food, conveyance, runner expenses, and shift hours.' }]
        : []),
    ]
    handleTopTabChange = next => {
      if (next === 'claims') setSearchParams({ tab: 'claims' })
      else if (next === 'invoices') setSearchParams({ tab: 'finance', section: 'invoices' })
      else setSearchParams({ tab: 'finance', section: 'orders' })
    }
  } else if (module.tabs.length > 1) {
    topTabs = module.tabs.map(id => ({
      id,
      label: id === 'units' ? formatMeta.unitPlural : TEAM_TAB_LABELS[id] ?? TAB_LABELS[id],
      icon: ICONS[id],
      badge: id === 'flags' ? overview.openFlags || undefined : undefined,
      tooltip: TAB_TOOLTIPS[id],
    }))
  }

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      {module.routeId === 'post-overview' ? (
        <FormatSwitcherPill
          projectId={projectId}
          format={formatMeta.key}
          canChange={canChangeFormat}
        />
      ) : null}
      {setup.map(item => (
        <Link key={item.target} to={`${item.path}?tab=${item.target}`} className={SMALL_BUTTON}>
          {item.target === 'units' ? formatMeta.unitPlural : item.label}
        </Link>
      ))}
    </div>
  )

  return (
    <div className="page-shell space-y-6">
      <PageHeader
        eyebrow={activeProject?.name ?? 'Post Production'}
        title={
          <span className="inline-flex flex-wrap items-center gap-2.5">
            <span>{module.label}</span>
            <RolePill title={me.vendorName ? `${me.title} · ${me.vendorName}` : me.title} external={me.external} />
          </span>
        }
        actions={module.routeId === 'post-overview' || setup.length > 0 ? headerActions : undefined}
      />

      {topTabs && topTabs.length > 0 ? (
        <ModuleTabs
          tabs={topTabs}
          activeTab={activeTopTab}
          onChange={handleTopTabChange}
          idPrefix={`post-tabs-${module.routeId}`}
          ariaLabel={`${module.label} sections`}
        />
      ) : null}

      <div
        {...(topTabs && topTabs.length > 0 && {
          role: 'tabpanel',
          id: `post-tabs-${module.routeId}-panel-${activeTopTab}`,
          'aria-labelledby': `post-tabs-${module.routeId}-${activeTopTab}`,
        })}
      >
        <TabPanelFade tabKey={`${module.routeId}:${activeTopTab}`}>
          {tab === 'overview' ? (
            <OverviewTab
              projectId={projectId}
              overview={overview}
              view={activeTopTab === 'actions' ? 'actions' : 'dashboard'}
              onNavigateView={next => {
                if (next === 'units') setSearchParams({ tab: 'units' })
                else if (next === 'actions') setSearchParams({ tab: 'overview', view: 'actions' })
                else setSearchParams({ tab: 'overview' })
              }}
              onJump={jumpToModule}
            />
          ) : tab === 'delivery' ? (
            <DeliveryTab projectId={projectId} me={me} productionFormat={formatMeta.key} />
          ) : tab === 'legal' ? (
            <LegalTab projectId={projectId} me={me} />
          ) : tab === 'finance' ? (
            <FinanceTab
              projectId={projectId}
              me={me}
              section={activeTopTab === 'invoices' ? 'invoices' : 'orders'}
            />
          ) : tab === 'claims' ? (
            <ClaimsTab projectId={projectId} me={me} />
          ) : tab === 'units' ? (
            <UnitsTab
              projectId={projectId}
              canManage={Boolean(me.areas.setup?.includes('manage'))}
              productionFormat={formatMeta.key}
            />
          ) : tab === 'pipeline' ? (
            <PipelineTab projectId={projectId} me={me} />
          ) : tab === 'media' ? (
            <MediaTab projectId={projectId} me={me} />
          ) : tab === 'team' ? (
            <TeamTab projectId={projectId} overview={overview} />
          ) : tab === 'vendors' ? (
            <VendorsTab projectId={projectId} overview={overview} />
          ) : tab === 'audit' ? (
            <AuditTab projectId={projectId} overview={overview} />
          ) : (
            <FlagsTab projectId={projectId} overview={overview} />
          )}
        </TabPanelFade>
      </div>
    </div>
  )
}

function FormatSwitcherPill({
  projectId,
  format,
  canChange,
}: {
  projectId: string
  format: ProductionFormat
  canChange: boolean
}) {
  const [open, setOpen] = useState(false)
  const { reducedMotion } = useTheme()
  const { run, busy } = usePostAction(projectId)
  const current = getPostFormatMeta(format)

  if (!canChange) {
    return (
      <span className="inline-flex h-8 items-center rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-3 text-[12px] font-medium text-[color:var(--app-text-secondary)]">
        {current.label}
      </span>
    )
  }

  return (
    <ButtonPopover
      open={open}
      onOpenChange={setOpen}
      align="right"
      trigger={
        <AppTooltip content="Switch production format to adapt units, milestone titles, and presets">
          <button
            type="button"
            disabled={busy}
            aria-expanded={open}
            onClick={() => setOpen(prev => !prev)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface)] px-3 text-[12px] font-medium text-[color:var(--app-text)] transition-all duration-150 ease-out hover:border-[color:var(--app-border-strong)] hover:bg-[color:var(--app-surface-hover)] disabled:cursor-not-allowed disabled:opacity-60',
              !reducedMotion && 'active:scale-[0.98]',
            )}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[color:var(--app-muted)]" aria-hidden="true" />
            ) : null}
            <span>{current.label}</span>
            <ChevronDown className="h-3.5 w-3.5 text-[color:var(--app-muted)]" aria-hidden="true" />
          </button>
        </AppTooltip>
      }
      className="w-64"
    >
      <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
        Production Format
      </div>
      {PRODUCTION_FORMAT_OPTIONS.map(option => {
        const active = option.value === format
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              setOpen(false)
              if (option.value !== format) {
                run(
                  () => postService.setFormat(projectId, option.value),
                  `Production format switched to ${option.label}.`,
                )
              }
            }}
            className={cn(
              'flex w-full cursor-pointer items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-150',
              active
                ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                : 'text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-hover)]',
            )}
          >
            <div className="min-w-0">
              <p className="text-[12.5px] font-medium">{option.label}</p>
              <p className="text-[11px] text-[color:var(--app-muted)]">{option.description}</p>
            </div>
            {active ? <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </ButtonPopover>
  )
}
