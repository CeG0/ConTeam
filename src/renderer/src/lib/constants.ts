import { t } from "@shared/i18n"
import type { CurrencyCode } from '@shared/types'
import { PET_BUILTINS } from '@shared/pets'

export const DISPLAY_CURRENCIES: Array<{ value: CurrencyCode; label: string }> = [
  { value: 'USD', get label() { return t("美元 USD") } },
  { value: 'CNY', get label() { return t("人民币 RMB") } },
  { value: 'GBP', get label() { return t("英镑 GBP") } },
  { value: 'HKD', get label() { return t("港元 HKD") } },
  { value: 'EUR', get label() { return t("欧元 EUR") } },
  { value: 'CUSTOM', get label() { return t("自定义币种") } }
]

export const ASSET_TYPE_LABELS: Record<string, string> = {
  get savings() { return t("储蓄") },
  get realestate() { return t("不动产") },
  get investment() { return t("理财") }
}

export const SAVINGS_TYPES = ['活期', '定期', '大额存单', '通知存款', '结构性存款', '其他']

export const EXPENSE_CATEGORIES = ['餐饮', '交通', '购物', '居住', '娱乐', '医疗', '教育', '人情', '其他']
export const INCOME_CATEGORIES = ['工资', '奖金', '理财收益', '兼职', '红包', '其他']

export const AI_MODEL_PRESETS = [
  { value: 'deepseek-chat', label: 'DeepSeek · deepseek-chat' },
  { value: 'deepseek-reasoner', label: 'DeepSeek · deepseek-reasoner' },
  { value: 'gpt-4o-mini', label: 'OpenAI · gpt-4o-mini' },
  { value: 'gpt-4.1-mini', label: 'OpenAI · gpt-4.1-mini' },
  { value: 'qwen-plus', get label() { return t("通义千问 · qwen-plus") } },
  { value: 'glm-4.7-flash', get label() { return t("智谱 · glm-4.7-flash") } },
  { value: 'glm-4.6', get label() { return t("智谱 · glm-4.6") } },
  { value: 'llama3.1', label: 'Ollama · llama3.1' }
]

export const AI_PROVIDERS = [
  {
    id: 'zhipu',
    get label() { return t("智谱 GLM") },
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    get hint() { return t("智谱请使用 /api/paas/v4，不要额外加 /v1") }
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    get hint() { return t("DeepSeek 的 OpenAI 兼容地址") }
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    get hint() { return t("OpenAI 官方接口") }
  },
  {
    id: 'qwen',
    get label() { return t("通义千问") },
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    get hint() { return t("阿里云百炼 OpenAI 兼容模式") }
  },
  {
    id: 'moonshot',
    label: 'Moonshot',
    baseUrl: 'https://api.moonshot.cn/v1',
    get hint() { return t("Moonshot OpenAI 兼容接口") }
  },
  {
    id: 'ollama',
    get label() { return t("Ollama 本地") },
    baseUrl: 'http://127.0.0.1:11434/v1',
    get hint() { return t("本地 Ollama，需要先运行服务") }
  },
  {
    id: 'custom',
    get label() { return t("自定义") },
    baseUrl: '',
    get hint() { return t("按服务商文档填写完整 Base URL") }
  }
]

export const BUILTIN_PETS = PET_BUILTINS

export const PET_SIZES = [
  { value: 'sm', get label() { return t("小") } },
  { value: 'md', get label() { return t("中") } },
  { value: 'lg', get label() { return t("大") } }
] as const

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']
