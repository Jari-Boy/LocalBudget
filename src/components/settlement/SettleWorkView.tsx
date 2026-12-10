import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { CreateJournalEntryInput, JournalLine, JournalLineSide } from '../../domain/journal/JournalEntry'
import { listSettlementLineEntries, type SettlementLine } from '../../domain/settlement/listSettlementLineEntries'
import { buildJournalEntryUpdateWithAssignedSettlementBatch } from '../../domain/settlement/buildJournalEntryUpdateWithAssignedSettlementBatch'
import { resolveSettlementAdjustment } from '../../domain/settlement/resolveSettlementAdjustment'
import { describeSettlementBatchPair } from '../../domain/settlement-batch/describeSettlementBatchPair'
import { resolveSettlementTarget } from '../../domain/settlement-batch/resolveSettlementTarget'
import { isClosedWithBalance, isWaitingToClose } from '../../domain/settlement-batch/settlementBatchStatus'
import type { SettlementBatchSummary, SettlementDirection } from '../../domain/settlement-batch/summarizeSettlementBatch'
import { findAccountBySystemRole } from '../../domain/account/findAccountBySystemRole'
import { createLineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { formatDate } from '../../infrastructure/i18n/formatDate'
import { runInHistoryGroup } from '../../infrastructure/history/historyGroupRunner'
import { FilterToggleButton } from '../common/filter-toggle/FilterToggleButton'
import { countActiveConditions } from '../common/journal-filter/journalFilterModel'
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
const DIRECTIONS: readonly SettlementDirection[] = ['advance', 'payable']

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
  /** バッチ名の変更・クローズ・再オープン・削除のダイアログを開く */
  onOpenActions: () => void
}

/**
 * 精算タブの作業画面(計画Issue #342、承認済みモックアップ)。一覧で選んだバッチに、既存の仕訳の行を紐づける。
 * 割勘タブと同じ形式で、上に固定するバー(「← バッチ一覧」・選んだ行数と合計と差額・精算完了、精算バッチの選択欄・
 * 「このバッチの仕訳」・組・向きのカード)、「精算する仕訳を探す」の見出し、仕訳の全行を借方・貸方に並べた明細行の表(行ごとのチェック)を並べる。
 * 選べる行は、選んだ残高の科目の行(対象)と、同じ貸借・世帯メンバーの費用・収益の行(科目を変えて選べる)だけで、
 * ほかの行は参考として薄く出す。向きのカードは「○○の未収金を減らす」「○○の未払金を減らす」で、同じ債務を受け取る側・払う側のどちらの行で
 * 消すかを選ぶ。選んだ合計と残高が合えば精算完了、合わなければ差額を雑収入・雑損失に計上して完了する(docs/domain/settlement.md 1.9)。
 * 候補の有無によらず、精算の仕訳を起票できる。候補は150件ずつページ送りし、選んだ行はページをまたいで保つ。
 * バッチ名の変更・クローズ・削除は、一覧の行の「操作」から開くダイアログに移した。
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
  onOpenActions,
}: SettleWorkViewProps) {
  const batch = summary.batch
  const [directionOverride, setDirectionOverride] = useState<SettlementDirection | null>(null)
  const [checkedLineIds, setCheckedLineIds] = useState<ReadonlySet<number>>(new Set())
  const [page, setPage] = useState(1)
  const [lineSort, setLineSort] = useState<JournalSort | null>(null)
  const [relatedOpen, setRelatedOpen] = useState(false)
  const [pendingNavigate, setPendingNavigate] = useState<'list' | number | null>(null)
  const [entryDialogOpen, setEntryDialogOpen] = useState(false)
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
  /** 絞り込み欄の、いま見えている高さ(閉じているとき・下スクロールで隠れているときは0)。表の見出しの複製の固定位置に足す */
  const [filterVisibleHeight, setFilterVisibleHeight] = useState(0)
  const columns = useJournalLineTableColumns(COLUMN_WIDTHS_STORAGE_KEY)
  const { widths, widthsRef } = columns
  const lineCardRef = useRef<HTMLElement>(null)

  const primaryDirection: SettlementDirection =
    DIRECTIONS.find((d) => (summary[d]?.balance ?? 0) !== 0) ?? DIRECTIONS.find((d) => summary[d]?.hasLines) ?? 'advance'
  const direction = directionOverride ?? primaryDirection
  const directionSummary = summary[direction]
  const resolved = resolveSettlementTarget(summary, direction)
  // 残高が負(相手へ返す向きの割勘、計画Issue #271)のときは、精算の向きも逆になる。立替金は借方・未払金は貸方の行で精算し、
  // 残高との比較・差額は絶対値で行う。一時勘定は反対の区分の科目と同じ向きで扱う
  const reversed = resolved.balance < 0
  const baseSide: JournalLineSide = direction === 'advance' ? 'credit' : 'debit'
  const side: JournalLineSide = reversed ? (baseSide === 'credit' ? 'debit' : 'credit') : baseSide
  const baseCategory = direction === 'advance' ? 'asset' : 'liability'
  const category = reversed ? (baseCategory === 'asset' ? 'liability' : 'asset') : baseCategory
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
  const adjustAccountName = mismatched
    ? resolveSettlementAdjustment(diff, category).isGain
      ? (gainAccount?.name ?? '雑収入')
      : (lossAccount?.name ?? '雑損失')
    : ''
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

  const run = async (action: () => Promise<void>, done: string, failed = '精算を記録できませんでした') => {
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      await action()
      setCheckedLineIds(new Set())
      setDirectionOverride(null)
      setEntryDialogOpen(false)
      setFlash('')
      await onChanged()
      setFlash(done)
    } catch {
      setError(failed)
    } finally {
      setSubmitting(false)
    }
  }

  const settle = () => {
    if (resolved.target === null || directionSummary === null || entryHouseholdMemberId === null) return
    if (mismatched && (gainId === null || lossId === null)) {
      setError('差額を計上する科目(雑収入・雑損失)が見つかりません')
      return
    }
    void run(
      () =>
        runInHistoryGroup(repositories.history, 'settlement.tagCandidates', () =>
          tagCandidatesToBatch({
            batchId: batch.id,
            taggedEntryIds,
            direction,
            accountId: directionSummary.accountId,
            target: resolved.target!,
            entryHouseholdMemberId,
            resolveLineHouseholdMemberId: createLineHouseholdMemberResolver(data.accounts, entryHouseholdMemberId),
            repositories,
            reversed,
            candidates: chosen,
            diff,
            createAdjustment: true,
            adjustmentAccountIds: { gain: gainId ?? 0, loss: lossId ?? 0 },
            today,
          }),
        ),
      mismatched ? `差額を${adjustAccountName}に計上して精算しました` : '精算が完了しました',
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

  /** 向きのカードの「○○の未払金を減らす」。名前は、その向きで残高が残っている世帯メンバー(なければバッチの組の世帯メンバー) */
  const directionCard = (d: SettlementDirection) => {
    const target = resolveSettlementTarget(summary, d).target
    const who = memberName(target?.householdMemberId ?? batch.householdMemberId)
    const kind = d === 'advance' ? '未収金' : '未払金'
    return {
      label: `${who}の${kind}を減らす`,
      sub: d === 'advance' ? `${who}が受け取った行を紐づける` : `${who}が支払った行を紐づける`,
      amount: summary[d]?.balance ?? 0,
    }
  }

  const stateNote =
    checkedLineIds.size === 0
      ? '行を選ぶと、バッチに紐づけます'
      : (matched
          ? `${convertCount > 0 ? `${convertCount}行の科目を${directionSummary === null ? '' : accountName(directionSummary.accountId)}に変えて、` : ''}合計が残高と一致しました。紐づけて精算を完了できます`
          : `残高と一致しません。完了すると、差額を${adjustAccountName}に計上します`) +
        (convertCount > 0 ? `(科目を変える${convertCount}行の費用・収益は、損益から外れます)` : '')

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
          // 表の見出しの複製の固定位置に足す高さ: 分担のバー + 見出し + 見えている絞り込み欄(隠れているときは0)
          '--sticky-bulk-h': `${barHeight + headHeight + filterVisibleHeight}px`,
        } as CSSProperties
      }
    >
      {/* 固定バー(割勘の分担バーと同じ作り)。1段目は戻る・選んだ行の合計・精算完了、2段目はバッチ・組・向きのカード */}
      <div className="split-settle__bar" ref={setBarElement}>
        <section aria-label="精算の対象" className="split-settle__card split-settle__bar-card">
          <div className="split-settle__bar-top">
            <button type="button" className="split-settle__btn split-settle__btn--small split-settle__btn--nowrap" onClick={() => requestNavigate('list')}>
              ← バッチ一覧
            </button>
            <div className="split-settle__bar-summary">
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
              <span role="status" className={`split-settle__note${mismatched ? ' split-settle__note--warn-text' : ''}`}>
                {canSettle ? stateNote : 'クローズ済みのバッチです。精算するには、一覧の「操作」から再オープンしてください'}
              </span>
              {error !== '' && (
                <p role="alert" className="split-settle__error">
                  {error}
                </p>
              )}
              {flash !== '' && <span className="split-settle__flash">{flash}</span>}
            </div>
            <button
              type="button"
              className="split-settle__btn split-settle__btn--small split-settle__btn--primary split-settle__btn--nowrap"
              disabled={submitting || !canSettle || chosen.length === 0}
              onClick={settle}
            >
              精算完了
            </button>
          </div>

          <div className="split-settle__bar-fields split-settle__work-fields">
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
                  <button type="button" className="split-settle__btn split-settle__btn--nowrap" onClick={onOpenActions}>
                    バッチの操作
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
              <span className="split-settle__label">どの残高を減らしますか</span>
              <div role="group" aria-label="精算の方向" className="split-settle__directions split-settle__directions--work">
                {DIRECTIONS.map((d) => {
                  const card = directionCard(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      className="split-settle__direction"
                      aria-pressed={direction === d}
                      onClick={() => {
                        setDirectionOverride(d)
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
          <span>クローズ後に仕訳が編集された可能性があります。一覧の「操作」から再オープンして精算し直してください。</span>
        </p>
      )}
      {isWaitingToClose(summary) && (
        <div className="split-settle__suggest">
          <span className="split-settle__suggest-text">
            <strong>残高が0になりました。クローズしますか?</strong>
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

          <section ref={lineCardRef} aria-label="精算する行" className="split-settle__card split-settle__card--table journal-line-table">
            {/* 絞り込み欄(計画Issue #355)。候補の表の先頭(ページ送りの直上)に置き、下スクロールで隠れ・上スクロールで出る。開閉ボタンは上の見出しに残る */}
            {filterOpen && (
              <ScrollHideBar
                id="settle-candidate-filter"
                className="split-settle__filter-bar"
                top={`calc(var(--sticky-head-h, 0px) + ${barHeight + headHeight}px)`}
                onVisibleHeightChange={setFilterVisibleHeight}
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
            {candidateEntries.length === 0 ? (
              <p className="split-settle__empty">条件に合う未割当の仕訳はありません。条件を変えるか、仕訳を起票してください。</p>
            ) : (
              <>
                {!columns.isDefault && (
                  <div className="split-settle__note split-settle__note--pad">
                    <button type="button" className="split-settle__add" onClick={columns.resetAll}>
                      列幅を初期値に戻す
                    </button>
                  </div>
                )}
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

      {relatedOpen && (
        <SettleRelatedDialog
          batchName={batch.name}
          entries={taggedEntries}
          closeEntryIds={closeEntryIds}
          isSettlingLine={isSettlingLine}
          submitting={submitting}
          onOpenEntry={onOpenEntry}
          onUnlink={unlinkLine}
          onClose={() => setRelatedOpen(false)}
        />
      )}
    </div>
  )
}
