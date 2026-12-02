import { describe, expect, it } from 'vitest'
import {
  buildSymbol,
  inferMarket,
  normalizeUsCode,
  parseErApiRate,
  parseFxPayload,
  parseFundNavPayload,
  parseQuoteResponse,
  parseSearchHint,
  parseTencentFundQuotes
} from '../src/shared/quotes'

const CN_QUOTE =
  'v_sh600519="1~贵州茅台~600519~1472.36~1469.00~1469.99~39808~22287~17521~1472.32~1~1472.31~2~1472.30~2~1472.26~19~1472.25~7~1472.36~2~1473.00~6~1473.03~2~1473.60~3~1473.68~2~~20261127161454~3.36~0.23~1481.41~1452.99~1472.36/39808/5849112431~39808~584911~0.32~22.40~~1481.41~1452.99~1.93~18405.70~18405.70~6.79~1615.90~1322.10~0.81~16~1469.32~21.41~22.36~~~-0.07~584911.2431~161.9596~11~   A~GP-A~9.13~-0.90~3.53~30.29~26.74~1539.98~1151.01~2.58~5.77~13.93~1250081601~1250081601~34.78~7.39~1250081601~~~5.52~-0.43~~CNY~0~___D__F__N~1475.60~-76~";'

const HK_QUOTE =
  'v_hk00700="100~腾讯控股~00700~352.000~341.000~340.000~35593034.0~0~0~352.000~0~0~0~0~0~0~0~0~0~352.000~0~0~0~0~0~0~0~0~0~35593034.0~2026/11/27 16:09:04~11.000~3.23~353.400~339.600~352.000~35593034.0~12403560872.650~0~12.86~~0~0~4.05~32006.1098~32006.1098~TENCENT~1.51~633.700~333.000~1.17~-5.22~0~0~0~0~0~11.64~2.27~0.39~100~-40.71~2.33~GP~19.38~10.24~-8.95~-8.24~-19.67~9092644829.00~9092644829.00~11.59~5.315~348.483~-31.07~HKD~1~50";'

const US_QUOTE =
  'v_usAAPL="200~苹果~AAPL.OQ~355.58~354.07~353.48~54285255~0~0~354.90~80~0~0~0~0~0~0~0~0~355.20~40~0~0~0~0~0~0~0~0~~2026-11-25 16:00:02~1.51~0.43~356.75~345.13~USD~54285255~19139139269~0.37~39.60~~39.60~~3.28~51641.27766~51673.53276~Apple Inc.~8.98~360.83~242.57~40~46.10~0.30~51673.53276~31.25~1.82~GP~142.26~34.61~0.20~1.99~9.51~14532182000~14523110878~0.98~39.60~1.07~352.57~~~~~";'

describe('Tencent quote parsing', () => {
  it('parses A-share, HK and US quotes with the shared field indices', () => {
    const parsed = parseQuoteResponse(`${CN_QUOTE}${HK_QUOTE}${US_QUOTE}`)
    expect(parsed).toHaveLength(3)
    const cn = parsed.find((item) => item.symbol === 'sh600519')
    const hk = parsed.find((item) => item.symbol === 'hk00700')
    const us = parsed.find((item) => item.symbol === 'usAAPL')
    expect(cn?.quote.price).toBe(1472.36)
    expect(cn?.quote.prevClose).toBe(1469)
    expect(cn?.quote.changePct).toBe(0.23)
    expect(cn?.quote.currency).toBe('CNY')
    expect(hk?.quote.currency).toBe('HKD')
    expect(us?.quote.price).toBe(355.58)
    expect(us?.quote.currency).toBe('USD')
  })

  it('ignores invalid quote payloads', () => {
    expect(parseQuoteResponse('v_pv_none_match="1";')).toEqual([])
  })
})

describe('search and symbol normalization', () => {
  it('decodes unicode escapes and filters markets', () => {
    const results = parseSearchHint(
      'v_hint="us~aapl.oq~\\u82f9\\u679c~pg~GP^sh~600519~\\u8d35\\u5dde\\u8305\\u53f0~gzmt~GP-A^jj~007005~\\u4e2d\\u91d1~zj~KJ";'
    )
    expect(results).toHaveLength(3)
    expect(results[0]).toMatchObject({ market: 'us', code: 'AAPL', name: '苹果', currency: 'USD' })
    expect(results[1]).toMatchObject({ market: 'sh', code: '600519', name: '贵州茅台' })
    expect(results[2]).toMatchObject({ market: 'of', code: '007005', name: '中金', currency: 'CNY' })
  })

  it('normalizes US exchange suffixes and preserves class dots', () => {
    expect(normalizeUsCode('aapl.oq')).toBe('AAPL')
    expect(normalizeUsCode('brk.b.n')).toBe('BRK.B')
    expect(buildSymbol('us', 'BRK.B')).toBe('usBRK.B')
    expect(buildSymbol('hk', '00700')).toBe('hk00700')
  })

  it('infers markets from manually entered codes', () => {
    expect(inferMarket('600519')).toBe('sh')
    expect(inferMarket('000001')).toBe('sz')
    expect(inferMarket('833171')).toBe('bj')
    expect(inferMarket('00700')).toBe('hk')
    expect(inferMarket('AAPL')).toBe('us')
    expect(inferMarket('???')).toBeNull()
  })
})

describe('OTC fund quotes', () => {
  it('parses a normal fund NAV/estimate payload', () => {
    const parsed = parseFundNavPayload({
      Datas: [
        {
          FCODE: '005827',
          SHORTNAME: '易方达蓝筹精选混合',
          NAV: '1.3711',
          ACCNAV: '1.3711',
          NAVCHGRT: '2.62',
          GSZ: '1.3900',
          GSZZL: '1.38',
          PDATE: '2026-11-27',
          GZTIME: '2026-11-28 14:30'
        }
      ]
    })
    expect(parsed).toHaveLength(1)
    expect(parsed[0].code).toBe('005827')
    expect(parsed[0].quote.kind).toBe('fund')
    expect(parsed[0].quote.price).toBe(1.39)
    expect(parsed[0].quote.prevClose).toBe(1.3711)
    expect(parsed[0].quote.estimated).toBe(true)
    expect(parsed[0].quote.navDate).toBe('2026-11-27')
  })

  it('handles a money fund as 1 CNY NAV with 万份收益', () => {
    const parsed = parseFundNavPayload({
      Datas: [
        {
          FCODE: '000198',
          SHORTNAME: '天弘余额宝货币',
          NAV: '0.2308',
          ACCNAV: '0.8040',
          NAVCHGRT: '--',
          GSZ: null,
          GSZZL: null,
          PDATE: '2026-11-27',
          GZTIME: null
        }
      ]
    })
    expect(parsed[0].quote.fundType).toBe('money')
    expect(parsed[0].quote.price).toBe(1)
    expect(parsed[0].quote.yield).toBe(0.2308)
  })

  it('falls back to Tencent jj fund quotes', () => {
    const parsed = parseTencentFundQuotes(
      'v_jj110011="110011~易方达优质精选混合(QDII)~0.0000~0.0000~~4.0020~5.7920~0.3536~2026-11-27~";'
    )
    expect(parsed).toHaveLength(1)
    expect(parsed[0].quote.price).toBe(4.002)
    expect(parsed[0].quote.changePct).toBe(0.3536)
    expect(parsed[0].quote.navDate).toBe('2026-11-27')
  })
})

describe('FX parsing', () => {
  it('reads the CNY-per-unit rate from Tencent FX payloads', () => {
    const raw =
      'v_whUSDCNY="310~美元人民币~USDCNY~6.6543~0~20261127170126~6.6600~6.6603~6.6658~6.6535~6.6543~6.6545~-0.0057~-0.09~-0.26~-0.25~0.00~-0.97~-4.76~7.0832~6.6449~2026-11-27";'
    expect(parseFxPayload(raw, 'USD')).toBeCloseTo(6.6543, 6)
    expect(parseFxPayload(raw, 'EUR')).toBeNull()
  })

  it('derives cross rates from open.er-api data', () => {
    const data = { result: 'success', rates: { CNY: 6.65, USD: 1, EUR: 0.92 } }
    expect(parseErApiRate(data, 'EUR')).toBeCloseTo(6.65 / 0.92, 6)
    expect(parseErApiRate(data, 'GBP')).toBeNull()
  })
})
