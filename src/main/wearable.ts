import { isHealthValue, normalizedHealthDay, wearableEndpoint } from '../shared/health'
import { HEALTH_METRICS, type HealthDeviceDay } from '../shared/healthTypes'
import { t } from '../shared/i18n'

const MAX_RESPONSE_BYTES = 128 * 1024

export async function readWearablePayload(response: Response): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error(t('健康同步返回了无效数据'))
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let body = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > MAX_RESPONSE_BYTES) throw new Error(t('健康同步响应超过大小限制'))
      body += decoder.decode(value, { stream: true })
    }
    const parsed: unknown = JSON.parse(body + decoder.decode())
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    throw new Error(t('健康同步返回了无效数据'))
  } catch (error) {
    await reader.cancel().catch(() => {})
    if (error instanceof SyntaxError || error instanceof TypeError) throw new Error(t('健康同步返回了无效数据'))
    throw error
  } finally {
    reader.releaseLock()
  }
}

export async function fetchWearableDay(
  endpoint: string,
  date: string,
  token: string | null,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<HealthDeviceDay | undefined> {
  const base = wearableEndpoint(endpoint)
  if (!base) throw new Error(t('请填写有效的 HTTPS 健康服务地址'))
  const url = new URL(base.endsWith('/api/v1/health/daily') ? base : `${base}/api/v1/health/daily`)
  url.searchParams.set('date', date)
  const headers = new Headers({ Accept: 'application/json' })
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetcher(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)])
  })
  if (response.status === 204 || response.status === 404) return undefined
  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    throw new Error(t('健康同步请求失败（HTTP {0}）', { '0': response.status }))
  }
  const payload = await readWearablePayload(response)
  if (payload.date !== date || typeof payload.source !== 'string' || !payload.source.trim()) {
    throw new Error(t('健康同步返回的日期或来源无效'))
  }
  const device: HealthDeviceDay = { source: payload.source, syncedAt: new Date().toISOString(), values: {} }
  for (const metric of HEALTH_METRICS) {
    const field = payload[metric]
    const details = field && typeof field === 'object' ? field as Record<string, unknown> : undefined
    const value = details ? details.value : field
    if (!isHealthValue(metric, value)) continue
    const measuredAt = details?.measured_at ?? payload.measured_at
    const method = details?.method ?? (metric === 'hrv_ms' ? payload.hrv_method : undefined)
    device.values[metric] = {
      value,
      measuredAt: typeof measuredAt === 'string' ? measuredAt : undefined,
      method: typeof method === 'string' ? method : undefined
    }
  }
  return Object.keys(device.values).length ? normalizedHealthDay({ date, manual: {}, device }).device : undefined
}
