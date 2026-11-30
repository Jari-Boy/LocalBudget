/**
 * 明細取込画面の一覧のタブ分けとページ送り(計画Issue #263)の純粋関数。
 * 行は「新規」「重複」の2つのタブに分け(日付・金額を読めない行は行ではないので、3つ目のタブとして別に出す)、
 * 取り込み済みと完全一致して取り込まない行だけを「重複」に出す。似た取引の行は「新規」の中に並べ、先頭に寄せる。
 * 1ページに描く件数はタブごとに区切り、描画だけを分ける(状態・確定の対象は全件のまま)。DB・DOM非依存。
 */
import type { StatementImportReviewRecord } from '../../domain/statement-import/buildStatementImportReview'
import { rowGroup, rowStatus, type ImportRowState } from './importRowModel'

/** タブの内容(tabpanel)のid。タブの aria-controls と、内容側の id で共有する */
export const importTabPanelId = (key: ImportTabKey) => `import-tabpanel-${key}`

/** 行のあるタブ。「取り込まない行」のタブは行の一覧ではないので、ここには含めない */
export type RowTab = 'new' | 'duplicate'

/** タブの全種類(「取り込まない行」を含む) */
export type ImportTabKey = RowTab | 'unreadable'

/**
 * 1ページに描く行の数(タブごと)。400件規模でも操作が重くならない件数として実測して決める(計画Issue #263)。
 * 値の根拠は docs/decisions/2026-11-23-01.md の同Issueの項に書く。100件では描画が重いと実機で分かったため50件に下げた(計画Issue #266)。
 */
export const IMPORT_PAGE_SIZE = 50

type RowRecord = Pick<StatementImportReviewRecord, 'isExactDuplicate' | 'approximateCandidates'>

/**
 * 行が出るタブ。取り込み済みと完全一致して取り込まない行(ステータスが「重複」)だけ「重複」、それ以外は「新規」。
 * 「取り込む」を選んだ重複の行は「新規」に移る。似た取引を「保存しない」にした行も、選び直せるよう「新規」に残す。
 */
export function tabOfRow(record: RowRecord, state: ImportRowState): RowTab {
  return rowStatus(record, state) === 'duplicate' ? 'duplicate' : 'new'
}

/**
 * 「新規」タブの中の並びの優先度。似た取引の行(0)を先頭に寄せ、ページが分かれても判断が必要な行が1ページ目に出るようにする。
 * ほかの行(「取り込む」を選んだ重複の行を含む)は後ろ(1)。取り込んだ内容で決まり、入力しても動かない。
 */
export function newTabRank(record: RowRecord): 0 | 1 {
  return rowGroup(record) === 'similar' ? 0 : 1
}

/**
 * 行の番号をタブに振り分け、タブの中の並びを決める。「新規」は似た取引の行(newTabRank=0)が先頭で、
 * 同じ優先度の中は`compare`(並び替えの比較。同じなら取り込んだ順)で並べる。「重複」は`compare`だけで並べる。
 * indicesには、確定済みを除いた表示対象の行の番号を渡す。
 */
export function buildTabIndices(
  indices: readonly number[],
  records: readonly RowRecord[],
  rows: readonly ImportRowState[],
  compare: (a: number, b: number) => number,
): Record<RowTab, number[]> {
  const tabs: Record<RowTab, number[]> = { new: [], duplicate: [] }
  for (const i of indices) tabs[tabOfRow(records[i], rows[i])].push(i)
  tabs.new.sort((a, b) => newTabRank(records[a]) - newTabRank(records[b]) || compare(a, b))
  tabs.duplicate.sort(compare)
  return tabs
}

export interface TabSummary {
  newCount: number
  duplicateCount: number
  /** 「新規」タブにある、似た取引の行の数(「保存しない」にした行は数えない) */
  similarCount: number
  /** 「新規」タブにある、未入力(相手科目などが決まっていない=ステータスが「要確認」)の行の数 */
  uncheckedCount: number
}

/**
 * タブの見出しに出す件数と状態。indicesには、確定済みを除いた表示対象の行の番号を渡す。
 * ほかのタブの行は見えないので、見出しに件数と状態を出して、確認の漏れに気づけるようにする。
 */
export function summarizeTabs(
  indices: readonly number[],
  records: readonly RowRecord[],
  rows: readonly ImportRowState[],
): TabSummary {
  const summary: TabSummary = { newCount: 0, duplicateCount: 0, similarCount: 0, uncheckedCount: 0 }
  for (const i of indices) {
    const status = rowStatus(records[i], rows[i])
    if (status === 'duplicate') {
      summary.duplicateCount++
      continue
    }
    summary.newCount++
    if (status === 'skipped') continue
    if (rowGroup(records[i]) === 'similar') summary.similarCount++
    if (status === 'check') summary.uncheckedCount++
  }
  return summary
}
