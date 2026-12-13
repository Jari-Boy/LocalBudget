import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildBudgetRows } from '../../domain/budget/buildBudgetRows'
import { planBudgetFill, type BudgetFillPlan } from '../../domain/budget/planBudgetFill'
import { summarizeBudgetHistory } from '../../domain/budget/summarizeBudgetHistory'
import { summarizeBudgetProgress } from '../../domain/budget/summarizeBudgetProgress'
import type { AnalysisData, AnalysisRepositories } from '../analysis/analysisData'
import { yen } from '../analysis/analysisFormat'
import { AmountInput } from '../common/amount-input/AmountInput'
import { BulkBarField, BulkBarFrame } from '../common/bulk-bar/BulkBarFrame'
import { ConfirmDialog } from '../common/confirm-dialog/ConfirmDialog'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { KeepRowsInPlace } from '../common/sticky/useKeepRowsInPlace'
import { monthLabel, previousMonthOf } from './budgetMonth'
import { parseBudgetInput } from './parseBudgetInput'

export interface BudgetSettingsTabProps {
  data: AnalysisData
  /** 対象の月(YYYY-MM)。予算画面の共通の期間バーで選ぶ */
  month: string
  budgetRepository: AnalysisRepositories['budgetRepository']
  /** 予算を変更したあと、画面のデータを読み直す */
  onChanged: () => Promise<unknown> | void
}

/** 表の1科目ぶんの値。グループの行は配下の合計 */
interface SettingsValues {
  /** 対象月の予算。未設定ならnull(グループは、配下に1つも無いときnull) */
  budget: number | null
  previousBudget: number | null
  previousActual: number
  /** 対象月の直前の3か月・12か月の平均(summarizeBudgetHistory) */
  average3: number
  average12: number
}

/** チェックボックス。一部だけ選ばれているとき(partial)は、中間表示にする */
function SelectBox({ checked, partial, label, onChange }: { checked: boolean; partial: boolean; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = partial
  }, [partial])
  return <input ref={ref} type="checkbox" className="budget__check" aria-label={label} checked={checked} onChange={onChange} />
}

/** 一括設定の元にする値の種類 */
type FillSource = 'previousBudget' | 'previousActual' | 'average3' | 'average12'
const FILL_SOURCES: FillSource[] = ['previousBudget', 'previousActual', 'average3', 'average12']

/** 一括設定の依頼: 元の値(前月の予算・実績・平均)で設定するか、具体的な金額を指定して設定するか */
type FillRequest = { kind: 'source'; source: FillSource } | { kind: 'amount'; amount: number }

const sumOrNull = (values: readonly (number | null)[]): number | null =>
  values.some((v) => v !== null) ? values.reduce<number>((sum, v) => sum + (v ?? 0), 0) : null

const mergeValues = (values: readonly SettingsValues[]): SettingsValues => ({
  budget: sumOrNull(values.map((v) => v.budget)),
  previousBudget: sumOrNull(values.map((v) => v.previousBudget)),
  previousActual: values.reduce((sum, v) => sum + v.previousActual, 0),
  average3: values.reduce((sum, v) => sum + v.average3, 0),
  average12: values.reduce((sum, v) => sum + v.average12, 0),
})

/**
 * 予算画面の「予算設定」タブ(計画Issue #339 フェーズC。旧分析画面の予算タブの入力部分)。共通の期間バーで選んだ月の予算を、
 * 費用の科目ごとに入力する(今日より先の月も可)。科目はマスタのグループで階層表示し、グループの行は配下の合計を
 * 表示するだけ(グループ単位の予算は作らない)。参考値は前月の予算・前月の実績・直近3か月の平均・直近12か月の平均と、
 * 合計の行。入力欄を離れたときに保存し、空にするとその月のその科目の予算を削除する(不正な入力は理由を出して入力を戻さない)。
 * 科目・グループの行の左のチェックボックス(列見出しに「すべて選択」)で一括設定の対象を選ぶ。グループを選ぶと配下の科目
 * (畳んでいる分も)がすべて選ばれ、一部だけ選ばれているグループは中間表示になる。1科目でもチェックすると「予算の一括設定」の
 * バー(共通部品BulkBarFrame)が出て、何も選んでいないときは出さない。バーには、左から、具体的な金額(0円も可)を指定して設定する入力欄、
 * 元の値で設定する4つのボタン(前月の予算・前月の実績・直近3か月の平均・直近12か月の平均。ラベルは置き換える先の値だけ)、
 * チェックした科目の予算を一括で削除するボタン(確認つき)があり、どれもチェックした科目だけが対象。設定を押したとき、
 * 対象にすでに入力済みで元の値と違う科目が1つでもあれば、「未設定の科目だけ設定」「すべて上書きする」「キャンセル」を確認する
 * (無ければ確認なしで設定する)。「未設定の科目だけ設定」は入力済みを残して未設定の科目だけに設定し、「すべて上書きする」は
 * 入力済みも元の値に置き換える。実績が元のときは金額が正のものだけを設定する(planBudgetFill)。世帯メンバーなどの絞り込みは
 * 適用しない(docs/domain/budgets.md 1.4)。実績との比較は「予実比較」タブで行う。
 */
export function BudgetSettingsTab({ data, month, budgetRepository, onChanged }: BudgetSettingsTabProps) {
  const { t } = useTranslation('budget')
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [message, setMessage] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  /** 一括設定の実行中(連打で2回目が走らないよう、描画を待たずに同期で判定する) */
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  /** 一括設定の対象に選んだ科目のid */
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  /** 確認ダイアログで答えを待っている一括設定(依頼の内容と、入力済みで中身が変わる科目の数) */
  const [pending, setPending] = useState<{ request: FillRequest; conflictCount: number } | null>(null)
  /** 一括削除の確認待ち(削除する予算のid) */
  const [pendingDelete, setPendingDelete] = useState<number[] | null>(null)
  /** 表の枠。一括設定のバーの出入りで表がずれても、行を画面上で動かさないための基準(KeepRowsInPlace) */
  const [tableCard, setTableCard] = useState<HTMLElement | null>(null)
  /** 一括設定の「金額を指定」の入力欄 */
  const [amountText, setAmountText] = useState('')

  const previousMonth = previousMonthOf(month)

  /** 対象月より前の実績(前月・直近3か月と12か月の平均)。科目ごと */
  const history = useMemo(
    () => new Map(summarizeBudgetHistory(data.accounts, data.entries, month).map((row) => [row.accountId, row])),
    [data, month],
  )

  /** 費用の科目ごとの値(対象月の予算と、前月の予算、前月・直近の実績) */
  const valuesByAccount = useMemo(() => {
    const values = new Map<number, SettingsValues>()
    const current = summarizeBudgetProgress(data.budgets, data.accounts, data.entries, month)
    const previousBudgets = new Map(data.budgets.filter((b) => b.yearMonth === previousMonth).map((b) => [b.accountId, b.amount]))
    for (const row of current.rows) {
      const past = history.get(row.accountId)
      values.set(row.accountId, {
        budget: row.budget,
        previousBudget: previousBudgets.get(row.accountId) ?? null,
        previousActual: past?.previousActual ?? 0,
        average3: past?.average3 ?? 0,
        average12: past?.average12 ?? 0,
      })
    }
    return values
  }, [data, month, previousMonth, history])

  const rows = useMemo(
    () =>
      buildBudgetRows({
        accounts: data.accounts,
        accountGroups: data.accountGroups,
        valuesByAccount,
        merge: mergeValues,
        collapsedGroupIds: collapsed,
      }),
    [data, valuesByAccount, collapsed],
  )
  // 合計の行は、グループを畳んだ科目も含めたすべての科目の合計
  const total = useMemo(() => mergeValues([...valuesByAccount.values()]), [valuesByAccount])

  // ---- 一括設定の対象(チェックボックス) ----
  const allIds = useMemo(() => [...valuesByAccount.keys()], [valuesByAccount])
  const selectedCount = allIds.filter((id) => selected.has(id)).length
  const selectionOf = (ids: readonly number[]) => {
    const count = ids.filter((id) => selected.has(id)).length
    return { checked: ids.length > 0 && count === ids.length, partial: count > 0 && count < ids.length }
  }
  /** すべて選ばれていれば外し、そうでなければ(一部だけ・何も無し)すべて選ぶ */
  const toggleSelection = (ids: readonly number[]) =>
    setSelected((prev) => {
      const next = new Set(prev)
      const all = ids.every((id) => prev.has(id))
      for (const id of ids) {
        if (all) next.delete(id)
        else next.add(id)
      }
      return next
    })

  const toggleGroup = (groupId: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })

  // ---- 予算の入力 ----
  const commit = async (accountId: number, text: string) => {
    const amount = parseBudgetInput(text)
    const existing = data.budgets.find((b) => b.accountId === accountId && b.yearMonth === month)
    if (amount === undefined) {
      // 入力は戻さず、直せるようにする
      setMessage(t('invalidInput'))
      return
    }
    setDrafts((prev) => {
      const { [accountId]: _discarded, ...rest } = prev
      return rest
    })
    try {
      if (amount === null) {
        if (existing) await budgetRepository.delete(existing.id)
      } else if (existing) {
        if (existing.amount !== amount) await budgetRepository.update(existing.id, { amount })
      } else {
        await budgetRepository.create({ accountId, yearMonth: month, amount })
      }
      setMessage('')
      await onChanged()
    } catch {
      setMessage(t('saveFailed'))
    }
  }

  /** 実行中でなければ action を実行する(一括設定の連打を防ぐ) */
  const runExclusive = async (action: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    try {
      await action()
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const monthBudgets = data.budgets.filter((b) => b.yearMonth === month)

  /** 一括設定の元にする、チェックした科目ごとの金額 */
  const amountsFor = (request: FillRequest): Map<number, number> => {
    const amounts = new Map<number, number>()
    if (request.kind === 'amount') {
      for (const accountId of valuesByAccount.keys()) {
        if (selected.has(accountId)) amounts.set(accountId, request.amount)
      }
      return amounts
    }
    if (request.source === 'previousBudget') {
      for (const b of data.budgets) {
        if (b.yearMonth === previousMonth && selected.has(b.accountId)) amounts.set(b.accountId, b.amount)
      }
      return amounts
    }
    for (const [accountId, past] of history) {
      if (valuesByAccount.has(accountId) && selected.has(accountId)) amounts.set(accountId, past[request.source])
    }
    return amounts
  }

  const planFor = (request: FillRequest, overwrite: boolean): BudgetFillPlan =>
    // 前月の予算と、指定した金額は0円も設定する。実績・平均は金額が正のものだけ
    planBudgetFill(amountsFor(request), monthBudgets, month, {
      overwrite,
      allowZero: request.kind === 'amount' || request.source === 'previousBudget',
    })

  /** 一括設定を実行する(overwrite: すでにある予算も元の値に置き換える) */
  const applyFill = async (request: FillRequest, overwrite: boolean) => {
    const plan = planFor(request, overwrite)
    try {
      for (const input of plan.toCreate) await budgetRepository.create(input)
      for (const update of plan.toUpdate) await budgetRepository.update(update.id, { amount: update.amount })
      const count = plan.toCreate.length + plan.toUpdate.length
      setMessage(
        count === 0
          ? t('settings.bulk.nothing')
          : plan.skippedCount > 0
            ? t('settings.bulk.filledWithSkipped', { count, skipped: plan.skippedCount })
            : t('settings.bulk.filled', { count }),
      )
      await onChanged()
    } catch {
      setMessage(t('saveFailed'))
    }
  }

  /** 一括設定の依頼。入力済みで元の値と違う科目があれば、確認を出す(無ければすぐ設定する) */
  const startFill = (request: FillRequest) => {
    if (request.kind === 'source' && request.source === 'previousBudget' && amountsFor(request).size === 0) {
      setMessage(t('settings.noPrevious'))
      return
    }
    const { conflictCount } = planFor(request, false)
    if (conflictCount > 0) setPending({ request, conflictCount })
    else void runExclusive(() => applyFill(request, false))
  }

  /** 「金額を指定」の設定。数字として読めない金額は、理由を出して何も設定しない */
  const startAmountFill = () => {
    const amount = parseBudgetInput(amountText)
    if (amount === null || amount === undefined) {
      setMessage(t('invalidInput'))
      return
    }
    startFill({ kind: 'amount', amount })
  }

  /** 一括削除のボタン。チェックした科目の、表示中の月の予算を削除する(確認を出す。削除する予算が無ければその旨を表示する) */
  const startDelete = () => {
    const ids = monthBudgets.filter((b) => selected.has(b.accountId)).map((b) => b.id)
    if (ids.length === 0) setMessage(t('settings.bulk.nothingToDelete'))
    else setPendingDelete(ids)
  }

  const answerDelete = () => {
    if (pendingDelete === null) return
    const ids = pendingDelete
    setPendingDelete(null)
    void runExclusive(async () => {
      try {
        for (const id of ids) await budgetRepository.delete(id)
        setMessage(t('settings.bulk.deleted', { count: ids.length }))
        await onChanged()
      } catch {
        setMessage(t('saveFailed'))
      }
    })
  }

  const answerFill = (overwrite: boolean) => {
    if (pending === null) return
    const { request } = pending
    setPending(null)
    void runExclusive(() => applyFill(request, overwrite))
  }

  return (
    <div className="budget__tab">
      {/* バーは1科目でもチェックしたときだけ出る。出入りで表が上下にずれても、行は動かさない(KeepRowsInPlace、仕訳一覧と同じ。計画Issue #266) */}
      <KeepRowsInPlace visible={selectedCount > 0} anchor={tableCard} />
      {selectedCount > 0 && (
        <BulkBarFrame
          ariaLabel={t('settings.bulk.label')}
          summary={<span className="bulk-bar__count">{t('settings.bulk.selected', { count: selectedCount })}</span>}
          onClearSelection={() => setSelected(new Set())}
          columns="auto"
        >
          <BulkBarField label={t('settings.bulk.amountLabel')}>
            <div className="budget__amount">
              <AmountInput
                className="analysis__control budget__input"
                inputMode="numeric"
                aria-label={t('settings.bulk.amountInput')}
                placeholder={t('settings.bulk.amountPlaceholder')}
                value={amountText}
                onChange={setAmountText}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && amountText.trim() !== '' && !busy) startAmountFill()
                }}
              />
              <button type="button" className="budget__button budget__button--primary" disabled={busy || amountText.trim() === ''} onClick={startAmountFill}>
                {t('settings.bulk.amountApply')}
              </button>
            </div>
          </BulkBarField>
          <BulkBarField label={t('settings.bulk.sourceLabel')}>
            <div className="budget__buttons">
              {FILL_SOURCES.map((source) => (
                <button
                  key={source}
                  type="button"
                  className="budget__button"
                  disabled={busy}
                  onClick={() => startFill({ kind: 'source', source })}
                >
                  {t(`settings.bulk.${source}`)}
                </button>
              ))}
            </div>
          </BulkBarField>
          <BulkBarField label={t('settings.bulk.deleteLabel')}>
            <div className="budget__buttons">
              <button type="button" className="budget__button budget__button--danger" disabled={busy} onClick={startDelete}>
                {t('settings.bulk.delete')}
              </button>
            </div>
          </BulkBarField>
        </BulkBarFrame>
      )}

      <p className="budget__note">{t('settings.note')}</p>
      <p role="status" className="budget__message">
        {message}
      </p>

      <section ref={setTableCard} className="analysis__card" aria-label={t('tableLabel')}>
        <h2 className="analysis__card-title">{t('settings.sectionTitle', { month: monthLabel(month) })}</h2>
        {/* 見出しは、本物の表と、ページのスクロールで固定する複製(StickyHeaderTable)で同じものを使う。固定するのは、上部に固定したタブの行の下(計画Issue #339 フェーズC) */}
        <StickyHeaderTable
          frameClassName="analysis__table-scroll"
          tableClassName="analysis__table"
          floatingClassName="floating-table-header--bare budget__floating-header"
          head={
            <thead>
              <tr>
                <th className="budget__col-check">
                  <SelectBox
                    label={t('settings.select.all')}
                    {...selectionOf(allIds)}
                    onChange={() => toggleSelection(allIds)}
                  />
                </th>
                <th>{t('settings.columns.account')}</th>
                <th className="analysis__num budget__col-input">{t('settings.columns.budget')}</th>
                <th className="analysis__num">{t('settings.columns.previousBudget')}</th>
                <th className="analysis__num">{t('settings.columns.previousActual')}</th>
                <th className="analysis__num">{t('settings.columns.average3')}</th>
                <th className="analysis__num">{t('settings.columns.average12')}</th>
              </tr>
            </thead>
          }
        >
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  className={r.kind === 'group' ? (r.depth > 0 ? 'analysis__row--group analysis__row--nested' : 'analysis__row--group') : undefined}
                >
                  <td className="budget__col-check">
                    <SelectBox
                      label={t('settings.select.item', { name: r.name })}
                      {...selectionOf(r.accountIds)}
                      onChange={() => toggleSelection(r.accountIds)}
                    />
                  </td>
                  <td className={r.kind === 'group' ? 'analysis__cell--group' : undefined}>
                    <div className="analysis__name" style={{ paddingLeft: r.depth * 16 }}>
                      {r.kind === 'group' ? (
                        <button
                          type="button"
                          className="analysis__toggle"
                          aria-expanded={!r.isCollapsed}
                          aria-label={t('toggleGroup', { name: r.name })}
                          onClick={() => toggleGroup(r.groupId!)}
                        >
                          {r.isCollapsed ? '▸' : '▾'}
                        </button>
                      ) : (
                        // 三角印の無い行も同じ幅を空けて、子の名前が親の名前より深くなるようにする
                        <span className="analysis__toggle-spacer" aria-hidden="true" />
                      )}
                      <span>{r.name}</span>
                    </div>
                  </td>
                  <td className="analysis__num">
                    {r.kind === 'account' ? (
                      <AmountInput
                        className="analysis__control budget__input"
                        inputMode="numeric"
                        aria-label={t('inputLabel', { name: r.name })}
                        placeholder={t('placeholder')}
                        value={drafts[r.accountId!] ?? (r.values.budget === null ? '' : String(r.values.budget))}
                        onChange={(value) => setDrafts((prev) => ({ ...prev, [r.accountId!]: value }))}
                        onBlur={(e) => void commit(r.accountId!, e.target.value)}
                      />
                    ) : r.values.budget === null ? (
                      '-'
                    ) : (
                      yen(r.values.budget)
                    )}
                  </td>
                  <td className="analysis__num analysis__num--muted">{r.values.previousBudget === null ? '-' : yen(r.values.previousBudget)}</td>
                  <td className="analysis__num analysis__num--muted">{yen(r.values.previousActual)}</td>
                  <td className="analysis__num analysis__num--muted">{yen(r.values.average3)}</td>
                  <td className="analysis__num analysis__num--muted">{yen(r.values.average12)}</td>
                </tr>
              ))}
              <tr className="analysis__row--summary analysis__row--total">
                <td className="budget__col-check" />
                <td>
                  <div className="analysis__name">
                    <span className="analysis__toggle-spacer" aria-hidden="true" />
                    <span>{t('settings.total')}</span>
                  </div>
                </td>
                <td className="analysis__num">{total.budget === null ? '-' : yen(total.budget)}</td>
                <td className="analysis__num">{total.previousBudget === null ? '-' : yen(total.previousBudget)}</td>
                <td className="analysis__num">{yen(total.previousActual)}</td>
                <td className="analysis__num">{yen(total.average3)}</td>
                <td className="analysis__num">{yen(total.average12)}</td>
              </tr>
            </tbody>
        </StickyHeaderTable>
      </section>

      {pendingDelete && (
        <ConfirmDialog
          title={t('settings.bulk.confirmDelete.title')}
          message={t('settings.bulk.confirmDelete.message', { month: monthLabel(month), count: pendingDelete.length })}
          confirmLabel={t('settings.bulk.confirmDelete.confirm')}
          onConfirm={answerDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {pending && (
        <ConfirmDialog
          title={t('settings.bulk.confirm.title')}
          message={t('settings.bulk.confirm.message', { count: pending.conflictCount })}
          confirmLabel={t('settings.bulk.confirm.overwrite')}
          alternative={{ label: t('settings.bulk.confirm.keep'), onClick: () => answerFill(false) }}
          onConfirm={() => answerFill(true)}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  )
}
