import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { CreateJournalEntryInput, JournalLine, JournalLineSide } from '../../domain/journal/JournalEntry'
import { listSettlementLineEntries, type SettlementLine } from '../../domain/settlement/listSettlementLineEntries'
import { buildJournalEntryUpdateWithAssignedSettlementBatch } from '../../domain/settlement/buildJournalEntryUpdateWithAssignedSettlementBatch'
import { describeSettlementBatchPair } from '../../domain/settlement-batch/describeSettlementBatchPair'
import { resolveSettlementTarget } from '../../domain/settlement-batch/resolveSettlementTarget'
import {
  defaultSettlementOption,
  listSettlementOptions,
  type SettlementOption,
} from '../../domain/settlement-batch/listSettlementOptions'
import { listCloseTransfers, summaryAfterSettling } from '../../domain/settlement-batch/planSettleAndClose'
import { isClosedWithBalance, isWaitingToClose } from '../../domain/settlement-batch/settlementBatchStatus'
import type { SettlementBatchSummary, SettlementDirection } from '../../domain/settlement-batch/summarizeSettlementBatch'
import { findAccountBySystemRole } from '../../domain/account/findAccountBySystemRole'
import { createLineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { formatDate } from '../../infrastructure/i18n/formatDate'
import { runInHistoryGroup } from '../../infrastructure/history/historyGroupRunner'
import type { NewSettlementBatchInput } from '../../domain/settlement-batch/SettlementBatch'
import { useEntityCreation } from '../common/entity-create/useEntityCreation'
import { FilterToggleButton } from '../common/filter-toggle/FilterToggleButton'
import { ResetColumnsButton } from '../common/reset-columns-button/ResetColumnsButton'
import { countActiveConditions } from '../common/journal-filter/journalFilterModel'
import { closeSettlementBatch } from './closeSettlementBatch'
import { EntrySourceTag } from './EntrySourceTag'
import { JournalFilterPanel } from '../common/journal-filter/JournalFilterPanel'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { useEscapeToClear } from '../common/range-selection/useEscapeToClear'
import { useRangeSelection } from '../common/range-selection/useRangeSelection'
import { ScrollHideBar } from '../common/sticky/ScrollHideBar'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { SortableHeaderCell } from '../common/table-sort/SortableHeaderCell'
import { compareJournalSort, cycleJournalSort, type JournalSort, type JournalSortKey, type JournalSortLookup } from '../journal-entry/journalEntrySort'
import type { JournalEditorMaster } from '../journal-entry/JournalEntryEditor'
import { JournalLineTableResizeHandle } from '../journal-entry/JournalLineTableResizeHandle'
import { useJournalLineTableColumns } from '../journal-entry/useJournalLineTableColumns'
import { SIDE_COLUMNS, type ColumnKey } from '../journal-entry/journalLineTableColumns'
import { BatchSelect } from '../master/BatchSelect'
import { SettleEntryDialog } from './SettleEntryDialog'
import { SettleRelatedDialog } from './SettleRelatedDialog'
import { buildSettleEntryInitialValue } from './settleEntryForm'
import { buildSettleLineTableRows, selectableSettleLineIds } from './settleLineTableModel'
import { SPLIT_LIST_PAGE_SIZE } from './splitListPaging'
import { createSettlementEntryFromInput, tagCandidatesToBatch, type TagCandidate } from './submitSettlement'
import type { SplitSettleData, SplitSettleDerived, SplitSettleRepositories } from './splitSettleData'
import '../journal-entry/JournalLineTable.css'
import './SplitSettleScreen.css'

const SIDE_LABEL: Record<JournalLineSide, string> = { debit: '借方', credit: '貸方' }
/** 行のチェックの列の幅(px)。固定で、列幅の調整の対象外 */
const CHECK_COLUMN_WIDTH = 32
/** 候補の表の列幅の保存先。割勘タブの候補の表とは別に持つ */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:settle-line-table-column-widths'

const signed = (amount: number) => (amount > 0 ? `+${formatCurrency(amount, 'JPY')}` : formatCurrency(amount, 'JPY'))

/** 'YYYY-MM-DD' の日付を表示用の Date にする(仕訳一覧の明細行単位の表と同じ表記にするため、formatDate に通す) */
function toDate(entryDate: string): Date {
  const [year, month, day] = entryDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export interface SettleWorkViewProps {
  summary: SettlementBatchSummary
  data: SplitSettleData
  derived: SplitSettleDerived
  repositories: SplitSettleRepositories
  /** 精算の仕訳の取引日の既定値(YYYY-MM-DD) */
  today: string
  /** 書き込みのあとにデータを読み直す */
  onChanged: () => Promise<void>
  /** 絞り込み条件・開閉。開閉ボタンはタブの行にあるため、親が持つ(計画Issue #342) */
  filter: JournalEntryFilter
  onFilterChange: (filter: JournalEntryFilter) => void
  filterOpen: boolean
  onFilterOpenChange: (open: boolean) => void
  /** クローズ時の自動仕訳の仕訳id */
  closeEntryIds: readonly number[]
  /** 一覧へ戻る('list')か、別のバッチへ移る(バッチのid)。選んだ行があるときは、確認のあとに呼ぶ */
  onNavigate: (target: 'list' | number) => void
  onOpenEntry: (entryId: number) => void
  /** 残高が0のバッチの「クローズしますか?」の案内から、クローズする */
  onCloseBatch: (summary: SettlementBatchSummary) => void
  /** 「精算完了」でクローズした直後に呼ぶ(一覧の絞り込みを「精算済み」へ切り替えるため、計画Issue #359) */
  onCompleted: () => void
  /** 精算済みのバッチを再オープンする(振替仕訳の削除を含む、計画Issue #359)。実行中の表示・エラーは呼び出し側が持つ */
  onReopen: (summary: SettlementBatchSummary) => void
}

/**
 * 精算タブの作業画面(計画Issue #342、承認済みモックアップ)。一覧で選んだバッチに、既存の仕訳の行を紐づける。
 * 割勘タブと同じ形式で、上に固定するバー(「← バッチ一覧」・選んだ行数と合計と差額・精算完了、精算バッチの選択欄・
 * 「このバッチの仕訳」・組・向きのカード)、「精算する仕訳を探す」の見出し、仕訳の全行を借方・貸方に並べた明細行の表(行ごとのチェック)を並べる。
 * 選べる行は、選んだ残高の科目の行(対象)と、同じ貸借・世帯メンバーの費用・収益の行(科目を変えて選べる)だけで、
 * ほかの行は参考として薄く出す。向きのカードは「○○の未収金を減らす」「○○の未払金を減らす」で、同じ債務を受け取る側・払う側のどちらの行で
 * 消すかを選ぶ。選んだ合計と残高が合えば精算完了、合わなければ差額を雑収入・雑損失に計上して完了する(docs/domain/settlement.md 1.9)。
 * 候補の有無によらず、精算の仕訳を起票できる。候補は150件ずつページ送りし、選んだ行はページをまたいで保つ。
 * 「精算完了」は(計画Issue #359)、行を選ばなくても押せ、確認ダイアログのあとに、選んだ行の紐づけ・差額と残りの残高の
 * 雑損失/雑収入への振替・クローズまでをまとめて行う(バッチの操作ダイアログは廃止。バッチ名の変更・削除はマスタタブ)。
 * クローズ済みのバッチでは「再オープン」を出す。バーの矢印で、2段目(精算バッチ・組・向きのカード)をたためる(割勘の分担バーと同じ方式)。
 */
export function SettleWorkView({
  summary,
  data,
  derived,
  repositories,
  today,
  onChanged,
  filter,
  onFilterChange,
  filterOpen,
  onFilterOpenChange,
  closeEntryIds,
  onNavigate,
  onOpenEntry,
  onCloseBatch,
  onCompleted,
  onReopen,
}: SettleWorkViewProps) {
  const batch = summary.batch
  // 起票ダイアログの選択欄の「+ 新規追加」。作成ダイアログは起票ダイアログの上に重なる(入れ子)。作ったものは、画面のデータの読み直しで選択肢に出す
  const reloadMaster = async () => {
    await onChanged()
  }
  /** 精算バッチをその場で作る(行の精算バッチの選択肢の「+ 新しいバッチ」)。作ったあと、データを読み直して選択肢に出す */
  const createBatchInline = async (input: NewSettlementBatchInput) => {
    const created = await repositories.settlementBatchRepository.create({ ...input, type: 'expense_splitting' })
    await onChanged()
    return created
  }
  const { requests: creationRequests, dialogs: creationDialogs } = useEntityCreation({
    repositories,
    data,
    nested: true,
    onCreated: {
      account: reloadMaster,
      accountGroup: reloadMaster,
      counterparty: reloadMaster,
      counterpartyGroup: reloadMaster,
      project: reloadMaster,
      projectGroup: reloadMaster,
    },
  })
  /** 利用者が選んだ「科目(方向)×世帯メンバー」の組(計画Issue #362)。nullなら既定の組。選んだ組の残高が0になったら既定に戻る */
  const [selection, setSelection] = useState<{ direction: SettlementDirection; householdMemberId: number } | null>(null)
  const [checkedLineIds, setCheckedLineIds] = useState<ReadonlySet<number>>(new Set())
  const [page, setPage] = useState(1)
  const [lineSort, setLineSort] = useState<JournalSort | null>(null)
  const [relatedOpen, setRelatedOpen] = useState(false)
  const [pendingNavigate, setPendingNavigate] = useState<'list' | number | null>(null)
  const [entryDialogOpen, setEntryDialogOpen] = useState(false)
  /** 「精算完了」の確認ダイアログ(計画Issue #359) */
  const [confirming, setConfirming] = useState(false)
  /** 固定バーの2段目をたたんでいるか。割勘の分担バーと同じく、この画面の中だけで覚える(計画Issue #359) */
  const [barCollapsed, setBarCollapsed] = useState(false)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  /** 上部に固定するバーの高さ(表の見出しの複製の固定位置に足す) */
  const [barElement, setBarElement] = useState<HTMLDivElement | null>(null)
  const barHeight = useElementHeight(barElement)
  /**
   * 「精算する仕訳を探す」の見出し(絞り込みの開閉ボタンがある部分)の要素と高さ(計画Issue #355)。分担のバーの下に固定し、
   * 絞り込み欄が隠れても開閉ボタンが見えるようにする。絞り込み欄の固定位置と、表の見出しの複製の固定位置に足す
   */
  const [headElement, setHeadElement] = useState<HTMLElement | null>(null)
  const headHeight = useElementHeight(headElement)
  const columns = useJournalLineTableColumns(COLUMN_WIDTHS_STORAGE_KEY)
  const { widths, widthsRef } = columns
  const lineCardRef = useRef<HTMLElement>(null)

  const options = useMemo(() => listSettlementOptions(summary), [summary])
  const selectedOption: SettlementOption | undefined =
    options.find((o) => selection !== null && o.direction === selection.direction && o.householdMemberId === selection.householdMemberId) ??
    defaultSettlementOption(options)
  const direction: SettlementDirection = selectedOption?.direction ?? 'advance'
  const directionSummary = summary[direction]
  const resolved = resolveSettlementTarget(summary, direction, selectedOption?.householdMemberId)
  // 残高が負(相手へ返す向きの割勘、計画Issue #271)のときは、精算の向きも逆になる。立替金は借方・未払金は貸方の行で精算し、
  // 残高との比較・差額は絶対値で行う。一時勘定は反対の区分の科目と同じ向きで扱う
  const reversed = resolved.balance < 0
  const baseSide: JournalLineSide = direction === 'advance' ? 'credit' : 'debit'
  const side: JournalLineSide = reversed ? (baseSide === 'credit' ? 'debit' : 'credit') : baseSide
  const balanceToSettle = Math.abs(resolved.balance)
  const canSettle = batch.isActive && !summary.isSettled

  const memberName = (id: number | null) => data.members.find((m) => m.id === id)?.name ?? ''
  const accountName = (id: number) => data.accounts.find((a) => a.id === id)?.name ?? '(不明な科目)'
  const projectName = (id: number | null) => (id === null ? '' : (data.projects.find((p) => p.id === id)?.name ?? ''))

  // 候補(仕訳の全行を、対象・変更して選べる・参考に分けたもの)。絞り込みは仕訳全体で判定する
  const candidateEntries = useMemo(
    () =>
      canSettle && resolved.target !== null && directionSummary !== null
        ? listSettlementLineEntries(
            data.entries,
            data.accounts,
            { accountId: directionSummary.accountId, side, target: resolved.target },
            { filter, accounts: data.accounts, context: derived.filterContext },
          )
        : [],
    [canSettle, data.entries, data.accounts, directionSummary, resolved.target, side, filter, derived.filterContext],
  )
  const listPage = pageRange({ total: candidateEntries.length, page, pageSize: SPLIT_LIST_PAGE_SIZE.candidate })
  const visible = useMemo(() => {
    const items = candidateEntries.slice(listPage.start, listPage.end)
    return lineSort === null ? items : [...items].sort((a, b) => compareJournalSort(lineSort, a.entry.id, b.entry.id))
  }, [candidateEntries, listPage.start, listPage.end, lineSort])
  const rows = useMemo(() => buildSettleLineTableRows(visible), [visible])

  /** 選んだ行(ほかのページの行も含む)。候補の並びのまま */
  const chosen = useMemo<TagCandidate[]>(
    () =>
      candidateEntries.flatMap(({ entry, lines }) =>
        lines
          .filter((l) => l.kind !== 'reference' && checkedLineIds.has(l.line.id))
          .map((l) => ({ entry, lineId: l.line.id, amount: l.line.amount, convert: l.kind === 'convertible' })),
      ),
    [candidateEntries, checkedLineIds],
  )
  const otherPageCount = useMemo(() => {
    const visibleIds = new Set(visible.flatMap((item) => item.lines.map((l) => l.line.id)))
    return chosen.filter((c) => !visibleIds.has(c.lineId)).length
  }, [chosen, visible])
  const total = chosen.reduce((sum, c) => sum + c.amount, 0)
  const convertCount = chosen.filter((c) => c.convert === true).length
  const diff = total - balanceToSettle
  const matched = total > 0 && diff === 0
  const mismatched = total > 0 && diff !== 0

  // 差額の計上先は名前ではなく役割で引く(計画Issue #223)。改名されていても見つかり、表示も今の名前になる
  const gainAccount = findAccountBySystemRole(data.accounts, 'settlement_gain')
  const lossAccount = findAccountBySystemRole(data.accounts, 'settlement_loss')
  const gainId = gainAccount?.id ?? null
  const lossId = lossAccount?.id ?? null
  const taggedEntries = data.entries.filter((e) => e.lines.some((l) => l.settlementBatchId === batch.id))
  const taggedEntryIds = taggedEntries.map((e) => e.id)
  const entryHouseholdMemberId = resolved.target?.householdMemberId ?? data.members[0]?.id ?? null

  // 行のチェックの Shift+クリック(範囲選択)・Ctrl/Cmd+クリック(トグル)・Shift+↑↓。範囲は借方側・貸方側のそれぞれの中だけ
  const selectableIds = selectableSettleLineIds(visible)
  const sideByLineId = new Map(visible.flatMap((item) => item.lines.map((l) => [l.line.id, l.line.side] as const)))
  const range = useRangeSelection<number>({
    order: selectableIds,
    selected: [...checkedLineIds],
    onChange: (next) => {
      setCheckedLineIds(new Set(next))
      setFlash('')
      setError('')
    },
    scopeOf: (id) => sideByLineId.get(id),
  })
  const clearSelection = () => {
    setCheckedLineIds(new Set())
    setFlash('')
    setError('')
  }
  useEscapeToClear(checkedLineIds.size > 0 ? clearSelection : null)

  const changeFilter = (next: JournalEntryFilter) => {
    setPage(1)
    setLineSort(null)
    setCheckedLineIds(new Set())
    onFilterChange(next)
  }
  const goToPage = (next: number) => {
    setPage(next)
    setLineSort(null)
  }
  const toggleSide = (target: JournalLineSide) => {
    const ids = selectableSettleLineIds(visible, target)
    const allChecked = ids.length > 0 && ids.every((id) => checkedLineIds.has(id))
    setCheckedLineIds((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (allChecked) next.delete(id)
        else next.add(id)
      }
      return next
    })
    setFlash('')
    setError('')
  }

  /** 一覧へ戻る・別のバッチへ移る。選んだ行があるときは、破棄してよいか確認する */
  const requestNavigate = (target: 'list' | number) => {
    if (checkedLineIds.size > 0) setPendingNavigate(target)
    else onNavigate(target)
  }

  const run = async (action: () => Promise<unknown>, done: string, failed = '精算を記録できませんでした') => {
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      await action()
      setCheckedLineIds(new Set())
      setSelection(null)
      setEntryDialogOpen(false)
      setFlash('')
      await onChanged()
      setFlash(done)
    } catch (caught) {
      // 画面には汎用の文言だけを出すので、原因はコンソールに残す
      console.error(caught)
      setError(failed)
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * 「精算完了」の確認ダイアログに出す、雑損失・雑収入への振替(計画Issue #359)。選んだ行があれば、その方向の差額を先頭に、
   * 紐づけたあとに残る残高を続け、なければ残っている残高をすべて。実際に作る仕訳と同じ規則で求めるので、金額が食い違わない
   */
  const transfers = useMemo(
    () =>
      listCloseTransfers(
        summary,
        chosen.length > 0 && resolved.target !== null ? { direction, householdMemberId: resolved.target.householdMemberId, diff } : undefined,
      ),
    [summary, chosen.length, resolved.target, direction, diff],
  )
  const directionAccountName = (d: SettlementDirection) => accountName(summary[d]?.accountId ?? 0)
  /** 確認ダイアログの振替の行の名前。「夫の立替金」のように世帯メンバーを付ける(夫・妻とも残高があるとき、どちらの残高か分かるように。計画Issue #362) */
  const transferName = (t: { direction: SettlementDirection; householdMemberId: number | null }) =>
    `${t.householdMemberId === null ? '' : `${memberName(t.householdMemberId)}の`}${directionAccountName(t.direction)}`
  const destinationName = (destination: 'gain' | 'loss') => (destination === 'gain' ? (gainAccount?.name ?? '雑収入') : (lossAccount?.name ?? '雑損失'))

  const openConfirm = () => {
    setError('')
    setFlash('')
    setConfirming(true)
  }

  /**
   * 確認のあとの「精算完了」。選んだ行があれば、行にバッチのタグを付け(差額は雑損失・雑収入へ計上)、そのあとクローズする。
   * クローズは、紐づけたあとに残る残高(もう一方の方向など)を雑損失・雑収入へ振り替え、バッチをクローズ済みにする。
   * 差額の調整仕訳も、振替仕訳と同じく再オープンで消せるようバッチに記録する。全体を操作履歴の1件にまとめる。
   */
  const completeSettlement = () => {
    setConfirming(false)
    const hasRows = chosen.length > 0
    if (hasRows && (resolved.target === null || directionSummary === null || entryHouseholdMemberId === null)) return
    if (transfers.length > 0 && (gainId === null || lossId === null)) {
      setError('差額を計上する科目(雑収入・雑損失)が見つかりません')
      return
    }
    void run(
      () =>
        runInHistoryGroup(repositories.history, 'settlement.complete', async () => {
          let adjustment: CreateJournalEntryInput | null = null
          if (hasRows) {
            ;({ adjustment } = await tagCandidatesToBatch({
              batchId: batch.id,
              taggedEntryIds,
              direction,
              accountId: directionSummary!.accountId,
              target: resolved.target!,
              entryHouseholdMemberId: entryHouseholdMemberId!,
              resolveLineHouseholdMemberId: createLineHouseholdMemberResolver(data.accounts, entryHouseholdMemberId!),
              repositories,
              reversed,
              candidates: chosen,
              diff,
              buildAdjustment: true,
              adjustmentAccountIds: { gain: gainId ?? 0, loss: lossId ?? 0 },
              today,
            }))
          }
          await closeSettlementBatch({
            summary: hasRows ? summaryAfterSettling(summary, direction, resolved.target!.householdMemberId) : summary,
            accounts: data.accounts,
            taggedEntryIds,
            gainAccountId: gainId ?? 0,
            lossAccountId: lossId ?? 0,
            entryDate: today,
            adjustmentInput: adjustment,
            repositories,
          })
          onCompleted()
        }),
      '精算が完了しました',
    )
  }

  /** 起票ダイアログで組み立てた仕訳の入力を、選んでいるバッチに紐づけて起票する(計画Issue #341) */
  const createEntry = (input: CreateJournalEntryInput) =>
    void run(
      () =>
        runInHistoryGroup(repositories.history, 'settlement.createEntry', async () => {
          await createSettlementEntryFromInput({ taggedEntryIds, input, repositories })
        }),
      '仕訳を起票してバッチに紐付けました',
    )

  // 精算タブが紐づけるのは、残高を減らす側の行(立替金の貸方・未払金の借方)だけ。債権債務を生む側の行は
  // 割勘や仕訳画面で付けたものなので、ここでは解除できない
  const isSettlingLine = (l: JournalLine) =>
    (l.accountId === summary.advance?.accountId && l.side === (reversed ? 'debit' : 'credit')) ||
    (l.accountId === summary.payable?.accountId && l.side === (reversed ? 'credit' : 'debit'))

  const unlinkLine = (entryId: number, lineId: number) => {
    const target = data.entries.find((e) => e.id === entryId)
    if (target === undefined) return
    void run(async () => {
      await repositories.journalEntryRepository.update(
        entryId,
        buildJournalEntryUpdateWithAssignedSettlementBatch(target, lineId, null),
      )
    }, '紐づけを解除しました')
  }

  const sortLookup: JournalSortLookup = {
    accountName: (id) => data.accounts.find((a) => a.id === id)?.name ?? '',
    projectName,
    counterpartyName: (id) => data.counterparties.find((c) => c.id === id)?.name ?? '',
    batchName: (id) => data.batches.find((b) => b.id === id)?.name ?? '',
    memberName,
  }
  const sortHead = (key: JournalSortKey, label: string, resize: ReactNode, className?: string) => (
    <SortableHeaderCell
      key={key}
      label={label}
      className={className}
      direction={lineSort?.key === key ? lineSort.direction : null}
      onSort={() =>
        setLineSort((prev) =>
          cycleJournalSort(
            prev,
            key,
            visible.map((v) => v.entry),
            sortLookup,
          ),
        )
      }
    >
      {resize}
    </SortableHeaderCell>
  )

  const getScale = () => {
    const shown = lineCardRef.current?.querySelector<HTMLTableElement>('table.split-settle__line-table')?.offsetWidth ?? 0
    const w = widthsRef.current
    const sum = w.date + w.source + w.memo + w.comment + 2 * (CHECK_COLUMN_WIDTH + SIDE_COLUMNS.reduce((acc, c) => acc + w[c.key], 0))
    return shown > 0 ? shown / sum : 1
  }
  const resizeHandle = (key: ColumnKey, label: string) => (
    <JournalLineTableResizeHandle
      label={`${label}の列幅`}
      value={widths[key]}
      getScale={getScale}
      onResize={(width) => columns.resizeTo(key, width)}
      onCommit={columns.commit}
      onReset={() => columns.resetColumn(key)}
    />
  )
  const tableWidth =
    widths.date + widths.source + widths.memo + widths.comment + 2 * (CHECK_COLUMN_WIDTH + SIDE_COLUMNS.reduce((acc, c) => acc + widths[c.key], 0))

  const partnerOf = (line: JournalLine) => {
    if (line.counterpartyId !== null) return data.counterparties.find((c) => c.id === line.counterpartyId)?.name ?? ''
    if (line.settlementBatchId !== null) return data.batches.find((b) => b.id === line.settlementBatchId)?.name ?? ''
    return ''
  }

  /** 側ごとのセル(チェック・科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額) */
  const sideCells = (item: SettlementLine | null, sideKey: JournalLineSide) => {
    const start = sideKey === 'debit' ? 'journal-line-table__debit-start' : 'journal-line-table__credit-start'
    if (item === null) {
      return [
        <td key="check" className={`journal-line-table__cell journal-line-table__cell--check ${start}`} />,
        <td key="account" className="journal-line-table__cell" />,
        <td key="partner" className="journal-line-table__cell" />,
        <td key="project" className="journal-line-table__cell" />,
        <td key="member" className="journal-line-table__cell" />,
        <td key="amount" className="journal-line-table__cell journal-line-table__cell--amount" />,
      ]
    }
    const { line, kind } = item
    const selectable = kind !== 'reference'
    const selected = checkedLineIds.has(line.id)
    const selectedClass = selected ? ' journal-line-table__cell--bulk-selected' : ''
    const dim = selectable ? '' : ' split-settle__cell--disabled'
    const converting = kind === 'convertible' && selected
    const targetAccountName = directionSummary === null ? '' : accountName(directionSummary.accountId)
    const partner = partnerOf(line)
    return [
      <td key="check" className={`journal-line-table__cell journal-line-table__cell--check ${start}${selectedClass}${dim}`}>
        <input
          type="checkbox"
          className="journal-line-table__checkbox"
          aria-label={`${SIDE_LABEL[sideKey]}の${accountName(line.accountId)}の行を選択`}
          checked={selected}
          disabled={!selectable}
          title={selectable ? undefined : '選んでいる残高の行ではないため、選べません'}
          {...(selectable ? range.checkboxProps(line.id) : {})}
        />
      </td>,
      <td key="account" className={`journal-line-table__cell journal-line-table__cell--account${selectedClass}${dim}`}>
        {converting ? `${accountName(line.accountId)} → ${targetAccountName}` : accountName(line.accountId)}
        {kind === 'target' && <span className="split-settle__chip split-settle__chip--target">対象</span>}
        {kind === 'convertible' && (
          <span className={`split-settle__chip ${selected ? 'split-settle__chip--convert' : 'split-settle__chip--convertible'}`}>
            {selected ? '科目を変更' : '変更して選べる'}
          </span>
        )}
        {/* 費用・収益の行を未払金/未収金に変えると、元の支出・収益は損益から消える。選んだ行に、その旨を出す */}
        {converting && <span className="split-settle__chip split-settle__chip--warn">損益から外れます</span>}
      </td>,
      <td key="partner" className={`journal-line-table__cell${selectedClass}${dim}`}>
        {converting && partner !== '' ? (
          <>
            <s>{partner}</s>
            <span className="split-settle__chip split-settle__chip--warn">外れます</span>
          </>
        ) : (
          partner
        )}
      </td>,
      <td key="project" className={`journal-line-table__cell${selectedClass}${dim}`}>
        {projectName(line.projectId)}
      </td>,
      <td key="member" className={`journal-line-table__cell${selectedClass}${dim}`}>
        {memberName(line.householdMemberId)}
      </td>,
      <td key="amount" className={`journal-line-table__cell journal-line-table__cell--amount${selectedClass}${dim}`}>
        {formatCurrency(line.amount, 'JPY')}
      </td>,
    ]
  }

  const sideHeadCheck = (sideKey: JournalLineSide) => {
    const ids = selectableSettleLineIds(visible, sideKey)
    const checkedCount = ids.filter((id) => checkedLineIds.has(id)).length
    return (
      <input
        type="checkbox"
        className="journal-line-table__checkbox"
        aria-label={`${SIDE_LABEL[sideKey]}の行をすべて選択`}
        checked={ids.length > 0 && checkedCount === ids.length}
        disabled={ids.length === 0}
        ref={(element) => {
          if (element) element.indeterminate = checkedCount > 0 && checkedCount < ids.length
        }}
        onChange={() => toggleSide(sideKey)}
      />
    )
  }

  /** 向きのカードの「○○の未払金」。残高が残っている「科目×世帯メンバー」の組ごとに1枚(計画Issue #362)。見出しが「どの残高を減らしますか」なので、「減らす」は付けない */
  const directionCard = (o: SettlementOption) => {
    const who = memberName(o.householdMemberId)
    const kind = o.direction === 'advance' ? '未収金' : '未払金'
    return {
      label: `${who}の${kind}`,
      sub: o.direction === 'advance' ? `${who}が受け取った行を紐づける` : `${who}が支払った行を紐づける`,
      amount: o.balance,
    }
  }

  /** 精算の仕訳の起票ダイアログに渡す、仕訳画面の新規仕訳と同じ入力欄のマスタ */
  const entryMaster = useMemo<JournalEditorMaster>(
    () => ({
      accounts: data.accounts,
      accountCategories: derived.accountCategories,
      counterpartyCategories: derived.counterpartyCategories,
      projectCategories: derived.projectCategories,
      members: data.members,
      batches: data.batches,
    }),
    [data.accounts, data.members, data.batches, derived.accountCategories, derived.counterpartyCategories, derived.projectCategories],
  )

  const detailPairText = describeSettlementBatchPair(
    batch,
    new Map(data.members.map((m) => [m.id, m.name])),
    new Map(data.counterparties.map((c) => [c.id, c.name])),
  )

  return (
    <div
      className="split-settle__stack"
      style={
        {
          // 見出しの固定位置(分担のバーの下)
          '--split-bar-h': `${barHeight}px`,
          // 表の見出しの複製の固定位置に足す高さ: 分担のバー + 見出し + 見えている絞り込み欄(隠れた分は減る。
          // 見えている高さは、ScrollHideBar が --scroll-hide-visible-h としてこの要素に入れる。閉じているときは変数が無く0)
          '--sticky-bulk-h': `calc(${barHeight + headHeight}px + var(--scroll-hide-visible-h, 0px))`,
        } as CSSProperties
      }
    >
      {/* 固定バー(割勘の分担バーと同じ作り)。1段目は戻る・選んだ行の合計・精算完了、2段目はバッチ・組・向きのカード */}
      <div className="split-settle__bar" ref={setBarElement}>
        <section aria-label="精算の対象" className="split-settle__card split-settle__bar-card">
          <div className="split-settle__bar-top">
            <button
              type="button"
              className="split-settle__fold"
              aria-expanded={!barCollapsed}
              aria-controls={barCollapsed ? undefined : 'settle-bar-fields'}
              aria-label={barCollapsed ? '精算の設定を開く' : '精算の設定をたたむ'}
              title={barCollapsed ? '精算の設定を開く' : '精算の設定をたたむ'}
              onClick={() => setBarCollapsed((v) => !v)}
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3.5 6l4.5 4.5L12.5 6" />
              </svg>
            </button>
            <button type="button" className="split-settle__btn split-settle__btn--small split-settle__btn--nowrap" onClick={() => requestNavigate('list')}>
              ← バッチ一覧
            </button>
            <div className="split-settle__bar-summary">
              {batch.isActive && (
                <div className="split-settle__totals">
                  <div className="split-settle__line">
                    <span>選んだ行</span>
                    <span className="split-settle__num">
                      {chosen.length}行
                      {otherPageCount > 0 && <span className="split-settle__other">(うち他のページ{otherPageCount}行)</span>}
                    </span>
                  </div>
                  <div className="split-settle__line">
                    <span>選んだ合計</span>
                    <span className="split-settle__num">{formatCurrency(total, 'JPY')}</span>
                  </div>
                  <div className="split-settle__line">
                    <span>差額</span>
                    <span className={`split-settle__num${mismatched ? ' split-settle__diff--warn' : ''}`}>
                      {total === 0 ? formatCurrency(balanceToSettle, 'JPY') : matched ? '¥0(一致)' : signed(diff)}
                    </span>
                  </div>
                </div>
              )}
              {error !== '' && (
                <p role="alert" className="split-settle__error">
                  {error}
                </p>
              )}
              {flash !== '' && <span className="split-settle__flash">{flash}</span>}
            </div>
            {batch.isActive ? (
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--primary split-settle__btn--nowrap"
                disabled={submitting || !summary.hasLines}
                onClick={openConfirm}
              >
                精算完了
              </button>
            ) : (
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--nowrap"
                disabled={submitting}
                onClick={() => onReopen(summary)}
              >
                再オープン
              </button>
            )}
          </div>

          {!barCollapsed && (
          <div id="settle-bar-fields" className="split-settle__bar-fields split-settle__work-fields">
            <div className="split-settle__work-left">
              <div className="split-settle__field">
                <span className="split-settle__label">精算バッチ</span>
                <div className="split-settle__batchrow">
                  <BatchSelect
                    label="精算バッチ"
                    batches={data.batches}
                    value={String(batch.id)}
                    onChange={(value) => {
                      const next = Number(value)
                      if (Number.isFinite(next) && next !== batch.id) requestNavigate(next)
                    }}
                  />
                  <button type="button" className="split-settle__btn split-settle__btn--nowrap" onClick={() => setRelatedOpen(true)}>
                    {`このバッチの仕訳 ${taggedEntries.length}件`}
                  </button>
                </div>
              </div>
              <div className="split-settle__field">
                <span className="split-settle__label">組(世帯メンバー × 相手)</span>
                {/* 組は作成後に変更できない(計画Issue #340)。読み取り専用で出す */}
                <span className="split-settle__pair">{detailPairText}</span>
              </div>
            </div>
            <div className="split-settle__field split-settle__work-directions">
              <span className="split-settle__label">
                どの残高を減らしますか
                <span className="split-settle__label-note">(未収金・未払金は、世帯メンバーごとの純額で表示)</span>
              </span>
              <div role="group" aria-label="精算の方向" className="split-settle__directions split-settle__directions--work">
                {options.map((o) => {
                  const card = directionCard(o)
                  return (
                    <button
                      key={`${o.direction}:${o.householdMemberId}`}
                      type="button"
                      className="split-settle__direction"
                      aria-pressed={selectedOption?.direction === o.direction && selectedOption.householdMemberId === o.householdMemberId}
                      onClick={() => {
                        setSelection({ direction: o.direction, householdMemberId: o.householdMemberId })
                        setCheckedLineIds(new Set())
                        setPage(1)
                        setFlash('')
                        setError('')
                      }}
                    >
                      <span className="split-settle__direction-label">{card.label}</span>
                      <span className="split-settle__direction-sub">{card.sub}</span>
                      <span className="split-settle__direction-amount split-settle__num">{formatCurrency(card.amount, 'JPY')}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          )}

          {pendingNavigate !== null && (
            <div className="split-settle__closed-warn split-settle__leave" role="alert">
              <span>{`選んだ行(${checkedLineIds.size}行)はまだ紐づけていません。破棄して移りますか?`}</span>
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--danger"
                onClick={() => {
                  const target = pendingNavigate
                  setPendingNavigate(null)
                  onNavigate(target)
                }}
              >
                破棄して移る
              </button>
              <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setPendingNavigate(null)}>
                このまま続ける
              </button>
            </div>
          )}
        </section>
      </div>

      {isClosedWithBalance(summary) && (
        <p className="split-settle__closed-warn" role="alert">
          <strong>精算済みですが、残高が残っています。</strong>
          <span>クローズ後に仕訳が編集された可能性があります。「再オープン」して精算し直してください。</span>
        </p>
      )}
      {!batch.isActive && !isClosedWithBalance(summary) && (
        <p className="split-settle__closed-warn" role="status">
          <strong>精算済みのバッチです。</strong>
          <span>
            {closeEntryIds.length > 0
              ? `残高を0にする振替仕訳が${closeEntryIds.length}件あります。再オープンすると削除されます。`
              : '振替仕訳はありません。再オープンすると未精算に戻ります。'}
          </span>
        </p>
      )}
      {isWaitingToClose(summary) && (
        <div className="split-settle__suggest">
          <span className="split-settle__suggest-text">
            <strong className="split-settle__suggest-title">残高が0になりました。クローズしますか?</strong>
            <span className="split-settle__note">クローズすると精算済みに移り、選択欄の候補に出なくなります(あとで再オープンできます)。</span>
          </span>
          <button
            type="button"
            className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
            disabled={submitting}
            onClick={() => onCloseBatch(summary)}
          >
            クローズする
          </button>
        </div>
      )}

      {canSettle && (
        <>
          {/* 「精算する仕訳を探す」の見出し。白い枠は付けず、絞り込み欄を開いたときだけ欄自身の枠が出る */}
          <section ref={setHeadElement} aria-label="精算する仕訳を探す" className="split-settle__head split-settle__head--sticky">
            <div className="split-settle__list-head split-settle__list-head--bare">
              <h2 className="split-settle__h2">
                精算する仕訳を探す <span className="split-settle__note">{`候補 ${candidateEntries.length}件`}</span>
              </h2>
              <div className="split-settle__head-actions">
                <button
                  type="button"
                  className="split-settle__btn"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setError('')
                    setEntryDialogOpen(true)
                  }}
                >
                  + 精算の仕訳を起票
                </button>
                <ResetColumnsButton isDefault={columns.isDefault} onReset={columns.resetAll} />
                <FilterToggleButton
                  open={filterOpen}
                  activeCount={countActiveConditions(filter)}
                  onToggle={() => onFilterOpenChange(!filterOpen)}
                  controlsId="settle-candidate-filter"
                />
              </div>
            </div>
            {reversed && (
              <p className="split-settle__note">
                {`残高がマイナス(${formatCurrency(resolved.balance, 'JPY')})です。相手へ返す側の精算なので、${
                  direction === 'advance' ? '立替金を借方に持つ' : '未払金を貸方に持つ'
                }行を選んでください。`}
              </p>
            )}
          </section>

          {/* 絞り込み欄(計画Issue #355・#375)。見出しと候補の表のカードの間に置き(カードの中に枠を入れ子にしない)、下スクロールで隠れ・上スクロールで出る。開閉ボタンは上の見出しに残る */}
          {filterOpen && (
            <ScrollHideBar
              id="settle-candidate-filter"
              className="split-settle__filter-bar"
              top={`calc(var(--sticky-head-h, 0px) + ${barHeight + headHeight}px)`}
              scopeSelector=".split-settle__stack"
            >
              <JournalFilterPanel
                filter={filter}
                onChange={changeFilter}
                options={derived.filterOptions}
                resultCount={candidateEntries.length}
                hide={['batch']}
              />
            </ScrollHideBar>
          )}

          <section ref={lineCardRef} aria-label="精算する行" className="split-settle__card split-settle__card--table journal-line-table">
            {candidateEntries.length === 0 ? (
              <p className="split-settle__empty">条件に合う未割当の仕訳はありません。条件を変えるか、仕訳を起票してください。</p>
            ) : (
              <>
                <ListPager position="top" total={candidateEntries.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.candidate} onPage={goToPage} />
                <StickyHeaderTable
                  frameClassName="split-settle__scroll"
                  tableClassName="journal-line-table__table split-settle__line-table"
                  floatingClassName="floating-table-header--lines"
                  tableStyle={{ minWidth: tableWidth }}
                  head={
                    <>
                      <colgroup>
                        <col style={{ width: widths.date }} />
                        <col style={{ width: widths.source }} />
                        <col style={{ width: widths.memo }} />
                        <col style={{ width: widths.comment }} />
                        {(['debit', 'credit'] as const).flatMap((s) => [
                          <col key={`${s}-check`} style={{ width: CHECK_COLUMN_WIDTH }} />,
                          ...SIDE_COLUMNS.map(({ key }) => <col key={`${s}-${key}`} style={{ width: widths[key] }} />),
                        ])}
                      </colgroup>
                      <thead>
                        <tr>
                          {sortHead('date', '日付', resizeHandle('date', '日付'))}
                          {sortHead('source', '出どころ', resizeHandle('source', '出どころ'))}
                          {sortHead('memo', '摘要', resizeHandle('memo', '摘要'))}
                          {sortHead('comment', 'コメント', resizeHandle('comment', 'コメント'))}
                          {(['debit', 'credit'] as const).flatMap((s) => [
                            <th
                              key={`${s}-check`}
                              className={`journal-line-table__cell--check ${s === 'debit' ? 'journal-line-table__debit-start' : 'journal-line-table__credit-start'}`}
                            >
                              {sideHeadCheck(s)}
                            </th>,
                            ...SIDE_COLUMNS.map(({ key, label }) =>
                              sortHead(
                                `${s}-${key}` as JournalSortKey,
                                key === 'account' ? `${SIDE_LABEL[s]}の科目` : label,
                                resizeHandle(key, `${SIDE_LABEL[s]}の${label}`),
                                key === 'amount' ? 'journal-line-table__cell--amount' : undefined,
                              ),
                            ),
                          ])}
                        </tr>
                      </thead>
                    </>
                  }
                >
                  <tbody>
                    {rows.map((row, index) => {
                      const memo = row.entry.memo ?? ''
                      return (
                        <tr key={`${row.entry.id}:${index}`} className={row.isFirst && index > 0 ? 'split-settle__entry-start' : undefined}>
                          <td className="journal-line-table__cell">{row.isFirst ? formatDate(toDate(row.entry.entryDate)) : ''}</td>
                          <td className="journal-line-table__cell">
                            {row.isFirst && <EntrySourceTag entry={row.entry} />}
                          </td>
                          <td className="journal-line-table__cell">
                            {row.isFirst && (
                              <button type="button" className="journal-line-table__memo" onClick={() => onOpenEntry(row.entry.id)}>
                                {memo === '' ? '(摘要なし)' : memo}
                              </button>
                            )}
                          </td>
                          <td className="journal-line-table__cell" title={row.isFirst ? (row.entry.comment ?? undefined) : undefined}>
                            {row.isFirst ? (row.entry.comment ?? '') : ''}
                          </td>
                          {sideCells(row.debit, 'debit')}
                          {sideCells(row.credit, 'credit')}
                        </tr>
                      )
                    })}
                  </tbody>
                </StickyHeaderTable>
                <ListPager position="bottom" total={candidateEntries.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.candidate} onPage={goToPage} />
              </>
            )}
          </section>
        </>
      )}

      {entryDialogOpen && resolved.target !== null && directionSummary !== null && entryHouseholdMemberId !== null && (
        <SettleEntryDialog
          batchName={batch.name}
          directionLabel={`${accountName(directionSummary.accountId)}を減らす`}
          pairText={detailPairText}
          balance={balanceToSettle}
          initialValue={buildSettleEntryInitialValue({
            entryDate: today,
            memo: `${batch.name} 精算`,
            bookkeeperId: entryHouseholdMemberId,
            settlementAccountId: directionSummary.accountId,
            settlementSide: side,
            batchId: batch.id,
            targetMemberId: resolved.target.householdMemberId,
            amount: balanceToSettle,
            resolveLineHouseholdMemberId: createLineHouseholdMemberResolver(data.accounts, entryHouseholdMemberId),
          })}
          master={entryMaster}
          creation={{ ...creationRequests, onCreateBatch: createBatchInline }}
          buildParams={{
            settlementAccountId: directionSummary.accountId,
            batchId: batch.id,
            targetMemberId: resolved.target.householdMemberId,
            resolveLineHouseholdMemberId: createLineHouseholdMemberResolver(data.accounts, entryHouseholdMemberId),
          }}
          submitting={submitting}
          error={error}
          onSubmit={createEntry}
          onClose={() => setEntryDialogOpen(false)}
        />
      )}

      {creationDialogs}

      {confirming && (
        <div className="split-settle__backdrop">
          <div role="dialog" aria-modal="true" aria-label="精算完了の確認" className="split-settle__dialog split-settle__dialog--small">
            <h3 className="split-settle__dialog-title">{transfers.length > 0 ? '未精算の残高があります' : '精算を完了しますか?'}</h3>
            <div className="split-settle__dialog-body">
              {convertCount > 0 && (
                <div>{`${convertCount}行の科目を${directionSummary === null ? '' : accountName(directionSummary.accountId)}に変えて紐づけます。費用・収益の行は、損益から外れます。`}</div>
              )}
              {transfers.length === 0 ? (
                <>
                  <div>
                    {chosen.length > 0
                      ? `選んだ${chosen.length}行をバッチに紐づけ、クローズして精算済みにします。`
                      : '残高は0です。クローズして精算済みにします。'}
                  </div>
                  <div>あとで再オープンもできます。</div>
                </>
              ) : transfers.length === 1 ? (
                <>
                  <div>{`${transferName(transfers[0])}に残高が ${formatCurrency(transfers[0].amount, 'JPY')} あります。`}</div>
                  <div>{`この残高を${destinationName(transfers[0].destination)}に振り替えて、クローズします。`}</div>
                  <div>再オープンすると、この仕訳は削除されます。</div>
                </>
              ) : (
                <>
                  {transfers.map((t) => (
                    <div key={`${t.direction}:${t.householdMemberId}`}>
                      {`${transferName(t)} ${formatCurrency(t.amount, 'JPY')} → ${destinationName(t.destination)}`}
                    </div>
                  ))}
                  <div>上の残高を振り替えて、クローズします。</div>
                  <div>再オープンすると、振替の仕訳は削除されます。</div>
                </>
              )}
            </div>
            <div className="split-settle__dialog-actions">
              <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setConfirming(false)}>
                キャンセル
              </button>
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
                disabled={submitting}
                onClick={completeSettlement}
              >
                {transfers.length > 0 ? '仕訳を作って完了する' : '完了する'}
              </button>
            </div>
          </div>
        </div>
      )}

      {relatedOpen && (
        <SettleRelatedDialog
          batchName={batch.name}
          entries={taggedEntries}
          closeEntryIds={closeEntryIds}
          isSettlingLine={isSettlingLine}
          memberNameOf={memberName}
          submitting={submitting}
          onOpenEntry={onOpenEntry}
          onUnlink={unlinkLine}
          onClose={() => setRelatedOpen(false)}
        />
      )}
    </div>
  )
}
