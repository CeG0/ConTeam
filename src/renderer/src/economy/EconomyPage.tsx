import { t } from "@shared/i18n"
import React, { Suspense, lazy, useState } from 'react'
import { FileDown, Plus, RefreshCw } from 'lucide-react'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Segmented, Spinner } from '../components/ui'
import { OverviewTab } from './OverviewTab'
import { DetailsTab } from './DetailsTab'
import { ReportModal } from '../reports/ReportModal'

const ChartsTab = lazy(() => import('./ChartsTab'))

export function EconomyPage(): React.ReactElement {
  const state = useApp((store) => store.state)
  const tab = useApp((store) => store.economyTab)
  const setTab = useApp((store) => store.setEconomyTab)
  const openModal = useApp((store) => store.openModal)
  const showToast = useApp((store) => store.showToast)
  const setState = useApp((store) => store.setState)
  const [refreshing, setRefreshing] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)

  if (!state) return <div />

  const refresh = async (): Promise<void> => {
    setRefreshing(true)
    try {
      const result = await api.market.refresh()
      setState(result.state)
      if (result.message) {
        showToast(result.message, result.updated || result.failed.length ? 'info' : 'error')
      } else {
        showToast(t("行情已刷新（{0} 项）", {"0": result.updated}), 'success')
      }
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <div className="economy-page">
      <div className="page-head">
        <div>
          <div className="page-tabs">
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'overview', label: t("概览") },
                { value: 'charts', label: t("波动分析") },
                { value: 'details', label: t("实时明细") }
              ]}
            />
          </div>
          <p className="page-hint">
            {tab === 'overview'
              ? t("记录资产与今日收支，AI 会结合行情与消费给出每日观察。")
              : tab === 'charts'
                ? t("用每日快照观察总资产与分类资产的波动。")
                : t("按需获取储蓄、理财的实时明细，并让 AI 整理关联信息。")}
          </p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" icon={<FileDown size={16} />} onClick={() => setReportOpen(true)}>
            {t("导出 PDF")}</Button>
          <Button variant="secondary" icon={refreshing ? undefined : <RefreshCw size={16} />} loading={refreshing} onClick={() => void refresh()}>
            {t("刷新行情")}</Button>
          <Button icon={<Plus size={16} />} onClick={() => openModal({ kind: 'transaction' })}>
            {t("记一笔")}</Button>
        </div>
      </div>

      {tab === 'overview' ? <OverviewTab /> : null}
      {tab === 'charts' ? (
        <Suspense fallback={<div className="tab-loading"><Spinner label={t("正在加载图表…")} /></div>}>
          <ChartsTab />
        </Suspense>
      ) : null}
      {tab === 'details' ? <DetailsTab /> : null}
      {reportOpen ? <ReportModal kind="economy" onClose={() => setReportOpen(false)} /> : null}
    </div>
  )
}
