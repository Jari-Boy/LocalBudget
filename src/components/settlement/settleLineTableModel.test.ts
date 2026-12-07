/**
 * settleLineTableModel(精算タブの候補表の行の組み立て、計画Issue #342)のユニットテスト。
 * 割勘タブの候補表(splitLineTableModel)と同じく、仕訳の行を借方・貸方に分けて行番号で対応づけ、
 * 仕訳の先頭の行だけ日付・摘要を出す。選べる行(対象・変更して選べる)のidを側ごとに集める。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import type { SettlementLine, SettlementLineEntry } from '../../domain/settlement/listSettlementLineEntries'
import { buildSettleLineTableRows, selectableSettleLineIds } from './settleLineTableModel'

function item(id: number, side: 'debit' | 'credit', kind: SettlementLine['kind']): SettlementLine {
  return { line: { id, side } as JournalLine, kind }
}

const entry = { id: 1 } as JournalEntry
const items: SettlementLineEntry[] = [
  {
    entry,
    lines: [item(1, 'debit', 'target'), item(2, 'debit', 'convertible'), item(3, 'credit', 'reference')],
  },
  { entry: { id: 2 } as JournalEntry, lines: [item(4, 'credit', 'target')] },
]

describe('buildSettleLineTableRows', () => {
  it('借方・貸方の行を行番号で対応づけ、足りない側は空欄にする。仕訳の先頭の行だけ isFirst になる', () => {
    const rows = buildSettleLineTableRows(items)

    expect(rows.map((r) => [r.entry.id, r.isFirst, r.debit?.line.id ?? null, r.credit?.line.id ?? null])).toEqual([
      [1, true, 1, 3],
      [1, false, 2, null],
      [2, true, null, 4],
    ])
  })
})

describe('selectableSettleLineIds', () => {
  it('選べる行(対象・変更して選べる)のidを、仕訳の並びのまま返す。参考の行は含めない', () => {
    expect(selectableSettleLineIds(items)).toEqual([1, 2, 4])
  })

  it('側を指定すると、その側の選べる行だけを返す', () => {
    expect(selectableSettleLineIds(items, 'debit')).toEqual([1, 2])
    expect(selectableSettleLineIds(items, 'credit')).toEqual([4])
  })
})
