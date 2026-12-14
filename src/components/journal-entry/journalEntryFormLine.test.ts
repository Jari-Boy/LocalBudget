/**
 * 仕訳入力フォームの1行分の入力状態(JournalEntryFormLine)を扱う純粋関数群
 * (計画Issue #32)のユニットテスト。フォーム行↔下書き行(JournalEntryDraftLineInput)・
 * 確定送信用の行(JournalLineInput)相互の変換と、取引先入力欄をPL科目行にのみ
 * 表示するための科目区分判定、確定済み明細のid(lineId)を保持して差分更新に引き渡す変換
 * (計画Issue #132)、およびタグ(settlementBatchId)の読み込み・送信での保持(計画Issue #144)を
 * 検証する。外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntryDraftLine } from '../../domain/journal/JournalEntryDraft'
import type { JournalLine } from '../../domain/journal/JournalEntry'
import {
  createEmptyJournalEntryFormLine,
  fromJournalEntryDraftLine,
  fromJournalLine,
  hasNonPositiveAmountInput,
  isCounterpartyEligibleCategory,
  isLineEmpty,
  isManualEntryEligibleAccount,
  toJournalEntryDraftLineInput,
  toJournalLineInput,
} from './journalEntryFormLine'

describe('createEmptyJournalEntryFormLine', () => {
  it('全項目が未選択・空文字の初期状態を返す', () => {
    expect(createEmptyJournalEntryFormLine()).toEqual({
      accountId: null,
      side: null,
      amountInput: '',
      projectId: null,
      householdMemberId: null,
      counterpartyId: null,
    })
  })
})

describe('isCounterpartyEligibleCategory', () => {
  it('収益(revenue)・費用(expense)区分はtrueを返す', () => {
    expect(isCounterpartyEligibleCategory('revenue')).toBe(true)
    expect(isCounterpartyEligibleCategory('expense')).toBe(true)
  })

  it('資産・負債・純資産区分はfalseを返す', () => {
    expect(isCounterpartyEligibleCategory('asset')).toBe(false)
    expect(isCounterpartyEligibleCategory('liability')).toBe(false)
    expect(isCounterpartyEligibleCategory('equity')).toBe(false)
  })
})

describe('isManualEntryEligibleAccount', () => {
  /** 実際の科目と同じ形のオブジェクト(判定に使うのはisActiveのみ)。省略時は有効・通常科目 */
  const account = (overrides: { isReconcilable?: boolean | null; isSystemManaged?: boolean; isActive?: boolean }) => ({
    isReconcilable: null,
    isSystemManaged: false,
    ...overrides,
  })

  it('isReconcilable = trueの科目もtrueを返す(手入力で全科目を選べる、計画Issue #145)', () => {
    expect(isManualEntryEligibleAccount(account({ isReconcilable: true, isSystemManaged: false }))).toBe(true)
  })

  it('isReconcilable = falseの科目はtrueを返す', () => {
    expect(isManualEntryEligibleAccount(account({ isReconcilable: false, isSystemManaged: false }))).toBe(true)
  })

  it('isReconcilable = null(PL科目・純資産科目等)の科目はtrueを返す', () => {
    expect(isManualEntryEligibleAccount(account({ isReconcilable: null, isSystemManaged: false }))).toBe(true)
  })

  it('isSystemManaged = trueの科目(初期残高科目等)もtrueを返す(手入力で選べる、計画Issue #145)', () => {
    expect(isManualEntryEligibleAccount(account({ isReconcilable: null, isSystemManaged: true }))).toBe(true)
  })

  it('isActive = falseの科目はfalseを返す(非アクティブ化済み科目は新規仕訳で選択不可、docs/domain/accounts.md 2.3)', () => {
    expect(
      isManualEntryEligibleAccount(account({ isReconcilable: null, isSystemManaged: false, isActive: false })),
    ).toBe(false)
  })

  it('isActive = falseならis_reconcilable・システム管理科目でもfalseを返す(除外条件は無効化のみ)', () => {
    expect(
      isManualEntryEligibleAccount(account({ isReconcilable: true, isSystemManaged: true, isActive: false })),
    ).toBe(false)
  })

  it('isActive = trueの科目はtrueを返す', () => {
    expect(
      isManualEntryEligibleAccount(account({ isReconcilable: null, isSystemManaged: false, isActive: true })),
    ).toBe(true)
  })
})

describe('toJournalEntryDraftLineInput', () => {
  it('全項目入力済みの行を下書き行入力に変換する(金額は数値化)', () => {
    const line = {
      accountId: 1,
      side: 'debit' as const,
      amountInput: '3000',
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
    }
    expect(toJournalEntryDraftLineInput(line)).toEqual({
      accountId: 1,
      side: 'debit',
      amount: 3000,
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
    })
  })

  it('金額が未入力(空文字)または数値に変換できない場合、amountはnullになる', () => {
    const base = {
      accountId: null,
      side: null,
      projectId: null,
      householdMemberId: null,
      counterpartyId: null,
    }
    expect(toJournalEntryDraftLineInput({ ...base, amountInput: '' }).amount).toBeNull()
    expect(toJournalEntryDraftLineInput({ ...base, amountInput: 'abc' }).amount).toBeNull()
  })
})

describe('toJournalLineInput', () => {
  it('科目・貸借・正の金額が揃っている行はJournalLineInputに変換される', () => {
    const line = {
      accountId: 1,
      side: 'credit' as const,
      amountInput: '5000',
      projectId: null,
      householdMemberId: 3,
      counterpartyId: null,
    }
    expect(toJournalLineInput(line)).toEqual({
      accountId: 1,
      side: 'credit',
      amount: 5000,
      projectId: null,
      householdMemberId: 3,
      counterpartyId: null,
    })
  })

  it('世帯メンバーが未選択の行はnullを返す(明細行は常に世帯メンバーを持つ、計画Issue #169)', () => {
    expect(
      toJournalLineInput({
        accountId: 1,
        side: 'credit',
        amountInput: '5000',
        projectId: null,
        householdMemberId: null,
        counterpartyId: null,
      }),
    ).toBeNull()
  })

  it('科目が未選択の行はnullを返す(確定送信の対象から除外する)', () => {
    expect(
      toJournalLineInput({
        accountId: null,
        side: 'debit',
        amountInput: '1000',
        projectId: null,
        householdMemberId: null,
        counterpartyId: null,
      }),
    ).toBeNull()
  })

  it('貸借が未選択の行はnullを返す', () => {
    expect(
      toJournalLineInput({
        accountId: 1,
        side: null,
        amountInput: '1000',
        projectId: null,
        householdMemberId: null,
        counterpartyId: null,
      }),
    ).toBeNull()
  })

  it('金額が未入力・0以下・数値に変換できない行はnullを返す', () => {
    const base = { accountId: 1, side: 'debit' as const, projectId: null, householdMemberId: 3, counterpartyId: null }
    expect(toJournalLineInput({ ...base, amountInput: '' })).toBeNull()
    expect(toJournalLineInput({ ...base, amountInput: '0' })).toBeNull()
    expect(toJournalLineInput({ ...base, amountInput: '-100' })).toBeNull()
    expect(toJournalLineInput({ ...base, amountInput: 'abc' })).toBeNull()
  })
})

describe('hasNonPositiveAmountInput', () => {
  const base = { accountId: 1, side: 'debit' as const, projectId: null, householdMemberId: null, counterpartyId: null }

  it('マイナスの金額が入力されている場合trueを返す', () => {
    expect(hasNonPositiveAmountInput({ ...base, amountInput: '-100' })).toBe(true)
  })

  it('0が入力されている場合trueを返す', () => {
    expect(hasNonPositiveAmountInput({ ...base, amountInput: '0' })).toBe(true)
  })

  it('正の金額が入力されている場合falseを返す', () => {
    expect(hasNonPositiveAmountInput({ ...base, amountInput: '100' })).toBe(false)
  })

  it('未入力(空文字)の場合はfalseを返す(明細数不足・貸借不一致の判定はRepository層に委ねる)', () => {
    expect(hasNonPositiveAmountInput({ ...base, amountInput: '' })).toBe(false)
  })
})

describe('fromJournalEntryDraftLine', () => {
  it('下書き行をフォーム行に変換する(金額は文字列化、未入力はnullのまま)', () => {
    const draftLine: JournalEntryDraftLine = {
      id: 10,
      journalEntryDraftId: 1,
      accountId: 1,
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
      settlementBatchId: null,
      side: 'debit',
      amount: 7000,
      createdAt: '2026-08-11T00:00:00.000Z',
    }
    expect(fromJournalEntryDraftLine(draftLine)).toEqual({
      accountId: 1,
      side: 'debit',
      amountInput: '7000',
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
      settlementBatchId: null,
    })
  })

  it('未入力項目(null)が含まれる下書き行を変換すると、金額はnullではなく空文字になる', () => {
    const draftLine: JournalEntryDraftLine = {
      id: 11,
      journalEntryDraftId: 1,
      accountId: null,
      projectId: null,
      householdMemberId: null,
      counterpartyId: null,
      settlementBatchId: null,
      side: null,
      amount: null,
      createdAt: '2026-08-11T00:00:00.000Z',
    }
    expect(fromJournalEntryDraftLine(draftLine)).toEqual({
      accountId: null,
      side: null,
      amountInput: '',
      projectId: null,
      householdMemberId: null,
      counterpartyId: null,
      settlementBatchId: null,
    })
  })
})

describe('fromJournalLine', () => {
  it('確定済み仕訳明細(JournalLine)をフォーム行に変換する(金額は文字列化、計画Issue #125)', () => {
    const line: JournalLine = {
      id: 10,
      journalEntryId: 1,
      accountId: 1,
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
      settlementBatchId: null,
      side: 'debit',
      amount: 7000,
      createdAt: '2026-08-11T00:00:00.000Z',
    }
    expect(fromJournalLine(line)).toEqual({
      lineId: 10,
      accountId: 1,
      side: 'debit',
      amountInput: '7000',
      projectId: 2,
      householdMemberId: 3,
      counterpartyId: 4,
      settlementBatchId: null,
    })
  })

  it('確定済み明細のidをlineIdとして保持する(行idによる差分更新のため、計画Issue #132)', () => {
    const line: JournalLine = {
      id: 42,
      journalEntryId: 1,
      accountId: 1,
      projectId: null,
      householdMemberId: 1,
      counterpartyId: null,
      settlementBatchId: null,
      side: 'credit',
      amount: 100,
      createdAt: '2026-08-11T00:00:00.000Z',
    }
    expect(fromJournalLine(line).lineId).toBe(42)
  })
})

describe('行id(lineId)の保持(計画Issue #132)', () => {
  const completeLine = {
    accountId: 1,
    side: 'debit' as const,
    amountInput: '3000',
    projectId: null,
    householdMemberId: 3,
    counterpartyId: null,
  }

  it('lineIdを持つ行はtoJournalLineInputでidとして送信用の行に引き継がれる', () => {
    expect(toJournalLineInput({ ...completeLine, lineId: 7 })).toEqual({
      id: 7,
      accountId: 1,
      side: 'debit',
      amount: 3000,
      projectId: null,
      householdMemberId: 3,
      counterpartyId: null,
    })
  })

  it('lineIdを持たない新規行はtoJournalLineInputでid未指定のまま変換される(INSERT扱いになる)', () => {
    expect(toJournalLineInput(completeLine)).not.toHaveProperty('id')
  })

  it('下書き保存用の変換ではlineIdを持ち込まない(下書きは新規仕訳専用で、確定済みの明細を参照しないため)', () => {
    expect(toJournalEntryDraftLineInput({ ...completeLine, lineId: 7 })).not.toHaveProperty('lineId')
  })

  it('下書き行から復元したフォーム行はlineIdを持たない(新規行として扱う)', () => {
    const draftLine: JournalEntryDraftLine = {
      id: 10,
      journalEntryDraftId: 1,
      accountId: 1,
      projectId: null,
      householdMemberId: null,
      counterpartyId: null,
      settlementBatchId: null,
      side: 'debit',
      amount: 7000,
      createdAt: '2026-08-11T00:00:00.000Z',
    }
    expect(fromJournalEntryDraftLine(draftLine).lineId).toBeUndefined()
  })

  it('空行の初期状態はlineIdを持たない', () => {
    expect(createEmptyJournalEntryFormLine().lineId).toBeUndefined()
  })
})

describe('isLineEmpty', () => {
  it('全項目が未選択・空文字の行はtrueを返す(計画Issue #125、自動行追加の判定に使う)', () => {
    expect(isLineEmpty(createEmptyJournalEntryFormLine())).toBe(true)
  })

  it('科目のみ選択されている行はfalseを返す', () => {
    expect(isLineEmpty({ ...createEmptyJournalEntryFormLine(), accountId: 1 })).toBe(false)
  })

  it('金額のみ入力されている行はfalseを返す', () => {
    expect(isLineEmpty({ ...createEmptyJournalEntryFormLine(), amountInput: '1000' })).toBe(false)
  })

  it('プロジェクト・世帯メンバー・取引先のいずれかのみ設定されている行もfalseを返す', () => {
    expect(isLineEmpty({ ...createEmptyJournalEntryFormLine(), projectId: 1 })).toBe(false)
    expect(isLineEmpty({ ...createEmptyJournalEntryFormLine(), householdMemberId: 1 })).toBe(false)
    expect(isLineEmpty({ ...createEmptyJournalEntryFormLine(), counterpartyId: 1 })).toBe(false)
  })
})

describe('精算バッチタグ(settlementBatchId)の保持(計画Issue #144)', () => {
  const taggedJournalLine: JournalLine = {
    id: 10,
    journalEntryId: 1,
    accountId: 1,
    projectId: null,
    householdMemberId: 1,
    counterpartyId: null,
    settlementBatchId: 5,
    side: 'debit',
    amount: 7000,
    createdAt: '2026-08-11T00:00:00.000Z',
  }

  it('fromJournalLineは明細の精算バッチタグをフォーム行に引き継ぐ', () => {
    expect(fromJournalLine(taggedJournalLine).settlementBatchId).toBe(5)
  })

  it('タグ付き明細を読み込んでそのまま送信用に変換しても、タグが維持される', () => {
    expect(toJournalLineInput(fromJournalLine(taggedJournalLine))).toEqual({
      id: 10,
      accountId: 1,
      side: 'debit',
      amount: 7000,
      projectId: null,
      householdMemberId: 1,
      counterpartyId: null,
      settlementBatchId: 5,
    })
  })

  it('科目や金額を変更しても同じ行のタグは維持される', () => {
    const edited = { ...fromJournalLine(taggedJournalLine), accountId: 2, amountInput: '9000' }
    expect(toJournalLineInput(edited)?.settlementBatchId).toBe(5)
  })

  it('新規に追加した行(タグ未設定)は送信用に変換してもタグなしのまま扱われる', () => {
    const newLine = { ...createEmptyJournalEntryFormLine(), accountId: 1, side: 'debit' as const, amountInput: '100', householdMemberId: 1 }
    const input = toJournalLineInput(newLine)
    expect(input?.settlementBatchId ?? null).toBeNull()
  })

  it('下書き保存用の変換にもタグを持ち込む(下書きの保存・再開・確定で精算バッチを保つ、計画Issue #387)', () => {
    const tagged = { ...fromJournalLine(taggedJournalLine) }
    expect(toJournalEntryDraftLineInput(tagged)).toHaveProperty('settlementBatchId', taggedJournalLine.settlementBatchId)
  })
})

describe('下書き明細の精算バッチ(計画Issue #387)', () => {
  const formLine = {
    accountId: 1,
    side: 'credit' as const,
    amountInput: '3000',
    projectId: null,
    householdMemberId: 3,
    counterpartyId: null,
  }

  it('toJournalEntryDraftLineInputは、フォーム行の精算バッチを下書き明細の入力に引き継ぐ', () => {
    expect(toJournalEntryDraftLineInput({ ...formLine, settlementBatchId: 9 }).settlementBatchId).toBe(9)
    expect(toJournalEntryDraftLineInput({ ...formLine, settlementBatchId: null }).settlementBatchId).toBeNull()
  })

  it('toJournalEntryDraftLineInputは、精算バッチが未設定(undefined)のフォーム行ではフィールドを出さない', () => {
    expect('settlementBatchId' in toJournalEntryDraftLineInput(formLine)).toBe(false)
  })

  it('fromJournalEntryDraftLineは、保存済みの下書き明細の精算バッチをフォーム行に復元する', () => {
    const draftLine: JournalEntryDraftLine = {
      id: 1,
      journalEntryDraftId: 1,
      accountId: 1,
      projectId: null,
      householdMemberId: 3,
      counterpartyId: null,
      settlementBatchId: 9,
      side: 'credit',
      amount: 3000,
      createdAt: '2026-12-01',
    }
    expect(fromJournalEntryDraftLine(draftLine).settlementBatchId).toBe(9)
    expect(fromJournalEntryDraftLine({ ...draftLine, settlementBatchId: null }).settlementBatchId).toBeNull()
  })
})
