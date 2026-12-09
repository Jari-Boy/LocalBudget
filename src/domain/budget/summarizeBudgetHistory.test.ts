/**
 * summarizeBudgetHistory(予算設定の参考値と一括設定の元、計画Issue #339 フェーズC)のユニットテスト。
 * 対象月より前の実績を、費用の科目ごとに「前月の実績」「直近3か月の平均」「直近12か月の平均」として求める。
 * 平均は、対象月の直前から数えた3か月・12か月のうち、最も古い仕訳の月以降の月だけで割る(記録が始まる前の月を
 * 0円の月として数えて、平均を低く見せない)。対象月とそれより先の月は数えない。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../account/Account'
import type { JournalEntry } from '../journal/JournalEntry'
import { summarizeBudgetHistory } from './summarizeBudgetHistory'

function account(id: number, name: string, category: Account['category'] = 'expense'): Account {
  return {
    id,
    category,
    name,
    isReconcilable: null,
    hasExternalStatement: null,
    isActive: true,
    isSystemManaged: false,
    autoBalanceAdjustment: true,
    householdMemberId: null,
    accountGroupId: null,
    sortOrder: id,
    createdAt: '',
    updatedAt: '',
  }
}

function entry(id: number, entryDate: string, accountId: number, side: 'debit' | 'credit', amount: number): JournalEntry {
  return {
    id,
    entryDate,
    memo: null,
    comment: null,
    currency: 'JPY',
    sourceType: 'manual',
    householdMemberId: 1,
    generatedFromRuleId: null,
    recurringDueDate: null,
    createdAt: '',
    updatedAt: '',
    lines: [
      {
        id: id * 10,
        journalEntryId: id,
        accountId,
        projectId: null,
        householdMemberId: 1,
        counterpartyId: null,
        settlementBatchId: null,
        side,
        amount,
        createdAt: '',
      },
    ],
  }
}

const food = account(1, '食費')
const supplies = account(2, '日用品')
const cash = account(9, '現金', 'asset')
const rowOf = (rows: ReturnType<typeof summarizeBudgetHistory>, id: number) => rows.find((r) => r.accountId === id)

describe('summarizeBudgetHistory', () => {
  it('前月の実績は、対象月の直前の月の借方−貸方で、対象月とそれより先の月は含めない', () => {
    const entries = [
      entry(1, '2026-06-10', 1, 'debit', 20000),
      entry(2, '2026-06-20', 1, 'credit', 500),
      entry(3, '2026-05-10', 1, 'debit', 9999),
      entry(4, '2026-07-05', 1, 'debit', 30000),
      entry(5, '2026-08-05', 1, 'debit', 40000),
    ]
    const rows = summarizeBudgetHistory([food], entries, '2026-07')
    expect(rowOf(rows, 1)?.previousActual).toBe(19500)
  })

  it('直近3か月の平均は、対象月の直前の3か月の合計を3で割る', () => {
    const entries = [
      entry(1, '2026-04-10', 1, 'debit', 30000),
      entry(2, '2026-05-10', 1, 'debit', 0 + 6000),
      entry(3, '2026-06-10', 1, 'debit', 9000),
      // 4か月前(3月)は直近3か月に入らない
      entry(4, '2026-03-10', 1, 'debit', 99999),
    ]
    expect(rowOf(summarizeBudgetHistory([food], entries, '2026-07'), 1)?.average3).toBe(15000)
  })

  it('直近12か月の平均は、対象月の直前の12か月の合計を12で割る', () => {
    const entries = [entry(1, '2025-07-10', 1, 'debit', 12000), entry(2, '2026-06-10', 1, 'debit', 24000), entry(3, '2025-06-10', 1, 'debit', 99999)]
    // 2025-07〜2026-06の12か月: 合計 36,000
    expect(rowOf(summarizeBudgetHistory([food], entries, '2026-07'), 1)?.average12).toBe(3000)
  })

  it('年をまたぐ月でも、直前の月を正しく数える(2月の前月は1月、3か月前は12月)', () => {
    const entries = [entry(1, '2025-11-10', 1, 'debit', 999), entry(2, '2025-12-10', 1, 'debit', 3000), entry(3, '2026-01-10', 1, 'debit', 6000)]
    const row = rowOf(summarizeBudgetHistory([food], entries, '2026-02'), 1)
    expect(row?.previousActual).toBe(6000)
    // 2025-11・12、2026-01の3か月 = 9,999 / 3
    expect(row?.average3).toBe(3333)
  })

  it('最も古い仕訳より前の月は、0円の月として数えず、記録のある月だけで割る', () => {
    // 他の科目の仕訳(日用品)が2026-06に始まる。2026-07の直近3か月・12か月は、2026-06の1か月だけで割る
    const entries = [entry(1, '2026-06-10', 2, 'debit', 100), entry(2, '2026-06-15', 1, 'debit', 9000)]
    const row = rowOf(summarizeBudgetHistory([food, supplies], entries, '2026-07'), 1)
    expect(row?.average3).toBe(9000)
    expect(row?.average12).toBe(9000)
  })

  it('割り切れない平均は、四捨五入した整数にする', () => {
    const entries = [entry(1, '2026-04-10', 1, 'debit', 10001)]
    expect(rowOf(summarizeBudgetHistory([food], entries, '2026-07'), 1)?.average3).toBe(3334)
  })

  it('仕訳が1件も無ければ、すべて0', () => {
    expect(summarizeBudgetHistory([food], [], '2026-07')).toEqual([{ accountId: 1, previousActual: 0, average3: 0, average12: 0 }])
  })

  it('対象月より前に仕訳が無い(最も古い仕訳が対象月以降)なら、平均は0', () => {
    const entries = [entry(1, '2026-07-05', 1, 'debit', 5000)]
    const row = rowOf(summarizeBudgetHistory([food], entries, '2026-07'), 1)
    expect(row).toMatchObject({ previousActual: 0, average3: 0, average12: 0 })
  })

  it('費用の科目だけを返し、貸方の取消が大きい科目の平均は負になる', () => {
    const entries = [entry(1, '2026-06-10', 9, 'debit', 5000), entry(2, '2026-06-12', 1, 'credit', 3000)]
    const rows = summarizeBudgetHistory([food, cash], entries, '2026-07')
    expect(rows.map((r) => r.accountId)).toEqual([1])
    expect(rows[0]).toMatchObject({ previousActual: -3000, average3: -3000 })
  })
})
