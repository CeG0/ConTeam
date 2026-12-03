import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useState } from 'react'
import { CON_KINDS, CON_LABELS } from '@shared/memory'
import type { ConKind, SettingsUpdate } from '@shared/types'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { Button, Field, SelectInput, TextInput, Toggle } from '../components/ui'
import { formatDateTime } from '../lib/format'

export function MemorySettings(): React.ReactElement {
  const state = useApp((store) => store.state)!
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const openModal = useApp((store) => store.openModal)
  const config = state.settings.ai.memory
  const [frequency, setFrequency] = useState(String(config.summaryEvery))
  const [selected, setSelected] = useState<ConKind>('economy')
  const [busy, setBusy] = useState(false)
  const memory = state.aiMemories[selected]
  const save = async (
    update: NonNullable<SettingsUpdate['ai']>
  ): Promise<void> => {
    try {
      setState(await api.ai.saveConfig(update))
      showToast(t("AI 记忆与数据权限已更新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }
  const summarize = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.ai.summarizeMemory(selected)
      if (result.state) setState(result.state)
      showToast(
        result.ok
          ? t("长期记忆已总结并保存到本机")
          : result.error || t("暂时无法总结"),
        result.ok ? 'success' : 'error'
      )
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="settings-block">
        <h3>{t("长期记忆")}</h3>
        <p className="muted">
          {t("每轮指一次成功且完整的问答。开启后，每 N 轮会额外请求 AI 把旧摘要与新问答合并，摘要保存在本机；每个摘要最多 4000 字符，待总结问答最多 50 轮。失败保留原记忆，可手动重试。此操作会产生服务商 API 用量。")}</p>
        <div className="settings-row">
          <div>
            <strong>{t("启用定期记忆总结")}</strong>
            <p>{t("同时需要开启聊天历史、配置接口并确认发送范围。")}</p>
          </div>
          <Toggle
            checked={config.enabled}
            onChange={(enabled) => void save({ memory: { enabled } })}
          />
        </div>
        <div className="form-grid">
          <Field label={t("每 N 轮总结一次（2–50）")}>
            <TextInput
              value={frequency}
              onChange={setFrequency}
              type="number"
              min={2}
              max={50}
            />
          </Field>
          <div className="memory-frequency-action">
            <Button
              variant="secondary"
              onClick={() =>
                void save({ memory: { summaryEvery: Number(frequency) } })
              }
            >
              {t("保存频次")}</Button>
          </div>
        </div>
        <div className="settings-row">
          <div>
            <strong>{t("允许跨 Con 共享长期记忆")}</strong>
            <p>
              {t("仅共享下方允许读取来源的摘要；原始聊天记录始终分开。关闭聊天历史时不发送任何长期记忆。")}</p>
          </div>
          <Toggle
            checked={config.shareBetweenCons}
            onChange={(shareBetweenCons) =>
              void save({ memory: { shareBetweenCons } })
            }
          />
        </div>
      </div>
      <div className="settings-block">
        <h3>{t("各 Con 可以读取的数据")}</h3>
        <p className="muted">
          {t("每一行是正在对话的顾问，列是可提供的数据来源。默认各 Con 只读取自己的数据。图片始终不发送；信标详细地址由「备注」开关控制。更改此表或下方发送范围，会清除旧长期记忆与待总结队列，并停止正在进行的 AI 对话。")}</p>
        <table className="memory-access-table">
          <thead>
            <tr>
              <th>{t("顾问")}</th>
              {CON_KINDS.map((source) => (
                <th key={source}>{CON_LABELS[source]}{t("数据")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CON_KINDS.map((target) => (
              <tr key={target}>
                <th>{CON_LABELS[target]}</th>
                {CON_KINDS.map((source) => (
                  <td key={source}>
                    <input
                      type="checkbox"
                      aria-label={t("{0}读取{1}数据", {"0": CON_LABELS[target], "1": CON_LABELS[source]})}
                      checked={config.dataAccess[target][source]}
                      onChange={(event) =>
                        void save({
                          memory: {
                            dataAccess: {
                              [target]: { [source]: event.target.checked }
                            }
                          }
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="settings-block">
        <h3>{t("查看与管理本地记忆")}</h3>
        <Field label={t("选择 Con")}>
          <SelectInput
            value={selected}
            onChange={(value) => setSelected(value as ConKind)}
          >
            {CON_KINDS.map((con) => (
              <option key={con} value={con}>
                {CON_LABELS[con]}
              </option>
            ))}
          </SelectInput>
        </Field>
        <p className="muted">
          {t("待总结")}{Math.floor(memory.pending.length / 2)} {t("轮 ·")}{' '}
          {memory.updatedAt
            ? t("上次更新 {0}", {"0": formatDateTime(memory.updatedAt)})
            : t("尚未生成摘要")}
        </p>
        <pre className="memory-summary">
          {memory.summary || t("还没有长期记忆。开启定期总结并完成问答后会生成。")}
        </pre>
        {memory.lastError ? (
          <p className="form-error">{t("上次总结失败：")}{localizeGeneratedText(memory.lastError)}</p>
        ) : null}
        <div className="button-row">
          <Button
            variant="secondary"
            loading={busy}
            disabled={!memory.pending.length}
            onClick={() => void summarize()}
          >
            {t("立即总结待处理问答")}</Button>
          <Button
            variant="ghost"
            onClick={() =>
              openModal({
                kind: 'confirm',
                title: t("清除长期记忆"),
                message: t("清除{0}的摘要和待总结问答？历史聊天与归档仍然保留。", {"0": CON_LABELS[selected]}),
                onConfirm: () => {
                  void api.ai
                    .clearMemory(selected)
                    .then(setState)
                    .catch((error) => showToast(errorText(error), 'error'))
                }
              })
            }
          >
            {t("清除该 Con 记忆")}</Button>
        </div>
      </div>
    </>
  )
}
