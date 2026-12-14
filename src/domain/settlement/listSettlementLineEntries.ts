import type { Account } from '../account/Account'
import { isExpenseSplitEntry } from '../expense-splitting/isExpenseSplitEntry'
import type { JournalEntry, JournalLine, JournalLineSide } from '../journal/JournalEntry'
import type { JournalEntryFilter, JournalEntryFilterContext } from '../journal/JournalEntryFilter'
import { filterJournalEntries } from '../journal/filterJournalEntries'
import type { SettlementTarget } from '../settlement-batch/SettlementTarget'

/**
 * 精算タブの候補の行の種類(計画Issue #342)。
 * - target: 選んだ残高の科目・貸借・世帯メンバーに合う、未割当の行。そのまま選べる
 * - convertible: 同じ貸借・世帯メンバーで、科目を選んだ残高の科目(未払金/未収金(精算バッチ))に変えれば紐づけられる行。選べる
 * - reference: 選べない行(判断の手がかりとして表に残す)
 */
export type SettlementLineKind = 'target' | 'convertible' | 'reference'

export interface SettlementLine {
  line: JournalLine
  kind: SettlementLineKind
}

export interface SettlementLineEntry {
  entry: JournalEntry
  /** 仕訳の全行(元の並びのまま)。1行以上は選べる行(target・convertible)を含む */
  lines: SettlementLine[]
}

/** 候補の固定条件。選んだ残高(方向)の一時勘定の科目・貸借・対象者 */
export interface SettlementLineCriteria {
  /** 未収金(精算バッチ)または未払金(精算バッチ)の科目id */
  accountId: number
  side: JournalLineSide
  target: SettlementTarget
}

/** 候補に重ねる検索条件。filterJournalEntriesと同じ条件・マスタを受け取る */
export interface SettlementLineSearch {
  filter: JournalEntryFilter
  accounts: readonly Account[]
  context?: JournalEntryFilterContext
}

/**
 * 科目を精算バッチの一時勘定へ変えられる科目か。費用・収益の科目(取込で相手科目が未分類の行を含む)だけを対象にする。
 * 資産・負債・純資産の行は、口座(現金・預金)やカードの未払金などの実際の入出金・残高の記録で、変えると
 * 残高が崩れるため対象にしない。システム管理科目(雑収入・残高調整など)も変えない。
 */
function isConvertibleAccount(account: Account | undefined): boolean {
  if (account === undefined || account.isSystemManaged) return false
  return account.category === 'expense' || account.category === 'revenue'
}

/**
 * 精算タブの候補を、仕訳の明細行単位で分類して返す(計画Issue #342)。以前の候補(findUnassignedAdvanceEntriesForTarget)は
 * 選んだ残高の科目の行(target)だけだったが、科目が未分類の取込の行や費用の行は、先に仕訳画面で科目を直さないと
 * 精算に使えなかった。ここでは、同じ貸借・世帯メンバーの行を、科目を変えて選べる行(convertible)として返し、
 * 仕訳の全行を表に出せるようにする。
 *
 * 割勘仕訳(割った元の行との対応を持つ)と自動調整仕訳の行は、変更の対象にしない。ほかのバッチが付いた行も変えない。
 * 仕訳は取引日の降順=新しい順(同日は仕訳idの降順)で返し、選べる行がない仕訳は返さない。検索条件(search)は仕訳全体で判定する
 * (行単位の固定条件とは別に、先に仕訳を絞り込む)。DBアクセスなしの純粋関数。
 */
export function listSettlementLineEntries(
  entries: readonly JournalEntry[],
  accounts: readonly Account[],
  criteria: SettlementLineCriteria,
  search?: SettlementLineSearch,
): SettlementLineEntry[] {
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  const searched = search ? filterJournalEntries(entries, search.accounts, search.filter, search.context) : entries

  const result: SettlementLineEntry[] = []
  for (const entry of searched) {
    const editable = !isExpenseSplitEntry(entry) && entry.sourceType !== 'auto_balance_adjustment'
    const lines: SettlementLine[] = entry.lines.map((line) => {
      const sameSideAndMember =
        line.side === criteria.side &&
        line.householdMemberId === criteria.target.householdMemberId &&
        line.settlementBatchId === null
      if (!sameSideAndMember) return { line, kind: 'reference' }
      if (line.accountId === criteria.accountId) return { line, kind: 'target' }
      return { line, kind: editable && isConvertibleAccount(accountById.get(line.accountId)) ? 'convertible' : 'reference' }
    })
    if (lines.some((l) => l.kind !== 'reference')) result.push({ entry, lines })
  }

  // 新しい順(同じ日は後から登録した仕訳が上)。割勘タブの初期の並びと揃える
  return result.sort((a, b) => b.entry.entryDate.localeCompare(a.entry.entryDate) || b.entry.id - a.entry.id)
}
