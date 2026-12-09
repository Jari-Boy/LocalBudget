/**
 * 精算の仕訳の起票フォームのモデル(settleEntryForm、計画Issue #341)の単体テスト。
 * 精算タブの「+ 精算の仕訳を起票」で開くダイアログの、入力欄の初期値(精算バッチの行と、相手科目の行)と、
 * 入力内容から仕訳の保存用の入力を組み立てる処理を検証する。外部依存のない純粋関数のテスト。
 */
import { describe, expect, it } from 'vitest'
import type { Account } from '../../domain/account/Account'
import { createLineHouseholdMemberResolver } from '../../domain/journal/resolveLineHouseholdMemberId'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import type { JournalEditorValue } from '../journal-entry/JournalEntryEditor'
import { buildSettleEntryInitialValue, buildSettleEntryInput, SETTLEMENT_LINE_KEY } from './settleEntryForm'

const RECEIVABLE = 3
const PAYABLE = 4
const BANK = 2
const FOOD = 1

const accounts: Pick<Account, 'id' | 'householdMemberId'>[] = [
  { id: FOOD, householdMemberId: null },
  { id: BANK, householdMemberId: null },
  { id: RECEIVABLE, householdMemberId: null },
  { id: PAYABLE, householdMemberId: null },
]

const resolver = createLineHouseholdMemberResolver(accounts, 1)

const seed = {
  entryDate: '2026-12-09',
  memo: '沖縄旅行 精算',
  bookkeeperId: 1,
  settlementAccountId: RECEIVABLE,
  settlementSide: 'credit' as const,
  batchId: 7,
  targetMemberId: 2,
  amount: 12000,
  resolveLineHouseholdMemberId: resolver,
}

const params = {
  settlementAccountId: RECEIVABLE,
  batchId: 7,
  targetMemberId: 2,
  resolveLineHouseholdMemberId: resolver,
}

/** 初期値の相手科目の行に、科目と金額を入れた入力内容 */
function filled(overrides: Partial<{ counterAccountId: number; counterAmount: string; settlementAmount: string }> = {}): JournalEditorValue {
  const value = buildSettleEntryInitialValue(seed)
  return {
    ...value,
    lines: value.lines.map((l) =>
      l.key === SETTLEMENT_LINE_KEY
        ? { ...l, line: { ...l.line, amountInput: overrides.settlementAmount ?? l.line.amountInput } }
        : { ...l, line: { ...l.line, accountId: overrides.counterAccountId ?? BANK, amountInput: overrides.counterAmount ?? l.line.amountInput } },
    ),
  }
}

describe('buildSettleEntryInitialValue', () => {
  it('取引日・摘要・起票者を受け取った値で初期化し、コメントは空にする', () => {
    const value = buildSettleEntryInitialValue(seed)

    expect(value).toMatchObject({ entryDate: '2026-12-09', memo: '沖縄旅行 精算', householdMemberId: 1, comment: '' })
  })

  it('精算バッチの行は、残高の科目・精算バッチ・相手の世帯メンバー・残高の金額で、指定の側に置く', () => {
    const value = buildSettleEntryInitialValue(seed)

    const settlement = value.lines.find((l) => l.key === SETTLEMENT_LINE_KEY)!.line
    expect(settlement).toMatchObject({
      accountId: RECEIVABLE,
      side: 'credit',
      settlementBatchId: 7,
      householdMemberId: 2,
      amountInput: '12000',
    })
  })

  it('相手科目の行は、反対の側に、科目は未選択・金額は残高・世帯メンバーは起票者で置く', () => {
    const value = buildSettleEntryInitialValue(seed)

    const counter = value.lines.find((l) => l.key !== SETTLEMENT_LINE_KEY)!.line
    expect(counter).toMatchObject({ accountId: null, side: 'debit', amountInput: '12000', householdMemberId: 1 })
  })

  it('精算バッチの行が借方(未払金を減らす向き)なら、相手科目の行は貸方に置く', () => {
    const value = buildSettleEntryInitialValue({ ...seed, settlementAccountId: PAYABLE, settlementSide: 'debit' })

    expect(value.lines.find((l) => l.key === SETTLEMENT_LINE_KEY)!.line.side).toBe('debit')
    expect(value.lines.find((l) => l.key !== SETTLEMENT_LINE_KEY)!.line.side).toBe('credit')
  })

  it('精算バッチの科目に既定の世帯メンバーがあれば、相手でなくその既定のメンバーにする(科目の既定 > 指定)', () => {
    const withDefault = createLineHouseholdMemberResolver([{ id: RECEIVABLE, householdMemberId: 3 }], 1)

    const value = buildSettleEntryInitialValue({ ...seed, resolveLineHouseholdMemberId: withDefault })

    expect(value.lines.find((l) => l.key === SETTLEMENT_LINE_KEY)!.line.householdMemberId).toBe(3)
  })
})

describe('buildSettleEntryInput', () => {
  it('入力が揃っていれば、起票者・取引日・摘要・コメントと、精算バッチのタグ付きの行を含む入力を返す', () => {
    const value = { ...filled(), comment: 'メモ' }

    const result = buildSettleEntryInput(value, params)

    expect(result).toEqual({
      ok: true,
      input: {
        entryDate: '2026-12-09',
        memo: '沖縄旅行 精算',
        comment: 'メモ',
        householdMemberId: 1,
        lines: [
          expect.objectContaining({ accountId: RECEIVABLE, side: 'credit', amount: 12000, settlementBatchId: 7, householdMemberId: 2 }),
          expect.objectContaining({ accountId: BANK, side: 'debit', amount: 12000, householdMemberId: 1 }),
        ],
      },
    })
  })

  it('摘要・コメントが空なら null にする', () => {
    const result = buildSettleEntryInput({ ...filled(), memo: '', comment: '' }, params)

    expect(result).toMatchObject({ ok: true, input: { memo: null, comment: null } })
  })

  it('精算バッチの行の金額も編集でき、貸借が合えば起票できる', () => {
    const result = buildSettleEntryInput(filled({ settlementAmount: '10000', counterAmount: '10000' }), params)

    expect(result).toMatchObject({ ok: true })
    if (result.ok) expect(result.input.lines[0]).toMatchObject({ accountId: RECEIVABLE, amount: 10000 })
  })

  it('精算バッチの行の科目・精算バッチ・世帯メンバーが書き換えられていても、固定値に戻す', () => {
    const value = filled()
    const tampered: JournalEditorValue = {
      ...value,
      lines: value.lines.map((l) =>
        l.key === SETTLEMENT_LINE_KEY ? { ...l, line: { ...l.line, accountId: FOOD, settlementBatchId: null, householdMemberId: 1 } } : l,
      ),
    }

    const result = buildSettleEntryInput(tampered, params)

    expect(result.ok && result.input.lines[0]).toMatchObject({ accountId: RECEIVABLE, settlementBatchId: 7, householdMemberId: 2 })
  })

  it('相手科目の行に複数の行を足して、取引先・プロジェクトつきで起票できる', () => {
    const value = filled({ counterAmount: '10000' })
    const extra = {
      key: 9,
      line: { accountId: FOOD, side: 'debit' as const, amountInput: '2000', projectId: 5, householdMemberId: 1, counterpartyId: 4 },
    }

    const result = buildSettleEntryInput({ ...value, lines: [...value.lines, extra] }, params)

    expect(result.ok && result.input.lines).toContainEqual(
      expect.objectContaining({ accountId: FOOD, side: 'debit', amount: 2000, projectId: 5, counterpartyId: 4 }),
    )
  })

  it('相手科目が未選択なら、未選択である旨のエラーを返す', () => {
    const result = buildSettleEntryInput(buildSettleEntryInitialValue(seed), params)

    expect(result).toEqual({ ok: false, error: '未選択の科目があります' })
  })

  it('金額が0以下の行があれば、エラーを返す', () => {
    const result = buildSettleEntryInput(filled({ counterAmount: '0' }), params)

    expect(result).toEqual({ ok: false, error: '金額には1以上の整数を入力してください。' })
  })

  it('貸借が一致しなければ、差額つきのエラーを返す', () => {
    const result = buildSettleEntryInput(filled({ counterAmount: '11500' }), params)

    expect(result).toEqual({ ok: false, error: `貸借が一致していません(差額 ${formatCurrency(500, 'JPY')})` })
  })
})
