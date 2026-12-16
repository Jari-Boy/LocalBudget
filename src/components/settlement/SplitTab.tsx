import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { JournalLineSide } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import { filterJournalEntries } from '../../domain/journal/filterJournalEntries'
import { buildRelatedEntryIdsByEntryId } from '../../domain/journal-link-group/buildRelatedEntryIdsByEntryId'
import {
  listSplittableLineEntries,
  signedLineAmount,
  type SplittableLine,
  type SplittableLineEntry,
} from '../../domain/expense-splitting/listSplittableLineEntries'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { formatDate } from '../../infrastructure/i18n/formatDate'
import { EntrySourceTag } from './EntrySourceTag'
import { FilterToggleButton } from '../common/filter-toggle/FilterToggleButton'
import { ResetColumnsButton } from '../common/reset-columns-button/ResetColumnsButton'
import { countActiveConditions } from '../common/journal-filter/journalFilterModel'
import { JournalFilterPanel } from '../common/journal-filter/JournalFilterPanel'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { ScrollHideBar } from '../common/sticky/ScrollHideBar'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import { DroppedLinesDialog } from './DroppedLinesDialog'
import { formatDraftSavedAt } from './splitDraftModel'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import { buildExpenseSplitSnapshot, describeDroppedLines, restoreExpenseSplitSnapshot } from '../expense-splitting/expenseSplitSnapshot'
import { QuickCreateDialog } from '../statement-import/QuickCreateDialog'
import { EntryEditHost } from '../common/entry-edit/EntryEditHost'
import { describeDroppedSelections, findDroppedSelections } from './splitEntryEditModel'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import {
  type ExpenseSplittingAllocationMode,
  type ExpenseSplittingParticipantRow,
} from '../expense-splitting/expenseSplittingFormParticipant'
import { planLineExpenseSplit, type SelectedSplitLine } from '../expense-splitting/planLineExpenseSplit'
import { runInHistoryGroup } from '../../infrastructure/history/historyGroupRunner'
import { submitExpenseSplit, type SubmitExpenseSplitError } from '../expense-splitting/submitExpenseSplit'
import { EntitySelect } from '../common/entity-select/EntitySelect'
import { planSplitBatches } from '../expense-splitting/planSplitBatches'
import { splitBatchPair, splitBatchPairKey } from '../expense-splitting/splitBatchPairing'
import { payersOf } from '../expense-splitting/buildNettedSplitLines'
import { MemberSelect } from '../master/MemberSelect'
import { BatchSelect } from '../master/BatchSelect'
import { useSettlementBatchGroups } from '../master/SettlementBatchGroupsContext'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { useEscapeToClear } from '../common/range-selection/useEscapeToClear'
import { useRangeSelection } from '../common/range-selection/useRangeSelection'
import type { SplitSettleData, SplitSettleDerived, SplitSettleRepositories } from './splitSettleData'
import { SPLIT_LIST_PAGE_SIZE } from './splitListPaging'
import { buildPartnerCategories, parsePartnerValue, splitEvenly, toPartnerValue } from './splitSettleModel'
import { buildSplitLineTableRows, selectableLineIdsBySide } from './splitLineTableModel'
import { buildSplitPreview } from './splitPreviewModel'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { SortableHeaderCell } from '../common/table-sort/SortableHeaderCell'
import { compareJournalSort, cycleJournalSort, type JournalSort, type JournalSortKey, type JournalSortLookup } from '../journal-entry/journalEntrySort'
import { JournalLineTableResizeHandle } from '../journal-entry/JournalLineTableResizeHandle'
import { useJournalLineTableColumns } from '../journal-entry/useJournalLineTableColumns'
import { SIDE_COLUMNS, type ColumnKey, type SideColumnKey } from '../journal-entry/journalLineTableColumns'
import '../journal-entry/JournalLineTable.css'
import './SplitSettleScreen.css'

export interface SplitTabProps {
  data: SplitSettleData
  derived: SplitSettleDerived
  repositories: SplitSettleRepositories
  /** 割勘仕訳の取引日(YYYY-MM-DD) */
  today: string
  /** 書き込みのあとにデータを読み直す。読み直したデータを返せるときは返す(仕訳の編集のあと、選んだ行が割勘の対象でなくなったかを調べるのに使う、計画Issue #378) */
  onChanged: () => Promise<SplitSettleData | void>
  /** 「+ 案件を追加」で案件を作ったとき、作った案件を知らせる(履歴・精算タブの案件の表示に使う) */
  onCaseCreated?: (group: SettlementBatchGroup) => void
  /** 最初から選んだ状態にする仕訳。その仕訳の選べる行をすべて選ぶ。`/journal/splitting`への`navigate`の`state.entryIds`で渡す入口で、送る画面は今はない(仕訳画面の「この仕訳を割勘」は計画Issue #385で廃止した) */
  initialCheckedEntryIds?: readonly number[]
  /** 絞り込み条件。開閉ボタンがタブの行にあるため、親が持つ(計画Issue #266) */
  filter: JournalEntryFilter
  onFilterChange: (filter: JournalEntryFilter) => void
  /** 絞り込み欄を開いているか。初期は閉 */
  filterOpen: boolean
  onFilterOpenChange: (open: boolean) => void
  /** 詳細ダイアログの「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
  /** 下書きの「再開」で渡す下書き(計画Issue #410)。画面を開いた時点の入力を、これから戻す(いまの帳簿に照らして検証し、戻せないものは外して知らせる) */
  resumeDraft?: ExpenseSplitDraft | null
  /** 再開した下書きから割勘を記録し、下書きを消したとき。呼び出し側が持つ再開の状態を終える */
  onResumeEnd?: () => void
}

const ERROR_TEXT: Record<SubmitExpenseSplitError, string> = {
  expenseAccountNotFound: '費用・収益の行を選んでください',
  requiredFieldMissing: '未収金(精算バッチ)の科目が見つかりません',
  advanceLiabilityAccountRequired: '未払金の科目が見つかりません',
  counterpartyTargetRequired: '分担相手を選んでください',
  noRecipient: '相手の負担額が0円です。割合や金額を確認してください',
  ratioTotalMismatch: '負担割合の合計を100%にしてください',
  amountTotalMismatch: '負担額の合計を、選んだ行の合計に合わせてください',
  caseRequired: '案件を選んでください',
  settlementBatchInvalid: '選んだ精算バッチは使えません。選び直してください',
  nothingToRecord: '互いの立替が打ち消し合い、記録する仕訳がありません。選んだ行か負担を見直してください',
  amountNetZero: '選んだ行の借方と貸方が差し引きで0円のため、金額を指定できません。割合か均等で分けてください',
}

/** 割勘タブのバッチの先頭に固定する「新しいバッチを作成」(記録するときにバッチを作る既定の選択状態)。参照を安定させるため定数にする */

const MODE_LABEL: Record<ExpenseSplittingAllocationMode, string> = {
  ratio: '割合で分ける',
  equal: '均等に分ける',
  amount: '金額を指定する',
}

const SIDE_LABEL: Record<JournalLineSide, string> = { debit: '借方', credit: '貸方' }

/** 'YYYY-MM-DD' の日付を表示用の Date にする(仕訳一覧の明細行単位の表と同じ表記にするため、formatDate に通す) */
function toDate(entryDate: string): Date {
  const [year, month, day] = entryDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** 候補の表の列幅の保存先。仕訳一覧の明細行単位の表とは別に持つ(同じつまみ・同じ保存の仕組みを使う、計画Issue #271) */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:split-line-table-column-widths'
/** 割勘仕訳のプレビューの表の列幅(%)。借方・貸方とも「科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額」(SIDE_COLUMNS の並び)。分担相手ごとの表で同じにして縦線をそろえる */
const PREVIEW_COLUMN_PERCENTS = [13, 11, 10, 8, 8, 13, 11, 10, 8, 8]
/** 行のチェックの列の幅(px)。固定で、列幅の調整の対象外 */
const CHECK_COLUMN_WIDTH = 32

/** 候補の中の、指定した仕訳の選べる行をすべて選んだ状態のid */
function selectableLineIdsOfEntries(items: readonly SplittableLineEntry[], entryIds: readonly number[]): number[] {
  const wanted = new Set(entryIds)
  return items
    .filter((i) => wanted.has(i.entry.id))
    .flatMap((i) => i.lines.filter((l) => l.selectable).map((l) => l.line.id))
}

/**
 * 割勘タブ(計画Issue #153、承認済みモックアップ。計画Issue #271で、仕訳単位の候補を仕訳の明細行単位にした)。
 * 絞り込み欄はタブの行のボタンで開閉し(初期は閉、計画Issue #266)、割勘できる行だけを候補に出す。候補の表は
 * 仕訳一覧の明細行単位の表と同じく、借方の行を左・貸方の行を右に並べ、各側の行にチェックを付ける。選べるのは費用・収益の行
 * (借方・貸方とも)で、それ以外の行(支払元の資産の行など)はチェックできない。割勘済みの行は表示しない。
 * 行を選び、分担相手(世帯メンバーと取引先をグループつきで選ぶ)と負担の割合で割勘を記録する。借方の行と貸方の行(返金・
 * 値引き・収益)を一緒に選んだときは、貸方を差し引いた純額に対して按分する。絞り込みで隠れた行も、チェック済みなら合計に含める。
 * 按分は割合のほか、均等・金額指定を選べる(金額指定は、純額が0円でないとき)。精算バッチは新規作成(既定)か既存から選ぶ。
 * 割勘仕訳の摘要は入力でき、空のときは既定の摘要を使う(新しい精算バッチを作るときは、その摘要がバッチ名になる)。
 * 記録する前に、作られる割勘仕訳のプレビュー(読み取り専用)を出す。
 * 分担の設定は、候補の表の上に固定するバーにある(計画Issue #301)。1段目に選んだ行の数・合計・注記とエラー・選択の解除・記録、
 * 2段目に按分の方法・分担相手・摘要・精算バッチを置き、左端の矢印で2段目をたためる(最初は開いている。たたんだ間は要約を出し、
 * 摘要・分担相手のエラーで記録できなかったときは自動で開く)。バーの高さは測って、表の見出しの固定位置に足す。
 * 候補は仕訳150件ずつ「さらにN件表示」で出し、チェック済みの行が150件の外にあるときは、その行が見える件数まで広げる
 * (合計に含まれる行が見えなくならないため、計画Issue #268)。割勘履歴は履歴タブ(SplitHistoryTab)にある。
 */
export function SplitTab({
  data,
  derived,
  repositories,
  today,
  onChanged,
  onCaseCreated,
  initialCheckedEntryIds = [],
  filter,
  onFilterChange,
  filterOpen,
  onFilterOpenChange,
  onOpenJournalEntry,
  resumeDraft = null,
  onResumeEnd,
}: SplitTabProps) {
  /**
   * 「割勘する仕訳を探す」の見出しの行(絞り込みの開閉ボタンがある行)の要素と高さ(計画Issue #355)。この行は分担のバーの下に固定し、
   * 絞り込み欄が隠れても開閉ボタンが見えるようにする。絞り込み欄の固定位置と、表の見出しの複製の固定位置に足す
   */
  const [listHeadElement, setListHeadElement] = useState<HTMLDivElement | null>(null)
  const listHeadHeight = useElementHeight(listHeadElement)
  /**
   * 上部に固定する分担のバーの要素と高さ(計画Issue #301)。バーの高さは、分担相手の行・エラー・たたみ方で変わるため測る。
   * 表の見出しの複製の固定位置(--sticky-bulk-h)に足し、バーの下に出す
   */
  const [barElement, setBarElement] = useState<HTMLDivElement | null>(null)
  const barHeight = useElementHeight(barElement)
  /** 分担のバーの2段目(入力欄)をたたんでいるか。最初は開いている */
  const [barCollapsed, setBarCollapsed] = useState(false)
  const columns = useJournalLineTableColumns(COLUMN_WIDTHS_STORAGE_KEY)
  const { widths, widthsRef } = columns
  /** 候補の表のカード(画面に出ている表の幅を測るため) */
  const lineCardRef = useRef<HTMLElement>(null)

  const relatedIds = useMemo(() => buildRelatedEntryIdsByEntryId(data.memberships), [data.memberships])
  const candidates = useMemo(
    () => listSplittableLineEntries(data.entries, data.accounts, relatedIds, data.sourceLinks),
    [data.entries, data.accounts, relatedIds, data.sourceLinks],
  )

  const contextGroups = useSettlementBatchGroups()
  /**
   * 下書きの再開(計画Issue #410)。開いた時点の帳簿に照らして、保存した入力を検証して戻す。参照先に外部キーが無いので、
   * 元の行・案件・精算バッチ・分担相手・起票者のうち戻せないものは外す。外した行は固定バーの「N行を外しました」に出す
   */
  const [restored] = useState(() =>
    resumeDraft === null
      ? null
      : restoreExpenseSplitSnapshot(resumeDraft.snapshot, {
          entries: data.entries,
          candidates,
          sourceLinks: data.sourceLinks,
          caseGroupIds: new Set(contextGroups.map((g) => g.id)),
          members: data.members,
          counterparties: data.counterparties,
          batches: data.batches,
        }),
  )
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<number>>(
    () => (restored !== null ? new Set(restored.checkedLineIds) : new Set(selectableLineIdsOfEntries(candidates, initialCheckedEntryIds))),
  )
  const nextKey = useRef(restored !== null ? restored.participants.length + 1 : 3)
  // 負担する人。最初から2行で、割合は50%ずつ。1行目の世帯メンバーは、選んだ行の立替者のうち最も行数の多い人を自動で入れる
  const [partnerInputs, setPartners] = useState<ExpenseSplittingParticipantRow[]>(() =>
    restored !== null
      ? restored.participants.map((p, i) => ({ key: i + 1, ...p }))
      : [
          { key: 1, kind: 'householdMember', targetId: null, ratioInput: '50', amountInput: '' },
          { key: 2, kind: 'householdMember', targetId: null, ratioInput: '50', amountInput: '' },
        ],
  )
  /** 1行目を自分で選んだら、以後は行の選択を変えても自動では上書きしない(再開した入力は、保存したとおりに使う) */
  const [firstRowTouched, setFirstRowTouched] = useState(restored !== null)
  /** 割合・金額を自分で入力したら、以後は均等な初期値を入れ直さない(行を増減したら、また均等に入れ直す) */
  const [ratiosTouched, setRatiosTouched] = useState(restored !== null)
  const [amountsTouched, setAmountsTouched] = useState(restored !== null)
  const [mode, setMode] = useState<ExpenseSplittingAllocationMode>(restored?.allocationMode ?? 'ratio')
  /** この画面で追加した案件(精算バッチのグループ)。画面全体の読み込み(contextGroups)に反映されるまで補う */
  const [createdGroups, setCreatedGroups] = useState<readonly SettlementBatchGroup[]>([])
  const batchGroups = useMemo(
    () => [...contextGroups, ...createdGroups.filter((c) => !contextGroups.some((g) => g.id === c.id))],
    [contextGroups, createdGroups],
  )
  /** 案件(精算バッチのグループ)。必須で、新しく作る精算バッチはこの中に入り、名前の先頭になる */
  const [caseGroupId, setCaseGroupId] = useState<number | null>(restored?.caseGroupId ?? null)
  const [createCaseOpen, setCreateCaseOpen] = useState(false)
  /** 組(splitBatchPairKey)ごとに選んだ精算バッチ('new'か既存のid)。選ばなければ、案件の中の同じ組のバッチ、なければ新規 */
  const [batchPicks, setBatchPicks] = useState<Readonly<Record<string, string>>>(restored?.batchPicks ?? {})
  const [memoInput, setMemoInput] = useState(restored?.memo ?? '')
  /** 仕訳の起票者として自分で選んだ世帯メンバーのid。選ばなければnullで、既定の先頭の立替者になる(計画Issue #356) */
  const [bookkeeperPick, setBookkeeperPick] = useState<number | null>(restored?.bookkeeperMemberId ?? null)
  const [submitting, setSubmitting] = useState(false)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState('')
  /** エラーを出す場所。摘要・分担相手の欄の近くか、それ以外は「割勘を記録」ボタンの隣 */
  const [errorTarget, setErrorTarget] = useState<'partner' | 'commit'>('commit')
  const [createForRowKey, setCreateForRowKey] = useState<number | null>(null)
  /** 候補の表のいまのページ(1始まり、計画Issue #318)。範囲外は pageRange が収める。絞り込み条件を変えると先頭に戻す */
  const [page, setPage] = useState(1)
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)
  /** 編集ダイアログで開いている仕訳のid(計画Issue #378)。割勘の入力を保ったまま、仕訳画面と同じ入力欄で直す */
  const [editEntryId, setEditEntryId] = useState<number | null>(null)
  /** 編集の結果、選んだ行が割勘の対象でなくなって選択から外したことを知らせる文面。空なら出さない(計画Issue #378) */
  const [dropNotice, setDropNotice] = useState(restored?.notices.join('。') ?? '')
  /**
   * 下書きとの結びつき(計画Issue #410)。再開した下書き(resumed)か、この画面で一時保存した下書き(saved)。ある間は、一時保存が
   * この下書きを上書きし、割勘を記録するとこの下書きを消す。savedAt は表示用の保存日時
   */
  const [activeDraft, setActiveDraft] = useState<{ id: number; kind: 'resumed' | 'saved'; savedAt: string } | null>(
    resumeDraft === null ? null : { id: resumeDraft.id, kind: 'resumed', savedAt: formatDraftSavedAt(resumeDraft.updatedAt) },
  )
  /** 再開で戻せなかった元の行。バーの「N行を外しました」と、「詳細」のダイアログに出す */
  const [droppedLines] = useState(restored?.droppedLines ?? [])
  const [droppedOpen, setDroppedOpen] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)
  /**
   * 候補の表の、列見出しでの並び替え(計画Issue #302)。見出しを押した時点に描画している候補(1ページ分)の値で並びを決め、
   * 以後は動かさない(チェックは行のid基準なので並べても保たれる)。絞り込み条件を変えると解除する
   */
  const [lineSort, setLineSort] = useState<JournalSort | null>(null)

  const shown = useMemo(() => {
    const visibleIds = new Set(
      filterJournalEntries(
        candidates.map((c) => c.entry),
        data.accounts,
        filter,
        derived.filterContext,
      ).map((e) => e.id),
    )
    return candidates
      .filter((c) => visibleIds.has(c.entry.id))
      .sort((a, b) => b.entry.entryDate.localeCompare(a.entry.entryDate) || b.entry.id - a.entry.id)
  }, [candidates, data.accounts, filter, derived.filterContext])
  /** 候補の表のいまのページの範囲(計画Issue #268・#318)。ページの移動は表の上下のページ送りで行う */
  const listPage = pageRange({ total: shown.length, page, pageSize: SPLIT_LIST_PAGE_SIZE.candidate })
  /** 描画する候補。列見出しを押しているときは、描画中の1ページ分の中だけを並べ替える(全件は並べない、計画Issue #302) */
  const visible = useMemo(() => {
    const entries = shown.slice(listPage.start, listPage.end)
    return lineSort === null ? entries : entries.sort((a, b) => compareJournalSort(lineSort, a.entry.id, b.entry.id))
  }, [shown, listPage.start, listPage.end, lineSort])
  const rows = useMemo(() => buildSplitLineTableRows(visible), [visible])

  /** 選んだ行(絞り込みで隠れた行・ほかのページの行も含む)。候補の並びのまま。ページをめくっても保つ(計画Issue #318) */
  const chosen = useMemo<SelectedSplitLine[]>(
    () =>
      candidates.flatMap(({ entry, lines }) =>
        lines.filter((l) => l.selectable && checkedIds.has(l.line.id)).map((l) => ({ entry, line: l.line })),
      ),
    [candidates, checkedIds],
  )
  /** 選んだ行のうち、いま表示しているページの外にある行の数(絞り込みで隠れた行も含む)。バーに常に出す */
  const otherPageCount = useMemo(() => {
    const visibleIds = new Set(visible.flatMap((item) => item.lines.map((l) => l.line.id)))
    return chosen.filter((c) => !visibleIds.has(c.line.id)).length
  }, [chosen, visible])
  const net = chosen.reduce((sum, c) => sum + signedLineAmount(c.line), 0)
  const debitTotal = chosen.filter((c) => c.line.side === 'debit').reduce((sum, c) => sum + c.line.amount, 0)
  const creditTotal = chosen.filter((c) => c.line.side === 'credit').reduce((sum, c) => sum + c.line.amount, 0)
  /** 選んだ行の立替者(元の仕訳の起票者)のうち、行数がいちばん多い世帯メンバー(同数ならidが小さい人)。行を選んでいなければnull */
  const mostFrequentPayerId = useMemo(() => {
    const counts = new Map<number, number>()
    for (const c of chosen) counts.set(c.entry.householdMemberId, (counts.get(c.entry.householdMemberId) ?? 0) + 1)
    let best: number | null = null
    for (const [id, count] of [...counts].sort((a, b) => a[0] - b[0])) {
      if (best === null || count > (counts.get(best) ?? 0)) best = id
    }
    return best
  }, [chosen])
  /**
   * 画面の入力に、自動の初期値を反映した負担する人。1行目の世帯メンバーは選んだ行の立替者で最も多い人、割合は人数で均等
   * (100%を分ける)、金額は選んだ行の合計(差し引きの絶対値)を人数で均等に分けた額。自分で入力したら、その入力を使う
   */
  const partners = useMemo<ExpenseSplittingParticipantRow[]>(() => {
    const evenRatios = splitEvenly(100, partnerInputs.length)
    const evenAmounts = splitEvenly(Math.abs(net), partnerInputs.length)
    return partnerInputs.map((p, i) => {
      const withDefaults = {
        ...p,
        ratioInput: ratiosTouched ? p.ratioInput : String(evenRatios[i]),
        amountInput: amountsTouched ? p.amountInput : String(evenAmounts[i]),
      }
      return p.key === 1 && !firstRowTouched && mostFrequentPayerId !== null
        ? { ...withDefaults, kind: 'householdMember' as const, targetId: mostFrequentPayerId }
        : withDefaults
    })
  }, [partnerInputs, firstRowTouched, mostFrequentPayerId, ratiosTouched, amountsTouched, net])
  const amountModeBlocked = chosen.length > 0 && net === 0

  /** この行で選べる分担相手。他の行で選んだ世帯メンバー・取引先は除く(同じ人を二重に選べない)。この行の選択は残す */
  const categoriesFor = (row: ExpenseSplittingParticipantRow) => {
    const others = partners.filter((p) => p.key !== row.key && p.targetId !== null)
    return buildPartnerCategories(
      data.members,
      derived.counterpartyCategories,
      new Set(others.filter((p) => p.kind === 'householdMember').map((p) => p.targetId as number)),
      new Set(others.filter((p) => p.kind === 'counterparty').map((p) => p.targetId as number)),
    )
  }

  // 人ごとの負担額(送信時と同じ計算)。計算できないとき(合計が合わないなど)は空にする
  const plan = planLineExpenseSplit({ selectedLines: chosen, accounts: data.accounts, participants: partners, allocationMode: mode })
  const burdenOf = (key: number): number | null => (plan.ok ? (plan.burdens.get(key) ?? 0) : null)
  const allSelected = partners.every((p) => p.targetId !== null)
  /** 起票者の既定値(先頭の立替者)。分担が決まらないあいだは空 */
  const defaultBookkeeperId = plan.ok && plan.recipients.length > 0 ? (payersOf(chosen, plan.recipients[0].signedShares)[0] ?? null) : null
  const bookkeeperId = bookkeeperPick ?? defaultBookkeeperId

  /** 入力した負担の合計(行を選んでいない・相手を選んでいない行も含む)。割合は100%、金額は選んだ行の純額に合うことを求める */
  const ratioSum = partners.reduce((sum, p) => sum + (Number(p.ratioInput) || 0), 0)
  const amountSum = partners.reduce((sum, p) => sum + (Number(p.amountInput) || 0), 0)
  const totalsMismatch =
    chosen.length > 0 &&
    ((mode === 'ratio' && Math.abs(ratioSum - 100) > 1e-9) || (mode === 'amount' && net !== 0 && amountSum !== Math.abs(net)))
  /** 負担の合計以外の、記録できない理由(選択・入力を直すと消える)。相手を選び終えるまでは出さない */
  const planError =
    chosen.length > 0 && allSelected && !plan.ok && plan.error !== 'ratioTotalMismatch' && plan.error !== 'amountTotalMismatch'
      ? plan.error
      : null

  const caseGroup = useMemo(() => {
    const group = batchGroups.find((g) => g.id === caseGroupId)
    return group === undefined ? null : { id: group.id, name: group.name }
  }, [batchGroups, caseGroupId])
  const memberNameOf = (id: number) => data.members.find((m) => m.id === id)?.name ?? ''
  const counterpartyNameOf = (id: number) => data.counterparties.find((c) => c.id === id)?.name ?? ''
  /** 割勘仕訳の摘要。任意で、空なら案件名(計画Issue #340) */
  const effectiveMemo = memoInput.trim() === '' ? (caseGroup?.name ?? '') : memoInput.trim()
  /** 使う精算バッチの予告。相手ごと・立替者ごとの組で決まり、案件が未選択のあいだは空(計画Issue #340) */
  const planned = useMemo(
    () =>
      planSplitBatches({
        selectedLines: chosen,
        accounts: data.accounts,
        participants: partners,
        allocationMode: mode,
        caseGroup,
        settlementBatches: data.batches,
        memberName: (id) => data.members.find((m) => m.id === id)?.name ?? '',
        counterpartyName: (id) => data.counterparties.find((c) => c.id === id)?.name ?? '',
      }),
    [chosen, data.accounts, data.batches, data.members, data.counterparties, caseGroup, partners, mode],
  )
  /** 組ごとに使う精算バッチ('new'か既存のid)。選んでいなければ、案件の中の同じ組のバッチ、なければ新規 */
  const pickOf = (b: (typeof planned.batches)[number]) => batchPicks[b.key] ?? (b.defaultBatchId === null ? 'new' : String(b.defaultBatchId))
  /** 組ごとの選択欄の先頭の「新しく作る」(参照を安定させるため、予告ごとにまとめて作る) */
  const newBatchOptions = useMemo(
    () => new Map(planned.batches.map((b) => [b.key, [{ value: 'new', label: '+ 新しく作る', detail: b.name, action: true, selectedLabel: b.name }]])),
    [planned],
  )
  const preview = useMemo(
    () =>
      buildSplitPreview({
        selectedLines: chosen,
        accounts: data.accounts,
        participants: partners,
        allocationMode: mode,
        today,
        batchName: (payerMemberId, partner) => {
          const planBatch = planned.batches.find((b) => b.key === splitBatchPairKey(splitBatchPair(payerMemberId, partner)))
          if (planBatch === undefined) return ''
          const pick = batchPicks[planBatch.key] ?? (planBatch.defaultBatchId === null ? 'new' : String(planBatch.defaultBatchId))
          return pick === 'new' ? planBatch.name : (data.batches.find((x) => String(x.id) === pick)?.name ?? planBatch.name)
        },
        accountName: (id) => data.accounts.find((a) => a.id === id)?.name ?? '',
        memberName: (id) => data.members.find((m) => m.id === id)?.name ?? '',
        counterpartyName: (id) => data.counterparties.find((c) => c.id === id)?.name ?? '',
        projectName: (id) => data.projects.find((p) => p.id === id)?.name ?? '',
      }),
    [chosen, data.accounts, data.members, data.counterparties, data.projects, data.batches, partners, mode, today, planned, batchPicks],
  )

  const patchPartner = (key: number, changes: Partial<ExpenseSplittingParticipantRow>) => {
    if (key === 1 && ('targetId' in changes || 'kind' in changes)) setFirstRowTouched(true)
    // 初めて割合・金額を入力するときは、表示中の均等な初期値を、他の行の入力値として確定させる
    const freezeRatios = 'ratioInput' in changes && !ratiosTouched
    const freezeAmounts = 'amountInput' in changes && !amountsTouched
    if ('ratioInput' in changes) setRatiosTouched(true)
    if ('amountInput' in changes) setAmountsTouched(true)
    setPartners((prev) =>
      prev.map((p) => {
        const shown = partners.find((x) => x.key === p.key)
        let next = p
        if (shown !== undefined && freezeRatios) next = { ...next, ratioInput: shown.ratioInput }
        if (shown !== undefined && freezeAmounts) next = { ...next, amountInput: shown.amountInput }
        return p.key === key ? { ...next, ...changes } : next
      }),
    )
    setFlash('')
    setError('')
  }

  // 行のチェックの Shift+クリック(範囲選択)・Ctrl/Cmd+クリック(トグル)・Shift+↑↓。範囲は借方側・貸方側のそれぞれの中だけ
  const selectableLines = visible.flatMap((item) => item.lines.filter((l) => l.selectable))
  const sideByLineId = new Map(selectableLines.map((l) => [l.line.id, l.line.side]))
  const range = useRangeSelection<number>({
    order: selectableLines.map((l) => l.line.id),
    selected: [...checkedIds],
    onChange: (next) => {
      setCheckedIds(new Set(next))
      setFlash('')
      setError('')
    },
    scopeOf: (id) => sideByLineId.get(id),
  })
  /** 選んだ行をすべて外す(バーの「選択をすべて解除」・Esc)。ほかのページの分も外れる */
  const clearSelection = () => {
    setCheckedIds(new Set())
    setFlash('')
    setError('')
    setDropNotice('')
  }
  // Esc で行のチェックをすべて外す
  useEscapeToClear(checkedIds.size > 0 ? clearSelection : null)

  const changeFilter = (next: JournalEntryFilter) => {
    setPage(1)
    setLineSort(null)
    onFilterChange(next)
  }

  /** ページを移る。列見出しの並び替えは解く(値は押した時点の1ページ分に対して作るため)。チェックは保つ(計画Issue #318) */
  const goToPage = (next: number) => {
    setPage(next)
    setLineSort(null)
  }

  const changeMode = (next: ExpenseSplittingAllocationMode) => {
    setMode(next)
    setFlash('')
    setError('')
  }

  /** 見出しのチェック: その側の表示中の選べる行をすべて選ぶ(すべて選択済みなら外す) */
  const toggleSide = (side: JournalLineSide) => {
    const ids = selectableLineIdsBySide(visible, side)
    const allChecked = ids.length > 0 && ids.every((id) => checkedIds.has(id))
    setCheckedIds((prev) => {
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

  /**
   * 「一時保存」(計画Issue #410)。いまの入力を下書きにする。検証では止めない(行を選んでいなくても、相手・案件が未選択でも保存できる)。
   * 再開中・保存済みの下書きがあれば上書きし、なければ新しく作って、以後はそれを上書きする
   */
  const saveDraft = async () => {
    const draftRepository = repositories.expenseSplitDraftRepository
    if (draftRepository === undefined || savingDraft) return
    setSavingDraft(true)
    setError('')
    setFlash('')
    try {
      const snapshot = buildExpenseSplitSnapshot({
        selectedLines: chosen,
        participants: partners,
        allocationMode: mode,
        caseGroup,
        batchPicks: Object.fromEntries(planned.batches.map((b) => [b.key, pickOf(b)])),
        memo: memoInput,
        bookkeeperMemberId: bookkeeperPick,
        memberName: memberNameOf,
        counterpartyName: counterpartyNameOf,
      })
      const saved = activeDraft === null ? await draftRepository.create(snapshot) : await draftRepository.update(activeDraft.id, snapshot)
      setActiveDraft({ id: saved.id, kind: 'saved', savedAt: formatDraftSavedAt(saved.updatedAt) })
      await onChanged()
      setFlash('一時保存しました')
    } catch {
      setErrorTarget('commit')
      setError('一時保存できませんでした')
    } finally {
      setSavingDraft(false)
    }
  }

  const commit = async () => {
    if (submitting || chosen.length === 0) return
    // 分担相手のエラーは入力欄の近くに出すので、たたんでいたら開いて見せる
    if (partners.some((p) => p.targetId === null)) {
      setBarCollapsed(false)
      setErrorTarget('partner')
      setError(ERROR_TEXT.counterpartyTargetRequired)
      return
    }
    setSubmitting(true)
    setError('')
    setFlash('')
    try {
      const result = await runInHistoryGroup(repositories.history, 'expenseSplit.submit', () =>
        submitExpenseSplit({
          selectedLines: chosen,
          accounts: data.accounts,
          settlementBatches: data.batches,
          participants: partners,
          allocationMode: mode,
          memo: memoInput.trim(),
          bookkeeperMemberId: bookkeeperPick,
          caseGroup,
          selections: Object.fromEntries(planned.batches.map((b) => [b.key, pickOf(b) === 'new' ? 'new' : Number(pickOf(b))])),
          memberName: memberNameOf,
          counterpartyName: counterpartyNameOf,
          today,
          repositories,
        }),
      )
      if (!result.ok) {
        if (result.error === 'counterpartyTargetRequired') setBarCollapsed(false)
        setErrorTarget(result.error === 'counterpartyTargetRequired' ? 'partner' : 'commit')
        setError(ERROR_TEXT[result.error])
        return
      }
      setCheckedIds(new Set())
      setMemoInput('')
      setBookkeeperPick(null)
      setBatchPicks({})
      // 下書きから記録したときは、その下書きを消す。消せなくても記録は済んでいる(下書きは一覧から破棄できる)
      if (activeDraft !== null) {
        try {
          await repositories.expenseSplitDraftRepository?.delete(activeDraft.id)
        } catch {
          // 下書きタブから破棄できるので、記録の成功は取り消さない
        }
        setActiveDraft(null)
        onResumeEnd?.()
      }
      await onChanged()
      setFlash('割勘を記録しました')
    } catch {
      setErrorTarget('commit')
      setError('割勘を記録できませんでした')
    } finally {
      setSubmitting(false)
    }
  }

  const detailEntry = data.entries.find((e) => e.id === detailEntryId)
  const editEntry = data.entries.find((e) => e.id === editEntryId)
  /**
   * 編集ダイアログの保存のあと(計画Issue #378、共通の受け口 EntryEditHost へ載せ替え: 計画Issue #382)。割勘の入力(チェック・分担・案件・
   * ページ・並び替え・絞り込み)は触らない。編集で割勘の対象でなくなった(科目を資産・負債に変えた等)選択行は、黙って落とさず通知して
   * 選択から外す。金額・貸借を変えたときの合計・按分・プレビューは、読み直したデータから再計算される
   */
  const afterEditSaved = (before: JournalEntry, fresh: SplitSettleData | void) => {
    setError('')
    setFlash('仕訳を保存しました')
    if (fresh === undefined) return
    const after = listSplittableLineEntries(fresh.entries, fresh.accounts, buildRelatedEntryIdsByEntryId(fresh.memberships), fresh.sourceLinks)
    const dropped = findDroppedSelections(checkedIds, after, [before])
    if (dropped.length > 0) {
      const droppedIds = new Set(dropped.map((d) => d.lineId))
      setCheckedIds((prev) => new Set([...prev].filter((id) => !droppedIds.has(id))))
    }
    setDropNotice(describeDroppedSelections(dropped))
  }
  const accountName = (id: number) => data.accounts.find((a) => a.id === id)?.name ?? '(不明な科目)'
  const memberName = (id: number) => data.members.find((m) => m.id === id)?.name ?? ''
  const projectName = (id: number | null) => (id === null ? '' : (data.projects.find((p) => p.id === id)?.name ?? ''))
  const partnerOf = (line: SplittableLine['line']) => {
    if (line.counterpartyId !== null) return data.counterparties.find((c) => c.id === line.counterpartyId)?.name ?? ''
    if (line.settlementBatchId !== null) return data.batches.find((b) => b.id === line.settlementBatchId)?.name ?? ''
    return ''
  }

  /** 並び替えの値に使う名前(表に出る名前と同じ) */
  const sortLookup: JournalSortLookup = {
    accountName: (id) => data.accounts.find((a) => a.id === id)?.name ?? '',
    projectName: (id) => projectName(id),
    counterpartyName: (id) => data.counterparties.find((c) => c.id === id)?.name ?? '',
    batchName: (id) => data.batches.find((b) => b.id === id)?.name ?? '',
    memberName: memberName,
  }
  /** 並び替えできる列の見出し(列幅のつまみつき)。押すと、描画中の候補(1ページ分)の値で 昇順→降順→解除 を切り替える */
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

  /** たたんだバーの要約に出す、負担する人1人分の表記(割合なら「妻 50%」、金額指定なら「妻 ¥600」、均等なら名前だけ) */
  const recapOfPartner = (row: ExpenseSplittingParticipantRow) => {
    const name = partnerName(row)
    if (mode === 'ratio') return `${name} ${row.ratioInput === '' ? 0 : row.ratioInput}%`
    if (mode === 'amount') return `${name} ${formatCurrency(Number(row.amountInput) || 0, 'JPY')}`
    return name
  }

  const partnerName = (row: ExpenseSplittingParticipantRow) => {
    if (row.targetId === null) return '未選択'
    if (row.kind === 'householdMember') return data.members.find((m) => m.id === row.targetId)?.name ?? '未選択'
    return data.counterparties.find((c) => c.id === row.targetId)?.name ?? '未選択'
  }

  /** 借方・貸方の側ごとのセル(チェック・科目・取引先/精算バッチ・プロジェクト・世帯メンバー・金額)。選べない行は無効なチェックと理由 */
  const sideCells = (item: SplittableLine | null, side: JournalLineSide) => {
    const start = side === 'debit' ? 'journal-line-table__debit-start' : 'journal-line-table__credit-start'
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
    const { line, selectable, reason } = item
    const selected = checkedIds.has(line.id)
    const selectedClass = selected ? ' journal-line-table__cell--bulk-selected' : ''
    const dim = selectable ? '' : ' split-settle__cell--disabled'
    return [
      <td key="check" className={`journal-line-table__cell journal-line-table__cell--check ${start}${selectedClass}${dim}`}>
        <input
          type="checkbox"
          className="journal-line-table__checkbox"
          aria-label={`${SIDE_LABEL[side]}の${accountName(line.accountId)}の行を選択`}
          checked={selected}
          disabled={!selectable}
          title={reason === 'not_profit_loss_account' ? '費用・収益の行ではないため選べません' : undefined}
          {...(selectable ? range.checkboxProps(line.id) : {})}
        />
      </td>,
      <td key="account" className={`journal-line-table__cell journal-line-table__cell--account${selectedClass}${dim}`}>
        {accountName(line.accountId)}
      </td>,
      <td key="partner" className={`journal-line-table__cell${selectedClass}${dim}`}>
        {partnerOf(line)}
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

  const sideHeadCheck = (side: JournalLineSide) => {
    const ids = selectableLineIdsBySide(visible, side)
    const checkedCount = ids.filter((id) => checkedIds.has(id)).length
    return (
      <input
        type="checkbox"
        className="journal-line-table__checkbox"
        aria-label={`${SIDE_LABEL[side]}の行をすべて選択`}
        checked={ids.length > 0 && checkedCount === ids.length}
        disabled={ids.length === 0}
        ref={(element) => {
          if (element) element.indeterminate = checkedCount > 0 && checkedCount < ids.length
        }}
        onChange={() => toggleSide(side)}
      />
    )
  }

  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = lineCardRef.current?.querySelector<HTMLTableElement>('table.split-settle__line-table')?.offsetWidth ?? 0
    const w = widthsRef.current
    const total = w.date + w.source + w.memo + w.comment + 2 * (CHECK_COLUMN_WIDTH + SIDE_COLUMNS.reduce((sum, c) => sum + w[c.key], 0))
    return shown > 0 ? shown / total : 1
  }

  /**
   * 見出しの右端の列幅のつまみ。借方と貸方の同じ種類の列は連動する。表の幅は列幅の合計を最小幅にするだけなので、
   * 枠が広いと余った幅が各列に配られる。ドラッグ量は、画面に出ている表の幅 ÷ 列幅の合計で割って列幅に直す
   */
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
    widths.date + widths.source + widths.memo + widths.comment + 2 * (CHECK_COLUMN_WIDTH + SIDE_COLUMNS.reduce((sum, c) => sum + widths[c.key], 0))

  return (
    <>
      {/* 候補の表(全幅)・分担・割勘仕訳のプレビューを縦に並べる。固定したタブの行の下に、分担のバー・見出しの行・絞り込み欄の順に固定する。表の見出しの複製は、その下に固定する(--sticky-bulk-h、計画Issue #266・#355) */}
      <div
        className="split-settle__stack"
        style={
          {
            // 見出しの行の固定位置(分担のバーの下)
            '--split-bar-h': `${barHeight}px`,
            // 表の見出しの複製の固定位置に足す高さ: 分担のバー + 見出しの行 + 見えている絞り込み欄(隠れた分は減る。
            // 見えている高さは、ScrollHideBar が --scroll-hide-visible-h としてこの要素に入れる。閉じているときは変数が無く0)
            '--sticky-bulk-h': `calc(${barHeight + listHeadHeight}px + var(--scroll-hide-visible-h, 0px))`,
          } as CSSProperties
        }
      >
        {/* 分担のバー(計画Issue #301)。候補の表の上に、タブの行・絞り込み欄の下へ固定する。1段目は概要と記録、2段目は分担の入力(矢印でたためる) */}
        <div className="split-settle__bar" ref={setBarElement}>
          <section aria-label="分担" className="split-settle__card split-settle__bar-card">
            <div className="split-settle__bar-top">
              <button
                type="button"
                className="split-settle__fold"
                aria-expanded={!barCollapsed}
                aria-controls={barCollapsed ? undefined : 'split-bar-fields'}
                aria-label={barCollapsed ? '分担の設定を開く' : '分担の設定をたたむ'}
                title={barCollapsed ? '分担の設定を開く' : '分担の設定をたたむ'}
                onClick={() => setBarCollapsed((v) => !v)}
              >
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3.5 6l4.5 4.5L12.5 6" />
                </svg>
              </button>
              <div className="split-settle__bar-summary">
                <div className="split-settle__totals">
                  <div className="split-settle__line">
                    <span>選んだ行</span>
                    <span className="split-settle__num">
                      {`${chosen.length}行`}
                      {otherPageCount > 0 && (
                        <span
                          className="split-settle__other"
                          title="ほかのページ(絞り込みで隠れた行を含む)でチェックした行も、選択した合計に含めています"
                        >{`(うち他のページ${otherPageCount}行)`}</span>
                      )}
                    </span>
                  </div>
                  {creditTotal > 0 && (
                    <>
                      <div className="split-settle__line split-settle__line--sub">
                        <span>借方の合計</span>
                        <span className="split-settle__num">{formatCurrency(debitTotal, 'JPY')}</span>
                      </div>
                      <div className="split-settle__line split-settle__line--sub">
                        <span>貸方の合計(差し引き)</span>
                        <span className="split-settle__num">{formatCurrency(-creditTotal, 'JPY')}</span>
                      </div>
                    </>
                  )}
                  <div className="split-settle__line">
                    <span>選択した合計</span>
                    <span className="split-settle__num">{formatCurrency(net, 'JPY')}</span>
                  </div>
                </div>

                {/* たたんでいる間は、2段目の入力の中身を1行の要約で出す(開かなくても、何を設定したか分かる) */}
                {barCollapsed && (
                  <span className="split-settle__bar-recap">
                    {`${MODE_LABEL[mode]}: ${partners.map((p) => recapOfPartner(p)).join('・')}`}
                  </span>
                )}
                {barCollapsed && (
                  <span className={`split-settle__bar-recap${caseGroup === null ? ' split-settle__bar-recap--warn' : ''}`}>
                    {caseGroup === null ? '案件が未選択です' : `案件「${caseGroup.name}」`}
                  </span>
                )}
                {activeDraft !== null && (
                  <span className="resume-line">
                    <span className="split-settle__bar-recap resume-line__recap">
                      {`${activeDraft.kind === 'resumed' ? '下書きを再開中' : '下書きに保存済み'}(${activeDraft.savedAt})`}
                    </span>
                    {droppedLines.length > 0 && (
                      <>
                        <span role="status" className="split-settle__note split-settle__note--warn resume-line__notice">
                          <span className="resume-line__head">{`${droppedLines.length}行を外しました:`}</span>
                          <span className="resume-line__text">{describeDroppedLines(droppedLines)}</span>
                        </span>
                        <button type="button" className="split-settle__link resume-line__more" onClick={() => setDroppedOpen(true)}>
                          詳細
                        </button>
                      </>
                    )}
                  </span>
                )}
                {totalsMismatch && (
                  <p role="status" className="split-settle__note split-settle__note--warn">
                    {mode === 'ratio'
                      ? `負担割合の合計を100%にしてください(いま${ratioSum}%)。`
                      : `負担額の合計を${formatCurrency(Math.abs(net), 'JPY')}にしてください(いま${formatCurrency(amountSum, 'JPY')})。`}
                  </p>
                )}
                {planError !== null && (
                  <p role="status" className="split-settle__note">
                    {ERROR_TEXT[planError]}
                  </p>
                )}
                {error !== '' && errorTarget === 'commit' && (
                  <p role="alert" className="split-settle__error">
                    {error}
                  </p>
                )}
                {flash !== '' && <span className="split-settle__flash">{flash}</span>}
                {dropNotice !== '' && (
                  <p role="status" className="split-settle__note split-settle__note--warn">
                    {dropNotice}
                  </p>
                )}
              </div>
              <button type="button" className="split-settle__btn split-settle__btn--small" disabled={chosen.length === 0} onClick={clearSelection}>
                選択をすべて解除
              </button>
              {repositories.expenseSplitDraftRepository !== undefined && (
                <button type="button" className="split-settle__btn split-settle__btn--small" disabled={savingDraft} onClick={() => void saveDraft()}>
                  一時保存
                </button>
              )}
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
                disabled={submitting || chosen.length === 0 || totalsMismatch || caseGroup === null}
                onClick={() => void commit()}
              >
                割勘を記録
              </button>
            </div>

            {!barCollapsed && (
              <div id="split-bar-fields" className="split-settle__panel-grid split-settle__bar-fields">
                <div className="split-settle__field split-settle__field--mode">
                  <label className="split-settle__label" htmlFor="split-mode">
                    按分の方法
                  </label>
                  <select
                    id="split-mode"
                    className="split-settle__control"
                    aria-label="按分の方法"
                    value={mode}
                    onChange={(e) => changeMode(e.target.value as ExpenseSplittingAllocationMode)}
                  >
                    {(['ratio', 'equal', 'amount'] as const).map((m) => (
                      <option key={m} value={m} disabled={m === 'amount' && amountModeBlocked}>
                        {MODE_LABEL[m]}
                      </option>
                    ))}
                  </select>
                  {amountModeBlocked && (
                    <span className="split-settle__note">借方と貸方が差し引きで0円のため、金額は指定できません。</span>
                  )}
                </div>

                <div className="split-settle__partners">
                  <span className="split-settle__label">誰がどのくらい負担するか</span>
                  {partners.map((row) => (
                    <div key={row.key} className="split-settle__partner">
                      <div className="split-settle__partner-pick">
                        <TreeSelect
                          label="分担相手"
                          categories={categoriesFor(row)}
                          value={toPartnerValue(row)}
                          onChange={(value) => patchPartner(row.key, parsePartnerValue(value))}
                          placeholder="相手を選ぶ"
                          onCreate={() => setCreateForRowKey(row.key)}
                          createLabel="取引先を追加"
                        />
                      </div>
                      {mode === 'ratio' && (
                        <>
                          <input
                            className="split-settle__control split-settle__control--narrow"
                            inputMode="numeric"
                            aria-label={`${partnerName(row)}の負担割合(%)`}
                            value={row.ratioInput}
                            onChange={(e) => patchPartner(row.key, { ratioInput: e.target.value })}
                          />
                          <span className="split-settle__unit">%</span>
                        </>
                      )}
                      {mode === 'amount' && (
                        <input
                          className="split-settle__control split-settle__control--amount"
                          inputMode="numeric"
                          aria-label={`${partnerName(row)}の負担額を入力`}
                          value={row.amountInput}
                          onChange={(e) => patchPartner(row.key, { amountInput: e.target.value })}
                        />
                      )}
                      {/* ×は入力欄のすぐ右に置く。負担額の表示欄より前に置くことで、金額が出ても位置が動かない。負担額が無いときは表示欄の幅を取らない */}
                      <button
                        type="button"
                        className="split-settle__icon-btn"
                        aria-label={`${partnerName(row)}を分担相手から外す`}
                        disabled={partners.length <= 1}
                        onClick={() => {
                          setRatiosTouched(false)
                          setAmountsTouched(false)
                          setPartners((prev) => prev.filter((p) => p.key !== row.key))
                        }}
                      >
                        ×
                      </button>
                      <span className={`split-settle__num split-settle__share${burdenOf(row.key) === null ? ' split-settle__share--empty' : ''}`}>
                        {burdenOf(row.key) === null ? '' : formatCurrency(burdenOf(row.key) ?? 0, 'JPY')}
                      </span>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="split-settle__add"
                    onClick={() => {
                      setRatiosTouched(false)
                      setAmountsTouched(false)
                      setPartners((prev) => [
                        ...prev,
                        { key: nextKey.current++, kind: 'householdMember', targetId: null, ratioInput: '', amountInput: '' },
                      ])
                      setFlash('')
                    }}
                  >
                    + 分担相手を追加
                  </button>
                  {error !== '' && errorTarget === 'partner' && (
                    <p role="alert" className="split-settle__error">
                      {error}
                    </p>
                  )}
                </div>

                <div className="split-settle__field split-settle__field--memo">
                  {/* 案件は精算バッチのグループ。必須で、既存から選ぶか、その場で追加する。摘要は仕訳のメモで、バッチの名前には使わない(計画Issue #340) */}
                  <span className="split-settle__label">案件</span>
                  <EntitySelect
                    label="案件"
                    groups={batchGroups}
                    value={caseGroupId}
                    placeholder="案件を選ぶ"
                    onChange={(id) => {
                      setCaseGroupId(id)
                      setBatchPicks({})
                      setFlash('')
                    }}
                    onCreate={() => setCreateCaseOpen(true)}
                    createLabel="案件を追加"
                  />
                  <span className="split-settle__label split-settle__label--spaced">
                    <label htmlFor="split-memo">摘要</label>
                    <span className="split-settle__label-note">(任意。空なら案件名)</span>
                  </span>
                  <input
                    id="split-memo"
                    className="split-settle__control"
                    value={memoInput}
                    onChange={(e) => {
                      setMemoInput(e.target.value)
                      setFlash('')
                    }}
                  />
                  {/* 仕訳の起票者(計画Issue #356)。既定は先頭の立替者。行の世帯メンバー(立替金・未払金は立替者と相手)には影響しない */}
                  <span className="split-settle__label split-settle__label--spaced">
                    <span>起票者</span>
                    <span className="split-settle__label-note">(既定は先頭の立替者)</span>
                  </span>
                  <MemberSelect
                    label="起票者"
                    members={data.members}
                    value={bookkeeperId === null ? '' : String(bookkeeperId)}
                    onChange={(value) => {
                      setBookkeeperPick(value === '' ? null : Number(value))
                      setFlash('')
                    }}
                  />
                </div>

                <div className="split-settle__field split-settle__field--batch">
                  <span className="split-settle__label">精算バッチ</span>
                  {/* 精算バッチは(立替者, 相手)の組ごとに選ぶ。既定は、案件の中の同じ組のバッチ、なければ新規(計画Issue #340) */}
                  {planned.batches.length === 0 ? (
                    <p className="split-settle__note split-settle__note--keep">案件と分担相手を決めると表示されます。</p>
                  ) : (
                    <ul className="split-settle__batches" aria-label="精算バッチ">
                      {planned.batches.map((b) => (
                        <li key={b.key} className={`split-settle__batches-item${b.flow.amount === 0 ? ' split-settle__batches-item--even' : ''}`}>
                          {/* 支払う人・矢印・受け取る人・金額は、行が違っても開始位置が縦にそろう列にする(計画Issue #340) */}
                          <span>{b.flow.from}</span>{' '}
                          <span aria-hidden="true">{b.flow.amount === 0 ? 'と' : '→'}</span>{' '}
                          <span>{b.flow.to}</span>{' '}
                          <span className="split-settle__batches-amount">{b.flow.amount === 0 ? '差し引き0円' : formatCurrency(b.flow.amount, 'JPY')}</span>
                          <span className="split-settle__batches-select">
                            <BatchSelect
                              label={`精算バッチ(${b.flow.from}と${b.flow.to})`}
                              batches={data.batches}
                              groups={batchGroups}
                              filter={(batch) => splitBatchPairKey(batch) === b.key}
                              value={pickOf(b)}
                              leadingOptions={newBatchOptions.get(b.key)}
                              selectedBadge={pickOf(b) === 'new' ? '新規' : '既存'}
                              selectedBadgeFirst
                              onChange={(value) => setBatchPicks((prev) => ({ ...prev, [b.key]: value }))}
                            />
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* 精算タブの「精算する仕訳を探す」と同じ見出し。白い枠は付けず、絞り込みの開閉ボタンは右端に置く */}
        <div ref={setListHeadElement} className="split-settle__list-head split-settle__list-head--bare split-settle__head-line split-settle__head-line--sticky">
          <h2 className="split-settle__h2">
            割勘する仕訳を探す <span className="split-settle__note">{`候補 ${shown.length}件`}</span>
          </h2>
          <div className="split-settle__head-actions">
            <ResetColumnsButton isDefault={columns.isDefault} onReset={columns.resetAll} />
            <FilterToggleButton
              open={filterOpen}
              activeCount={countActiveConditions(filter)}
              onToggle={() => onFilterOpenChange(!filterOpen)}
              controlsId="split-settle-filter"
            />
          </div>
        </div>

        {/* 絞り込み欄(計画Issue #355・#375)。見出しの行と候補の表のカードの間に置き(カードの中に枠を入れ子にしない)、下スクロールで隠れ・上スクロールで出る。開閉ボタンは上の見出しの行に残る */}
        {filterOpen && (
          <ScrollHideBar
            id="split-settle-filter"
            className="split-settle__filter-bar"
            top={`calc(var(--sticky-head-h, 0px) + ${barHeight + listHeadHeight}px)`}
            scopeSelector=".split-settle__stack"
          >
            <JournalFilterPanel filter={filter} onChange={changeFilter} options={derived.filterOptions} resultCount={shown.length} />
          </ScrollHideBar>
        )}

        <section ref={lineCardRef} aria-label="割勘する行" className="split-settle__card split-settle__card--table journal-line-table">
          <ListPager position="top" total={shown.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.candidate} onPage={goToPage} />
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
                  {(['debit', 'credit'] as const).flatMap((side) => [
                    <col key={`${side}-check`} style={{ width: CHECK_COLUMN_WIDTH }} />,
                    ...SIDE_COLUMNS.map(({ key }) => <col key={`${side}-${key}`} style={{ width: widths[key] }} />),
                  ])}
                </colgroup>
                <thead>
                  <tr>
                    {sortHead('date', '日付', resizeHandle('date', '日付'))}
                    {sortHead('source', '出どころ', resizeHandle('source', '出どころ'))}
                    {sortHead('memo', '摘要', resizeHandle('memo', '摘要'))}
                    {sortHead('comment', 'コメント', resizeHandle('comment', 'コメント'))}
                    {(['debit', 'credit'] as const).flatMap((side) => [
                      <th
                        key={`${side}-check`}
                        className={`journal-line-table__cell--check ${side === 'debit' ? 'journal-line-table__debit-start' : 'journal-line-table__credit-start'}`}
                      >
                        {sideHeadCheck(side)}
                      </th>,
                      ...SIDE_COLUMNS.map(({ key, label }) =>
                        sortHead(
                          `${side}-${key}` as JournalSortKey,
                          // 科目の見出しだけ、借方・貸方のどちらかを名前に含める(従来どおり)
                          key === 'account' ? `${SIDE_LABEL[side]}の科目` : label,
                          resizeHandle(key, `${SIDE_LABEL[side]}の${label}`),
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
                        <button type="button" className="journal-line-table__memo" onClick={() => setDetailEntryId(row.entry.id)}>
                          {memo === '' ? '(摘要なし)' : memo}
                        </button>
                      )}
                    </td>
                    <td
                      className="journal-line-table__cell split-settle__comment-cell"
                      title={row.isFirst ? (row.entry.comment ?? undefined) : undefined}
                    >
                      <span className="split-settle__comment-text">{row.isFirst ? (row.entry.comment ?? '') : ''}</span>
                      {row.isFirst && (
                        <button
                          type="button"
                          className="split-settle__edit-btn"
                          title="仕訳を編集"
                          aria-label={`仕訳「${memo === '' ? '(摘要なし)' : memo}」を編集`}
                          onClick={() => {
                            setDropNotice('')
                            setEditEntryId(row.entry.id)
                          }}
                        >
                          ✎
                        </button>
                      )}
                    </td>
                    {sideCells(row.debit, 'debit')}
                    {sideCells(row.credit, 'credit')}
                  </tr>
                )
              })}
            </tbody>
          </StickyHeaderTable>
          <ListPager position="bottom" total={shown.length} page={listPage.page} pageSize={SPLIT_LIST_PAGE_SIZE.candidate} onPage={goToPage} />
        </section>

        {preview !== null && (
          <section aria-label="割勘仕訳のプレビュー" className="split-settle__card split-settle__card--table journal-line-table">
            <div className="split-settle__preview-head">
              <h2 className="split-settle__h2">割勘仕訳のプレビュー</h2>
              <span className="split-settle__note">
                {`取引日 ${today}・${effectiveMemo === '' ? '案件が未選択です' : `摘要「${effectiveMemo}」`}。1件の仕訳として記録します(相殺できる金額はネットした行だけを並べています)。`}
              </span>
            </div>
            {preview.nothingToRecord ? (
              <p role="alert" className="split-settle__error split-settle__note--pad">
                {ERROR_TEXT.nothingToRecord}
              </p>
            ) : (
              <div className="split-settle__scroll">
                <table className="journal-line-table__table split-settle__preview-table" aria-label="割勘仕訳">
                  {/* 列幅は割合で固定し、分担相手ごとの表で縦線(特に金額の列)をそろえる */}
                  <colgroup>
                    {PREVIEW_COLUMN_PERCENTS.map((percent, i) => (
                      <col key={i} style={{ width: `${percent}%` }} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr>
                      {(['debit', 'credit'] as const).flatMap((side) =>
                        SIDE_COLUMNS.map(({ key, label }) => (
                          <th
                            key={`${side}-${key}`}
                            className={
                              key === 'account'
                                ? `journal-line-table__${side}-start`
                                : key === 'amount'
                                  ? 'journal-line-table__cell--amount'
                                  : undefined
                            }
                          >
                            {key === 'account' ? (side === 'debit' ? '借方の科目' : '貸方の科目') : label}
                          </th>
                        )),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row, i) => (
                      <tr key={i}>
                        {(['debit', 'credit'] as const).flatMap((side) => {
                          const view = row[side]
                          const values: Record<SideColumnKey, string> = {
                            account: view?.accountName ?? '',
                            partner: view?.partner ?? '',
                            project: view?.project ?? '',
                            member: view?.memberName ?? '',
                            amount: view === null ? '' : formatCurrency(view.amount, 'JPY'),
                          }
                          return SIDE_COLUMNS.map(({ key }) => (
                            <td
                              key={`${side}-${key}`}
                              className={[
                                'journal-line-table__cell',
                                key === 'account' ? `journal-line-table__${side}-start` : '',
                                key === 'amount' ? 'journal-line-table__cell--amount' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                            >
                              {values[key]}
                            </td>
                          ))
                        })}
                      </tr>
                    ))}
                    <tr className="split-settle__preview-total">
                      <td className="journal-line-table__cell journal-line-table__debit-start" colSpan={4}>
                        借方の合計
                      </td>
                      <td className="journal-line-table__cell journal-line-table__cell--amount">{formatCurrency(preview.debitTotal, 'JPY')}</td>
                      <td className="journal-line-table__cell journal-line-table__credit-start" colSpan={4}>
                        貸方の合計
                      </td>
                      <td className="journal-line-table__cell journal-line-table__cell--amount">{formatCurrency(preview.creditTotal, 'JPY')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
            <p className="split-settle__note split-settle__note--pad">
              貸方の行(返金・値引き・収益)は、費用・収益の付け替えを逆向きにします。科目・プロジェクト・取引先・世帯メンバーが同じ行は、
              借方・貸方の差し引き(純額)で1行にします。未収金と未払金も、精算バッチごとの純額で1行ずつにします。
            </p>
          </section>
        )}
      </div>

      {droppedOpen && (
        <DroppedLinesDialog
          dropped={droppedLines}
          entries={data.entries}
          members={data.members}
          onOpenEntry={setDetailEntryId}
          onClose={() => setDroppedOpen(false)}
        />
      )}

      {detailEntry !== undefined && (
        <EntryDetailDialog
          entry={detailEntry}
          accounts={data.accounts}
          members={data.members}
          counterparties={data.counterparties}
          batches={data.batches}
          projects={data.projects}
          onClose={() => setDetailEntryId(null)}
          onNavigate={onOpenJournalEntry}
        />
      )}

      {editEntry !== undefined && (
        <EntryEditHost
          entry={editEntry}
          data={data}
          repositories={repositories}
          onChanged={onChanged}
          onSaved={afterEditSaved}
          onClose={() => setEditEntryId(null)}
          note="割勘の選択・分担は保たれます。"
        />
      )}

      {createCaseOpen && (
        <QuickCreateDialog
          title="案件を追加"
          nameLabel="案件名"
          failedMessage="案件の追加に失敗しました"
          groupField={{ label: '親のグループ', groups: batchGroups, emptyLabel: '最上位' }}
          onSubmit={async (name, parentGroupId) => {
            const created = await repositories.settlementBatchGroupRepository.create({ name, parentGroupId })
            setCreatedGroups((prev) => [...prev, created])
            onCaseCreated?.(created)
            setCaseGroupId(created.id)
            setBatchPicks({})
            setCreateCaseOpen(false)
          }}
          onCancel={() => setCreateCaseOpen(false)}
        />
      )}

      {createForRowKey !== null && (
        <QuickCreateDialog
          title="取引先を追加"
          nameLabel="取引先名"
          onSubmit={async (name) => {
            const created = await repositories.counterpartyRepository.create({ name })
            patchPartner(createForRowKey, { kind: 'counterparty', targetId: created.id })
            setCreateForRowKey(null)
            await onChanged()
          }}
          onCancel={() => setCreateForRowKey(null)}
        />
      )}
    </>
  )
}
