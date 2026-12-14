/**
 * deriveEntryFromExisting / checkEntryReversible / describeDeriveWarnings の単体テスト(計画Issue #385)。
 * 確定済みの仕訳から「同じ内容で起票(金額あり・なし)」「打ち消す仕訳を起票(相殺)」の新規仕訳フォームの
 * 初期値を作る純粋関数を検証する。コピーの日付は今日、相殺の日付は元の仕訳と同じ。相殺は借方・貸方を入れ替えた
 * 同額で、摘要は「(相殺)元の摘要」。行のid・取込の記録・割勘の記録などは引き継がない。
 * 無効な科目・取引先・プロジェクト・世帯メンバー・クローズ済みの精算バッチは、不正な値を入れず空にして警告する。
 * 割勘・精算・初期残高・残高調整の仕訳は相殺できない。DB・DOM非依存。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry, JournalLine } from '../../domain/journal/JournalEntry'
import {
  checkEntryReversible,
  deriveEntryFromExisting,
  describeDeriveWarnings,
} from './deriveEntryFromExisting'

const line = (overrides: Partial<JournalLine> & Pick<JournalLine, 'id' | 'side' | 'accountId' | 'amount'>): JournalLine => ({
  journalEntryId: 1,
  projectId: null,
  householdMemberId: 10,
  counterpartyId: null,
  settlementBatchId: null,
  createdAt: '',
  ...overrides,
})

const entry = (overrides: Partial<JournalEntry> = {}): JournalEntry => ({
  id: 1,
  entryDate: '2026-12-10',
  memo: 'スーパー',
  comment: 'まとめ買い',
  currency: 'JPY',
  sourceType: 'manual',
  householdMemberId: 10,
  generatedFromRuleId: null,
  recurringDueDate: null,
  createdAt: '',
  updatedAt: '',
  lines: [
    line({ id: 11, side: 'debit', accountId: 1, amount: 3200, counterpartyId: 1, projectId: 1 }),
    line({ id: 12, side: 'credit', accountId: 2, amount: 3200 }),
  ],
  ...overrides,
})

const master = {
  accounts: [
    { id: 1, name: '食費', category: 'expense' as const, isActive: true },
    { id: 2, name: '現金', category: 'asset' as const, isActive: true },
    { id: 3, name: '旧費用', category: 'expense' as const, isActive: false },
    { id: 4, name: '未収金', category: 'asset' as const, isActive: true },
  ],
  members: [
    { id: 10, name: '自分', isActive: true },
    { id: 20, name: '配偶者', isActive: true },
    { id: 30, name: '旧メンバー', isActive: false },
  ],
  projects: [
    { id: 1, name: '旅行', isActive: true },
    { id: 2, name: '旧旅行', isActive: false },
  ],
  counterparties: [
    { id: 1, name: 'ローソン', isActive: true },
    { id: 2, name: '閉店した店', isActive: false },
  ],
  batches: [
    { id: 1, name: '12月分', isActive: true },
    { id: 2, name: '11月分', isActive: false },
  ],
}

const derive = (e: JournalEntry, mode: 'copy' | 'copyWithoutAmount' | 'copyLinked' | 'reverse') =>
  deriveEntryFromExisting({ entry: e, mode, today: '2026-12-14', ...master })

describe('deriveEntryFromExisting: コピー(金額あり)', () => {
  it('日付は今日、摘要・コメント・起票者・明細行(科目・貸借・金額・プロジェクト・取引先・世帯メンバー)を引き継ぐ', () => {
    const result = derive(entry(), 'copy')
    expect(result.entryDate).toBe('2026-12-14')
    expect(result.memo).toBe('スーパー')
    expect(result.comment).toBe('まとめ買い')
    expect(result.householdMemberId).toBe(10)
    expect(result.lines).toEqual([
      { accountId: 1, side: 'debit', amountInput: '3200', projectId: 1, householdMemberId: 10, counterpartyId: 1, settlementBatchId: null },
      { accountId: 2, side: 'credit', amountInput: '3200', projectId: null, householdMemberId: 10, counterpartyId: null, settlementBatchId: null },
    ])
    expect(result.warnings).toEqual([])
  })

  it('明細行のid(lineId)は引き継がない(新しい仕訳の行になるため)', () => {
    const result = derive(entry(), 'copy')
    expect(result.lines.every((l) => l.lineId === undefined)).toBe(true)
  })

  it('摘要・コメントが無い仕訳は空文字で展開する', () => {
    const result = derive(entry({ memo: null, comment: null }), 'copy')
    expect(result.memo).toBe('')
    expect(result.comment).toBe('')
  })

  it('取込・定期仕訳・割勘の仕訳でも、内容だけを引き継ぐ(生成元などは新しい仕訳に持ち込まない)', () => {
    const result = derive(entry({ sourceType: 'external_import', generatedFromRuleId: 5, recurringDueDate: '2026-12-01' }), 'copy')
    expect(result).not.toHaveProperty('sourceType')
    expect(result).not.toHaveProperty('generatedFromRuleId')
    expect(result.lines).toHaveLength(2)
  })
})

describe('deriveEntryFromExisting: 関連仕訳として起票(元の内容をコピー)', () => {
  it('展開する内容はコピー(金額あり)と同じ(日付は今日・摘要・金額・貸借もそのまま)。関連付けは保存時に画面が行う', () => {
    expect(derive(entry(), 'copyLinked')).toEqual(derive(entry(), 'copy'))
  })
})

describe('deriveEntryFromExisting: コピー(金額なし)', () => {
  it('金額欄だけを空にし、それ以外はコピー(金額あり)と同じ', () => {
    const withAmount = derive(entry(), 'copy')
    const withoutAmount = derive(entry(), 'copyWithoutAmount')
    expect(withoutAmount.lines.map((l) => l.amountInput)).toEqual(['', ''])
    expect(withoutAmount.lines.map((l) => ({ ...l, amountInput: '' }))).toEqual(
      withAmount.lines.map((l) => ({ ...l, amountInput: '' })),
    )
    expect(withoutAmount.entryDate).toBe('2026-12-14')
    expect(withoutAmount.memo).toBe(withAmount.memo)
  })
})

describe('deriveEntryFromExisting: 相殺', () => {
  it('借方・貸方を入れ替えた同額の仕訳になり、日付は元の仕訳と同じ', () => {
    const result = derive(entry(), 'reverse')
    expect(result.entryDate).toBe('2026-12-10')
    expect(result.lines.map((l) => [l.accountId, l.side, l.amountInput])).toEqual([
      [1, 'credit', '3200'],
      [2, 'debit', '3200'],
    ])
  })

  it('摘要は「(相殺)元の摘要」で、コメントは空にする', () => {
    const result = derive(entry(), 'reverse')
    expect(result.memo).toBe('(相殺)スーパー')
    expect(result.comment).toBe('')
  })

  it('元の摘要が無いときの摘要は「(相殺)」だけになる', () => {
    expect(derive(entry({ memo: null }), 'reverse').memo).toBe('(相殺)')
  })

  it('世帯メンバー・プロジェクト・取引先は元の行のものを引き継ぐ', () => {
    const result = derive(
      entry({
        lines: [
          line({ id: 11, side: 'debit', accountId: 1, amount: 100, counterpartyId: 1, projectId: 1, householdMemberId: 20 }),
          line({ id: 12, side: 'credit', accountId: 2, amount: 100, householdMemberId: 10 }),
        ],
      }),
      'reverse',
    )
    expect(result.lines[0]).toMatchObject({ projectId: 1, counterpartyId: 1, householdMemberId: 20 })
    expect(result.lines[1]).toMatchObject({ householdMemberId: 10 })
  })

  it('複数行・複数の世帯メンバーの仕訳でも、借方合計と貸方合計は一致したまま入れ替わる', () => {
    const result = derive(
      entry({
        lines: [
          line({ id: 11, side: 'debit', accountId: 1, amount: 700 }),
          line({ id: 12, side: 'debit', accountId: 1, amount: 300, householdMemberId: 20 }),
          line({ id: 13, side: 'credit', accountId: 2, amount: 1000 }),
        ],
      }),
      'reverse',
    )
    const sum = (side: string) => result.lines.filter((l) => l.side === side).reduce((s, l) => s + Number(l.amountInput), 0)
    expect(sum('debit')).toBe(1000)
    expect(sum('credit')).toBe(1000)
    expect(result.lines.filter((l) => l.side === 'credit')).toHaveLength(2)
  })
})

describe('deriveEntryFromExisting: 無効な値の扱い', () => {
  it('無効な科目は空にして警告する(黙って別の科目にしない)', () => {
    const result = derive(entry({ lines: [line({ id: 11, side: 'debit', accountId: 3, amount: 100 }), line({ id: 12, side: 'credit', accountId: 2, amount: 100 })] }), 'copy')
    expect(result.lines[0].accountId).toBeNull()
    expect(result.warnings).toEqual([{ lineNo: 1, kind: 'account', name: '旧費用' }])
  })

  it('無効なプロジェクト・取引先は空にして警告する', () => {
    const result = derive(
      entry({ lines: [line({ id: 11, side: 'debit', accountId: 1, amount: 100, projectId: 2, counterpartyId: 2 }), line({ id: 12, side: 'credit', accountId: 2, amount: 100 })] }),
      'copy',
    )
    expect(result.lines[0]).toMatchObject({ projectId: null, counterpartyId: null })
    expect(result.warnings).toEqual([
      { lineNo: 1, kind: 'project', name: '旧旅行' },
      { lineNo: 1, kind: 'counterparty', name: '閉店した店' },
    ])
  })

  it('無効な世帯メンバーの行は起票者にして警告し、無効な起票者は最初の有効なメンバーにして警告する', () => {
    const result = derive(
      entry({
        householdMemberId: 30,
        lines: [line({ id: 11, side: 'debit', accountId: 1, amount: 100, householdMemberId: 30 }), line({ id: 12, side: 'credit', accountId: 2, amount: 100 })],
      }),
      'copy',
    )
    expect(result.householdMemberId).toBe(10)
    expect(result.lines[0].householdMemberId).toBe(10)
    expect(result.warnings).toEqual([
      { lineNo: null, kind: 'bookkeeper', name: '旧メンバー' },
      { lineNo: 1, kind: 'member', name: '旧メンバー' },
    ])
  })

  it('クローズ済み(無効)の精算バッチは空にして警告し、有効なバッチは引き継ぐ', () => {
    const result = derive(
      entry({
        lines: [
          line({ id: 11, side: 'debit', accountId: 4, amount: 100, settlementBatchId: 2 }),
          line({ id: 12, side: 'credit', accountId: 4, amount: 100, settlementBatchId: 1 }),
        ],
      }),
      'copy',
    )
    expect(result.lines[0].settlementBatchId).toBeNull()
    expect(result.lines[1].settlementBatchId).toBe(1)
    expect(result.warnings).toEqual([{ lineNo: 1, kind: 'batch', name: '11月分' }])
  })
})

describe('checkEntryReversible', () => {
  it('手入力・取込・定期仕訳の仕訳は相殺できる', () => {
    for (const sourceType of ['manual', 'external_import', 'recurring_generated'] as const) {
      expect(checkEntryReversible(entry({ sourceType }))).toEqual({ ok: true })
    }
  })

  it('割勘・精算クローズ・初期残高・残高調整(自動調整を含む)の仕訳は、理由つきで相殺できない', () => {
    for (const sourceType of ['expense_splitting', 'settlement_close', 'initial_balance', 'balance_adjustment', 'auto_balance_adjustment'] as const) {
      const result = checkEntryReversible(entry({ sourceType }))
      expect(result.ok).toBe(false)
      expect(result.ok === false && result.reason).toBe('割勘・精算・初期残高・残高調整の仕訳は相殺できません')
    }
  })
})

describe('describeDeriveWarnings', () => {
  it('警告を日本語の文にする。精算バッチはクローズ済みである旨を伝える', () => {
    expect(
      describeDeriveWarnings([
        { lineNo: 1, kind: 'account', name: '旧費用' },
        { lineNo: 2, kind: 'batch', name: '11月分' },
        { lineNo: 1, kind: 'counterparty', name: '閉店した店' },
        { lineNo: 1, kind: 'project', name: '旧旅行' },
        { lineNo: 2, kind: 'member', name: '旧メンバー' },
        { lineNo: null, kind: 'bookkeeper', name: '旧メンバー' },
      ]),
    ).toEqual([
      '1行目の科目「旧費用」は使えないため、選び直してください',
      '2行目の精算バッチ「11月分」はクローズ済みのため、空にしました',
      '1行目の取引先「閉店した店」は無効のため、空にしました',
      '1行目のプロジェクト「旧旅行」は無効のため、空にしました',
      '2行目の世帯メンバー「旧メンバー」は無効のため、起票者にしました',
      '起票者「旧メンバー」は無効のため、別のメンバーにしました',
    ])
  })

  it('警告が無ければ空配列', () => {
    expect(describeDeriveWarnings([])).toEqual([])
  })
})
