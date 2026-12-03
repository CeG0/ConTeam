import { t } from "./i18n"
import type {
  DietState,
  FoodBeacon,
  FoodBeaconInput,
  Recipe,
  RecipeInput
} from './types'

export const DIET_IMAGE_MAX_BYTES = 1024 * 1024
export const DIET_ITEM_LIMIT = 500
export const RECIPE_REVISION_LIMIT = 1000

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function validDietImage(value: unknown): value is string {
  if (
    typeof value !== 'string' ||
    value.length > Math.ceil((DIET_IMAGE_MAX_BYTES * 4) / 3) + 64
  )
    return false
  return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(
    value
  )
}

function image(value: unknown): string | undefined {
  if (!value) return undefined
  if (!validDietImage(value))
    throw new Error(t("图片格式无效或超过 1 MB，请重新选择 PNG、JPG 或 WebP 图片"))
  return value
}

export function saveRecipe(
  diet: DietState,
  input: RecipeInput,
  id: string,
  now = new Date()
): Recipe {
  const old = diet.recipes.find((item) => item.id === id)
  if (input.id && !old) throw new Error(t("食谱不存在"))
  if (!old && diet.recipes.length >= DIET_ITEM_LIMIT)
    throw new Error(t("食谱数量已达 500 条上限"))
  const name = text(input.name, 100)
  const method = text(input.method, 12000)
  if (!name) throw new Error(t("请填写菜品名称"))
  if (!method) throw new Error(t("请填写制作方法"))
  if (!['active', 'retired'].includes(input.status))
    throw new Error(t("食谱状态无效"))
  const recipe: Recipe = {
    id,
    name,
    tags: [
      ...new Set(
        (Array.isArray(input.tags) ? input.tags : [])
          .map((item) => text(item, 30))
          .filter(Boolean)
      )
    ].slice(0, 20),
    ingredients: text(input.ingredients, 6000),
    method,
    notes: text(input.notes, 3000),
    image: image(input.image),
    status: input.status,
    createdAt: old?.createdAt || now.toISOString(),
    updatedAt: now.toISOString()
  }
  const { image: _image, ...snapshot } = recipe
  diet.revisions.push({
    id: `revision-${id}-${now.getTime()}-${Math.random().toString(16).slice(2, 8)}`,
    recipeId: id,
    at: now.toISOString(),
    action: !old
      ? 'create'
      : old.status !== recipe.status
        ? recipe.status === 'retired'
          ? 'retire'
          : 'restore'
        : 'update',
    snapshot: { ...snapshot, tags: [...snapshot.tags] }
  })
  diet.revisions = diet.revisions.slice(-RECIPE_REVISION_LIMIT)
  if (old) diet.recipes[diet.recipes.indexOf(old)] = recipe
  else diet.recipes.push(recipe)
  return recipe
}

export function saveBeacon(
  diet: DietState,
  input: FoodBeaconInput,
  id: string,
  now = new Date()
): FoodBeacon {
  const old = diet.beacons.find((item) => item.id === id)
  if (input.id && !old) throw new Error(t("美食信标不存在"))
  if (!old && diet.beacons.length >= DIET_ITEM_LIMIT)
    throw new Error(t("美食信标数量已达 500 条上限"))
  const name = text(input.name, 100)
  const address = text(input.address, 500)
  if (!name || !address) throw new Error(t("请填写美食名称和地址"))
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5)
    throw new Error(t("心动值应为 1 至 5 星"))
  if (!['active', 'invalid'].includes(input.status))
    throw new Error(t("信标状态无效"))
  const beacon: FoodBeacon = {
    id,
    name,
    address,
    rating: input.rating,
    notes: text(input.notes, 3000),
    image: image(input.image),
    status: input.status,
    createdAt: old?.createdAt || now.toISOString(),
    updatedAt: now.toISOString()
  }
  if (old) diet.beacons[diet.beacons.indexOf(old)] = beacon
  else diet.beacons.push(beacon)
  return beacon
}

export function exclusionTerms(value: string): string[] {
  return [
    ...new Set(
      value
        .toLocaleLowerCase()
        .split(/[\s,，;；、\n]+/)
        .map((term) => term.trim())
        .filter(Boolean)
    )
  ].slice(0, 50)
}

/** 排除词只取消命中项，其他手工勾选保持不变。 */
export function recipeMatchesExclusion(
  recipe: Omit<Recipe, 'image'>,
  terms: string[]
): boolean {
  const haystack = [
    recipe.name,
    ...recipe.tags,
    recipe.ingredients,
    recipe.method,
    recipe.notes
  ]
    .join('\n')
    .toLocaleLowerCase()
  return terms.some((term) => haystack.includes(term.toLocaleLowerCase()))
}

export function normalizeDiet(raw: unknown): DietState {
  const base: DietState = { recipes: [], beacons: [], revisions: [] }
  if (!raw || typeof raw !== 'object') return base
  const input = raw as DietState
  for (const item of (Array.isArray(input.recipes) ? input.recipes : []).slice(
    0,
    DIET_ITEM_LIMIT
  )) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      base.recipes.some((entry) => entry.id === item.id)
    )
      continue
    try {
      const recipe = saveRecipe(
        base,
        {
          ...item,
          id: undefined,
          image: validDietImage(item.image) ? item.image : undefined
        },
        item.id
      )
      recipe.createdAt = text(item.createdAt, 40) || recipe.createdAt
      recipe.updatedAt = text(item.updatedAt, 40) || recipe.updatedAt
    } catch {
      /* Ignore invalid imported records without losing valid recipes. */
    }
  }
  for (const item of (Array.isArray(input.beacons) ? input.beacons : []).slice(
    0,
    DIET_ITEM_LIMIT
  )) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      base.beacons.some((entry) => entry.id === item.id)
    )
      continue
    try {
      const beacon = saveBeacon(
        base,
        {
          ...item,
          id: undefined,
          image: validDietImage(item.image) ? item.image : undefined
        },
        item.id
      )
      beacon.createdAt = text(item.createdAt, 40) || beacon.createdAt
      beacon.updatedAt = text(item.updatedAt, 40) || beacon.updatedAt
    } catch {
      /* See recipes. */
    }
  }
  base.revisions = (Array.isArray(input.revisions) ? input.revisions : [])
    .filter(
      (entry) =>
        entry &&
        typeof entry.id === 'string' &&
        typeof entry.at === 'string' &&
        base.recipes.some((recipe) => recipe.id === entry.recipeId) &&
        entry.snapshot &&
        typeof entry.snapshot.name === 'string' &&
        Array.isArray(entry.snapshot.tags) &&
        typeof entry.snapshot.ingredients === 'string' &&
        typeof entry.snapshot.method === 'string' &&
        typeof entry.snapshot.notes === 'string'
    )
    .slice(-RECIPE_REVISION_LIMIT)
    .map((entry) => {
      const { image: _image, ...snapshot } = entry.snapshot as Recipe
      return { ...entry, snapshot }
    })
  return base
}
