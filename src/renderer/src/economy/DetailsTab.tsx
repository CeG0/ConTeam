import { PrivacyScope, PrivacyEye, PrivateValue, PrivateRegion } from '../components/Privacy'
import { categoryLabel, savingsTypeLabel, savingsCategories } from '@shared/categories'
import { t } from '@shared/i18n'
import React, { useState } from 'react'
import { RefreshCw, Sparkles } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { cnyToDisplay, formatCurrency, formatDateTime, formatPercent } from '../lib/format'
import { savingsTermLabel } from '@shared/bankRates'
import { Badge, Button, Card, EmptyState } from '../components/ui'

export function DetailsTab(): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const detailsText = useApp((store) => store.detailsText)
  const setDetailsText = useApp((store) => store.setDetailsText)
  const [busy, setBusy] = useState(false)

  if (!state) return <div />
  const code = state.derived.displayCurrency
  const custom = state.settings.customCurrency
  const settings = state.settings
  const savings = state.assets.filter((asset) => asset.type === 'savings')
  const investments = state.assets.filter((asset) => asset.type === 'investment')
  const properties = state.assets.filter((asset) => asset.type === 'realestate')
  const latest = [...state.analyses].reverse().find((analysis) => analysis.kind === 'details')
  const text = detailsText || latest?.text || ''
  const total = state.derived.totalCNY

  const fetchDetails = async (): Promise<void> => {
    setBusy(true)
    try {
      const refresh = await api.market.refresh()
      setState(refresh.state)
      const analysis = await api.finance.generateAnalysis('details')
      if (analysis.state) setState(analysis.state)
      if (analysis.text) setDetailsText(analysis.text)
      if (!analysis.ok && analysis.error) showToast(analysis.error, 'info')
      else showToast(t('实时明细已更新'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!state.assets.length) {
    return (
      <Card>
        <EmptyState
          title={t('还没有可整理的资产')}
          description={t('先在概览页添加储蓄、理财或不动产，再获取实时明细。')}
        />
      </Card>
    )
  }

  const allocation = (cny: number): string =>
    total > 0 ? `${((cny / total) * 100).toFixed(1)}%` : '0%'

  return (
    <div className="details-page">
      <div className="details-head">
        <div>
          <h2>{t('实时资产明细')}</h2>
          <p>{t('行情来自腾讯公开接口，可能有延迟；点击按钮可刷新行情并让 AI 整理关联信息。')}</p>
        </div>
        <Button icon={<RefreshCw size={16} />} loading={busy} onClick={() => void fetchDetails()}>
          {t('获取实时明细')}
        </Button>
      </div>

      <div className="details-summary">
        <PrivacyScope scopeId="details:total">
          <div>
            <span>
              {t('总资产')}
              <PrivacyEye label={t('总资产')} />
            </span>
            <strong>
              {
                <PrivateValue>
                  {({ money: fmMoney, percent: fmPercent }) =>
                    fmMoney(state.derived.totalDisplay, code, custom)
                  }
                </PrivateValue>
              }
            </strong>
          </div>
        </PrivacyScope>
        <PrivacyScope scopeId="details:savings">
          <div>
            <span>
              {t('储蓄')}
              <PrivacyEye label={t('储蓄')} />
            </span>
            <strong>
              {
                <PrivateValue>
                  {({ money: fmMoney, percent: fmPercent }) =>
                    fmMoney(
                      cnyToDisplay(state.derived.delta.byType.savings.valueCNY, settings),
                      code,
                      custom
                    )
                  }
                </PrivateValue>
              }
            </strong>
          </div>
        </PrivacyScope>
        <PrivacyScope scopeId="details:investment">
          <div>
            <span>
              {t('理财')}
              <PrivacyEye label={t('理财')} />
            </span>
            <strong>
              {
                <PrivateValue>
                  {({ money: fmMoney, percent: fmPercent }) =>
                    fmMoney(
                      cnyToDisplay(state.derived.delta.byType.investment.valueCNY, settings),
                      code,
                      custom
                    )
                  }
                </PrivateValue>
              }
            </strong>
          </div>
        </PrivacyScope>
        <PrivacyScope scopeId="details:realestate">
          <div>
            <span>
              {t('不动产')}
              <PrivacyEye label={t('不动产')} />
            </span>
            <strong>
              {
                <PrivateValue>
                  {({ money: fmMoney, percent: fmPercent }) =>
                    fmMoney(
                      cnyToDisplay(state.derived.delta.byType.realestate.valueCNY, settings),
                      code,
                      custom
                    )
                  }
                </PrivateValue>
              }
            </strong>
          </div>
        </PrivacyScope>
      </div>

      <PrivacyScope scopeId="details:savings-types">
        <Card title={t('储蓄类型分布')} actions={<PrivacyEye label={t('储蓄类型分布')} />}>
          <ul className="detail-list">
            {savingsCategories(state.assets).map((row) => (
              <li key={row.category}>
                <span>
                  {savingsTypeLabel(row.category)} · {t('{0} 项', { '0': row.count })}
                </span>
                <PrivateValue>
                  {({ money: format }) =>
                    format(cnyToDisplay(row.amountCNY, settings), code, custom)
                  }
                </PrivateValue>
              </li>
            ))}
          </ul>
        </Card>
      </PrivacyScope>
      <div className="details-grid">
        <Card title={t('储蓄明细')} subtitle={t('{0} 项', { '0': savings.length })} flush>
          {savings.length === 0 ? (
            <EmptyState title={t('暂无储蓄')} />
          ) : (
            <ul className="detail-list">
              {savings.map((asset) => {
                const meta = asset.meta.kind === 'savings' ? asset.meta : null
                return (
                  <PrivacyScope key={asset.id} scopeId={`detailstab:asset:${asset.id}`}>
                    <li>
                      <div className="detail-main">
                        <strong>{asset.name}</strong>
                        <span>
                          {meta?.bank} · {meta ? savingsTypeLabel(meta.savingsType) : ''}
                          {meta?.termMonths ? ` · ${savingsTermLabel(meta.termMonths)}` : ''}
                          {meta?.annualRate ? t(' · 年化 {0}%', { '0': meta.annualRate }) : ''}
                        </span>
                      </div>
                      <div className="detail-side">
                        <PrivacyEye label={asset.name} />
                        <strong>
                          {
                            <PrivateValue>
                              {({ money: fmMoney, percent: fmPercent }) =>
                                fmMoney(cnyToDisplay(asset.amountCNY, settings), code, custom)
                              }
                            </PrivateValue>
                          }
                        </strong>
                        <span>
                          {
                            <PrivateValue>
                              {({ hidden }) => (hidden ? '••••' : allocation(asset.amountCNY))}
                            </PrivateValue>
                          }{' '}
                          {t('占比')}
                        </span>
                      </div>
                    </li>
                  </PrivacyScope>
                )
              })}
            </ul>
          )}
        </Card>

        <Card title={t('理财明细')} subtitle={t('{0} 项', { '0': investments.length })} flush>
          {investments.length === 0 ? (
            <EmptyState title={t('暂无理财')} />
          ) : (
            <ul className="detail-list">
              {investments.map((asset) => {
                const meta = asset.meta.kind === 'investment' ? asset.meta : null
                const change = meta?.quote?.changePct
                return (
                  <PrivacyScope key={asset.id} scopeId={`detailstab:asset:${asset.id}`}>
                    <li>
                      <div className="detail-main">
                        <strong>{asset.name}</strong>
                        <span>
                          {meta?.market === 'of' ? t('场外基金 · ') : ''}
                          {meta?.code}
                          {
                            <PrivateValue>
                              {({ hidden }) =>
                                meta?.shares
                                  ? hidden
                                    ? ' · ••••'
                                    : t(' · {0} 份', { '0': meta.shares })
                                  : t(' · 手动市值')
                              }
                            </PrivateValue>
                          }
                          {meta?.quote
                            ? meta.quote.fundType === 'money'
                              ? t(' · 万份收益 {0}', { '0': meta.quote.yield ?? '—' })
                              : ` · ${meta.quote.estimated ? t('估值') : t('净值')} ${meta.quote.price} ${meta.quote.currency}`
                            : t(' · 暂无行情')}
                        </span>
                        {meta?.quote ? (
                          <span className="detail-time">
                            {meta.quote.fundType === 'money' ? t('净值日期') : t('行情时间')}{' '}
                            {meta.quote.at}
                          </span>
                        ) : null}
                      </div>
                      <div className="detail-side">
                        <PrivacyEye label={asset.name} />
                        <strong>
                          {
                            <PrivateValue>
                              {({ money: fmMoney, percent: fmPercent }) =>
                                fmMoney(cnyToDisplay(asset.amountCNY, settings), code, custom)
                              }
                            </PrivateValue>
                          }
                        </strong>
                        <span
                          className={`quote-change ${change && change > 0 ? 'up' : change && change < 0 ? 'down' : ''}`}
                        >
                          {
                            <PrivateValue>
                              {({ money: fmMoney, percent: fmPercent }) =>
                                change !== undefined ? fmPercent(change, { signed: true }) : '—'
                              }
                            </PrivateValue>
                          }
                        </span>
                      </div>
                    </li>
                  </PrivacyScope>
                )
              })}
            </ul>
          )}
        </Card>

        <Card title={t('不动产明细')} subtitle={t('{0} 项', { '0': properties.length })} flush>
          {properties.length === 0 ? (
            <EmptyState title={t('暂无不动产')} />
          ) : (
            <ul className="detail-list">
              {properties.map((asset) => {
                const meta = asset.meta.kind === 'realestate' ? asset.meta : null
                return (
                  <PrivacyScope key={asset.id} scopeId={`detailstab:asset:${asset.id}`}>
                    <li>
                      <div className="detail-main">
                        <strong>{asset.name}</strong>
                        <span>{meta?.location || t('未填写位置')}</span>
                      </div>
                      <div className="detail-side">
                        <PrivacyEye label={asset.name} />
                        <strong>
                          {
                            <PrivateValue>
                              {({ money: fmMoney, percent: fmPercent }) =>
                                fmMoney(cnyToDisplay(asset.amountCNY, settings), code, custom)
                              }
                            </PrivateValue>
                          }
                        </strong>
                        <span>
                          {
                            <PrivateValue>
                              {({ hidden }) => (hidden ? '••••' : allocation(asset.amountCNY))}
                            </PrivateValue>
                          }{' '}
                          {t('占比')}
                        </span>
                      </div>
                    </li>
                  </PrivacyScope>
                )
              })}
            </ul>
          )}
        </Card>

        <PrivacyScope scopeId="analysis:details" setting="hideAiAnalysis">
          <Card
            title={
              <span className="analysis-title">
                <Sparkles size={18} /> {t('AI 实时整理')}
              </span>
            }
            subtitle={
              latest
                ? t('更新于 {0}', { '0': formatDateTime(latest.createdAt) })
                : t('点击「获取实时明细」后生成')
            }
            actions={
              <>
                <PrivacyEye label={t('AI 实时整理')} />
                {latest ? (
                  <Badge tone="info">
                    {latest.model === 'local' || latest.model === 'local-fallback'
                      ? t('本地分析')
                      : latest.model}
                  </Badge>
                ) : null}
              </>
            }
          >
            {text ? (
              <PrivateRegion className="analysis-text" hiddenText={t('AI 内容已隐藏')}>{text}</PrivateRegion>
            ) : (
              <p className="muted">{t('还没有实时整理结果。')}</p>
            )}
            <p className="analysis-footnote">
              {t('明细中的数值由本地行情与资产数据计算；AI 只负责解释与提示。')}
            </p>
          </Card>
        </PrivacyScope>
      </div>
    </div>
  )
}
