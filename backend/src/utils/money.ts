/** Fixed-precision currency math operating in integer paise/cents to prevent floating drift. */

export function toMinorUnits(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value ?? 0)
  if (!Number.isFinite(numeric)) return 0
  return Math.round(numeric * 100)
}

export function fromMinorUnits(minorUnits: number): number {
  if (!Number.isFinite(minorUnits)) return 0
  return Number((minorUnits / 100).toFixed(2))
}

export function roundMoney(value: unknown): number {
  return fromMinorUnits(toMinorUnits(value))
}

export function sumMoney(values: ReadonlyArray<unknown>): number {
  let totalMinor = 0
  for (const val of values) {
    totalMinor += toMinorUnits(val)
  }
  return fromMinorUnits(totalMinor)
}

export function addMoney(a: unknown, b: unknown): number {
  return fromMinorUnits(toMinorUnits(a) + toMinorUnits(b))
}

export function subtractMoney(a: unknown, b: unknown): number {
  return fromMinorUnits(toMinorUnits(a) - toMinorUnits(b))
}

export function calculateTaxBreakdown(
  baseAmount: unknown,
  gstPercent: unknown,
  tdsPercent: unknown,
) {
  const baseMinor = toMinorUnits(baseAmount)
  const gstRate = Number(gstPercent ?? 0) || 0
  const tdsRate = Number(tdsPercent ?? 0) || 0
  const gstMinor = Math.round((baseMinor * gstRate) / 100)
  const tdsMinor = Math.round((baseMinor * tdsRate) / 100)
  const netPayableMinor = Math.max(0, baseMinor + gstMinor - tdsMinor)
  return {
    baseAmount: fromMinorUnits(baseMinor),
    gstAmount: fromMinorUnits(gstMinor),
    tdsAmount: fromMinorUnits(tdsMinor),
    netPayable: fromMinorUnits(netPayableMinor),
  }
}
