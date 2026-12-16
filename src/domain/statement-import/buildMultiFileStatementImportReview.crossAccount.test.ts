/**
 * 科目をまたぐ重複の検知(計画Issue #417)向けのbuildMultiFileStatementImportReviewのユニットテスト。
 * 別の取込先の科目に取込済みの外部取引ID(crossAccountExternalIds)と一致する行が、「別の科目で取込済み」として
 * isExactDuplicate(既定では取り込まない)になり、isCrossAccountDuplicate で、同じ科目での取込済みと見分けられることを検証する。
 * 取込済み(同じ科目)との判定・ファイル間の重複・確定版候補は、既存の buildMultiFileStatementImportReview.test.ts が検証する。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { buildMultiFileStatementImportReview } from './buildMultiFileStatementImportReview'
import { resolveExternalIds } from './resolveExternalIds'
import type { ImportMappingDefinition } from './ImportMappingDefinition'

function definition(): ImportMappingDefinition {
  return {
    id: 1,
    accountIds: [10],
    formatGroupId: 'test-card',
    isSettled: null,
    label: 'テストカード',
    encoding: 'utf-8',
    delimiter: ',',
    headerRowCount: 1,
    dateColumn: '日付',
    dateFormat: 'YYYY/MM/DD',
    descriptionColumn: '摘要',
    amountMode: 'single_signed',
    amountColumn: '金額',
    debitColumn: null,
    creditColumn: null,
    balanceColumn: null,
    externalIdColumn: null,
    invertAmountSign: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const rows = [['日付', '摘要', '金額'], ['2025/10/01', 'A', '-100'], ['2025/10/02', 'B', '-200']]
const OPTIONS = { maxDateDiffDays: 3, maxAmountDiffRate: 0.03 }

function build(params: { existingExternalIds?: ReadonlySet<string>; crossAccountExternalIds?: ReadonlySet<string> }) {
  return buildMultiFileStatementImportReview({
    files: [{ fileName: 'a.csv', rows }],
    definition: definition(),
    existingExternalIds: params.existingExternalIds ?? new Set(),
    crossAccountExternalIds: params.crossAccountExternalIds,
    existingTransactions: [],
    approximateDuplicateOptions: OPTIONS,
  })
}

/** 先頭の行(A)の外部取引ID */
function idOfA(): string {
  return build({}).records[0].externalId
}

describe('科目をまたぐ重複(別の科目で取込済み)', () => {
  it('別の科目に取込済みの外部取引IDと一致する行だけが、取り込まない既定の重複になり、別の科目で取込済みと分かる', () => {
    const result = build({ crossAccountExternalIds: new Set([idOfA()]) })

    expect(result.records.map((r) => [r.record.description, r.isExactDuplicate, r.isCrossAccountDuplicate])).toEqual([
      ['A', true, true],
      ['B', false, false],
    ])
  })

  it('指定しなければ、どの行も別の科目で取込済みにならない', () => {
    expect(build({}).records.map((r) => r.isCrossAccountDuplicate)).toEqual([false, false])
  })

  it('同じ科目にも取込済みの行は、同じ科目での取込済みを優先し、別の科目で取込済みとは数えない', () => {
    const id = idOfA()
    const result = build({ existingExternalIds: new Set([id]), crossAccountExternalIds: new Set([id]) })

    expect(result.records[0]).toMatchObject({ isExactDuplicate: true, isCrossAccountDuplicate: false })
  })

  it('別の科目で取込済みの行も、取り込むと選べるよう外部取引IDは変えない(UNIQUEは科目ごとなので当たらない)', () => {
    const [id] = resolveExternalIds([{ entryDate: '2025-10-01', description: 'A', amount: -100, balanceAfter: null, externalId: null, isSettled: null }])
    const result = build({ crossAccountExternalIds: new Set([id]) })

    expect(result.records[0].externalId).toBe(id)
  })
})
