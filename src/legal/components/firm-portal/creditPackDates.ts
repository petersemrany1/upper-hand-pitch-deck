type Row = { id: string, purchased_at?: string | null }

function purchaseTime(row: Row) {
  const ms = row.purchased_at ? Date.parse(row.purchased_at) : NaN
  return Number.isFinite(ms) ? ms : null
}

// Owner snapshots can omit the purchase date. Keep the original ledger
// order when both dates are missing. Avoid inventing a purchase date.
export function comparePackDates(a: Row, b: Row) {
  const x = purchaseTime(a), y = purchaseTime(b)
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
  return x - y || a.id.localeCompare(b.id)
}

export function packDateLabel(row: Row) {
  const time = purchaseTime(row)
  return time === null ? "Date unavailable" : new Date(time).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })
}
