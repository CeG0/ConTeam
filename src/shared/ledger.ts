import { t } from "./i18n"
import type { AppState, Asset, Transaction } from './types'
import { round2 } from './money'
import { adjustSnapshotBalance, transactionBalanceChange, transactionPostingDate } from './portfolioHistory'

function accountFor(state: AppState, id: string): Asset {
  const account = state.assets.find((item) => item.id === id)
  if (
    !account ||
    account.type !== 'savings' ||
    account.meta.kind !== 'savings'
  ) {
    throw new Error(t("关联储蓄账户不存在，请重新选择账户"))
  }
  return account
}

/** 原子变更由 StoreService.mutate 保证。所有余额均以已记录的 CNY 金额计算。 */
export function recordTransaction(
  state: AppState,
  transaction: Transaction
): void {
  if (state.transactions.some((item) => item.id === transaction.id))
    throw new Error(t("流水已存在"))
  if (!Number.isFinite(transaction.amountCNY) || transaction.amountCNY <= 0) {
    throw new Error(t("流水折算金额必须大于零"))
  }
  if (transaction.accountId) {
    const account = accountFor(state, transaction.accountId)
    const balance = round2(
      account.amountCNY +
        (transaction.type === 'income' ? 1 : -1) * transaction.amountCNY
    )
    if (balance < 0) throw new Error(t("账户余额不足，请核对金额或选择其他账户"))
    if (balance > 1e15) throw new Error(t("账户余额超出支持范围"))
    account.amountCNY = balance
    account.updatedAt = transaction.createdAt
    transaction.accountName = account.name
  }
  state.transactions.push(transaction)
}

export function removeTransaction(
  state: AppState,
  id: string,
  now = new Date()
): void {
  const transaction = state.transactions.find((item) => item.id === id)
  if (!transaction) throw new Error(t("流水不存在或已删除"))
  if (transaction.accountId) {
    const account = accountFor(state, transaction.accountId)
    const balance = round2(
      account.amountCNY +
        (transaction.type === 'income' ? -1 : 1) * transaction.amountCNY
    )
    if (balance < 0)
      throw new Error(t("撤销该笔收入会导致余额不足，请先处理后续支出或校正余额"))
    if (balance > 1e15) throw new Error(t("账户余额超出支持范围"))
    account.amountCNY = balance
    account.updatedAt = now.toISOString()
    const posted = transactionPostingDate(transaction)
    if (posted) {
      // Snapshots on and after posting include the adjustment being undone.
      const change = -transactionBalanceChange(transaction)
      state.snapshots = state.snapshots.map((snapshot) =>
        snapshot.date >= posted && Object.hasOwn(snapshot.byAssetCNY || {}, account.id)
          ? adjustSnapshotBalance(snapshot, account.id, change)
          : snapshot
      )
    }
  }
  state.transactions = state.transactions.filter((item) => item.id !== id)
}

export function assertAccountCanChange(
  state: AppState,
  id: string,
  nextType?: Asset['type']
): void {
  if (nextType === 'savings') return
  if (state.transactions.some((item) => item.accountId === id)) {
    throw new Error(
      t("该账户存在关联流水，请先撤销关联流水后再删除或更改账户类型")
    )
  }
}
