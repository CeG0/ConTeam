import { localizeGeneratedText } from '@shared/i18n'
import { t } from '@shared/i18n'
import React, { useState } from 'react'
import dayjs from 'dayjs'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { cnyToDisplay, displayCode, displayToCNY } from '@shared/money'
import { formatCurrency } from '../lib/format'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, categoryLabel } from '@shared/categories'
import { Button, Field, Modal, Segmented, SelectInput, TextArea, TextInput } from '../components/ui'

export function TransactionModal({ onClose }: { onClose: () => void }): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0])
  const [customCategory, setCustomCategory] = useState('')
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'))
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [accountId, setAccountId] = useState('')

  if (!state) return <div />
  const code = displayCode(state.settings)
  const categories = type === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES
  const previousCategories = [
    ...new Set(state.transactions.filter((item) => item.type === type).map((item) => item.category))
  ]
    .filter((value) => !categories.includes(value))
    .sort()
  const accounts = state.assets.filter((item) => item.type === 'savings')
  const account = accounts.find((item) => item.id === accountId)
  const projected = account
    ? account.amountCNY +
      (type === 'income' ? 1 : -1) * displayToCNY(Number(amount) || 0, state.settings)
    : null
  const money = (value: number): string =>
    formatCurrency(cnyToDisplay(value, state.settings), code, state.settings.customCurrency)

  const switchType = (next: 'expense' | 'income'): void => {
    setType(next)
    setCustomCategory('')
    setCategory(next === 'expense' ? EXPENSE_CATEGORIES[0] : INCOME_CATEGORIES[0])
  }

  const submit = async (): Promise<void> => {
    setError('')
    if (amount === '' || Number(amount) <= 0) return setError(t('请填写有效金额'))
    const finalCategory = category === '其他' ? customCategory.trim() : category
    if (!finalCategory) return setError(t('请填写自定义类别'))
    if (finalCategory.length > 30) return setError(t('类别名称最多 30 个字符'))
    if (accounts.length && !accountId) return setError(t('请选择收支账户，或明确选择「仅记账」'))
    setBusy(true)
    try {
      const next = await api.finance.addTransaction({
        date,
        type,
        category: finalCategory,
        note: note.trim() || undefined,
        amount: Number(amount),
        accountId: account?.id
      })
      setState(next)
      showToast(t('已记一笔'), 'success')
      onClose()
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('记一笔')}
      subtitle={t('金额以 {0} 记录', { '0': code })}
      onClose={onClose}
      width={520}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('取消')}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {t('保存记录')}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Segmented
          value={type}
          onChange={switchType}
          options={[
            { value: 'expense', label: t('支出') },
            { value: 'income', label: t('收入') }
          ]}
        />
        <Field label={t('金额（{0}）', { '0': code })}>
          <TextInput
            value={amount}
            onChange={setAmount}
            type="number"
            min={0.01}
            step={0.01}
            placeholder="0.00"
            autoFocus
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submit()
            }}
          />
        </Field>
        <Field label={type === 'expense' ? t('支出账户') : t('转入账户')}>
          <SelectInput value={accountId} onChange={setAccountId}>
            <option value="">
              {accounts.length ? t('请选择储蓄账户') : t('暂无储蓄账户，本次仅记账')}
            </option>
            {accounts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} · {money(item.amountCNY)}
              </option>
            ))}
            <option value="__unlinked">{t('仅记账，不调整资产余额')}</option>
          </SelectInput>
        </Field>
        {account && projected !== null ? (
          <p className={projected < 0 ? 'form-error' : 'form-tip'}>
            {account.name}：{money(account.amountCNY)} → {money(projected)}
            {projected < 0 ? t(' · 余额不足') : ''}
          </p>
        ) : null}
        <div className="form-grid">
          <Field label={t('类别')}>
            <SelectInput value={category} onChange={setCategory}>
              {[
                ...categories.filter((value) => value !== '其他'),
                ...previousCategories,
                '其他'
              ].map((item) => (
                <option key={item} value={item}>
                  {item === '其他' ? t('其他（自定义输入）') : categoryLabel(item)}
                </option>
              ))}
            </SelectInput>
          </Field>
          <Field label={t('日期')}>
            <TextInput value={date} onChange={setDate} type="date" />
          </Field>
        </div>
        {category === '其他' ? (
          <Field label={t('自定义类别')}>
            <TextInput
              value={customCategory}
              onChange={setCustomCategory}
              maxLength={30}
              placeholder={t('输入类别名称，保存后可再次选择')}
            />
          </Field>
        ) : null}
        <Field label={t('备注（可选）')}>
          <TextArea
            value={note}
            onChange={setNote}
            rows={2}
            placeholder={t('例如：午餐、地铁、工资')}
          />
        </Field>
        {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}
        <p className="form-tip">
          {t(
            '关联账户后按本次汇率调整余额，删除流水会撤销对应变动。补记只影响当前余额与今日快照。旧版及仅记账流水不调整余额。'
          )}
        </p>
      </div>
    </Modal>
  )
}
