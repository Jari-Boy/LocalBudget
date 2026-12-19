import type { Account } from '../../domain/account/Account'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { AmountInput } from '../common/amount-input/AmountInput'
import { useJournalRowOps } from './useJournalRowOps'
import { commandTipProps } from '../common/command-keys/commandTip'
import { useEditCommandKeys } from '../common/command-keys/useEditCommandKeys'
import { ConfirmDialog } from '../common/confirm-dialog/ConfirmDialog'
import { TreeContextMenu } from '../common/tree-table/TreeContextMenu'
import '../common/command-keys/commandTip.css'
import { FloatingTableHeader } from '../common/sticky/FloatingTableHeader'
import { SortableHeaderCell } from '../common/table-sort/SortableHeaderCell'
import type { JournalSort, JournalSortKey } from './journalEntrySort'
import type { JournalEntry, JournalLine, JournalLineSide } from '../../domain/journal/JournalEntry'
import { isSettlementBatchTaggableAccount } from '../../domain/settlement-batch/isSettlementBatchTaggableAccount'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { formatDate } from '../../infrastructure/i18n/formatDate'
import { resolveSourceTag } from '../common/journal-result/journalResultModel'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import { BatchSelect } from '../master/BatchSelect'
import { useRangeSelection } from '../common/range-selection/useRangeSelection'
import { JournalMemberSelect } from './JournalMemberSelect'
import { createEmptyJournalEntryFormLine, isCounterpartyEligibleCategory, type JournalEntryFormLine } from './journalEntryFormLine'
import type { JournalEditorLine, JournalEditorMaster, JournalEditorValue } from './JournalEntryEditor'
import { applyAccountChange } from './journalLineAccountChange'
import { LEFT_COLUMN_KEYS, SIDE_COLUMNS, SIDE_COLUMN_KEYS, totalTableWidth, type ColumnKey } from './journalLineTableColumns'
import { useJournalLineTableColumns, type JournalLineTableColumns } from './useJournalLineTableColumns'
import { JournalLineTableResizeHandle } from './JournalLineTableResizeHandle'
import { pairLinesBySide } from './journalLineTableModel'
import { summarizeBalance } from './journalScreenModel'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import './JournalLineTable.css'

/** 表に出す名前の解決(ID → 表示名)。該当がなければ空文字を返す(科目だけは「不明」を返してよい) */
export interface JournalLineTableLookup {
  accountName: (id: number) => string
  projectName: (id: number) => string
  counterpartyName: (id: number) => string
  batchName: (id: number) => string
  memberName: (id: number) => string
}

/** インライン編集中の仕訳(同時に編集できるのは1仕訳だけ)。編集内容と保存・削除などの実処理は親が持つ */
export interface JournalLineTableEditing {
  entryId: number
  value: JournalEditorValue
  onChange: (value: JournalEditorValue) => void
  master: JournalEditorMaster
  /** 保存・削除の処理中。保存を押せなくする */
  busy: boolean
  /** 未保存の変更がある。あると、Esc のキャンセルは「変更を破棄しますか?」の確認を挟む(計画Issue #411) */
  dirty?: boolean
  onSave: () => void
  onCancel: () => void
  /** 「仕訳を削除」。1回目は親が確認表示(deleteArmed)に切り替え、確認中の「本当に削除する」で実際に消す */
  onDelete: () => void
  onDeleteCancel: () => void
  deleteArmed: boolean
  /** 削除の確認で、元に戻せない旨に添える影響の表示(精算バッチの取り消しなど) */
  deleteNotes?: readonly string[]
  /** 保存などで出たエラー(明細行単位には詳細パネルがないため、操作バーに出す) */
  error?: string
  /** 渡すと、取引先の選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へ取引先のIDを渡す */
  onRequestCreateCounterparty?: (apply: (id: number) => void) => void
  /** 渡すと、プロジェクトの選択ツリーに「+ 〜を追加」を出す */
  onRequestCreateProject?: (apply: (id: number) => void) => void
  /** 渡すと、科目の選択ツリーに「+ 〜を追加」を出す */
  onRequestCreateAccount?: (apply: (id: number, created?: Account) => void) => void
  /** 渡すと、精算バッチの選択欄に「+ 新しいバッチ」を出す(計画Issue #269) */
  onCreateBatch?: (input: NewSettlementBatchInput) => Promise<SettlementBatch>
}

/**
 * 一括編集(計画Issue #182)のための行の選択。渡すと、借方側・貸方側の先頭に、明細1行ごとのチェックボックスの列と、
 * 各側の見出しの全選択のチェックボックスが出る。選択の状態と一括編集の処理は呼び出し側が持つ
 */
export interface JournalLineTableBulk {
  /** 選択中の明細行のid */
  selectedLineIds: ReadonlySet<number>
  /** チェックを押せない(インライン編集中など) */
  disabled: boolean
  /**
   * 選択する行を変える。行のチェック・行の押下・Shift+クリックの範囲選択・Ctrl/Cmd+クリック・Shift+↑↓は、共通フック
   * useRangeSelection が次の選択(行のidの配列)を決めて、ここへ渡す。仕訳の選択(行を押す操作)にはならない。
   * 範囲選択は借方側・貸方側のそれぞれの中だけで行う
   */
  onChangeSelection: (lineIds: number[]) => void
  /** 見出しのチェック: その側の表示中の行をすべて選ぶ(すべて選択済みなら外す) */
  onToggleSide: (side: JournalLineSide) => void
  /**
   * 選択中に、日付・摘要などの左側(借方・貸方のどちらでもない部分)を押したとき: その仕訳の全明細行を
   * 切り替える(全行が選ばれていれば外し、そうでなければすべて選ぶ)。計画Issue #235 C
   */
  onToggleEntry: (entryId: number) => void
}

export interface JournalLineTableProps {
  entries: readonly JournalEntry[]
  lookup: JournalLineTableLookup
  /** 渡すと、一括編集のための行の選択の列を出す */
  bulk?: JournalLineTableBulk
  /** 列幅の状態。画面が持って「列幅を初期値に戻す」ボタンと共有するときに渡す。渡さなければ表自身が持つ */
  columns?: JournalLineTableColumns
  /**
   * 表の横スクロールの枠を受け取る(計画Issue #266)。一括編集バーの出入りで表が上下にずれる分を、画面がページのスクロールで
   * 補正して行が動かないようにするときの、位置の基準に使う
   */
  scrollRegionRef?: (element: HTMLDivElement | null) => void
  /**
   * 見出しの上段(借方・貸方の行)の左の空き(日付〜コメントの列の上)に置くもの(「列幅を初期値に戻す」、計画Issue #318)。
   * 下へスクロールして見出しが固定されたときも消えないよう、固定用の複製の見出しにも同じものを入れる
   * (複製は、固定していない間は aria-hidden・inert なので、操作にも支援技術にも出ない)
   */
  headLeading?: ReactNode
  /** 選択中の仕訳。その仕訳のすべての行を強調する */
  selectedId: number | null
  /**
   * どの行を押しても、その仕訳が選ばれる(選択は仕訳単位)。編集中の仕訳の行は押しても呼ばれない。
   * 呼び出し側は、選ばれた仕訳をそのまま編集中にする(編集ボタンはない)。
   * ただし、一括編集の行を1行でも選んでいる間(bulk.selectedLineIds が空でない間)は呼ばれない。そのときは行を
   * 押すとチェックの操作になる(借方側なら借方の行、貸方側なら貸方の行、左側ならその仕訳の全行)
   */
  onSelect: (entryId: number) => void
  /** 編集中の仕訳。渡すと、その仕訳の全行が入力欄になり、下に操作バーが出る */
  editing?: JournalLineTableEditing
  /**
   * 渡すと、列見出し(チェックの列を除く)に並び替えボタンが付く(計画Issue #302)。並び替えの状態と、仕訳を並べ替える処理は
   * 呼び出し側が持つ(この表は渡された順に出すだけ)。current は並んでいる列と向き(並べていなければ null)
   */
  sort?: JournalLineTableSort
}

/** 列見出しでの並び替え(計画Issue #302) */
export interface JournalLineTableSort {
  current: JournalSort | null
  /** 見出しのボタンを押したとき。次の状態(昇順→降順→解除)は呼び出し側が決める */
  onSort: (key: JournalSortKey) => void
}

/** 日付〜コメントの列の名前(LEFT_COLUMN_KEYS と同じ並び)。借方・貸方の列の並びと名前は SIDE_COLUMNS(計画Issue #325) */
const LEFT_COLUMNS = ['日付', '出どころ', '摘要', 'コメント'] as const
/** 並び替えのキー(LEFT_COLUMNS と同じ並び。側ごとのキーは `debit-account` のように側を前に付けた SIDE_COLUMNS の key) */
const LEFT_SORT_KEYS = ['date', 'source', 'memo', 'comment'] as const satisfies readonly JournalSortKey[]
/** 編集中でないときの、行操作フックへの空の入力。毎回同じ参照を渡して、フックが「外からの置き換え」と見誤らないようにする */
const NO_LINES: JournalEditorLine[] = []
const NO_KEYS: readonly number[] = []

const SIDE_LABEL: Record<JournalLineSide, string> = { debit: '借方', credit: '貸方' }
/** 表の列数(日付・出どころ・摘要・コメント + 借方5列 + 貸方5列) */
const COLUMN_COUNT = 4 + SIDE_COLUMNS.length * 2

function toDate(entryDate: string): Date {
  const [year, month, day] = entryDate.split('-').map(Number)
  return new Date(year, month - 1, day)
}

/** 一括編集の選択の列の幅(px)。借方・貸方それぞれの先頭に1列。幅は固定で、列幅の調整の対象外 */
const CHECK_COLUMN_WIDTH = 32

/** 借方・貸方の先頭の列には、境目の縦線のクラスを付ける */
function sideStartClass(side: JournalLineSide): string {
  return side === 'debit' ? 'journal-line-table__debit-start' : 'journal-line-table__credit-start'
}

/** hasCheck=選択の列がある。あるときは、境目の縦線は選択の列(各側の先頭)に付き、科目の列には付かない */
function cellClass(i: number, side: JournalLineSide, hasCheck: boolean): string {
  return [
    'journal-line-table__cell',
    i === 0 ? 'journal-line-table__cell--account' : '',
    i === 0 && !hasCheck ? sideStartClass(side) : '',
    i === SIDE_COLUMNS.length - 1 ? 'journal-line-table__cell--amount' : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** 一括編集の選択のチェックボックス。indeterminate は属性にできないため、描画のたびに要素へ設定する */
function BulkCheckbox({
  label,
  checked,
  indeterminate = false,
  disabled,
  onChange,
  rangeProps,
}: {
  label: string
  checked: boolean
  indeterminate?: boolean
  disabled: boolean
  /** 見出しのチェックなど、範囲選択の対象でないチェックの切り替え。rangeProps があれば使わない */
  onChange?: () => void
  /** 明細行のチェック: 共通フック useRangeSelection の checkboxProps(押す・Shift+↑↓を扱う) */
  rangeProps?: ReturnType<ReturnType<typeof useRangeSelection<number>>['checkboxProps']>
}) {
  const { onClick: rangeClick, ...restRangeProps } = rangeProps ?? {}
  return (
    <input
      type="checkbox"
      className="journal-line-table__checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      ref={(element) => {
        if (element) element.indeterminate = indeterminate
      }}
      onChange={onChange}
      {...restRangeProps}
      // 行を押す操作(仕訳の選択・編集の開始)にならないようにする
      onClick={(event) => {
        event.stopPropagation()
        rangeClick?.(event)
      }}
    />
  )
}

/**
 * 仕訳一覧の「明細行単位」の表(計画Issue #182)。借方の明細行を左・貸方の明細行を右に、行番号で
 * 対応づけて並べる(複合仕訳は行が増え、足りない側は空欄)。日付・出どころ・摘要・コメントは
 * 仕訳の先頭行だけに出し、仕訳の境目は区切り線で分ける(仕訳ごとに tbody を分ける)。どの行を
 * 押しても選択は仕訳単位。幅が足りないときは、表を囲む枠が横スクロールする。
 * 行を押すと、その仕訳の全行が入力欄になる(インライン編集。編集ボタンはない。編集の単位は仕訳で、同時に
 * 編集できるのは1仕訳だけ)。編集中の仕訳の下に操作バーを出し、借方・貸方それぞれの列の下に行の追加と合計、
 * 下段に貸借の一致状況と削除・キャンセル・保存を置く。貸借が合わない間と保存中は保存できない。
 * 列の境目のつまみで列幅を調整できる(ドラッグ・キーボード・ダブルクリック)。借方と貸方の同じ種類の列は
 * 連動して同じ幅になり、調整した列幅はlocalStorageに保存して再訪時に復元する。表の上の「列幅を初期値に戻す」で
 * すべての列を初期の幅に戻せる。
 * 表示用の名前解決(lookup)と編集内容(値と変更通知)だけを受け取り、DB・Repositoryには依存しない。
 */
export function JournalLineTable({ entries, lookup, selectedId, onSelect, editing, bulk, columns, scrollRegionRef, sort, headLeading }: JournalLineTableProps) {
  // ---- 列幅の調整(フックは、仕訳がないときの早期returnより前に置く) ----
  const ownColumns = useJournalLineTableColumns()
  const { widths, widthsRef, resizeTo, commit, resetColumn } = columns ?? ownColumns
  const tableRef = useRef<HTMLTableElement>(null)
  /** 表の横スクロールの枠と本物の表(見出しの複製を横スクロールに合わせ、固定の判断に使う、計画Issue #266) */
  const [regionElement, setRegionElement] = useState<HTMLDivElement | null>(null)
  const [tableElement, setTableElement] = useState<HTMLTableElement | null>(null)
  /** 一括編集の選択の列(借方・貸方の2列)の分の幅 */
  const checkColumnsWidth = bulk === undefined ? 0 : 2 * CHECK_COLUMN_WIDTH
  /** 画面に出ている表の幅 ÷ 列幅の合計(枠が広くて余った幅が各列に配られているとき、1より大きくなる) */
  const getScale = () => {
    const shown = tableRef.current?.offsetWidth ?? 0
    return shown > 0 ? shown / (totalTableWidth(widthsRef.current) + checkColumnsWidth) : 1
  }

  const resizeHandle = (key: ColumnKey, label: string) => (
    <JournalLineTableResizeHandle
      label={`${label}の列幅`}
      value={widths[key]}
      getScale={getScale}
      onResize={(width) => resizeTo(key, width)}
      onCommit={commit}
      onReset={() => resetColumn(key)}
    />
  )

  // 一括編集の行の範囲選択・トグル選択(Shift/Ctrl+クリック、Shift+↑↓)。範囲は借方側・貸方側のそれぞれの中だけ
  const sideByLineId = new Map(entries.flatMap((e) => e.lines.map((l) => [l.id, l.side] as const)))
  const range = useRangeSelection<number>({
    order: entries.flatMap((e) => e.lines.map((l) => l.id)),
    selected: bulk === undefined ? [] : [...bulk.selectedLineIds],
    onChange: (next) => bulk?.onChangeSelection(next),
    scopeOf: (id) => sideByLineId.get(id),
  })

  // 編集中の仕訳の行の選択・コピー・貼り付け・削除・元に戻す(計画Issue #397)。行エディタと同じ部品(フック)を使う
  const editingAccounts = editing?.master.accounts
  const opsAccountById = useMemo(() => new Map((editingAccounts ?? []).map((a) => [a.id, a])), [editingAccounts])
  const ops = useJournalRowOps({
    lines: editing?.value.lines ?? NO_LINES,
    onChange: (lines) => {
      if (editing !== undefined) editing.onChange({ ...editing.value, lines })
    },
    accountById: opsAccountById,
    lockedKeys: NO_KEYS,
    selectable: editing !== undefined,
  })

  /** 明細行の右クリックのメニュー(計画Issue #411)。開いた位置(画面の座標)。閉じているときは null */
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  /** Esc で「変更を破棄しますか?」の確認を出している */
  const [discardOpen, setDiscardOpen] = useState(false)

  // 保存(Ctrl+Enter)・キャンセル(Esc。変更があれば破棄の確認)・仕訳の削除(Ctrl+Delete。確認を開くだけ)のキー操作(計画Issue #411)
  const editBalanced = editing === undefined ? false : summarizeBalance(editing.value.lines.map((l) => l.line)).isBalanced
  const keys = useEditCommandKeys({
    onSave: editing === undefined || editing.busy || !editBalanced ? undefined : editing.onSave,
    onCancel: editing === undefined ? undefined : () => (editing.dirty === true ? setDiscardOpen(true) : editing.onCancel()),
    onDelete: editing === undefined || editing.deleteArmed ? undefined : editing.onDelete,
  })
  /** 編集中の仕訳の onKeyDown。行の操作(Ctrl+C/V・Delete・Ctrl+Z など)が処理したキーは、保存・キャンセルのキーとして扱わない */
  const handleEditKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    ops.onKeyDown(event)
    if (!event.isPropagationStopped()) keys.onKeyDown(event)
  }
  /** 明細行(のうち入力欄でない部分)の右クリック: その行を選んで、操作の一覧を出す。入力欄の上はブラウザ標準のメニューのまま */
  const handleEditContextMenu = (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement
    if (target.closest('input,textarea') !== null) return
    const cell = target.closest<HTMLElement>('td[data-line-key]')
    if (cell === null) return
    event.preventDefault()
    ops.selectOnly(Number(cell.dataset.lineKey))
    setMenuAt({ x: event.clientX, y: event.clientY })
  }

  // 編集を始めた(別の仕訳の編集に移った)ときは、編集中の仕訳へフォーカスを移す。行を押して編集に入ると押した行が入力欄に
  // 置き換わってフォーカスが画面の外へ落ちるため、そのままだと Esc・Ctrl+Enter などのキーが編集中の仕訳に届かない(計画Issue #411)
  const editingEntryId = editing?.entryId
  useEffect(() => {
    if (editingEntryId === undefined) return
    const body = tableRef.current?.querySelector<HTMLElement>('tbody.journal-line-table__editing')
    if (body !== null && body !== undefined && !body.contains(document.activeElement)) body.focus({ preventScroll: true })
  }, [editingEntryId])

  if (entries.length === 0) {
    return <p className="journal-line-table__empty">該当する仕訳がありません</p>
  }

  const accountById = editing === undefined ? new Map() : new Map(editing.master.accounts.map((a) => [a.id, a]))
  const memberById = editing === undefined ? new Map() : new Map(editing.master.members.map((m) => [m.id, m]))

  // ---- 一括編集の行の選択 ----
  const hasCheck = bulk !== undefined
  /** 借方・貸方の各側の列の数(選択の列があれば、その分を足す) */
  const sideSpan = SIDE_COLUMNS.length + (hasCheck ? 1 : 0)
  const isLineSelected = (line: JournalLine | null) => bulk !== undefined && line !== null && bulk.selectedLineIds.has(line.id)

  /** 閲覧の行の選択の列(足りない側の空欄にはチェックボックスを出さない) */
  const checkCell = (line: JournalLine | null, side: JournalLineSide): ReactNode =>
    bulk === undefined ? null : (
      <td
        key="check"
        data-side={side}
        className={['journal-line-table__cell', 'journal-line-table__cell--check', sideStartClass(side), isLineSelected(line) ? 'journal-line-table__cell--bulk-selected' : '']
          .filter(Boolean)
          .join(' ')}
      >
        {line !== null && (
          <BulkCheckbox
            label={`${SIDE_LABEL[side]}の行を選択`}
            checked={isLineSelected(line)}
            disabled={bulk.disabled}
            rangeProps={range.checkboxProps(line.id)}
          />
        )}
      </td>
    )

  /** 見出しの全選択: その側の表示中の行がすべて選ばれていればチェック、一部なら中間 */
  const sideHeadCheck = (side: JournalLineSide): ReactNode => {
    if (bulk === undefined) return null
    const lines = entries.flatMap((e) => e.lines).filter((l) => l.side === side)
    const selectedCount = lines.filter((l) => bulk.selectedLineIds.has(l.id)).length
    return (
      <BulkCheckbox
        label={`${SIDE_LABEL[side]}の行をすべて選択`}
        checked={lines.length > 0 && selectedCount === lines.length}
        indeterminate={selectedCount > 0 && selectedCount < lines.length}
        disabled={bulk.disabled || lines.length === 0}
        onChange={() => bulk.onToggleSide(side)}
      />
    )
  }

  /**
   * 閲覧の行を押したとき。一括編集の行を1行でも選んでいる間は、編集には入らず、押した位置に応じてチェックを切り替える
   * (チェックボックスだけを狙わなくてよい、計画Issue #235 C)。押せない状態(処理中)のときは何もしない。
   * 選んでいないときは従来どおり、その仕訳を選ぶ(インライン編集の開始)
   */
  const handleRowClick = (
    event: MouseEvent<HTMLTableRowElement>,
    entryId: number,
    pair: { debit: JournalLine | null; credit: JournalLine | null },
  ) => {
    // Ctrl(Mac は Cmd)を押したまま行のどこかを押したときも、1行も選んでいなくても、チェックの操作にする(計画Issue #235 D)
    const hasSelection = bulk !== undefined && bulk.selectedLineIds.size > 0
    const selecting = hasSelection || (bulk !== undefined && (event.ctrlKey || event.metaKey))
    // 選択の操作ではないとき、または、押せない状態で選択もないとき(修飾キーだけでは何もしない)は、従来どおり仕訳を選ぶ
    if (bulk === undefined || !selecting || (bulk.disabled && !hasSelection)) {
      onSelect(entryId)
      return
    }
    if (bulk.disabled) return
    const side = (event.target as HTMLElement).closest<HTMLElement>('td')?.dataset.side
    if (side === 'debit' || side === 'credit') {
      const target = pair[side]
      if (target !== null) range.pick(target.id, event)
      return
    }
    bulk.onToggleEntry(entryId)
  }

  // ---- 閲覧 ----
  const viewSideCells = (line: JournalLine | null, currency: string, side: JournalLineSide) => {
    const text = (value: string | undefined) => value ?? ''
    // 取引先と精算バッチは同じ行に両方付かないため、付いている方を1列に出す
    const partner =
      line?.counterpartyId != null
        ? text(lookup.counterpartyName(line.counterpartyId))
        : line?.settlementBatchId != null
          ? text(lookup.batchName(line.settlementBatchId))
          : ''
    const values = [
      line === null ? '' : lookup.accountName(line.accountId),
      partner,
      line?.projectId == null ? '' : text(lookup.projectName(line.projectId)),
      line === null ? '' : lookup.memberName(line.householdMemberId),
      line === null ? '' : formatCurrency(line.amount, currency),
    ]
    const selectedClass = isLineSelected(line) ? ' journal-line-table__cell--bulk-selected' : ''
    return [
      checkCell(line, side),
      ...values.map((value, i) => (
        <td key={SIDE_COLUMNS[i].key} data-side={side} className={cellClass(i, side, hasCheck) + selectedClass}>
          {value}
        </td>
      )),
    ]
  }

  // ---- 編集 ----
  const update = (patch: Partial<JournalEditorValue>) => {
    if (editing !== undefined) editing.onChange({ ...editing.value, ...patch })
  }

  /** 行を変えるときは、履歴に残すため ops.commit を使う。kind が同じ連続した変更は、元に戻す1操作にまとまる(金額の連続入力) */
  const updateLine = (key: number, change: (line: JournalEntryFormLine) => JournalEntryFormLine, kind: string | null = null) => {
    if (editing === undefined) return
    ops.commit(editing.value.lines.map((l) => (l.key === key ? { key, line: change(l.line) } : l)), kind)
  }

  const addLine = (side: JournalLineSide) => {
    if (editing === undefined) return
    const lines = editing.value.lines
    const key = lines.reduce((max, l) => Math.max(max, l.key), 0) + 1
    ops.commit([...lines, { key, line: { ...createEmptyJournalEntryFormLine(), side, householdMemberId: editing.value.householdMemberId } }])
  }

  const changeAccount = (key: number, accountId: number | null, createdAccount?: Account) =>
    updateLine(key, (line) =>
      applyAccountChange({ line, accountId, accountById, bookkeeperId: editing?.value.householdMemberId ?? null, createdAccount }),
    )

  const editSideCells = (item: (JournalEditorLine & { side: JournalLineSide | null }) | null, side: JournalLineSide): ReactNode[] => {
    /** 編集中の行には選択のチェックボックスは出さない。選択の列は空白にせず、科目のセルを2列分にして埋める */
    const accountSpan = hasCheck ? 2 : undefined
    const accountClass = cellClass(0, side, false)
    if (editing === undefined || item === null) {
      return SIDE_COLUMNS.map(({ key: name }, i) => (
        <td key={name} colSpan={i === 0 ? accountSpan : undefined} className={i === 0 ? accountClass : cellClass(i, side, hasCheck)} />
      ))
    }
    const { key, line } = item
    const sideName = SIDE_LABEL[side]
    const master = editing.master
    const account = line.accountId === null ? undefined : accountById.get(line.accountId)
    const defaultMember = account?.householdMemberId == null ? undefined : memberById.get(account.householdMemberId)

    const isSelected = ops.selected.has(key)
    const cells: ReactNode[] = [
      // 科目の左に、行を選ぶハンドルを置く(計画Issue #397)。選択の列は足さず、科目のセルの中に収める
      <span key="account" className="journal-line-table__account-edit">
        <button
          type="button"
          data-row-ops=""
          className="journal-line-table__handle"
          aria-label={`${sideName}の行を選択`}
          aria-pressed={isSelected}
          title="クリックで行を選択"
          onClick={(event) => ops.onHandleClick(key, event)}
        >
          ⋮⋮
        </button>
        <TreeSelect
          label={`${sideName}の科目`}
          categories={master.accountCategories}
          favoriteKind="account"
          value={line.accountId === null ? '' : String(line.accountId)}
          placeholder="未選択"
          onChange={(v) => changeAccount(key, v === '' ? null : Number(v))}
          createLabel="科目を追加"
          onCreate={
            editing.onRequestCreateAccount === undefined
              ? undefined
              : () => editing.onRequestCreateAccount?.((id, created) => changeAccount(key, id, created))
          }
        />
      </span>,
      // 取引先(費用・収益の科目)と精算バッチ(システム管理の立替金・未払金)は、どちらか一方しか持てないため1つのセルに出す
      account !== undefined && isCounterpartyEligibleCategory(account.category) ? (
        <TreeSelect
          key="partner"
          label={`${sideName}の取引先`}
          categories={master.counterpartyCategories}
          favoriteKind="counterparty"
          value={line.counterpartyId === null ? '' : String(line.counterpartyId)}
          emptyLabel="取引先なし"
          placeholder="取引先なし"
          onChange={(v) => updateLine(key, (l) => ({ ...l, counterpartyId: v === '' ? null : Number(v) }))}
          createLabel="取引先を追加"
          onCreate={
            editing.onRequestCreateCounterparty === undefined
              ? undefined
              : () => editing.onRequestCreateCounterparty?.((id) => updateLine(key, (l) => ({ ...l, counterpartyId: id })))
          }
        />
      ) : account !== undefined && isSettlementBatchTaggableAccount(account) ? (
        <BatchSelect
          key="partner"
          label={`${sideName}の精算バッチ`}
          batches={master.batches}
          value={line.settlementBatchId == null ? '' : String(line.settlementBatchId)}
          emptyLabel="精算バッチなし"
          onCreateBatch={editing.onCreateBatch}
          onChange={(value) => updateLine(key, (l) => ({ ...l, settlementBatchId: value === '' ? null : Number(value) }))}
        />
      ) : null,
      <TreeSelect
        key="project"
        label={`${sideName}のプロジェクト`}
        categories={master.projectCategories}
        favoriteKind="project"
        value={line.projectId === null ? '' : String(line.projectId)}
        emptyLabel="プロジェクトなし"
        placeholder="なし"
        onChange={(v) => updateLine(key, (l) => ({ ...l, projectId: v === '' ? null : Number(v) }))}
        createLabel="プロジェクトを追加"
        onCreate={
          editing.onRequestCreateProject === undefined
            ? undefined
            : () => editing.onRequestCreateProject?.((id) => updateLine(key, (l) => ({ ...l, projectId: id })))
        }
      />,
      defaultMember !== undefined && line.householdMemberId === defaultMember.id ? (
        <span key="member" className="journal-line-table__locked">
          {defaultMember.name}(科目の既定)
        </span>
      ) : (
        <JournalMemberSelect
          key="member"
          label={`${sideName}の世帯メンバー`}
          members={editing.master.members}
          memberId={line.householdMemberId}
          onChange={(householdMemberId) => updateLine(key, (l) => ({ ...l, householdMemberId }))}
        />
      ),
      <span key="amount" className="journal-line-table__amount-edit">
        <AmountInput
          className="journal-line-table__control journal-line-table__amount-input"
          inputMode="numeric"
          aria-label={`${sideName}の金額`}
          value={line.amountInput}
          onChange={(amountInput) => updateLine(key, (l) => ({ ...l, amountInput }), `amount:${key}`)}
          onBlur={ops.endCoalescing}
        />
      </span>,
    ]
    return cells.map((cell, i) => (
      <td
        key={SIDE_COLUMNS[i].key}
        colSpan={i === 0 ? accountSpan : undefined}
        data-line-key={key}
        className={`${i === 0 ? accountClass : cellClass(i, side, hasCheck)}${isSelected ? ' journal-line-table__cell--row-selected' : ''}`}
      >
        {cell}
      </td>
    ))
  }

  const renderEditBar = (e: JournalLineTableEditing) => {
    const balance = summarizeBalance(e.value.lines.map((l) => l.line))
    return (
      <>
        <tr className="journal-line-table__bar">
          {/* 左側(日付〜コメント)は、上の明細行から続く1つのセル(rowspan)なので、この行には出さない(計画Issue #411) */}
          <td colSpan={sideSpan} className="journal-line-table__debit-start">
            <div className="journal-line-table__bar-side">
              <button type="button" className="journal-line-table__small-button" onClick={() => addLine('debit')}>
                + 借方の行
              </button>
              <span className="journal-line-table__total">{`借方合計 ${formatCurrency(balance.debitTotal, 'JPY')}`}</span>
            </div>
          </td>
          <td colSpan={sideSpan} className="journal-line-table__credit-start">
            <div className="journal-line-table__bar-side">
              <button type="button" className="journal-line-table__small-button" onClick={() => addLine('credit')}>
                + 貸方の行
              </button>
              <span className="journal-line-table__total">{`貸方合計 ${formatCurrency(balance.creditTotal, 'JPY')}`}</span>
            </div>
          </td>
        </tr>
        <tr className="journal-line-table__bar journal-line-table__bar--actions">
          <td colSpan={COLUMN_COUNT + (hasCheck ? 2 : 0)}>
            <div className="journal-line-table__actions">
              {/* 通知・保存・キャンセル・仕訳を削除は、横にスクロールしても見えている範囲の右端に留める。通知はボタンのすぐ左(計画Issue #411) */}
              <span className="journal-line-table__buttons">
                {e.error !== undefined && e.error !== '' && (
                  <span role="alert" className="journal-line-table__error">
                    {e.error}
                  </span>
                )}
                {ops.notice !== null && (
                  <span role="alert" className="journal-line-table__error">
                    {ops.notice}
                  </span>
                )}
                <span
                  role="status"
                  className={`journal-line-table__balance${balance.isBalanced ? '' : ' journal-line-table__balance--off'}`}
                >
                  {balance.isBalanced ? '貸借が一致しています' : `貸借が合っていません(差額 ${formatCurrency(balance.difference, 'JPY')})`}
                </span>
                <button
                  type="button"
                  className="journal-line-table__button journal-line-table__button--primary"
                  disabled={e.busy || !balance.isBalanced}
                  onClick={e.onSave}
                  {...commandTipProps('保存', 'Ctrl+Enter', 'Control+Enter')}
                >
                  保存
                </button>
                <button type="button" className="journal-line-table__button" onClick={e.onCancel} {...commandTipProps('キャンセル', 'Esc', 'Escape')}>
                  キャンセル
                </button>
                {e.deleteArmed ? (
                  // 警告の文言は画面に出さない(押す前に「やめる」「本当に削除する」で分かるため。計画Issue #411)。支援技術には、aria-label で伝える
                  <span
                    role="alert"
                    className="journal-line-table__delete-box"
                    aria-label={['この仕訳を削除します。元に戻せません。', ...(e.deleteNotes ?? [])].join(' ')}
                  >
                    <button type="button" className="journal-line-table__button" onClick={e.onDeleteCancel}>
                      やめる
                    </button>
                    <button
                      type="button"
                      className="journal-line-table__button journal-line-table__button--danger-solid"
                      disabled={e.busy}
                      onClick={e.onDelete}
                    >
                      本当に削除する
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="journal-line-table__button journal-line-table__button--danger"
                    disabled={e.busy}
                    onClick={e.onDelete}
                    {...commandTipProps('仕訳を削除', 'Ctrl+Delete', 'Control+Delete', '確認を開きます')}
                  >
                    仕訳を削除
                  </button>
                )}
              </span>
            </div>
          </td>
        </tr>
      </>
    )
  }

  // 見出しの列幅(colgroup)と見出し(thead)。本物の表と、ページのスクロールで固定する複製(FloatingTableHeader)で同じものを使う(計画Issue #266)
  const colgroup = (
    <colgroup>
      {LEFT_COLUMN_KEYS.map((key) => (
        <col key={key} style={{ width: widths[key] }} />
      ))}
      {[0, 1].flatMap((side) => [
        hasCheck ? <col key={`${side}-check`} style={{ width: CHECK_COLUMN_WIDTH }} /> : null,
        ...SIDE_COLUMN_KEYS.map((key) => <col key={`${side}-${key}`} style={{ width: widths[key] }} />),
      ])}
    </colgroup>
  )
  /**
   * 列の見出し。sort を渡されていれば並び替えボタンつき(押した列のキーを onSort へ)、なければ従来の文字だけの見出し。
   * 列幅のつまみ(resize)は、どちらも見出しの右端に置く(つまみとボタンは別の要素なので、互いの操作には反応しない)
   */
  const headCell = (key: JournalSortKey, name: string, className: string | undefined, resize: ReactNode) =>
    sort === undefined ? (
      <th key={key} scope="col" className={className || undefined}>
        {name}
        {resize}
      </th>
    ) : (
      <SortableHeaderCell
        key={key}
        scope="col"
        label={name}
        className={className || undefined}
        direction={sort.current?.key === key ? sort.current.direction : null}
        onSort={() => sort.onSort(key)}
      >
        {resize}
      </SortableHeaderCell>
    )
  /** 見出し。本物の表と、固定用の複製で同じものを使う。leading は上段の左の空きに入れるもの */
  const renderThead = (leading: ReactNode) => (
    <thead>
      <tr className="journal-line-table__group-head">
        <td colSpan={4} className="journal-line-table__head-leading">
          {leading}
        </td>
        <th colSpan={sideSpan} scope="colgroup" className="journal-line-table__debit-start">
          借方
        </th>
        <th colSpan={sideSpan} scope="colgroup" className="journal-line-table__credit-start">
          貸方
        </th>
      </tr>
      <tr>
        {LEFT_COLUMNS.map((name, i) =>
          headCell(LEFT_SORT_KEYS[i], name, undefined, <>{resizeHandle(LEFT_COLUMN_KEYS[i], name)}</>),
        )}
        {[0, 1].flatMap((side) => {
          const sideName: JournalLineSide = side === 0 ? 'debit' : 'credit'
          return [
            hasCheck ? (
              <th key={`${side}-check`} scope="col" className={`journal-line-table__cell--check ${sideStartClass(sideName)}`}>
                {sideHeadCheck(sideName)}
              </th>
            ) : null,
            ...SIDE_COLUMNS.map(({ key, label }, i) =>
              headCell(
                `${sideName}-${key}` as JournalSortKey,
                label,
                [i === 0 && !hasCheck ? sideStartClass(sideName) : '', key === 'amount' ? 'journal-line-table__cell--amount' : '']
                  .filter(Boolean)
                  .join(' '),
                <>{resizeHandle(key, `${SIDE_LABEL[sideName]}の${label}`)}</>,
              ),
            ),
          ]
        })}
      </tr>
    </thead>
  )

  return (
    <div className="journal-line-table-wrap">
      {/* 見出しの複製。ページのスクロールで、本物の見出しが画面の上部より上へ出たときだけ固定して見せる(計画Issue #266) */}
      <FloatingTableHeader
        scroller={regionElement}
        table={tableElement}
        className="floating-table-header--lines"
        tableClassName="journal-line-table__table"
        tableStyle={{ minWidth: totalTableWidth(widths) + checkColumnsWidth }}
      >
        {colgroup}
        {renderThead(headLeading)}
      </FloatingTableHeader>
      <div
        className="journal-line-table"
        ref={(element) => {
          setRegionElement(element)
          scrollRegionRef?.(element)
        }}
      >
      <table
        ref={(element) => {
          tableRef.current = element
          setTableElement(element)
        }}
        className="journal-line-table__table"
        aria-label="仕訳の明細行"
        style={{ minWidth: totalTableWidth(widths) + checkColumnsWidth }}
      >
        {colgroup}
        {renderThead(headLeading)}
        {entries.map((entry) => {
          const tag = resolveSourceTag(entry.sourceType, entry.financialInstitutionName)
          const isEditing = editing !== undefined && editing.entryId === entry.id
          const memo = entry.memo !== null && entry.memo !== '' ? entry.memo : '(摘要なし)'
          const selected = entry.id === selectedId

          if (isEditing) {
            const e = editing
            const items = e.value.lines.map((l) => ({ ...l, side: l.line.side }))
            const pairs = pairLinesBySide(items)
            /** 左側(日付〜コメント)のセルは、明細の行と「+ 借方の行」の行をまたぐ1つのセルにする(計画Issue #411) */
            const leftSpan = pairs.length + 1
            return (
              <tbody key={entry.id} data-entry-id={entry.id} className="journal-line-table__editing" tabIndex={-1} onKeyDown={handleEditKeyDown} onContextMenu={handleEditContextMenu}>
                {pairs.map((pair, index) => (
                  <tr key={index} className="journal-line-table__row--editing">
                    {/* 編集中は出どころのタグを出さず、その列の幅を取引日と摘要の入力欄に回す(日付・出どころ・摘要の3列分を1つのセルにする) */}
                    {index === 0 && (
                      <>
                        <td colSpan={3} rowSpan={leftSpan} className="journal-line-table__cell journal-line-table__cell--left">
                          <div className="journal-line-table__edit-head">
                            <input
                              type="date"
                              className="journal-line-table__control journal-line-table__edit-date"
                              // 摘要の入力欄が、閲覧の行の摘要の列と同じ位置から始まるよう、日付と出どころの列の幅に合わせる
                              style={{ flexBasis: widths.date + widths.source, width: widths.date + widths.source }}
                              aria-label="取引日"
                              value={e.value.entryDate}
                              onChange={(ev) => update({ entryDate: ev.target.value })}
                            />
                            <input
                              className="journal-line-table__control"
                              aria-label="摘要"
                              value={e.value.memo}
                              onChange={(ev) => update({ memo: ev.target.value })}
                            />
                          </div>
                        </td>
                        <td rowSpan={leftSpan} className="journal-line-table__cell journal-line-table__cell--left">
                          <input
                            className="journal-line-table__control"
                            aria-label="コメント"
                            value={e.value.comment}
                            onChange={(ev) => update({ comment: ev.target.value })}
                          />
                        </td>
                      </>
                    )}
                    {editSideCells(pair.debit, 'debit')}
                    {editSideCells(pair.credit, 'credit')}
                  </tr>
                ))}
                {renderEditBar(e)}
              </tbody>
            )
          }

          const viewPairs = pairLinesBySide(entry.lines)
          /** 左側のセルは、仕訳の全行をまたぐ1つのセル(計画Issue #411)。選択中の仕訳は、行と同じ強調の背景にする */
          const leftClass = `journal-line-table__cell journal-line-table__cell--left${selected ? ' journal-line-table__cell--entry-selected' : ''}`
          return (
            <tbody key={entry.id} data-entry-id={entry.id}>
              {viewPairs.map((pair, index) => (
                <tr
                  key={index}
                  className={selected ? 'journal-line-table__row--selected' : undefined}
                  aria-current={selected ? 'true' : undefined}
                  onClick={(event) => handleRowClick(event, entry.id, pair)}
                >
                  {index === 0 && (
                    <>
                      <td rowSpan={viewPairs.length} className={leftClass}>
                        {formatDate(toDate(entry.entryDate))}
                      </td>
                      <td rowSpan={viewPairs.length} className={leftClass}>
                        <span className="journal-line-table__tag" style={{ background: tag.bg, color: tag.fg }}>
                          {tag.label}
                        </span>
                      </td>
                      <td rowSpan={viewPairs.length} className={leftClass}>
                        {/* 行のどこを押しても選べるが、キーボードで選べるよう、摘要はボタンにする */}
                        <button type="button" className="journal-line-table__memo">
                          {memo}
                        </button>
                      </td>
                      <td rowSpan={viewPairs.length} className={`${leftClass} journal-line-table__comment`}>
                        {entry.comment ?? ''}
                      </td>
                    </>
                  )}
                  {viewSideCells(pair.debit, entry.currency, 'debit')}
                  {viewSideCells(pair.credit, entry.currency, 'credit')}
                </tr>
              ))}
            </tbody>
          )
        })}
      </table>
      </div>
      {menuAt !== null && editing !== undefined && (
        <TreeContextMenu
          x={menuAt.x}
          y={menuAt.y}
          ariaLabel="明細行の操作"
          onClose={() => setMenuAt(null)}
          sections={[
            {
              heading: `${ops.selected.size}行を選択中`,
              items: [
                { label: 'コピー', shortcut: 'Ctrl+C', onSelect: ops.copy },
                { label: '上書き貼り付け', shortcut: 'Ctrl+V', disabled: !ops.canPaste, onSelect: ops.pasteOverwrite },
                { label: '下に挿入', shortcut: 'Ctrl+Shift+V', disabled: !ops.canPaste, onSelect: ops.pasteInsert },
                { label: '削除', shortcut: 'Delete', onSelect: ops.remove },
                { label: '選択解除', shortcut: 'Esc', onSelect: ops.clearSelection },
              ],
            },
            {
              items: [
                { label: '元に戻す', shortcut: 'Ctrl+Z', disabled: !ops.canUndo, onSelect: ops.undo },
                { label: 'やり直す', shortcut: 'Ctrl+Y', disabled: !ops.canRedo, onSelect: ops.redo },
              ],
            },
          ]}
        />
      )}
      {discardOpen && editing !== undefined && (
        <ConfirmDialog
          title="変更を破棄しますか?"
          message="保存していない変更は、元に戻せません。"
          confirmLabel="破棄する"
          cancelLabel="編集を続ける"
          focusConfirm
          onConfirm={() => {
            setDiscardOpen(false)
            editing.onCancel()
          }}
          onCancel={() => setDiscardOpen(false)}
        />
      )}
    </div>
  )
}
