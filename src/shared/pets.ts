import { t } from "./i18n"
export const PET_BUILTINS = [
  { id: 'blue', get label() { return t("小蓝") }, color: '#86a5ff' },
  { id: 'orange', get label() { return t("团团") }, color: '#ffb36b' },
  { id: 'green', get label() { return t("米粒") }, color: '#7bdcb5' },
  { id: 'flame', get label() { return t("火苗") }, color: '#ff8a4c' },
  { id: 'drop', get label() { return t("水滴") }, color: '#5cc8ff' },
  { id: 'cloud', get label() { return t("云朵") }, color: '#b9c6ff' }
] as const

export const PET_BUILTIN_IDS = PET_BUILTINS.map((item) => item.id)

export type PetBuiltinId = (typeof PET_BUILTINS)[number]['id']

export function isPetBuiltinId(value: string): value is PetBuiltinId {
  return (PET_BUILTIN_IDS as readonly string[]).includes(value)
}
