/**
 * 明細取込画面の一覧のタブ分けとページ送り(計画Issue #263)の純粋関数。
 * 行は「新規」「似た取引」「重複」の3つのタブに分け(日付・金額を読めない行は行ではないので、4つ目のタブとして別に出す)、
 * 取り込み済みと完全一致して取り込まない行だけを「重複」に、似た取引がある行は独立した「似た取引」に出す(計画Issue #417で、
 * 「似た取引」を「新規」の中から独立したタブにした)。
 * 1ページに描く件数はタブごとに区切り、描画だけを分ける(状態・確定の対象は全件のまま)。DB・DOM非依存。
 */
import type { StatementImportReviewRecord } from '../../domain/statement-import/buildStatementImportReview'
import { rowGroup, rowStatus, type ImportRowState } from './importRowModel'

/** タブの内容(tabpanel)のid。タブの aria-controls と、内容側の id で共有する */
export const importTabPanelId = (key: ImportTabKey) => `import-tabpanel-${key}`

/** 行のあるタブ。「取り込まない行」のタブは行の一覧ではないので、ここには含めない */
export type RowTab = 'new' | 'similar' | 'duplicate'

/** タブの全種類(「取り込まない行」を含む) */
export type ImportTabKey = RowTab | 'unreadable'

/**
 * 1ページに描く行の数(タブごと)。400件規模でも操作が重くならない件数として実測して決める(計画Issue #263)。
 * 値の根拠は docs/decisions/2026-11-23-01.md の同Issueの項に書く。100件では描画が重いと実機で分かったため50件に下げた(計画Issue #266)。
 */
export const IMPORT_PAGE_SIZE = 50

type RowRecord = Pick<StatementImportReviewRecord, 'isExactDuplicate' | 'approximateCandidates'>

/**
 * 行が出るタブ。取り込み済みと完全一致して取り込まない行(ステータスが「重複」)は「重複」、似た取引がある行は「似た取引」、
 * それ以外は「新規」。「取り込む」を選んだ重複の行は「新規」に移る。似た取引を「保存しない」にした行も、選び直せるよう「似た取引」に残す。
 */
export function tabOfRow(record: RowRecord, state: ImportRowState): RowTab {
  if (rowStatus(record, state) === 'duplicate') return 'duplicate'
  return rowGroup(record) === 'similar' ? 'similar' : 'new'
}

/**
 * 行の番号をタブに振り分け、タブの中の並びを決める。どのタブも`compare`(並び替えの比較。同じなら取り込んだ順)で並べる。
 * indicesには、確定済みを除いた表示対象の行の番号を渡す。
 */
export function buildTabIndices(
  indices: readonly number[],
  records: readonly RowRecord[],
  rows: readonly ImportRowState[],
  compare: (a: number, b: number) => number,
): Record<RowTab, number[]> {
  const tabs: Record<RowTab, number[]> = { new: [], similar: [], duplicate: [] }
  for (const i of indices) tabs[tabOfRow(records[i], rows[i])].push(i)
  tabs.new.sort(compare)
  tabs.similar.sort(compare)
  tabs.duplicate.sort(compare)
  return tabs
}

export interface TabSummary {
  newCount: number
  /** 「似た取引」タブの行の数(「保存しない」にした行を含む) */
  similarTabCount: number
  duplicateCount: number
  /** 「似た取引」タブの、「保存しない」にしていない行の数(確認が要る行) */
  similarCount: number
  /** 「新規」タブにある、未入力(相手科目などが決まっていない=ステータスが「要確認」)の行の数 */
  uncheckedCount: number
  /** 「似た取引」タブにある、未入力・置き換え先が未選択の行の数 */
  similarUncheckedCount: number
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
  const summary: TabSummary = {
    newCount: 0,
    similarTabCount: 0,
    duplicateCount: 0,
    similarCount: 0,
    uncheckedCount: 0,
    similarUncheckedCount: 0,
  }
  for (const i of indices) {
    const status = rowStatus(records[i], rows[i])
    const tab = tabOfRow(records[i], rows[i])
    if (tab === 'duplicate') {
      summary.duplicateCount++
    } else if (tab === 'similar') {
      summary.similarTabCount++
      if (status !== 'skipped') summary.similarCount++
      if (status === 'check') summary.similarUncheckedCount++
    } else {
      summary.newCount++
      if (status === 'check') summary.uncheckedCount++
    }
  }
  return summary
}
