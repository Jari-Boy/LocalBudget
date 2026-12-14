import type { Account } from '../../domain/account/Account'
import { isSettlementBatchTaggableAccount } from '../../domain/settlement-batch/isSettlementBatchTaggableAccount'
import type { JournalEditorLine } from './JournalEntryEditor'
import { isCounterpartyEligibleCategory, type JournalEntryFormLine } from './journalEntryFormLine'

/**
 * 仕訳の行の操作(計画Issue #397)。仕訳の行エディタ(JournalLinesEditor)と、一覧のインライン編集(JournalLineTable)が
 * 同じ規則を使うための、行の選択・コピー・上書き貼り付け・挿入・削除の純粋関数。DB・DOM非依存。
 */

/** 行の選択の状態。anchor は、Shift+クリックの範囲選択の起点 */
export interface RowSelection {
  selected: ReadonlySet<number>
  anchor: number | null
}

export interface SelectRowModifiers {
  /** Ctrl(Cmd)+クリック: 選択に足す・外す */
  additive?: boolean
  /** Shift+クリック: 起点から同じ側の列の範囲を選ぶ */
  range?: boolean
}

/** 行をクリックしたときの、選択の更新 */
export function selectRow(
  state: RowSelection,
  lines: readonly JournalEditorLine[],
  key: number,
  modifiers: SelectRowModifiers,
): RowSelection {
  if (modifiers.range && state.anchor !== null) {
    const target = lines.find((l) => l.key === key)
    const from = lines.find((l) => l.key === state.anchor)
    if (target !== undefined && from !== undefined && target.line.side === from.line.side) {
      const sameSide = lines.filter((l) => l.line.side === target.line.side)
      const a = sameSide.findIndex((l) => l.key === from.key)
      const b = sameSide.findIndex((l) => l.key === target.key)
      const range = sameSide.slice(Math.min(a, b), Math.max(a, b) + 1).map((l) => l.key)
      return { selected: new Set([...state.selected, ...range]), anchor: state.anchor }
    }
    return { selected: new Set([key]), anchor: key }
  }
  if (modifiers.additive) {
    const next = new Set(state.selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return { selected: next, anchor: key }
  }
  const alreadyOnly = state.selected.size === 1 && state.selected.has(key)
  return { selected: alreadyOnly ? new Set() : new Set([key]), anchor: key }
}

/** 選択した行を、画面上の並び(lines の順)でコピーする。確定済み明細のid(lineId)は持ち込まない */
export function copyRows(lines: readonly JournalEditorLine[], selected: ReadonlySet<number>): JournalEntryFormLine[] {
  return lines
    .filter((l) => selected.has(l.key))
    .map(({ line }) => {
      const { lineId: _lineId, ...rest } = line
      return rest
    })
}

export interface DeleteRowsResult {
  lines: readonly JournalEditorLine[]
  /** 'min-rows': 借方・貸方のどちらかが0行になるため、止めた */
  blocked: 'min-rows' | null
}

/** 選択した行を消す。固定行は消さない。借方・貸方のどちらかを0行にする削除は止めて、何も消さない */
export function deleteRows(
  lines: readonly JournalEditorLine[],
  selected: ReadonlySet<number>,
  lockedKeys: readonly number[],
): DeleteRowsResult {
  const removing = new Set(lines.filter((l) => selected.has(l.key) && !lockedKeys.includes(l.key)).map((l) => l.key))
  if (removing.size === 0) return { lines, blocked: null }
  const remaining = lines.filter((l) => !removing.has(l.key))
  for (const side of ['debit', 'credit'] as const) {
    const had = lines.some((l) => l.line.side === side)
    if (had && !remaining.some((l) => l.line.side === side)) return { lines, blocked: 'min-rows' }
  }
  return { lines: remaining, blocked: null }
}

export interface PasteParams {
  lines: readonly JournalEditorLine[]
  selected: ReadonlySet<number>
  clip: readonly JournalEntryFormLine[]
  accountById: ReadonlyMap<number, Account>
  lockedKeys: readonly number[]
}

export interface PasteResult {
  lines: readonly JournalEditorLine[]
  /** 貼り付けのあとに選択する行のkey */
  selected: ReadonlySet<number>
}

/** 貼り付ける行を、貼り付け先の側と科目に合わせる。その科目で持てない取引先・精算バッチを外し、科目に既定の世帯メンバーがあればそれにする */
function fitPastedLine(
  clipLine: JournalEntryFormLine,
  side: JournalEntryFormLine['side'],
  lineId: number | undefined,
  accountById: ReadonlyMap<number, Account>,
): JournalEntryFormLine {
  const account = clipLine.accountId === null ? undefined : accountById.get(clipLine.accountId)
  const { lineId: _drop, ...rest } = clipLine
  return {
    ...rest,
    ...(lineId === undefined ? {} : { lineId }),
    side,
    counterpartyId: account !== undefined && isCounterpartyEligibleCategory(account.category) ? clipLine.counterpartyId : null,
    settlementBatchId: account !== undefined && isSettlementBatchTaggableAccount(account) ? (clipLine.settlementBatchId ?? null) : null,
    householdMemberId: account?.householdMemberId ?? clipLine.householdMemberId,
  }
}

const nextKey = (lines: readonly JournalEditorLine[]) => lines.reduce((max, l) => Math.max(max, l.key), 0) + 1

/** 最後の選択行の下に、その行と同じ側の新しい行として clip を足す */
function insertAfter(params: PasteParams, clip: readonly JournalEntryFormLine[], lines: readonly JournalEditorLine[]) {
  const selectedRows = lines.filter((l) => params.selected.has(l.key))
  const anchor = selectedRows[selectedRows.length - 1]
  let key = nextKey(lines)
  const added = clip.map((c): JournalEditorLine => ({ key: key++, line: fitPastedLine(c, anchor.line.side, undefined, params.accountById) }))
  const at = lines.findIndex((l) => l.key === anchor.key) + 1
  return { lines: [...lines.slice(0, at), ...added, ...lines.slice(at)], addedKeys: added.map((l) => l.key) }
}

/**
 * 上書き貼り付け(Ctrl+V)。選択した行を、コピーした行で上書きする。コピー元が借方でも貸方でも、貼り付け先の行の側になる。
 * コピーが1行なら選択した全行へ、複数行なら選択行へ順に上書きし、余りは最後の選択行の下に同じ側の行として足す。
 * 選択のほうが多いときは、余った選択行は変えない。固定行は上書きしない。選択・コピーがない、または選択が固定行だけなら何も変えない
 */
export function overwriteRows(params: PasteParams): PasteResult {
  const { lines, selected, clip, accountById, lockedKeys } = params
  const selectedRows = lines.filter((l) => selected.has(l.key))
  const targets = selectedRows.filter((l) => !lockedKeys.includes(l.key))
  if (clip.length === 0 || targets.length === 0) return { lines, selected }

  const overwritten = new Map<number, JournalEntryFormLine>()
  if (clip.length === 1) {
    for (const t of targets) overwritten.set(t.key, fitPastedLine(clip[0], t.line.side, t.line.lineId, accountById))
  } else {
    targets.forEach((t, i) => {
      if (clip[i] !== undefined) overwritten.set(t.key, fitPastedLine(clip[i], t.line.side, t.line.lineId, accountById))
    })
  }
  const replaced = lines.map((l) => (overwritten.has(l.key) ? { key: l.key, line: overwritten.get(l.key)! } : l))
  const keys = new Set(overwritten.keys())

  const extra = clip.length > 1 ? clip.slice(targets.length) : []
  if (extra.length === 0) return { lines: replaced, selected: keys }
  const inserted = insertAfter({ ...params, lines: replaced }, extra, replaced)
  inserted.addedKeys.forEach((k) => keys.add(k))
  return { lines: inserted.lines, selected: keys }
}

/** 下に挿入(Ctrl+Shift+V)。上書きせず、最後の選択行の下に、その行と同じ側の新しい行として clip を足す。足した行を選択する */
export function insertRows(params: PasteParams): PasteResult {
  if (params.clip.length === 0 || params.selected.size === 0 || !params.lines.some((l) => params.selected.has(l.key))) {
    return { lines: params.lines, selected: params.selected }
  }
  const inserted = insertAfter(params, params.clip, params.lines)
  return { lines: inserted.lines, selected: new Set(inserted.addedKeys) }
}
