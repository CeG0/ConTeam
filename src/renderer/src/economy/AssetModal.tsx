import { savingsTypeLabel } from '@shared/categories'
import { localizeGeneratedText } from '@shared/i18n'
import { t } from '@shared/i18n'
import React, { useEffect, useState } from 'react'
import { Search, X } from 'lucide-react'
import type { Asset, Market, TickerSearchResult } from '@shared/types'
import { inferMarket, normalizeCodeForMarket } from '@shared/quotes'
import { platformWebUrl } from '@shared/platformLinks'
import { cnyToDisplay, displayCode, displayToCNY } from '@shared/money'
import {
  BANK_NAMES,
  BANK_RATE_SOURCE,
  SAVINGS_TERMS,
  estimateInterest,
  lookupBankRate
} from '@shared/bankRates'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatCNY } from '../lib/format'
import { ASSET_TYPE_LABELS, SAVINGS_TYPES } from '../lib/constants'
import { MARKET_LABELS } from '@shared/quotes'
import {
  Badge,
  Button,
  Field,
  Modal,
  Segmented,
  SelectInput,
  Spinner,
  TextArea,
  TextInput
} from '../components/ui'

export function AssetModal({
  asset,
  onClose
}: {
  asset?: Asset
  onClose: () => void
}): React.ReactElement {
  const state = useApp((store) => store.state)
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [type, setType] = useState<Asset['type']>(asset?.type || 'savings')
  const [name, setName] = useState(asset?.name || '')
  const [amount, setAmount] = useState('')
  const [bank, setBank] = useState('')
  const [savingsType, setSavingsType] = useState('活期')
  const [customSavingsType, setCustomSavingsType] = useState('')
  const [termMonths, setTermMonths] = useState('')
  const [annualRate, setAnnualRate] = useState('')
  const [rateSource, setRateSource] = useState<'reference' | 'manual' | undefined>()
  const [rateAsOf, setRateAsOf] = useState('')
  const [rateConfirmedAt, setRateConfirmedAt] = useState('')
  const [note, setNote] = useState('')
  const [location, setLocation] = useState('')
  const [selected, setSelected] = useState<TickerSearchResult | null>(null)
  const [marketMode, setMarketMode] = useState<'auto' | Market>('auto')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<TickerSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const [shares, setShares] = useState('')
  const [cost, setCost] = useState('')
  const [manualAmount, setManualAmount] = useState('')
  const [platformName, setPlatformName] = useState(
    asset?.meta.kind === 'investment' ? asset.meta.platformName || '' : ''
  )
  const [platformUrl, setPlatformUrl] = useState(
    asset?.meta.kind === 'investment' ? asset.meta.platformUrl || '' : ''
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const settings = state?.settings
  const code = settings ? displayCode(settings) : 'CNY'
  const custom = settings?.customCurrency

  useEffect(() => {
    if (!asset) return
    const meta = asset.meta
    if (meta.kind === 'savings') {
      setBank(meta.bank)
      setSavingsType(SAVINGS_TYPES.includes(meta.savingsType) ? meta.savingsType : '其他')
      setCustomSavingsType(SAVINGS_TYPES.includes(meta.savingsType) ? '' : meta.savingsType)
      setTermMonths(meta.termMonths ? String(meta.termMonths) : '')
      setAnnualRate(meta.annualRate !== undefined ? String(meta.annualRate) : '')
      setRateSource(meta.rateSource)
      setRateAsOf(meta.rateAsOf || '')
      setRateConfirmedAt(meta.rateConfirmedAt || '')
      setNote(meta.note || '')
      if (settings) setAmount(String(Number(cnyToDisplay(asset.amountCNY, settings).toFixed(2))))
    } else if (meta.kind === 'realestate') {
      setLocation(meta.location || '')
      setNote(meta.note || '')
      if (settings) setAmount(String(Number(cnyToDisplay(asset.amountCNY, settings).toFixed(2))))
    } else {
      setMarketMode(meta.market)
      setSelected({
        market: meta.market,
        code: meta.code,
        rawCode: meta.code,
        name: meta.name,
        type: 'EXISTING',
        currency: meta.nativeCurrency,
        fundType: meta.quote?.fundType
      })
      if (meta.shares) setShares(String(meta.shares))
      if (meta.costCNY && settings)
        setCost(String(Number(cnyToDisplay(meta.costCNY, settings).toFixed(2))))
      if (!meta.shares && settings) {
        setManualAmount(String(Number(cnyToDisplay(asset.amountCNY, settings).toFixed(2))))
      }
    }
  }, [asset, settings])

  useEffect(() => {
    if (type !== 'investment') return
    const text = query.trim()
    if (!text) {
      setResults([])
      return
    }
    let alive = true
    setSearching(true)
    const timer = setTimeout(() => {
      void api.market
        .search(text)
        .then((items) => {
          if (alive) setResults(items.slice(0, 8))
        })
        .catch(() => {
          if (alive) setResults([])
        })
        .finally(() => {
          if (alive) setSearching(false)
        })
    }, 260)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, type])

  if (!state || !settings) return <div />

  const pick = (item: TickerSearchResult): void => {
    setSelected(item)
    setMarketMode(item.market)
    setName((current) => current || item.name)
    setQuery('')
    setResults([])
  }

  const commonBank = BANK_NAMES.includes(bank) ? bank : bank ? '__custom' : ''
  const reference =
    type === 'savings'
      ? lookupBankRate(
          bank,
          savingsType,
          savingsType === '定期' ? Number(termMonths) || undefined : undefined
        )
      : null
  const amountCNY = amount ? displayToCNY(Number(amount), settings) : 0
  const estimatedInterest = estimateInterest(
    amountCNY,
    annualRate ? Number(annualRate) : undefined,
    savingsType,
    termMonths ? Number(termMonths) : undefined
  )

  const applyReference = (nextBank: string, nextType: string, nextTerm: string): void => {
    const lookup = lookupBankRate(
      nextBank,
      nextType,
      nextType === '定期' ? Number(nextTerm) || undefined : undefined
    )
    if (lookup) {
      setAnnualRate(String(lookup.rate))
      setRateSource('reference')
      setRateAsOf(lookup.asOf)
      setRateConfirmedAt('')
    } else if (rateSource === 'reference') {
      setAnnualRate('')
      setRateSource(undefined)
      setRateAsOf('')
      setRateConfirmedAt('')
    }
  }

  const useReference = (): void => {
    if (!reference) return
    setAnnualRate(String(reference.rate))
    setRateSource('reference')
    setRateAsOf(reference.asOf)
    setRateConfirmedAt(new Date().toISOString())
  }

  const switchToManualRate = (): void => {
    setAnnualRate('')
    setRateSource('manual')
    setRateAsOf('')
    setRateConfirmedAt('')
  }

  const save = async (): Promise<void> => {
    setError('')
    if (!name.trim()) return setError(t('请填写资产名称'))
    if (type === 'investment') {
      try {
        platformWebUrl(platformUrl)
      } catch (error) {
        return setError(errorText(error))
      }
    }
    if (type === 'savings') {
      if (savingsType === '其他' && !customSavingsType.trim())
        return setError(t('请填写自定义储蓄类型'))
      if (customSavingsType.trim().length > 30) return setError(t('类别名称最多 30 个字符'))
      if (!bank.trim()) return setError(t('请选择或填写银行名称'))
      if (amount === '' || Number(amount) < 0) return setError(t('请填写有效金额'))
      if (savingsType === '定期' && !termMonths) return setError(t('请选择定期存款期限'))
      if (savingsType === '定期' && !annualRate) {
        return setError(t('请填写定期年利率，或选择内置参考利率并确认'))
      }
      if (rateSource === 'reference' && !rateConfirmedAt) {
        return setError(t('请先点「确认使用」确认内置参考利率，或改为手动填写'))
      }
    } else if (type === 'realestate') {
      if (amount === '' || Number(amount) < 0) return setError(t('请填写有效金额'))
    }

    let ticker = selected
    if (type === 'investment') {
      if (!ticker && query.trim()) {
        const market = marketMode === 'auto' ? inferMarket(query.trim()) : marketMode
        if (market === 'of') {
          if (!/^\d{6}$/.test(query.trim())) {
            return setError(t('场外基金代码应为 6 位数字'))
          }
          ticker = {
            market: 'of',
            code: query.trim(),
            rawCode: query.trim(),
            name: query.trim(),
            type: 'FUND',
            currency: 'CNY'
          }
        } else if (market) {
          const code = normalizeCodeForMarket(market, query.trim())
          ticker = {
            market,
            code,
            rawCode: query.trim(),
            name: query.trim(),
            type: 'MANUAL',
            currency: market === 'us' ? 'USD' : market === 'hk' ? 'HKD' : 'CNY'
          }
        }
      }
      if (!ticker) return setError(t('请搜索并选择理财代码，或直接输入有效代码'))
      if (!shares && !manualAmount) return setError(t('请填写持有份额，或填写手动市值'))
    }

    setBusy(true)
    try {
      const input =
        type === 'savings'
          ? {
              id: asset?.id,
              name: name.trim(),
              type,
              amount: Number(amount),
              meta: {
                kind: 'savings' as const,
                bank: bank.trim(),
                savingsType: savingsType === '其他' ? customSavingsType.trim() : savingsType,
                termMonths: savingsType === '定期' && termMonths ? Number(termMonths) : undefined,
                annualRate: annualRate ? Number(annualRate) : undefined,
                rateSource,
                rateAsOf: rateSource === 'reference' ? rateAsOf || undefined : undefined,
                rateConfirmedAt:
                  rateSource === 'reference' ? rateConfirmedAt || undefined : undefined,
                note: note.trim() || undefined
              }
            }
          : type === 'realestate'
            ? {
                id: asset?.id,
                name: name.trim(),
                type,
                amount: Number(amount),
                meta: {
                  kind: 'realestate' as const,
                  location: location.trim() || undefined,
                  note: note.trim() || undefined
                }
              }
            : {
                id: asset?.id,
                name: name.trim(),
                type,
                meta: {
                  kind: 'investment' as const,
                  platformName: platformName.trim() || undefined,
                  platformUrl: platformUrl.trim() || undefined,
                  market: ticker!.market as Market,
                  code: ticker!.code,
                  name: ticker!.name,
                  shares: shares ? Number(shares) : undefined,
                  cost: cost ? Number(cost) : undefined,
                  manualAmount: manualAmount ? Number(manualAmount) : undefined
                }
              }
      const next = await api.assets.upsert(input)
      setState(next)
      showToast(asset ? t('资产已更新') : t('资产已添加'), 'success')
      onClose()
    } catch (requestError) {
      setError(errorText(requestError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={asset ? t('编辑资产') : t('添加资产')}
      subtitle={t('金额以 {0} 录入（可在资产表头切换币种）', { '0': code })}
      onClose={onClose}
      width={640}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('取消')}
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            {asset ? t('保存修改') : t('添加资产')}
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label={t('资产类型')}>
          <Segmented
            value={type}
            onChange={(value) => setType(value)}
            options={[
              { value: 'savings', label: ASSET_TYPE_LABELS.savings },
              { value: 'realestate', label: ASSET_TYPE_LABELS.realestate },
              { value: 'investment', label: ASSET_TYPE_LABELS.investment }
            ]}
          />
        </Field>

        <div className="form-grid">
          <Field label={t('资产名称')}>
            <TextInput
              value={name}
              onChange={setName}
              placeholder={t('例如：招商银行活期、茅台股票')}
              maxLength={50}
            />
          </Field>

          {type === 'savings' || type === 'realestate' ? (
            <Field label={t('金额（{0}）', { '0': code })}>
              <TextInput
                value={amount}
                onChange={setAmount}
                type="number"
                min={0}
                step={0.01}
                placeholder="0.00"
              />
            </Field>
          ) : null}
        </div>

        {type === 'savings' ? (
          <>
            <div className="form-grid">
              <Field label={t('银行')}>
                <SelectInput
                  value={commonBank}
                  onChange={(value) => {
                    if (value === '__custom') {
                      setBank('')
                      setAnnualRate('')
                      setRateSource(undefined)
                      setRateAsOf('')
                      setRateConfirmedAt('')
                      return
                    }
                    setBank(value)
                    applyReference(value, savingsType, termMonths)
                  }}
                >
                  <option value="">{t('请选择银行')}</option>
                  {BANK_NAMES.map((item) => (
                    <option key={item} value={item}>
                      {t(item)}
                    </option>
                  ))}
                  <option value="__custom">{t('其他银行（手动输入）')}</option>
                </SelectInput>
              </Field>
              <Field label={t('储蓄类型')}>
                <SelectInput
                  value={savingsType}
                  onChange={(value) => {
                    setSavingsType(value)
                    const nextTerm = value === '定期' ? termMonths : ''
                    if (value !== '定期') setTermMonths('')
                    applyReference(bank, value, nextTerm)
                  }}
                >
                  {SAVINGS_TYPES.map((item) => (
                    <option key={item} value={item}>
                      {item === '其他' ? t('其他（自定义输入）') : savingsTypeLabel(item)}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            </div>

            {savingsType === '其他' ? (
              <Field label={t('自定义储蓄类型')}>
                <TextInput
                  value={customSavingsType}
                  onChange={setCustomSavingsType}
                  maxLength={30}
                  placeholder={t('输入储蓄类型名称')}
                />
              </Field>
            ) : null}
            {commonBank === '__custom' ? (
              <Field label={t('银行名称')}>
                <TextInput
                  value={bank}
                  onChange={(value) => {
                    setBank(value)
                    if (rateSource === 'reference') {
                      setAnnualRate('')
                      setRateSource(undefined)
                      setRateAsOf('')
                      setRateConfirmedAt('')
                    }
                  }}
                  placeholder={t('例如：某某银行')}
                  maxLength={40}
                />
              </Field>
            ) : null}

            {savingsType === '定期' ? (
              <Field label={t('定期期限')}>
                <SelectInput
                  value={termMonths}
                  onChange={(value) => {
                    setTermMonths(value)
                    applyReference(bank, savingsType, value)
                  }}
                >
                  <option value="">{t('请选择期限')}</option>
                  {SAVINGS_TERMS.map((item) => (
                    <option key={item.months} value={String(item.months)}>
                      {item.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
            ) : null}

            <Field
              label={t('年利率（%）')}
              hint={t('AI 会参考银行、储蓄类型、期限和利率分析储蓄结构。')}
            >
              <TextInput
                value={annualRate}
                onChange={(value) => {
                  setAnnualRate(value)
                  setRateSource('manual')
                  setRateAsOf('')
                  setRateConfirmedAt('')
                }}
                type="number"
                min={0}
                max={100}
                step={0.01}
                placeholder={
                  reference ? t('参考 {0}%', { '0': reference.rate }) : t('请输入实际年利率')
                }
              />
            </Field>

            {reference && rateSource !== 'manual' ? (
              <div className="rate-card">
                <div className="rate-card-main">
                  <strong>
                    {t('参考年利率')}
                    {reference.rate}%
                  </strong>
                  <span>
                    {t('截至')}
                    {reference.asOf} · {t(BANK_RATE_SOURCE)}
                    {t('；可能随银行调整，请以实际挂牌为准')}
                  </span>
                </div>
                <div className="row-actions">
                  {rateSource === 'reference' && rateConfirmedAt ? (
                    <Badge tone="success">{t('已确认')}</Badge>
                  ) : null}
                  <Button size="sm" variant="soft" onClick={useReference}>
                    {t('确认使用')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={switchToManualRate}>
                    {t('手动填写')}
                  </Button>
                </div>
              </div>
            ) : null}

            {!reference && savingsType === '定期' ? (
              <p className="form-tip">
                {t('该银行/期限暂无内置参考利率，请填写最近一次在银行看到的实际年利率。')}
              </p>
            ) : null}

            {estimatedInterest > 0 ? (
              <p className="form-tip">
                {savingsType === '定期' ? t('预计到期利息') : t('预计年利息')}：
                {formatCNY(estimatedInterest, settings)}
                {t('（按单利估算，仅供参考）')}
              </p>
            ) : null}
          </>
        ) : null}

        {type === 'realestate' ? (
          <Field label={t('位置 / 备注')}>
            <TextInput
              value={location}
              onChange={setLocation}
              placeholder={t('例如：上海市浦东新区')}
              maxLength={120}
            />
          </Field>
        ) : null}

        {type === 'investment' ? (
          <>
            <div className="form-grid">
              <Field label={t('平台名称（可选）')}>
                <TextInput
                  value={platformName}
                  onChange={setPlatformName}
                  maxLength={50}
                  placeholder={t('例如：支付宝、基金公司官网')}
                />
              </Field>
              <Field
                label={t('平台网页链接（可选）')}
                hint={t('填写 http:// 或 https:// 地址，保存后可用默认浏览器打开。')}
              >
                <TextInput
                  value={platformUrl}
                  onChange={setPlatformUrl}
                  maxLength={2048}
                  placeholder="https://…"
                />
              </Field>
            </div>
            <Field
              label={t('市场 / 类型')}
              hint={t('场外基金支持支付宝、天天基金等 6 位基金代码；股票/ETF 可保持自动识别。')}
            >
              <SelectInput
                value={marketMode}
                onChange={(value) => {
                  setMarketMode(value as 'auto' | Market)
                  setSelected(null)
                  setResults([])
                }}
              >
                <option value="auto">{t('自动识别（股票 / 场内 ETF）')}</option>
                <option value="of">{t('场外基金（支付宝 / 天天基金等）')}</option>
                <option value="sh">{t('沪市')}</option>
                <option value="sz">{t('深市')}</option>
                <option value="bj">{t('北交所')}</option>
                <option value="hk">{t('港股')}</option>
                <option value="us">{t('美股')}</option>
              </SelectInput>
            </Field>
            <Field
              label={t('理财代码')}
              hint={t('支持 A 股、场内 ETF、港股、美股、场外基金；输入中文名或代码搜索。')}
            >
              {selected ? (
                <div className="ticker-selected">
                  <div>
                    <Badge tone="info">{MARKET_LABELS[selected.market]}</Badge>
                    <strong>{selected.name}</strong>
                    <span>
                      {selected.code} · {selected.currency}
                    </span>
                  </div>
                  <button type="button" onClick={() => setSelected(null)}>
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <div className="ticker-search-wrap">
                  <div className="input-with-icon">
                    <Search size={16} />
                    <TextInput
                      value={query}
                      onChange={setQuery}
                      placeholder={t('搜索 600519 / 510300 / 00700 / AAPL')}
                      maxLength={40}
                    />
                  </div>
                  {searching ? (
                    <div className="ticker-loading">
                      <Spinner label={t('搜索中…')} />
                    </div>
                  ) : null}
                  {results.length > 0 ? (
                    <div className="ticker-results">
                      {results.map((item) => (
                        <button
                          type="button"
                          key={`${item.market}-${item.code}`}
                          onClick={() => pick(item)}
                        >
                          <span className="ticker-market">{MARKET_LABELS[item.market]}</span>
                          <span className="ticker-name">{item.name}</span>
                          <span className="ticker-code">{item.code}</span>
                          <span className="ticker-currency">{item.currency}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </Field>

            {selected?.market === 'of' || marketMode === 'of' ? (
              <p className="form-tip">
                {t(
                  '场外基金没有交易所实时价，按 T+1 净值估值；有盘中估值时优先显示估值。 货币基金按 1 元净值估值，行情显示万份收益。接口失败时可填写手动市值。'
                )}
              </p>
            ) : null}

            <div className="form-grid">
              <Field label={t('持有份额（可选）')} hint={t('填写后按行情自动估算市值。')}>
                <TextInput
                  value={shares}
                  onChange={setShares}
                  type="number"
                  min={0}
                  step={0.0001}
                  placeholder={t('例如 100')}
                />
              </Field>
              <Field label={t('成本（{0}，可选）', { '0': code })}>
                <TextInput
                  value={cost}
                  onChange={setCost}
                  type="number"
                  min={0}
                  step={0.01}
                  placeholder={t('总成本')}
                />
              </Field>
            </div>

            {!shares ? (
              <Field
                label={t('手动市值（{0}）', { '0': code })}
                hint={t('未填写份额时，需要手动维护该理财的市值。')}
              >
                <TextInput
                  value={manualAmount}
                  onChange={setManualAmount}
                  type="number"
                  min={0}
                  step={0.01}
                  placeholder="0.00"
                />
              </Field>
            ) : null}
          </>
        ) : null}

        <Field label={t('备注（可选）')}>
          <TextArea value={note} onChange={setNote} rows={2} placeholder={t('补充说明')} />
        </Field>

        {error ? <div className="form-error">{localizeGeneratedText(error)}</div> : null}
        <p className="form-tip">
          {t('当前显示币种：')}
          {code}
          {custom ? `（${custom.name}）` : ''}
          {t('。资产内部以人民币为基准换算，切换币种只改变显示。')}
        </p>
      </div>
    </Modal>
  )
}
