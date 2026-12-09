import { localizeGeneratedText } from '@shared/i18n'
import { t } from "@shared/i18n"
import React, { useMemo, useState } from 'react'
import {
  BookOpen,
  FileDown,
  Heart,
  History,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  Utensils
} from 'lucide-react'
import type { FoodBeacon, Recipe } from '@shared/types'
import { exclusionTerms } from '@shared/diet'
import { api, errorText } from '../lib/api'
import { useApp } from '../lib/store'
import { formatDateTime } from '../lib/format'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  Segmented,
  SelectInput,
  TextArea,
  TextInput
} from '../components/ui'
import { AiChat } from '../economy/AiChat'
import { AiRecordLock } from '../components/AiActionPanel'
import { DietReportModal } from './DietReportModal'

const TAGS = [
  '荤菜',
  '素菜',
  '中国菜',
  '陕菜',
  '家常菜',
  '汤羹',
  '早餐',
  '少油'
]

function DietEditor({
  mode,
  item,
  onClose
}: {
  mode: 'recipes' | 'beacons'
  item?: Recipe | FoodBeacon
  onClose: () => void
}): React.ReactElement {
  const recipe = mode === 'recipes'
  const oldRecipe = recipe ? (item as Recipe | undefined) : undefined
  const oldBeacon = recipe ? undefined : (item as FoodBeacon | undefined)
  const setState = useApp((store) => store.setState)
  const [name, setName] = useState(item?.name || '')
  const [tags, setTags] = useState(oldRecipe?.tags.join('，') || '')
  const [ingredients, setIngredients] = useState(oldRecipe?.ingredients || '')
  const [method, setMethod] = useState(oldRecipe?.method || '')
  const [address, setAddress] = useState(oldBeacon?.address || '')
  const [rating, setRating] = useState(String(oldBeacon?.rating || 5))
  const [notes, setNotes] = useState(item?.notes || '')
  const [image, setImage] = useState(item?.image)
  const [status, setStatus] = useState<string>(item?.status || 'active')
  const [busy, setBusy] = useState(false)
  const [imageBusy, setImageBusy] = useState(false)
  const [error, setError] = useState('')
  const chooseImage = async (): Promise<void> => {
    setImageBusy(true)
    setError('')
    try {
      const result = await api.diet.chooseImage()
      if (result.ok && result.imageUrl) setImage(result.imageUrl)
      else if (result.error) setError(result.error)
    } catch (error) {
      setError(errorText(error))
    } finally {
      setImageBusy(false)
    }
  }
  const save = async (): Promise<void> => {
    setError('')
    if (!name.trim() || (recipe ? !method.trim() : !address.trim()))
      return setError(recipe ? t("请填写菜名和制作方法") : t("请填写名称与地址"))
    setBusy(true)
    try {
      const common = { id: item?.id, name, notes, image }
      const next = recipe
        ? await api.diet.saveRecipe({
            ...common,
            tags: tags
              .split(/[,，;；、\n]+/)
              .map((tag) => tag.trim())
              .filter(Boolean),
            ingredients,
            method,
            status: status as Recipe['status']
          })
        : await api.diet.saveBeacon({
            ...common,
            address,
            rating: Number(rating),
            status: status as FoodBeacon['status']
          })
      setState(next)
      onClose()
    } catch (error) {
      setError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={`${item ? t("查看与编辑") : t("新增")}${recipe ? t("食谱") : t("美食信标")}`}
      subtitle={
        recipe
          ? t("每次保存会保留一份文字修改记录")
          : t("把想吃的地方和心动程度存下来")
      }
      width={760}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("取消")}</Button>
          <Button
            loading={busy}
            disabled={imageBusy}
            onClick={() => void save()}
          >
            {t("保存")}</Button>
        </>
      }
    >
      <div className="form-stack">
        <div className="diet-editor-top">
          <div className="diet-editor-image">
            {image ? (
              <img src={image} alt={t("所选菜品")} />
            ) : (
              <Utensils size={34} />
            )}
            <Button
              variant="secondary"
              size="sm"
              icon={<ImagePlus size={14} />}
              loading={imageBusy}
              onClick={() => void chooseImage()}
            >
              {image ? t("更换图片") : t("上传图片")}
            </Button>
            {image ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setImage(undefined)}
              >
                {t("移除图片")}</Button>
            ) : null}
          </div>
          <div className="form-stack diet-editor-fields">
            <Field label={recipe ? t("菜品名称") : t("心动美食名称")}>
              <TextInput
                value={name}
                onChange={setName}
                maxLength={100}
                autoFocus
              />
            </Field>
            <Field label={t("状态")}>
              <SelectInput value={status} onChange={setStatus}>
                <option value="active">{recipe ? t("在用") : t("有效")}</option>
                <option value={recipe ? 'retired' : 'invalid'}>
                  {recipe ? t("已作废") : t("已失效")}
                </option>
              </SelectInput>
            </Field>
            {!recipe ? (
              <Field label={t("心动值")}>
                <SelectInput value={rating} onChange={setRating}>
                  {[5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      {'♥'.repeat(value)} · {value}/5
                    </option>
                  ))}
                </SelectInput>
              </Field>
            ) : null}
          </div>
        </div>
        <p className="form-tip">
          {t("PNG、JPG、WebP，原图不超过 15 MB；自动缩小后保存到本机，随备份和数据导出携带。图片不发送给 AI。")}</p>
        {recipe ? (
          <>
            <Field label={t("菜品标签（用逗号分隔，可自定义）")}>
              <TextInput
                value={tags}
                onChange={setTags}
                placeholder={t("例如：荤菜，中国菜，陕菜")}
              />
            </Field>
            <div className="diet-tag-picks">
              {TAGS.map((tag) => (
                <button
                  type="button"
                  key={tag}
                  onClick={() => {
                    const selected = tags
                      .split(/[,，;；、\n]+/)
                      .map((item) => item.trim())
                      .filter(Boolean)
                    setTags(
                      (selected.includes(tag)
                        ? selected.filter((item) => item !== tag)
                        : [...selected, tag]
                      ).join('，')
                    )
                  }}
                >
                  {t(tag)}
                </button>
              ))}
            </div>
            <Field label={t("食材与用量")}>
              <TextArea
                value={ingredients}
                onChange={setIngredients}
                rows={3}
                placeholder={t("例如：鸡蛋 2 个，番茄 200 g，食用油 5 g。用量越清楚，营养建议越有依据。")}
              />
            </Field>
            <Field label={t("制作方法")}>
              <TextArea
                value={method}
                onChange={setMethod}
                rows={7}
                placeholder={t("按步骤记录准备、火候、时长与调味…")}
              />
            </Field>
          </>
        ) : (
          <Field label={t("地址")}>
            <TextArea
              value={address}
              onChange={setAddress}
              rows={3}
              placeholder={t("城市、门店和详细地址")}
            />
          </Field>
        )}
        <Field label={t("备注")}>
          <TextArea
            value={notes}
            onChange={setNotes}
            rows={2}
            placeholder={
              recipe
                ? t("口味调整、适用场景、忌口提醒…")
                : t("推荐菜、营业时间、到访体验…")
            }
          />
        </Field>
        {error ? <p className="form-error">{localizeGeneratedText(error)}</p> : null}
      </div>
    </Modal>
  )
}

export function DietPage(): React.ReactElement {
  const state = useApp((store) => store.state)!
  const setState = useApp((store) => store.setState)
  const showToast = useApp((store) => store.showToast)
  const [tab, setTab] = useState<'recipes' | 'beacons' | 'history'>('recipes')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('active')
  const [editor, setEditor] = useState<{
    mode: 'recipes' | 'beacons'
    item?: Recipe | FoodBeacon
  } | null>(null)
  const [report, setReport] = useState(false)
  const terms = exclusionTerms(search)
  const matches = (value: string): boolean =>
    terms.every((term) => value.toLocaleLowerCase().includes(term))
  const recipes = useMemo(
    () =>
      state.diet.recipes
        .filter(
          (item) =>
            (status === 'all' || item.status === status) &&
            matches(
              [
                item.name,
                ...item.tags,
                item.ingredients,
                item.method,
                item.notes
              ].join(' ')
            )
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [state.diet.recipes, search, status]
  )
  const beacons = state.diet.beacons
    .filter(
      (item) =>
        (status === 'all' || item.status === status) &&
        matches([item.name, item.address, item.notes].join(' '))
    )
    .sort(
      (a, b) => b.rating - a.rating || b.updatedAt.localeCompare(a.updatedAt)
    )
  const toggleStatus = async (
    mode: 'recipes' | 'beacons',
    item: Recipe | FoodBeacon
  ): Promise<void> => {
    try {
      const next =
        mode === 'recipes'
          ? await api.diet.saveRecipe({
              ...(item as Recipe),
              status: item.status === 'active' ? 'retired' : 'active'
            })
          : await api.diet.saveBeacon({
              ...(item as FoodBeacon),
              status: item.status === 'active' ? 'invalid' : 'active'
            })
      setState(next)
      showToast(t("状态已更新"), 'success')
    } catch (error) {
      showToast(errorText(error), 'error')
    }
  }
  const revisions = state.diet.revisions
    .filter((entry) =>
      matches(
        [
          entry.snapshot.name,
          ...entry.snapshot.tags,
          entry.snapshot.ingredients,
          entry.snapshot.method
        ].join(' ')
      )
    )
    .slice()
    .reverse()
  const actions = {
    create: t("创建"),
    update: t("修改"),
    retire: t("作废"),
    restore: t("恢复")
  }
  return (
    <div className="diet-page">
      <div className="page-toolbar">
        <Segmented
          value={tab}
          onChange={(value) => {
            setTab(value)
            setStatus('active')
          }}
          options={[
            {
              value: 'recipes',
              label: (
                <>
                  <BookOpen size={15} /> {t("食谱")}</>
              )
            },
            {
              value: 'beacons',
              label: (
                <>
                  <MapPin size={15} /> {t("美食信标")}</>
              )
            },
            {
              value: 'history',
              label: (
                <>
                  <History size={15} /> {t("修改记录")}</>
              )
            }
          ]}
        />
        <div className="button-row">
          <Button
            variant="secondary"
            icon={<FileDown size={15} />}
            onClick={() => setReport(true)}
          >
            {t("导出 PDF")}</Button>
          <Button
            icon={<Plus size={15} />}
            onClick={() =>
              setEditor({ mode: tab === 'beacons' ? 'beacons' : 'recipes' })
            }
          >
            {tab === 'beacons' ? t("新增信标") : t("新增食谱")}
          </Button>
        </div>
      </div>
      <div className="diet-stats">
        <span>
          <strong>
            {
              state.diet.recipes.filter((item) => item.status === 'active')
                .length
            }
          </strong>{' '}
          {t("道在用食谱")}</span>
        <span>
          <strong>
            {
              state.diet.beacons.filter((item) => item.status === 'active')
                .length
            }
          </strong>{' '}
          {t("处有效信标")}</span>
        <span>
          <strong>{state.diet.revisions.length}</strong> {t("条修改记录")}</span>
      </div>
      <div className="diet-layout">
        <div className="diet-library">
          <div className="diet-filter">
            <TextInput
              value={search}
              onChange={setSearch}
              placeholder={t("搜索名称、标签、食材或内容…")}
            />
            {tab !== 'history' ? (
              <SelectInput value={status} onChange={setStatus}>
                <option value="active">
                  {tab === 'recipes' ? t("在用食谱") : t("有效信标")}
                </option>
                <option value={tab === 'recipes' ? 'retired' : 'invalid'}>
                  {tab === 'recipes' ? t("已作废") : t("已失效")}
                </option>
                <option value="all">{t("全部状态")}</option>
              </SelectInput>
            ) : null}
          </div>
          {tab === 'recipes' ? (
            recipes.length ? (
              <div className="diet-card-grid">
                {recipes.map((item) => (
                  <article className="food-card" key={item.id}>
                    <div className="food-card-photo">
                      {item.image ? (
                        <img src={item.image} alt={item.name} />
                      ) : (
                        <Utensils size={38} />
                      )}
                      <Badge
                        tone={item.status === 'active' ? 'success' : 'neutral'}
                      >
                        {item.status === 'active' ? t("在用") : t("已作废")}
                      </Badge>
                    </div>
                    <div className="food-card-body">
                      <h3>{item.name}</h3>
                      <div className="food-tags">
                        {item.tags.map((tag) => (
                          <span key={tag}>{TAGS.includes(tag) ? t(tag) : tag}</span>
                        ))}
                      </div>
                      {item.ingredients ? (
                        <p className="food-ingredients">{item.ingredients}</p>
                      ) : null}
                      <div className="food-method">{item.method}</div>
                      <div className="food-card-actions">
                        <AiRecordLock recordKey={'recipe:' + item.id} />
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Pencil size={13} />}
                          onClick={() => setEditor({ mode: 'recipes', item })}
                        >
                          {t("查看与编辑")}</Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void toggleStatus('recipes', item)}
                        >
                          {item.status === 'active' ? t("作废") : t("恢复在用")}
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <Card>
                <EmptyState
                  title={t("这里还没有食谱")}
                  description={t("保存拿手菜、食材与制作方法，逐渐整理自己的食谱库。")}
                />
              </Card>
            )
          ) : null}
          {tab === 'beacons' ? (
            beacons.length ? (
              <div className="diet-card-grid">
                {beacons.map((item) => (
                  <article className="food-card" key={item.id}>
                    <div className="food-card-photo">
                      {item.image ? (
                        <img src={item.image} alt={item.name} />
                      ) : (
                        <MapPin size={38} />
                      )}
                      <Badge
                        tone={item.status === 'active' ? 'success' : 'neutral'}
                      >
                        {item.status === 'active' ? t("有效") : t("已失效")}
                      </Badge>
                    </div>
                    <div className="food-card-body">
                      <h3>{item.name}</h3>
                      <div
                        className="food-rating"
                        aria-label={t("心动值 {0}/5", {"0": item.rating})}
                      >
                        {[1, 2, 3, 4, 5].map((value) => (
                          <Heart
                            key={value}
                            size={16}
                            fill={
                              value <= item.rating ? 'currentColor' : 'none'
                            }
                            opacity={value <= item.rating ? 1 : 0.25}
                          />
                        ))}
                        <span>{item.rating}/5</span>
                      </div>
                      <p className="food-address">
                        <MapPin size={14} />
                        {item.address}
                      </p>
                      <p className="food-method">
                        {item.notes || t("还没有添加备注")}
                      </p>
                      <div className="food-card-actions">
                        <AiRecordLock recordKey={'beacon:' + item.id} />
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditor({ mode: 'beacons', item })}
                        >
                          {t("查看与编辑")}</Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void toggleStatus('beacons', item)}
                        >
                          {item.status === 'active' ? t("标记失效") : t("恢复有效")}
                        </Button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <Card>
                <EmptyState
                  title={t("这里还没有美食信标")}
                  description={t("记下想吃的店、地址和心动值，下次就餐更好选。")}
                />
              </Card>
            )
          ) : null}
          {tab === 'history' ? (
            <Card
              title={t("食谱修改记录")}
              subtitle={t("保存文字版本，最多保留最近 1000 条；图片保留当前版本。")}
            >
              {revisions.length ? (
                <div className="recipe-history">
                  {revisions.map((entry) => (
                    <details key={entry.id}>
                      <summary>
                        <strong>{entry.snapshot.name}</strong>
                        <Badge>{actions[entry.action]}</Badge>
                        <span>{formatDateTime(entry.at)}</span>
                      </summary>
                      <p>{entry.snapshot.tags.join(' · ')}</p>
                      <h4>{t("食材")}</h4>
                      <p>{entry.snapshot.ingredients || t("未填写")}</p>
                      <h4>{t("制作方法")}</h4>
                      <p>{entry.snapshot.method}</p>
                      {entry.snapshot.notes ? (
                        <p>{t("备注：")}{entry.snapshot.notes}</p>
                      ) : null}
                    </details>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title={t("暂无修改记录")}
                  description={t("新增、编辑、作废和恢复食谱时会自动保留记录。")}
                />
              )}
            </Card>
          ) : null}
        </div>
        <aside className="diet-advisor">
          <AiChat con="diet" />
          <p className="form-tip">
            {t("营养建议基于你保存的食材与用量；未记录重量时不会据此给出精确热量。文本筛选不能替代过敏原核查。")}</p>
        </aside>
      </div>
      {editor ? (
        <DietEditor
          mode={editor.mode}
          item={editor.item}
          onClose={() => setEditor(null)}
        />
      ) : null}
      {report ? <DietReportModal onClose={() => setReport(false)} /> : null}
    </div>
  )
}
