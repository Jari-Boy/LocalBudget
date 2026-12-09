/**
 * 分析画面の条件(計画Issue #155)を、集計用の絞り込みへ変換する
 * 純粋関数(analysisConditionsModel)のテスト。
 * 条件バーの選択ツリーの値は、項目が「ID」、グループが「g:ID」、未選択が空文字。
 * - toStatementFilter: 世帯メンバー・プロジェクト・取引先・精算バッチを財務諸表の絞り込み(ID配列)にする。
 *   グループは配下(入れ子を含む)の項目のIDに展開する。精算バッチは「なし」(未割当)も選べる(計画Issue #339)
 * DOM・DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { toStatementFilter, type AnalysisConditionValues } from './analysisConditionsModel'

const none: AnalysisConditionValues = { member: '', project: '', counterparty: '', batch: '' }

const masters = {
  projects: [
    { id: 1, projectGroupId: 10 },
    { id: 2, projectGroupId: 11 },
    { id: 3, projectGroupId: null },
  ],
  projectGroups: [
    { id: 10, parentGroupId: null },
    { id: 11, parentGroupId: 10 },
  ],
  counterparties: [
    { id: 5, counterpartyGroupId: 20 },
    { id: 6, counterpartyGroupId: null },
  ],
  counterpartyGroups: [{ id: 20, parentGroupId: null }],
  settlementBatches: [
    { id: 31, settlementBatchGroupId: 40 },
    { id: 32, settlementBatchGroupId: 41 },
    { id: 33, settlementBatchGroupId: null },
  ],
  settlementBatchGroups: [
    { id: 40, parentGroupId: null },
    { id: 41, parentGroupId: 40 },
    { id: 42, parentGroupId: null },
  ],
}

describe('toStatementFilter', () => {
  it('何も選んでいなければ、絞り込みなし(空のオブジェクト)', () => {
    expect(toStatementFilter(none, masters)).toEqual({})
  })

  it('世帯メンバーの項目を選ぶと、そのIDだけで絞り込む', () => {
    expect(toStatementFilter({ ...none, member: '2' }, masters)).toEqual({ householdMemberIds: [2] })
  })

  it('プロジェクトの項目を選ぶと、そのIDで絞り込む', () => {
    expect(toStatementFilter({ ...none, project: '3' }, masters)).toEqual({ projectIds: [3] })
  })

  it('プロジェクトのグループを選ぶと、入れ子の配下を含むすべてのプロジェクトのIDに展開する', () => {
    const filter = toStatementFilter({ ...none, project: 'g:10' }, masters)
    expect([...(filter.projectIds ?? [])].sort()).toEqual([1, 2])
  })

  it('取引先のグループを選ぶと、配下の取引先のIDに展開する', () => {
    expect(toStatementFilter({ ...none, counterparty: 'g:20' }, masters)).toEqual({ counterpartyIds: [5] })
  })

  it('配下に項目がないグループを選ぶと、どの明細にも一致しない絞り込みになる(全件にはしない)', () => {
    const filter = toStatementFilter({ ...none, project: 'g:99' }, masters)
    expect(filter.projectIds).toEqual([])
  })

  it('精算バッチの項目を選ぶと、そのIDで絞り込む', () => {
    expect(toStatementFilter({ ...none, batch: '33' }, masters)).toEqual({ settlementBatchIds: [33] })
  })

  it('精算バッチの「なし」を選ぶと、未割当(null)で絞り込む', () => {
    expect(toStatementFilter({ ...none, batch: 'none' }, masters)).toEqual({ settlementBatchIds: [null] })
  })

  it('精算バッチのグループを選ぶと、入れ子の配下を含むすべてのバッチのIDに展開する', () => {
    const filter = toStatementFilter({ ...none, batch: 'g:40' }, masters)
    expect([...(filter.settlementBatchIds ?? [])].sort()).toEqual([31, 32])
  })

  it('配下にバッチがない精算バッチのグループを選ぶと、どの明細にも一致しない絞り込みになる', () => {
    expect(toStatementFilter({ ...none, batch: 'g:42' }, masters).settlementBatchIds).toEqual([])
  })

  it('複数の軸を選ぶと、すべて指定する', () => {
    const filter = toStatementFilter({ member: '1', project: '3', counterparty: '6', batch: '33' }, masters)
    expect(filter).toEqual({ householdMemberIds: [1], projectIds: [3], counterpartyIds: [6], settlementBatchIds: [33] })
  })
})
