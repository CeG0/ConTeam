import { t } from './i18n'
import type { Transaction, Asset } from './types'
import { round2 } from './money'

export const SAVINGS_TYPES = ['活期', '定期', '大额存单', '通知存款', '结构性存款', '其他']
export const EXPENSE_CATEGORIES = [
  '餐饮',
  '交通',
  '购物',
  '居住',
  '娱乐',
  '医疗',
  '教育',
  '人情',
  '其他'
]
export const INCOME_CATEGORIES = ['工资', '奖金', '理财收益', '兼职', '红包', '其他']

/** Translate presets only. An arbitrary user label must never become an app translation key. */
export function categoryLabel(value: string): string {
  return [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES].includes(value) ? t(value) : value
}
export function savingsTypeLabel(value: string): string {
  return SAVINGS_TYPES.includes(value) ? t(value) : value
}

export function cleanCategory(value: unknown, fallback = '其他'): string {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'string') throw new Error(t('类别格式无效'))
  const name = value.trim().replace(/[\u0000-\u001f\u007f]/g, '')
  if (!name) throw new Error(t('请填写自定义类别'))
  if (name.length > 30) throw new Error(t('类别名称最多 30 个字符'))
  return name
}

export function transactionCategories(
  transactions: Transaction[],
  type: Transaction['type'],
  from: string,
  to: string
): Array<{ category: string; amountCNY: number; count: number }> {
  const groups = new Map<string, { category: string; amountCNY: number; count: number }>()
  for (const item of transactions) {
    if (item.type !== type || item.date < from || item.date > to) continue
    const row = groups.get(item.category) || { category: item.category, amountCNY: 0, count: 0 }
    row.amountCNY = round2(row.amountCNY + item.amountCNY)
    row.count += 1
    groups.set(item.category, row)
  }
  return [...groups.values()].sort(
    (a, b) => b.amountCNY - a.amountCNY || a.category.localeCompare(b.category)
  )
}

export function savingsCategories(
  assets: Asset[]
): Array<{ category: string; amountCNY: number; count: number }> {
  const groups = new Map<string, { category: string; amountCNY: number; count: number }>()
  for (const item of assets) {
    if (item.meta.kind !== 'savings') continue
    const category = item.meta.savingsType
    const row = groups.get(category) || { category, amountCNY: 0, count: 0 }
    row.amountCNY = round2(row.amountCNY + item.amountCNY)
    row.count += 1
    groups.set(category, row)
  }
  return [...groups.values()].sort((a, b) => b.amountCNY - a.amountCNY)
}
