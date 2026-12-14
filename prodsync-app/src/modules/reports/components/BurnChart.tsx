import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ProjectCurrency, ReportBurnChartPoint } from '@/types'
import { formatCurrency } from '@/utils'

interface BurnChartProps {
  data: ReportBurnChartPoint[]
  currency?: ProjectCurrency
  timeframeLabel?: string
}

interface BurnTooltipPayloadItem {
  dataKey?: string
  value?: number
}

function CustomBurnTooltip({
  active,
  payload,
  label,
  currency,
}: {
  active?: boolean
  payload?: BurnTooltipPayloadItem[]
  label?: string
  currency: ProjectCurrency
}) {
  if (!active || !payload || payload.length === 0) return null

  const planned = Number(payload.find(p => p.dataKey === 'planned')?.value ?? 0)
  const actual = Number(payload.find(p => p.dataKey === 'actual')?.value ?? 0)
  const delta = actual - planned

  return (
    <div className="rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] px-3.5 py-2.5 text-xs shadow-xl">
      <p className="mb-1.5 font-semibold text-[color:var(--app-text)]">{label}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-5">
          <span className="text-[color:var(--app-muted)]">Planned</span>
          <span className="font-medium text-[color:var(--app-text-secondary)]">
            {formatCurrency(planned, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-5">
          <span className="text-[color:var(--app-accent-soft-text)]">Actual</span>
          <span className="font-semibold text-[color:var(--app-text)]">
            {formatCurrency(actual, currency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-5 border-t border-[color:var(--app-hairline)] pt-1">
          <span className="text-[color:var(--app-muted)]">Daily Delta</span>
          <span
            className={
              delta > 0
                ? 'font-semibold text-red-500'
                : 'font-medium text-emerald-600 dark:text-emerald-400'
            }
          >
            {delta > 0 ? `+${formatCurrency(delta, currency)}` : formatCurrency(delta, currency)}
          </span>
        </div>
      </div>
    </div>
  )
}

export function BurnChart({ data, currency = 'INR', timeframeLabel = 'All Time' }: BurnChartProps) {
  const hasActualSpend = data.some(point => Number(point.actual) > 0)

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
            Burn Curve · {timeframeLabel}
          </p>
          <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-[color:var(--app-text)]">
            Planned vs. Actual Burn
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[color:var(--app-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 border-t-2 border-dashed border-[color:var(--chart-muted-line)]" />
            Planned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3.5 rounded-full bg-[color:var(--app-accent)]" />
            Actual
          </span>
          {!hasActualSpend ? (
            <span className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-muted)]">
              {formatCurrency(0, currency)} actuals logged yet
            </span>
          ) : null}
        </div>
      </div>

      <div className="mt-4 h-[270px] w-full">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center border-y border-[color:var(--app-hairline)] text-[13px] text-[color:var(--app-muted)]">
            Planned burn baseline will appear once project dates and budgets are configured.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="burnActualGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--chart-accent)" stopOpacity={0.26} />
                  <stop offset="95%" stopColor="var(--chart-accent)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tick={{ fill: 'var(--app-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{ fill: 'var(--app-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={80}
                tickFormatter={value => formatCurrency(Number(value), currency)}
              />
              <Tooltip
                content={({ active, payload, label }) => (
                  <CustomBurnTooltip
                    active={active}
                    payload={payload as unknown as BurnTooltipPayloadItem[]}
                    label={String(label ?? '')}
                    currency={currency}
                  />
                )}
              />
              <Line
                type="monotone"
                dataKey="planned"
                stroke="var(--chart-muted-line)"
                strokeWidth={1.75}
                dot={false}
                strokeDasharray="5 5"
              />
              <Area
                type="monotone"
                dataKey="actual"
                stroke="var(--chart-accent)"
                strokeWidth={2.5}
                fill="url(#burnActualGradient)"
                dot={false}
                activeDot={{ r: 4.5, fill: 'var(--chart-accent)' }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}
