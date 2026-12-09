import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { buildBudgetRows } from '../../domain/budget/buildBudgetRows'
import { planBudgetFill } from '../../domain/budget/planBudgetFill'
import { summarizeBudgetHistory } from '../../domain/budget/summarizeBudgetHistory'
import { planBudgetCopy, summarizeBudgetProgress } from '../../domain/budget/summarizeBudgetProgress'
import { loadAnalysisData, type AnalysisData, type AnalysisRepositories } from '../analysis/analysisData'
import { yen } from '../analysis/analysisFormat'
import { PeriodNavigator } from '../common/period-navigator/PeriodNavigator'
import {
  anchorOfMonth,
  listMonthRange,
  localToday,
  monthLabel,
  monthOfAnchor,
  monthOfDate,
  previousMonthOf,
} from './budgetMonth'
import { parseBudgetInput } from './parseBudgetInput'
import '../analysis/AnalysisScreen.css'
import './BudgetScreen.css'

export interface BudgetSettingsScreenProps {
  repositories: AnalysisRepositories
  /** テスト用に「今日」を注入できるようにする(最初に開く月の基準)。省略時は実際の今日の日付 */
  today?: string
  /** 最初に開く月('YYYY-MM')。省略時は今日の月 */
  initialMonth?: string
  /** 「この月の予実比較へ」。表示中の月を渡す */
  onOpenComparison: (month: string) => void
}

/** 月の選択欄の下限: 最も古い予算・仕訳の月、なければ今月からこの月数だけ前まで */
const MONTH_OPTIONS_BACK = 23
/** 月の選択欄の上限: 今月からこの月数だけ先まで(先の月の予算を前もって入れられる) */
const MONTH_OPTIONS_AHEAD = 12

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

/** 一括設定の元にする実績の種類 */
type FillSource = 'previousActual' | 'average3' | 'average12'
const FILL_SOURCES: FillSource[] = ['previousActual', 'average3', 'average12']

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
 * 予算領域の「予算設定」画面(計画Issue #339 フェーズC。旧分析画面の予算タブの入力部分)。月を選び(◀▶・選択欄・今月。
 * 今日より先の月も選べる)、その月の予算を費用の科目ごとに入力する。科目はマスタのグループで階層表示し、
 * グループの行は配下の合計を表示するだけ(グループ単位の予算は作らない)。参考に前月の予算・前月の実績と、合計の行を出す。
 * 入力欄を離れたときに保存し、空にするとその月のその科目の予算を削除する(不正な入力は理由を出して入力を戻さない)。
 * 参考値は前月の予算・前月の実績・直近3か月の平均・12か月の平均で、後ろの3つは「一括設定」のボタンで予算に設定できる
 * (未設定の科目だけ。金額が正のもの)。「先月の内容をコピー」も同じく、対象月にすでにある予算を上書きしない。世帯メンバーなどの絞り込みは適用しない
 * (docs/domain/budgets.md 1.4)。実績との比較は「予実比較」タブで行う。
 */
export function BudgetSettingsScreen({ repositories, today, initialMonth, onOpenComparison }: BudgetSettingsScreenProps) {
  const { t } = useTranslation('budget')
  const todayDate = today ?? localToday()
  const [data, setData] = useState<AnalysisData | null>(null)
  const [month, setMonth] = useState(initialMonth ?? monthOfDate(todayDate))
  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [message, setMessage] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set())
  /** コピー・一括設定の実行中(連打で2回目が走らないよう、描画を待たずに同期で判定する) */
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    void loadAnalysisData(repositories).then((loaded) => {
      if (!cancelled) setData(loaded)
    })
    return () => {
      cancelled = true
    }
  }, [repositories])

  /** 予算を変更したあとなど、データを読み直す(選んでいる月は変えない) */
  const reload = async () => setData(await loadAnalysisData(repositories))

  const previousMonth = previousMonthOf(month)
  /** 対象月より前の実績(前月・直近3か月と12か月の平均)。科目ごと */
  const history = useMemo(
    () => new Map((data === null ? [] : summarizeBudgetHistory(data.accounts, data.entries, month)).map((row) => [row.accountId, row])),
    [data, month],
  )

  /** 費用の科目ごとの値(対象月の予算と、前月の予算、前月・直近の実績) */
  const valuesByAccount = useMemo(() => {
    const values = new Map<number, SettingsValues>()
    if (data === null) return values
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
      data === null
        ? []
        : buildBudgetRows({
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

  const monthOptions = useMemo(() => {
    const current = monthOfDate(todayDate)
    const recorded = [...(data?.entries.map((e) => monthOfDate(e.entryDate)) ?? []), ...(data?.budgets.map((b) => b.yearMonth) ?? [])]
    const earliest = recorded.reduce<string>((min, m) => (m < min ? m : min), current)
    const back = monthOfAnchor({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) - MONTH_OPTIONS_BACK })
    const ahead = monthOfAnchor({ year: Number(current.slice(0, 4)), month: Number(current.slice(5, 7)) + MONTH_OPTIONS_AHEAD })
    return listMonthRange(earliest < back ? earliest : back, ahead, month)
  }, [data, todayDate, month])

  if (data === null) return <p role="status">{t('loading')}</p>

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
        if (existing) await repositories.budgetRepository.delete(existing.id)
      } else if (existing) {
        if (existing.amount !== amount) await repositories.budgetRepository.update(existing.id, { amount })
      } else {
        await repositories.budgetRepository.create({ accountId, yearMonth: month, amount })
      }
      setMessage('')
      await reload()
    } catch {
      setMessage(t('saveFailed'))
    }
  }

  /** 実行中でなければ action を実行する(コピー・一括設定の連打を防ぐ) */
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

  const copyPrevious = () => runExclusive(runCopy)
  const fillFrom = (source: FillSource) => runExclusive(() => runFill(source))

  const runCopy = async () => {
    const previousBudgets = data.budgets.filter((b) => b.yearMonth === previousMonth)
    if (previousBudgets.length === 0) {
      setMessage(t('settings.noPrevious'))
      return
    }
    const plan = planBudgetCopy(
      previousBudgets,
      data.budgets.filter((b) => b.yearMonth === month),
      month,
    )
    try {
      for (const input of plan.toCreate) await repositories.budgetRepository.create(input)
      setMessage(
        plan.toCreate.length === 0
          ? t('settings.nothingToCopy')
          : plan.skippedCount > 0
            ? t('settings.copiedWithSkipped', { count: plan.toCreate.length, skipped: plan.skippedCount })
            : t('settings.copied', { count: plan.toCreate.length }),
      )
      await reload()
    } catch {
      setMessage(t('saveFailed'))
    }
  }

  /** 一括設定: 表示中の月にまだ予算が無い科目に、元にした実績(金額が正のもの)を予算として作る */
  const runFill = async (source: FillSource) => {
    const amounts = new Map<number, number>()
    for (const [accountId, past] of history) {
      if (valuesByAccount.has(accountId)) amounts.set(accountId, past[source])
    }
    const plan = planBudgetFill(
      amounts,
      data.budgets.filter((b) => b.yearMonth === month),
      month,
    )
    try {
      for (const input of plan.toCreate) await repositories.budgetRepository.create(input)
      setMessage(
        plan.toCreate.length === 0
          ? t('settings.bulk.nothing')
          : plan.skippedCount > 0
            ? t('settings.bulk.filledWithSkipped', { count: plan.toCreate.length, skipped: plan.skippedCount })
            : t('settings.bulk.filled', { count: plan.toCreate.length }),
      )
      await reload()
    } catch {
      setMessage(t('saveFailed'))
    }
  }

  return (
    <div className="budget">
      <div role="group" aria-label={t('monthLabel')} className="analysis__conditions">
        <div className="analysis__conditions-row budget__conditions-row">
          <PeriodNavigator
            label={t('monthLabel')}
            unit="month"
            anchor={anchorOfMonth(month)}
            monthOptions={monthOptions}
            todayAnchor={anchorOfMonth(monthOfDate(todayDate))}
            maxAnchor={null}
            onShift={(delta) => setMonth((m) => monthOfAnchor({ year: anchorOfMonth(m).year, month: anchorOfMonth(m).month + delta }))}
            onAnchorPick={(anchor) => setMonth(monthOfAnchor(anchor))}
            onToday={() => setMonth(monthOfDate(todayDate))}
          />
          <div className="analysis__field">
            <span className="analysis__label" aria-hidden="true">
              &nbsp;
            </span>
            <button type="button" className="budget__button" disabled={busy} onClick={() => void copyPrevious()}>
              {t('settings.copyPrevious')}
            </button>
          </div>
          <div className="analysis__field" role="group" aria-label={t('settings.bulk.label')}>
            <span className="analysis__label">
              {t('settings.bulk.label')}({t('settings.bulk.note')})
            </span>
            <div className="budget__buttons">
              {FILL_SOURCES.map((source) => (
                <button key={source} type="button" className="budget__button" disabled={busy} onClick={() => void fillFrom(source)}>
                  {t(`settings.bulk.${source}`)}
                </button>
              ))}
            </div>
          </div>
          <span role="status" className="budget__message">
            {message}
          </span>
          <span className="budget__spacer" />
          <button type="button" className="budget__link" onClick={() => onOpenComparison(month)}>
            {t('settings.toComparison')} ▸
          </button>
        </div>
      </div>

      <p className="budget__note">{t('settings.note')}</p>

      <section className="analysis__card" aria-label={t('tableLabel')}>
        <h2 className="analysis__card-title">{t('settings.sectionTitle', { month: monthLabel(month) })}</h2>
        <div className="analysis__table-scroll">
          <table className="analysis__table">
            <thead>
              <tr>
                <th>{t('settings.columns.account')}</th>
                <th className="analysis__num budget__col-input">{t('settings.columns.budget')}</th>
                <th className="analysis__num">{t('settings.columns.previousBudget')}</th>
                <th className="analysis__num">{t('settings.columns.previousActual')}</th>
                <th className="analysis__num">{t('settings.columns.average3')}</th>
                <th className="analysis__num">{t('settings.columns.average12')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.key}
                  className={r.kind === 'group' ? (r.depth > 0 ? 'analysis__row--group analysis__row--nested' : 'analysis__row--group') : undefined}
                >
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
                      <input
                        className="analysis__control budget__input"
                        inputMode="numeric"
                        aria-label={t('inputLabel', { name: r.name })}
                        placeholder={t('placeholder')}
                        value={drafts[r.accountId!] ?? (r.values.budget === null ? '' : String(r.values.budget))}
                        onChange={(e) => setDrafts((prev) => ({ ...prev, [r.accountId!]: e.target.value }))}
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
          </table>
        </div>
      </section>
    </div>
  )
}
