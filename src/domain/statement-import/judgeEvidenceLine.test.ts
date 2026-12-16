/**
 * judgeEvidenceLine(取込した明細の、いまの仕訳との比較。計画Issue #417、docs/domain/statement-import.md 1.10)のユニットテスト。
 * 証憑の行を、いまの仕訳と比べて「取込時のまま」「取込後に仕訳を編集」「仕訳は削除済み」に分けることと、
 * 判定は取込先の科目の行の日付と金額だけで行うこと(相手科目・摘要の編集は「編集」とみなさない)、
 * 相手科目が複数に分かれる仕訳でも「取込時のまま」になること、現在の相手科目を金額つきで返すことを検証する。
 * DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalLine } from '../journal/JournalEntry'
import { judgeEvidenceLine } from './judgeEvidenceLine'

const CARD = 10
const FOOD = 20
const DAILY = 21
const CLOTHES = 22

function line(accountId: number, side: 'debit' | 'credit', amount: number): JournalLine {
  return { id: 0, journalEntryId: 1, accountId, projectId: null, householdMemberId: 1, counterpartyId: null, settlementBatchId: null, side, amount, createdAt: '' }
}

function entry(entryDate: string, lines: JournalLine[]): Pick<JournalEntry, 'entryDate' | 'lines'> {
  return { entryDate, lines }
}

// 負債(クレジットカード)の科目は、貸方が増える向き。買い物は「残高が増える」ので正
const imported = { entryDate: '2026-11-28', amount: 1240 }

describe('judgeEvidenceLine', () => {
  it('仕訳が無い(削除・置き換えで参照が外れた)行は「仕訳は削除済み」', () => {
    expect(judgeEvidenceLine({ line: imported, entry: null, targetAccountId: CARD, targetAccountCategory: 'liability' })).toEqual({
      status: 'deleted',
      counterLines: [],
      isSplit: false,
    })
  })

  it('取込先の科目の行の日付と金額が取込時と同じなら「取込時のまま」で、相手科目を金額つきで返す', () => {
    const result = judgeEvidenceLine({
      line: imported,
      entry: entry('2026-11-28', [line(FOOD, 'debit', 1240), line(CARD, 'credit', 1240)]),
      targetAccountId: CARD,
      targetAccountCategory: 'liability',
    })
    expect(result).toEqual({ status: 'unchanged', counterLines: [{ accountId: FOOD, amount: 1240 }], isSplit: false })
  })

  it('相手科目だけを付け替えても、取込時のままとみなす(判定は日付と金額だけ)', () => {
    const result = judgeEvidenceLine({
      line: imported,
      entry: entry('2026-11-28', [line(DAILY, 'debit', 1240), line(CARD, 'credit', 1240)]),
      targetAccountId: CARD,
      targetAccountCategory: 'liability',
    })
    expect(result.status).toBe('unchanged')
    expect(result.counterLines).toEqual([{ accountId: DAILY, amount: 1240 }])
  })

  it('日付を変えたら「取込後に仕訳を編集」', () => {
    expect(
      judgeEvidenceLine({
        line: imported,
        entry: entry('2026-11-29', [line(FOOD, 'debit', 1240), line(CARD, 'credit', 1240)]),
        targetAccountId: CARD,
        targetAccountCategory: 'liability',
      }).status,
    ).toBe('edited')
  })

  it('取込先の科目の金額を変えたら「取込後に仕訳を編集」', () => {
    expect(
      judgeEvidenceLine({
        line: imported,
        entry: entry('2026-11-28', [line(FOOD, 'debit', 1000), line(CARD, 'credit', 1000)]),
        targetAccountId: CARD,
        targetAccountCategory: 'liability',
      }).status,
    ).toBe('edited')
  })

  it('相手科目が分割された仕訳は、取込先の科目の金額が同じなら「取込時のまま」で、分割していると分かる', () => {
    const result = judgeEvidenceLine({
      line: { entryDate: '2026-11-30', amount: 5990 },
      entry: entry('2026-11-30', [line(CLOTHES, 'debit', 4000), line(DAILY, 'debit', 1990), line(CARD, 'credit', 5990)]),
      targetAccountId: CARD,
      targetAccountCategory: 'liability',
    })
    expect(result).toEqual({
      status: 'unchanged',
      counterLines: [
        { accountId: CLOTHES, amount: 4000 },
        { accountId: DAILY, amount: 1990 },
      ],
      isSplit: true,
    })
  })

  it('取込先の科目が同じ仕訳に複数行あるときは、同じ向きの金額を合算して比べる', () => {
    expect(
      judgeEvidenceLine({
        line: imported,
        entry: entry('2026-11-28', [line(FOOD, 'debit', 1240), line(CARD, 'credit', 700), line(CARD, 'credit', 540)]),
        targetAccountId: CARD,
        targetAccountCategory: 'liability',
      }).status,
    ).toBe('unchanged')
  })

  it('資産の科目(口座)は、借方が増える向き。入金(正)も出金(負)も、取込時の符号で比べる', () => {
    expect(
      judgeEvidenceLine({
        line: { entryDate: '2026-11-27', amount: 320000 },
        entry: entry('2026-11-27', [line(100, 'debit', 320000), line(200, 'credit', 320000)]),
        targetAccountId: 100,
        targetAccountCategory: 'asset',
      }).status,
    ).toBe('unchanged')
    expect(
      judgeEvidenceLine({
        line: { entryDate: '2026-11-27', amount: -500 },
        entry: entry('2026-11-27', [line(300, 'debit', 500), line(100, 'credit', 500)]),
        targetAccountId: 100,
        targetAccountCategory: 'asset',
      }).status,
    ).toBe('unchanged')
  })

  it('取込先の科目の行が、仕訳から無くなっていたら「取込後に仕訳を編集」', () => {
    expect(
      judgeEvidenceLine({
        line: imported,
        entry: entry('2026-11-28', [line(FOOD, 'debit', 1240), line(DAILY, 'credit', 1240)]),
        targetAccountId: CARD,
        targetAccountCategory: 'liability',
      }).status,
    ).toBe('edited')
  })
})
