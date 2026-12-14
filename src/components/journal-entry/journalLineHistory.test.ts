/**
 * 行の編集履歴(journalLineHistory、計画Issue #397)の単体テスト。仕訳の行エディタの「元に戻す」「やり直す」の
 * 純粋な履歴の操作を検証する: (1)変更の前の行を積み、元に戻す・やり直すで行き来できる、
 * (2)新しい変更をするとやり直しは消える、(3)同じ種類(coalesce)の連続した変更は1操作にまとめる(金額の連続入力)、
 * (4)まとめる区切りを外す(別の欄に移る・別の操作)と、次の変更は新しい操作になる、(5)履歴の件数には上限がある。
 * 外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEditorLine } from './JournalEntryEditor'
import { breakCoalescing, emptyLineHistory, recordChange, redoLines, undoLines } from './journalLineHistory'

const rows = (...amounts: string[]): JournalEditorLine[] =>
  amounts.map((amountInput, i) => ({
    key: i + 1,
    line: { accountId: 1, side: 'debit', amountInput, projectId: null, householdMemberId: 1, counterpartyId: null },
  }))

describe('journalLineHistory', () => {
  it('変更の前の行を積み、元に戻すと前の行に、やり直すと変更後の行に戻る', () => {
    const a = rows('1')
    const b = rows('2')
    const history = recordChange(emptyLineHistory, a, null)
    const undone = undoLines(history, b)
    expect(undone?.lines).toBe(a)
    const redone = redoLines(undone!.history, a)
    expect(redone?.lines).toBe(b)
  })

  it('履歴が空のときは、元に戻す・やり直すは null を返す', () => {
    expect(undoLines(emptyLineHistory, rows('1'))).toBeNull()
    expect(redoLines(emptyLineHistory, rows('1'))).toBeNull()
  })

  it('元に戻したあとに新しい変更をすると、やり直しは消える', () => {
    const a = rows('1')
    const b = rows('2')
    const undone = undoLines(recordChange(emptyLineHistory, a, null), b)!
    const changed = recordChange(undone.history, a, null)
    expect(redoLines(changed, rows('3'))).toBeNull()
  })

  it('同じ種類の連続した変更は、1操作にまとめる(最初の変更の前の行だけを積む)', () => {
    const a = rows('1')
    let history = recordChange(emptyLineHistory, a, 'amount:1')
    history = recordChange(history, rows('12'), 'amount:1')
    history = recordChange(history, rows('123'), 'amount:1')
    expect(history.past).toHaveLength(1)
    expect(undoLines(history, rows('1234'))?.lines).toBe(a)
  })

  it('種類が違う変更は、別の操作になる。種類を null にした変更は、まとめない', () => {
    let history = recordChange(emptyLineHistory, rows('1'), 'amount:1')
    history = recordChange(history, rows('2'), 'amount:2')
    history = recordChange(history, rows('3'), null)
    history = recordChange(history, rows('4'), null)
    expect(history.past).toHaveLength(4)
  })

  it('まとめる区切りを外すと、同じ種類でも次の変更は新しい操作になる', () => {
    let history = recordChange(emptyLineHistory, rows('1'), 'amount:1')
    history = breakCoalescing(history)
    history = recordChange(history, rows('2'), 'amount:1')
    expect(history.past).toHaveLength(2)
  })

  it('履歴は上限(100件)を超えると、古いものから捨てる', () => {
    let history = emptyLineHistory
    for (let i = 0; i < 120; i++) history = recordChange(history, rows(String(i)), null)
    expect(history.past).toHaveLength(100)
    expect(history.past[0][0].line.amountInput).toBe('20')
  })
})
