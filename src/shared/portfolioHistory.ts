import { round2 } from './money'
import { isValidDateStr, localDateKey } from './plans'
import type { Snapshot, Transaction } from './types'

export function transactionPostingDate(transaction: Transaction): string | undefined {
  if (transaction.postedDate && isValidDateStr(transaction.postedDate)) return transaction.postedDate
  const created = new Date(transaction.createdAt)
  return Number.isFinite(created.getTime()) ? localDateKey(created) : undefined
}

export function transactionBalanceChange(transaction: Transaction): number {
  return transaction.type === 'income' ? transaction.amountCNY : -transaction.amountCNY
}

export function adjustSnapshotBalance(snapshot: Snapshot, accountId: string, change: number): Snapshot {
  return {
    ...snapshot,
    totalCNY: round2(snapshot.totalCNY + change),
    byTypeCNY: { ...snapshot.byTypeCNY, savings: round2(snapshot.byTypeCNY.savings + change) },
    byAssetCNY: {
      ...snapshot.byAssetCNY,
      [accountId]: round2((snapshot.byAssetCNY?.[accountId] || 0) + change)
    }
  }
}

/** Move linked cash flows from the posting day to the entered transaction date. */
export function buildPortfolioHistory(snapshots: Snapshot[], transactions: Transaction[]): Snapshot[] {
  const ordered = [...snapshots].sort((a, b) => a.date.localeCompare(b.date))
  const linked = transactions.flatMap((transaction) => {
    const { accountId, date, amountCNY } = transaction
    const posted = transactionPostingDate(transaction)
    return accountId && posted && date <= posted && isValidDateStr(date) && Number.isFinite(amountCNY)
      ? [{ accountId, date, posted, change: transactionBalanceChange(transaction) }]
      : []
  })
  const backdated = linked.filter(({ date, posted }) => date < posted)
  if (!backdated.length || !ordered.length) return ordered

  const history = new Map(ordered.map((snapshot) => [snapshot.date, { snapshot, valuedOn: snapshot.date }]))
  const newestFirst = [...ordered].reverse()
  for (const { date } of backdated) {
    if (history.has(date)) continue
    const previous = newestFirst.find((item) => item.date < date)
    if (!previous) continue
    history.set(date, { snapshot: { ...previous, date, carriedForward: true }, valuedOn: previous.date })
  }
  return [...history.values()]
    .sort((a, b) => a.snapshot.date.localeCompare(b.snapshot.date))
    .map(({ snapshot, valuedOn }) => {
      const flows = snapshot.carriedForward ? linked : backdated
      return flows.reduce((value, flow) =>
        flow.date <= value.date && valuedOn < flow.posted
          ? adjustSnapshotBalance(value, flow.accountId, flow.change)
          : value,
      snapshot)
    })
}
