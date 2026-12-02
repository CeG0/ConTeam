import { t } from "@shared/i18n"
import React from 'react'
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react'
import type { Asset, CurrencyCode } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { savingsTermLabel } from '@shared/bankRates'
import { DISPLAY_CURRENCIES, ASSET_TYPE_LABELS } from '../lib/constants'
import { formatCurrency, formatPercent } from '../lib/format'
import { Badge, Button, Card, EmptyState, IconButton, SelectInput } from '../components/ui'

export function AssetTable(): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)

  if (!state) return <div />
  const derived = state.derived
  const code = derived.displayCurrency
  const custom = state.settings.customCurrency

  const changeCurrency = async (value: string): Promise<void> => {
    if (value === 'CUSTOM' && !custom) {
      openModal({ kind: 'settings', tab: 'currency' })
      showToast(t("请先设置自定义币种"), 'info')
      return
    }
    try {
      const next = await api.state.updateSettings({ displayCurrency: value as CurrencyCode })
      setState(next)
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const remove = (asset: Asset): void => {
    openModal({
      kind: 'confirm',
      title: t("删除资产"),
      message: t("确定删除「{0}」吗？历史快照会保留，但该资产不再计入总资产。", {"0": asset.name}),
      onConfirm: () => {
        void api.assets
          .remove(asset.id)
          .then((next) => {
            setState(next)
            showToast(t("资产已删除"), 'success')
          })
          .catch((error) => showToast(errorText(error), 'error'))
      }
    })
  }

  const detailOf = (asset: Asset): string => {
    const meta = asset.meta
    if (meta.kind === 'savings') {
      return [
        meta.bank,
        meta.savingsType,
        meta.termMonths ? savingsTermLabel(meta.termMonths) : '',
        meta.annualRate ? t("年化 {0}%", {"0": meta.annualRate}) : ''
      ]
        .filter(Boolean)
        .join(' · ')
    }
    if (meta.kind === 'realestate') return meta.location || t("不动产")
    const parts = [meta.market === 'of' ? t("场外基金") : '', meta.code].filter(Boolean)
    if (meta.shares) parts.push(t("{0} 份", {"0": meta.shares}))
    if (meta.quote) {
      if (meta.quote.fundType === 'money') {
        parts.push(t("万份收益 {0}", {"0": meta.quote.yield ?? '—'}))
      } else {
        parts.push(
          `${meta.quote.estimated ? t("估值") : t("净值")} ${meta.quote.price} ${meta.quote.currency}${
            meta.quote.navDate ? ` · ${meta.quote.navDate}` : ''
          }`
        )
      }
    } else {
      parts.push(t("暂无行情"))
    }
    return parts.join(' · ')
  }

  return (
    <Card
      title={t("资产概况")}
      subtitle={t("合计 {0} · {1} 项", {"0": formatCurrency(derived.totalDisplay, code, custom), "1": derived.assets.length})}
      className="asset-card"
      flush
      actions={
        <div className="asset-actions">
          <SelectInput value={state.settings.displayCurrency} onChange={(value) => void changeCurrency(value)}>
            {DISPLAY_CURRENCIES.map((currency) => (
              <option value={currency.value} key={currency.value}>
                {currency.label}
              </option>
            ))}
          </SelectInput>
          <Button size="sm" icon={<Plus size={15} />} onClick={() => openModal({ kind: 'asset' })}>
            {t("添加资产行")}</Button>
        </div>
      }
    >
      {derived.assets.length === 0 ? (
        <EmptyState
          icon={<Plus size={22} />}
          title={t("还没有资产记录")}
          description={t("添加储蓄、不动产或理财，开始记录你的资产全貌。")}
          action={
            <Button size="sm" onClick={() => openModal({ kind: 'asset' })}>
              {t("添加第一项资产")}</Button>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="asset-table">
            <thead>
              <tr>
                <th>{t("资产名称")}</th>
                <th className="align-right">{t("金额（")}{code}）</th>
                <th>{t("类型")}</th>
                <th>{t("详情")}</th>
                <th className="align-right">{t("操作")}</th>
              </tr>
            </thead>
            <tbody>
              {derived.assets.map((view) => {
                const asset = view.asset
                const changePct = view.changePct
                return (
                  <tr key={asset.id}>
                    <td>
                      <div className="asset-name">{asset.name}</div>
                    </td>
                    <td className="align-right">
                      <div className="asset-amount">
                        {formatCurrency(view.displayAmount, code, custom)}
                      </div>
                      {asset.type === 'investment' && changePct !== undefined ? (
                        <span
                          className={`quote-change ${
                            changePct > 0 ? 'up' : changePct < 0 ? 'down' : ''
                          }`}
                        >
                          {formatPercent(changePct, { signed: true })}
                        </span>
                      ) : null}
                    </td>
                    <td>
                      <Badge tone={asset.type === 'investment' ? 'info' : asset.type === 'savings' ? 'success' : 'neutral'}>
                        {ASSET_TYPE_LABELS[asset.type]}
                      </Badge>
                    </td>
                    <td>
                      <div className="asset-detail">{detailOf(asset)}</div>
                      {asset.meta.kind === 'investment' && asset.meta.platformName ? <div className="asset-quote-time">{t("平台：")}{asset.meta.platformName}</div> : null}
                      {view.quoteAt ? <div className="asset-quote-time">{t("行情")}{view.quoteAt}</div> : null}
                    </td>
                    <td className="align-right">
                      <div className="row-actions">
                        {asset.meta.kind === 'investment' && asset.meta.platformUrl ? (
                          <Button size="sm" variant="ghost" icon={<ExternalLink size={14} />} onClick={() => {
                            void api.assets.openPlatform(asset.id).catch((error) => showToast(errorText(error), 'error'))
                          }}>{t("打开平台")}</Button>
                        ) : null}
                        <IconButton title={t("编辑")} onClick={() => openModal({ kind: 'asset', asset })}>
                          <Pencil size={15} />
                        </IconButton>
                        <IconButton title={t("删除")} danger onClick={() => remove(asset)}>
                          <Trash2 size={15} />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td>{t("总计")}</td>
                <td className="align-right">{formatCurrency(derived.totalDisplay, code, custom)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Card>
  )
}
