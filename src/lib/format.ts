export function formatPKR(value: number): string {
  const v = Number.isFinite(value) ? value : 0
  const rounded = Math.round(v * 100) / 100
  const hasDecimals = rounded % 1 !== 0
  return `Rs. ${rounded.toLocaleString('en-US', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`
}
