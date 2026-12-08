import React, { useEffect, useState } from 'react'
import { t } from '@shared/i18n'
import { PET_EDGE_MAX_IDLE_SECONDS, PET_EDGE_MIN_IDLE_SECONDS } from '@shared/petEdge'
import type { PetEdgeSettings as PetEdgeSettingsValue, PetEdgeSource, PetEdgeUpdate } from '@shared/types'
import { Button, Field, TextInput, Toggle } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'

export function PetEdgeSettings({ edge }: { edge: PetEdgeSettingsValue }): React.ReactElement {
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [busy, setBusy] = useState<PetEdgeSource | 'idle' | null>(null)
  const [previews, setPreviews] = useState<Partial<Record<PetEdgeSource, string>>>({})
  const [seconds, setSeconds] = useState(String(edge.idleHideSeconds))

  useEffect(() => setSeconds(String(edge.idleHideSeconds)), [edge.idleHideSeconds])

  useEffect(() => {
    let active = true
    void Promise.all(
      (['horizontal', 'vertical'] as const).map(async (source) => {
        try {
          const result = await api.pet.edgePreview(source)
          return [source, result.imageUrl] as const
        } catch {
          return [source, undefined] as const
        }
      })
    ).then((entries) => {
      if (active) setPreviews(Object.fromEntries(entries))
    })
    return () => {
      active = false
    }
  }, [edge.horizontalImage, edge.verticalImage])

  const update = async (payload: PetEdgeUpdate): Promise<void> => {
    setBusy('idle')
    try {
      setState(await api.pet.updateEdge(payload))
      showToast(t('贴边隐藏设置已保存'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const choose = async (source: PetEdgeSource): Promise<void> => {
    setBusy(source)
    try {
      const result = await api.pet.chooseEdgeImage(source)
      if (!result.ok) {
        if (result.error) showToast(result.error, 'error')
        return
      }
      setPreviews((current) => ({ ...current, [source]: result.imageUrl }))
      showToast(t('边缘图片已保存'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const installSamples = async (): Promise<void> => {
    setBusy('idle')
    try {
      setState(await api.pet.installSamples())
      showToast(t('内置示例已加载'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const saveSeconds = (): void => {    const value = Number(seconds)
    if (!Number.isFinite(value) || value < PET_EDGE_MIN_IDLE_SECONDS || value > PET_EDGE_MAX_IDLE_SECONDS) {
      showToast(
        t('空闲时间需在 {0}–{1} 秒之间', {
          '0': PET_EDGE_MIN_IDLE_SECONDS,
          '1': PET_EDGE_MAX_IDLE_SECONDS
        }),
        'error'
      )
      return
    }
    void update({ kind: 'idle-seconds', seconds: value })
  }

  const rows: Array<{ source: PetEdgeSource; label: string; hasImage: boolean }> = [
    {
      source: 'horizontal',
      label: t('水平边缘图片（用于左侧，右侧自动镜像）'),
      hasImage: Boolean(edge.horizontalImage)
    },
    {
      source: 'vertical',
      label: t('垂直边缘图片（用于顶部，底部自动镜像）'),
      hasImage: Boolean(edge.verticalImage)
    }
  ]

  return (
    <div className="settings-block">
      <h3>{t('桌宠贴边隐藏')}</h3>
      <div className="settings-row">
        <div>
          <strong>{t('内置示例')}</strong>
          <p>{t('一键配置两张边缘图和三张动作图，并开启贴边、悬停探出与空闲隐藏。')}</p>
        </div>
        <Button size="sm" disabled={Boolean(busy)} onClick={() => void installSamples()}>
          {t('加载内置示例')}
        </Button>
      </div>
      <div className="settings-row">
        <div>
          <strong>{t('启用贴边隐藏')}</strong>
          <p>{t('桌宠贴近屏幕边缘时自动隐藏，只露出约四分之一。')}</p>
        </div>
        <Toggle
          ariaLabel={t('启用贴边隐藏')}
          checked={edge.enabled}
          onChange={(enabled) => void update({ kind: 'enabled', enabled })}
        />
      </div>
      {rows.map(({ source, label, hasImage }) => (
        <div className="settings-row" key={source}>
          <div>
            <strong>{label}</strong>
            <p>{t('建议使用正方形透明图片；右侧与下侧会自动镜像。')}</p>
            <div className="pet-preview" style={{ width: 96, height: 96 }}>
              {previews[source] ? (
                <img src={previews[source]} alt={label} />
              ) : (
                <span className="muted">{t('未设置')}</span>
              )}
            </div>
            <div className="button-row">
              <Button
                variant="secondary"
                size="sm"
                disabled={Boolean(busy)}
                onClick={() => void choose(source)}
              >
                {hasImage ? t('更换边缘图片') : t('上传边缘图片')}
              </Button>
              {hasImage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={Boolean(busy)}
                  onClick={() => void update({ kind: 'remove', source })}
                >
                  {t('移除边缘图片')}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ))}
      <div className="settings-row">
        <div>
          <strong>{t('悬停时探出')}</strong>
          <p>{t('鼠标靠近已隐藏的桌宠时自动滑出，移开后收回。')}</p>
        </div>
        <Toggle
          ariaLabel={t('悬停时探出')}
          checked={edge.peek}
          onChange={(peek) => void update({ kind: 'peek', enabled: peek })}
        />
      </div>
      <div className="settings-row">
        <div>
          <strong>{t('无操作时自动隐藏')}</strong>
          <p>{t('空闲 {0} 秒后自动滑向最近的屏幕边缘并隐藏。', { '0': edge.idleHideSeconds })}</p>
        </div>
        <Toggle
          ariaLabel={t('无操作时自动隐藏')}
          checked={edge.idleHide}
          onChange={(idleHide) => void update({ kind: 'idle-hide', enabled: idleHide })}
        />
      </div>
      <Field
        label={t('空闲时间（秒）')}
        hint={t('允许 {0}–{1} 秒。', {
          '0': PET_EDGE_MIN_IDLE_SECONDS,
          '1': PET_EDGE_MAX_IDLE_SECONDS
        })}
      >
        <TextInput value={seconds} onChange={setSeconds} maxLength={4} />
      </Field>
      <Button size="sm" disabled={Boolean(busy)} onClick={saveSeconds}>
        {t('保存空闲时间')}
      </Button>
    </div>
  )
}
