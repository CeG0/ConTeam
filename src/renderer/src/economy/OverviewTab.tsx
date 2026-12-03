import { AmountScope, AmountEye, PrivateValue, PrivateRegion } from '../components/AmountPrivacy'
import { categoryLabel, savingsTypeLabel } from '@shared/categories'
import { t } from '@shared/i18n'
import React, { useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  Plus,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet
} from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatCurrency, formatDateTime, formatPercent } from '../lib/format'
import { cnyToDisplay } from '@shared/money'
import { Button, Card, EmptyState, IconButton } from '../components/ui'
import { AssetTable } from './AssetTable'
import { AiChat } from './AiChat'

function SummaryCards(): React.ReactElement {
  const state = useApp((store) => store.state)
  if (!state) return <div />
  const derived = state.derived
  const code = derived.displayCurrency
  const custom = state.settings.customCurrency
  const delta = derived.delta
  const tone = delta.changeCNY > 0 ? 'up' : delta.changeCNY < 0 ? 'down' : ''

  return (
    <div className="summary-grid">
      <AmountScope>
        <div className="summary-card total">
          <div className="summary-icon">
            <Wallet size={18} />
          </div>
          <span className="summary-label">
            {t('总资产')}
            <AmountEye label={t('总资产')} />
          </span>
          <strong className="summary-value">
            {
              <PrivateValue>
                {({ money: fmMoney, percent: fmPercent }) =>
                  fmMoney(derived.totalDisplay, code, custom)
                }
              </PrivateValue>
            }
          </strong>
          <span className="summary-foot">
            {derived.assets.length} {t('项资产 ·')}{' '}
            {state.settings.fx.source === 'auto' ? t('汇率已更新') : t('估算汇率')}
          </span>
        </div>
      </AmountScope>

      <AmountScope>
        <div className={`summary-card change ${tone}`}>
          <div className="summary-icon">
            {delta.changeCNY >= 0 ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
          </div>
          <span className="summary-label">
            {t('资产变化')}
            <AmountEye label={t('资产变化')} />
          </span>
          <strong className="summary-value">
            {
              <PrivateValue>
                {({ money: fmMoney, percent: fmPercent }) =>
                  delta.hasBaseline ? fmMoney(delta.changeDisplay, code, custom, true) : '—'
                }
              </PrivateValue>
            }
          </strong>
          <span className="summary-foot">
            {delta.hasBaseline ? (
              <>
                {
                  <PrivateValue>
                    {({ money: fmMoney, percent: fmPercent }) =>
                      fmPercent(delta.changePct, { signed: true })
                    }
                  </PrivateValue>
                }{' '}
                {t('· 较')} {delta.baselineDate}
              </>
            ) : (
              t('暂无历史基准')
            )}
          </span>
        </div>
      </AmountScope>

      <AmountScope>
        <div className="summary-card expense">
          <div className="summary-icon">
            <ArrowDownRight size={18} />
          </div>
          <span className="summary-label">
            {t('今日支出')}
            <AmountEye label={t('今日支出')} />
          </span>
          <strong className="summary-value">
            {
              <PrivateValue>
                {({ money: fmMoney, percent: fmPercent }) =>
                  fmMoney(derived.today.expenseDisplay, code, custom)
                }
              </PrivateValue>
            }
          </strong>
          <span className="summary-foot">
            {derived.today.expenseCount} {t('笔记录')}
          </span>
        </div>
      </AmountScope>

      <AmountScope>
        <div className="summary-card income">
          <div className="summary-icon">
            <ArrowUpRight size={18} />
          </div>
          <span className="summary-label">
            {t('今日收入')}
            <AmountEye label={t('今日收入')} />
          </span>
          <strong className="summary-value">
            {
              <PrivateValue>
                {({ money: fmMoney, percent: fmPercent }) =>
                  fmMoney(derived.today.incomeDisplay, code, custom)
                }
              </PrivateValue>
            }
          </strong>
          <span className="summary-foot">
            {derived.today.incomeCount} {t('笔记录')}
          </span>
        </div>
      </AmountScope>
    </div>
  )
}

function DailyAnalysisCard(): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const openModal = useApp((store) => store.openModal)
  const [busy, setBusy] = useState(false)

  if (!state) return <div />
  const latest = [...state.analyses].reverse().find((analysis) => analysis.kind === 'daily')

  const generate = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.finance.generateAnalysis('daily')
      if (result.state) setState(result.state)
      if (!result.ok && result.error) showToast(result.error, 'info')
      else showToast(t('今日分析已更新'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AmountScope>
      <Card
        title={
          <span className="analysis-title">
            <Sparkles size={18} /> {t('AI 今日分析')}
          </span>
        }
        subtitle={t('结合资产、储蓄结构、理财涨跌与今日收支')}
        actions={
          <>
            <AmountEye label={t('AI 今日分析')} />
            <Button size="sm" variant="soft" loading={busy} onClick={() => void generate()}>
              {latest ? t('重新分析') : t('生成分析')}
            </Button>
          </>
        }
        className="analysis-card"
      >
        {latest ? (
          <>
            <div className="analysis-meta">
              <span>
                {latest.model === 'local' || latest.model === 'local-fallback'
                  ? t('本地规则分析')
                  : latest.model}
              </span>
              <span>{formatDateTime(latest.createdAt)}</span>
            </div>
            <PrivateRegion className="analysis-text" text={latest.text} />
          </>
        ) : (
          <div className="analysis-empty">
            <p>
              {state.settings.ai.hasKey
                ? t(
                    '点击「生成分析」或等待每日自动分析，AI 会结合你的储蓄银行、理财行情与消费给出观察。'
                  )
                : t('尚未配置 AI，也可以生成基于本地规则的资产摘要。')}
            </p>
            {!state.settings.ai.hasKey ? (
              <button type="button" onClick={() => openModal({ kind: 'settings', tab: 'ai' })}>
                {t('去配置 AI →')}
              </button>
            ) : null}
          </div>
        )}
        <p className="analysis-footnote">
          {state.settings.ai.autoDaily
            ? t('已开启每日自动分析（仅一次）')
            : t('每日自动分析已关闭')}{' '}
          {t('· 资产变化数值由本地计算')}
        </p>
      </Card>
    </AmountScope>
  )
}

function TodayTransactions(): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const openModal = useApp((store) => store.openModal)

  if (!state) return <div />
  const today = new Date()
  const dateKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const items = state.transactions
    .filter((transaction) => transaction.date === dateKey)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const code = state.derived.displayCurrency
  const custom = state.settings.customCurrency

  const remove = async (id: string): Promise<void> => {
    try {
      const next = await api.finance.deleteTransaction(id)
      setState(next)
      showToast(t('记录已删除'), 'info')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  return (
    <AmountScope>
      <Card
        title={t('今日记录')}
        subtitle={
          <PrivateValue>
            {({ money: fmMoney, percent: fmPercent }) =>
              t('支出 {0} · 收入 {1}', {
                '0': fmMoney(state.derived.today.expenseDisplay, code, custom),
                '1': fmMoney(state.derived.today.incomeDisplay, code, custom)
              })
            }
          </PrivateValue>
        }
        actions={
          <>
            <AmountEye label={t('今日收支合计')} />
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus size={15} />}
              onClick={() => openModal({ kind: 'transaction' })}
            >
              {t('记一笔')}
            </Button>
          </>
        }
        flush
        className="today-tx-card"
      >
        {items.length === 0 ? (
          <EmptyState
            title={t('今天还没有记录')}
            description={t('花销、工资、理财收益都可以记一笔。')}
          />
        ) : (
          <ul className="tx-list">
            {items.map((transaction) => (
              <AmountScope key={transaction.id}>
                <li>
                  <span className={`tx-dot ${transaction.type}`} />
                  <div className="tx-main">
                    <strong>{categoryLabel(transaction.category)}</strong>
                    <span>
                      {transaction.accountId
                        ? `${transaction.accountName || t('关联账户')} · `
                        : t('仅记账 · ')}
                      {transaction.note || (transaction.type === 'expense' ? t('支出') : t('收入'))}
                    </span>
                  </div>
                  <span className={`tx-amount ${transaction.type}`}>
                    <AmountEye label={categoryLabel(transaction.category)} />
                    {
                      <PrivateValue>
                        {({ money: fmMoney, percent: fmPercent }) =>
                          fmMoney(
                            cnyToDisplay(transaction.amountCNY, state.settings),
                            code,
                            custom,
                            transaction.type === 'income'
                          )
                        }
                      </PrivateValue>
                    }
                  </span>
                  <IconButton
                    title={t('删除')}
                    danger
                    onClick={() =>
                      openModal({
                        kind: 'confirm',
                        title: t('删除流水'),
                        message: transaction.accountId
                          ? t('删除后将撤销「{0}」的余额变动。是否继续？', {
                              '0': transaction.accountName || t('关联账户')
                            })
                          : t('删除这笔仅记账流水？资产余额不变。'),
                        onConfirm: () => void remove(transaction.id)
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </li>
              </AmountScope>
            ))}
          </ul>
        )}
      </Card>
    </AmountScope>
  )
}

export function OverviewTab(): React.ReactElement {
  return (
    <div className="overview-layout">
      <div className="overview-left">
        <AssetTable />
        <TodayTransactions />
      </div>
      <div className="overview-right">
        <SummaryCards />
        <DailyAnalysisCard />
        <AiChat />
      </div>
    </div>
  )
}
