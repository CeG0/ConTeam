import React, { useEffect, useState } from 'react'
import { t } from '@shared/i18n'
import { petMotionKeyword, PET_MOTION_PROMPT_LIMIT } from '@shared/petMotions'
import type { PetMotionKind, PetMotionTarget, PetMotionUpdate, PetMotions } from '@shared/types'
import { Button, Field, TextArea, TextInput, Toggle } from '../components/ui'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'

export function PetMotionSettings({ motions, canEnable }: {
  motions: PetMotions
  canEnable: boolean
}): React.ReactElement {
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [busy, setBusy] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [prompt, setPrompt] = useState(motions.prompt)
  useEffect(() => setPrompt(motions.prompt), [motions.prompt])

  const update = async (values: PetMotionUpdate): Promise<void> => {
    try {
      setState(await api.pet.updateMotions(values))
      showToast(t('桌宠动作设置已保存'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }

  const choose = async (target: PetMotionTarget): Promise<void> => {
    setBusy(true)
    try {
      const result = await api.pet.chooseMotion(target)
      if (!result.ok) {
        if (result.error) showToast(result.error, 'error')
        return
      }
      if (target.kind === 'keyword') setKeyword('')
      showToast(t('桌宠动作图片已保存'), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    } finally {
      setBusy(false)
    }
  }

  const imageButtons = (target: PetMotionTarget, hasImage: boolean): React.ReactElement => (
    <div className="button-row">
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => void choose(target)}>
        {hasImage ? t('更换动作图片') : t('上传动作图片')}
      </Button>
      {hasImage ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void update({ kind: 'remove', target })}>{t('移除')}</Button> : null}
    </div>
  )
  const automatic: Array<[PetMotionKind, string]> = [
    ['idle', t('待机动作')],
    ['drag', t('拖拽动作')],
    ['click', t('点击动作')]
  ]
  const validKeyword = petMotionKeyword(keyword)

  return (
    <div className="settings-block">
      <h3>{t('桌宠动作')}</h3>
      <div className="settings-row">
        <div>
          <strong>{t('启用桌宠动作')}</strong>
          <p>{canEnable ? t('主界面或桌宠气泡显示时，暂停待机、拖拽和点击动作。') : t('请先上传静态桌宠形象，再启用动作')}</p>
        </div>
        {canEnable || motions.enabled ? (
          <Toggle ariaLabel={t('启用桌宠动作')} checked={motions.enabled && canEnable} onChange={(enabled) => void update({ kind: 'enabled', enabled: canEnable && enabled })} />
        ) : null}
      </div>
      {automatic.map(([kind, label]) => (
        <div className="settings-row" key={kind}>
          <strong>{label}</strong>
          {imageButtons({ kind }, Boolean(motions.automatic[kind]))}
        </div>
      ))}
      <h4>{t('自定义词条动作')}</h4>
      {motions.keywords.map(({ keyword: value }) => (
        <div className="settings-row" key={value}>
          <strong>{value}</strong>
          {imageButtons({ kind: 'keyword', keyword: value }, true)}
        </div>
      ))}
      <Field label={t('动作词条')}>
        <TextInput value={keyword} onChange={setKeyword} maxLength={24} placeholder={t('例如：庆祝')} />
      </Field>
      <Button size="sm" variant="secondary" disabled={!validKeyword || busy} onClick={() => {
        if (validKeyword) void choose({ kind: 'keyword', keyword: validKeyword })
      }}>{t('添加词条和图片')}</Button>
      <Field label={t('动作提示词')}>
        <TextArea value={prompt} onChange={setPrompt} maxLength={PET_MOTION_PROMPT_LIMIT} rows={3} />
      </Field>
      <div className="button-row">
        <Button size="sm" disabled={busy} onClick={() => void update({ kind: 'prompt', prompt })}>{t('保存动作提示词')}</Button>
        <Button size="sm" variant="ghost" onClick={() => setPrompt(t('当用户庆祝好消息时，可以另起一行输出【庆祝】。请将示例中的词条换成已配置的动作词条。'))}>
          {t('使用提示词模板')}
        </Button>
      </div>
    </div>
  )
}
