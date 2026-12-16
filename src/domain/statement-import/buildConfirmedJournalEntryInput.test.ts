/**
 * buildConfirmedJournalEntryInput(レビュー確定後の仕訳組み立て、docs/domain/statement-import.md
 * 1.5 手順6-7)の純粋関数としてのユニットテスト。ImportedRecord+対象科目区分+相手科目等の
 * レビュー確定内容から、JournalEntryRepository.create()にそのまま渡せるCreateJournalEntryInput
 * (external_transaction_ref込み)を組み立てることを検証する。「amount正 = 対象科目残高が増える
 * 方向」であり、資産(asset)は借方増加・負債(liability)は貸方増加という科目区分による向きの
 * 反転(1.2の注記)を含む。明細行の世帯メンバーは、科目の既定メンバー > 相手科目の行に選んだ世帯メンバー >
 * 起票者の順で必ず確定する(計画Issue #169)。DB非依存、外部依存なし。
 */
import { describe, expect, it } from 'vitest'
import { createLineHouseholdMemberResolver } from '../journal/resolveLineHouseholdMemberId'
import type { ImportedRecord } from './ImportedRecord'
import { buildConfirmedJournalEntryInput } from './buildConfirmedJournalEntryInput'

/** 科目に既定の世帯メンバーが無い前提で、起票者(99)を既定値にする */
const resolveLineHouseholdMemberId = createLineHouseholdMemberResolver([], 99)

function record(overrides: Partial<ImportedRecord> = {}): ImportedRecord {
  return {
    entryDate: '2026-08-01',
    description: 'セブンイレブン 日本橋店',
    amount: -150,
    balanceAfter: 9850,
    externalId: null,
    isSettled: null,
    ...overrides,
  }
}

describe('資産科目(asset)の場合', () => {
  it('残高減少(amount負)の場合、対象科目は貸方・相手科目は借方になる', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ amount: -150 }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.householdMemberId).toBe(99)
    expect(input.lines).toEqual([
      { accountId: 2, side: 'debit', amount: 150, counterpartyId: null, projectId: null, householdMemberId: 99 },
      { accountId: 1, side: 'credit', amount: 150, householdMemberId: 99 },
    ])
  })

  it('残高増加(amount正)の場合、対象科目は借方・相手科目は貸方になる', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ amount: 250000, description: '給与振込' }),
      externalId: 'HASH-002',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 3,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.lines).toEqual([
      { accountId: 1, side: 'debit', amount: 250000, householdMemberId: 99 },
      { accountId: 3, side: 'credit', amount: 250000, counterpartyId: null, projectId: null, householdMemberId: 99 },
    ])
  })
})

describe('負債科目(liability、クレジットカード未払金)の場合', () => {
  it('残高増加(amount正、利用額計上)の場合、対象科目は貸方・相手科目は借方になる', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ amount: 3000, description: 'カード利用' }),
      externalId: 'HASH-003',
      targetAccountId: 1,
      targetAccountCategory: 'liability',
      counterAccountId: 4,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.lines).toEqual([
      { accountId: 4, side: 'debit', amount: 3000, counterpartyId: null, projectId: null, householdMemberId: 99 },
      { accountId: 1, side: 'credit', amount: 3000, householdMemberId: 99 },
    ])
  })
})

describe('相手科目が資本(equity)の場合(計画Issue #376)', () => {
  const build = (amount: number) =>
    buildConfirmedJournalEntryInput({
      record: record({ amount }),
      externalId: 'HASH-EQ',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

  it('入金: 借方・貸方は取込先の区分だけで決まり、取込先が借方・資本の相手科目が貸方になる', () => {
    expect(build(5000).lines.map((l) => [l.accountId, l.side, l.amount])).toEqual([[1, 'debit', 5000], [2, 'credit', 5000]])
  })

  it('出金: 取込先が貸方・資本の相手科目が借方になる(事業主貸のように資本を減らす向き)', () => {
    expect(build(-5000).lines.map((l) => [l.accountId, l.side, l.amount])).toEqual([[2, 'debit', 5000], [1, 'credit', 5000]])
  })
})

describe('共通のヘッダー情報', () => {
  it('entryDate/memo/sourceType(external_import)を設定する', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ entryDate: '2026-08-01', description: 'セブンイレブン' }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.entryDate).toBe('2026-08-01')
    expect(input.memo).toBe('セブンイレブン')
    expect(input.sourceType).toBe('external_import')
  })

  it('externalTransactionRefにImportedRecordのスナップショットと解決済みexternalIdを設定する', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({
        entryDate: '2026-08-01',
        description: 'セブンイレブン 日本橋店',
        amount: -150,
        balanceAfter: 9850,
        isSettled: true,
      }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.externalTransactionRef).toEqual({
      accountId: 1,
      externalId: 'HASH-001',
      entryDate: '2026-08-01',
      description: 'セブンイレブン 日本橋店',
      amount: -150,
      externalBalanceAfter: 9850,
      rowOrder: null,
      isSettled: true,
      financialInstitutionName: null,
    })
  })

  it('CSV上の行の順番と取込日時を突合マスタのスナップショットに引き継ぐ(計画Issue #205)', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ amount: -150, balanceAfter: 9850 }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      rowOrder: 3,
      importedAt: '2026-03-01 00:00:00',
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.externalTransactionRef).toMatchObject({ rowOrder: 3, importedAt: '2026-03-01 00:00:00' })
  })

  it('相手科目行にcounterpartyId/projectId/householdMemberIdを設定できる', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ amount: -150 }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      counterpartyId: 10,
      projectId: 20,
      householdMemberId: 30,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.lines[0]).toEqual({
      accountId: 2,
      side: 'debit',
      amount: 150,
      counterpartyId: 10,
      projectId: 20,
      householdMemberId: 30,
    })
  })
})

describe('明細行の世帯メンバー(計画Issue #169)', () => {
  const base = {
    record: record({ amount: -150 }),
    externalId: 'HASH-001',
    targetAccountId: 1,
    targetAccountCategory: 'asset' as const,
    counterAccountId: 2,
    entryHouseholdMemberId: 99,
  }

  it('相手科目の行に世帯メンバーを選ばなければ、両行とも起票者になる', () => {
    const input = buildConfirmedJournalEntryInput({ ...base, resolveLineHouseholdMemberId })

    expect(input.lines.map((l) => l.householdMemberId)).toEqual([99, 99])
  })

  it('取込先の科目に既定の世帯メンバーがあれば、対象科目の行はその既定値になる(起票者によらない)', () => {
    const resolve = createLineHouseholdMemberResolver([{ id: 1, householdMemberId: 7 }], 99)
    const input = buildConfirmedJournalEntryInput({ ...base, resolveLineHouseholdMemberId: resolve })

    expect(input.lines.find((l) => l.accountId === 1)?.householdMemberId).toBe(7)
    expect(input.lines.find((l) => l.accountId === 2)?.householdMemberId).toBe(99)
  })

  it('相手科目に既定の世帯メンバーがあれば、選んだ世帯メンバーより既定値が優先される', () => {
    const resolve = createLineHouseholdMemberResolver([{ id: 2, householdMemberId: 7 }], 99)
    const input = buildConfirmedJournalEntryInput({ ...base, householdMemberId: 30, resolveLineHouseholdMemberId: resolve })

    expect(input.lines.find((l) => l.accountId === 2)?.householdMemberId).toBe(7)
  })
})

describe('精算バッチとコメントの設定(計画Issue #144)', () => {
  const base = {
    record: record({ amount: -150 }),
    externalId: 'HASH-001',
    targetAccountId: 1,
    targetAccountCategory: 'asset' as const,
    counterAccountId: 2,
    entryHouseholdMemberId: 99,
    resolveLineHouseholdMemberId,
  }

  it('settlementBatchIdを指定すると相手科目の行にのみタグが付く(対象科目の行には付かない)', () => {
    const input = buildConfirmedJournalEntryInput({ ...base, settlementBatchId: 7 })

    expect(input.lines).toEqual([
      {
        accountId: 2,
        side: 'debit',
        amount: 150,
        counterpartyId: null,
        projectId: null,
        householdMemberId: 99,
        settlementBatchId: 7,
      },
      { accountId: 1, side: 'credit', amount: 150, householdMemberId: 99 },
    ])
  })

  it('settlementBatchIdが未指定またはnullの場合、どの行にもタグを付けない', () => {
    for (const settlementBatchId of [undefined, null]) {
      const input = buildConfirmedJournalEntryInput({ ...base, settlementBatchId })
      expect(input.lines.some((line) => 'settlementBatchId' in line)).toBe(false)
    }
  })

  it('commentを指定すると仕訳のcommentに設定され、摘要(memo)はCSVの摘要のまま変わらない', () => {
    const input = buildConfirmedJournalEntryInput({ ...base, comment: '来月精算する' })

    expect(input.comment).toBe('来月精算する')
    expect(input.memo).toBe('セブンイレブン 日本橋店')
  })

  it('commentが未指定・空文字・空白のみの場合はcommentを設定しない', () => {
    for (const comment of [undefined, null, '', '   ']) {
      expect(buildConfirmedJournalEntryInput({ ...base, comment }).comment ?? null).toBeNull()
    }
  })
})

describe('摘要(memo)の標準化', () => {
  it('仕訳の摘要は、半角カナ・全角英数・ハイフンを標準化した形で保存し、突合用の記録(external_transaction_ref)にはCSVの摘要を残す', () => {
    const input = buildConfirmedJournalEntryInput({
      record: record({ description: 'ﾌｧﾐﾘ-ﾏ-ﾄ Ｓｕｉｃａ' }),
      externalId: 'HASH-001',
      targetAccountId: 1,
      targetAccountCategory: 'asset',
      counterAccountId: 2,
      entryHouseholdMemberId: 99,
      resolveLineHouseholdMemberId,
    })

    expect(input.memo).toBe('ファミリーマート Suica')
    expect(input.externalTransactionRef?.description).toBe('ﾌｧﾐﾘ-ﾏ-ﾄ Ｓｕｉｃａ')
  })
})

describe('金融機関名(計画Issue #289)', () => {
  const base = {
    record: record(),
    externalId: 'HASH-001',
    targetAccountId: 1,
    targetAccountCategory: 'asset' as const,
    counterAccountId: 2,
    entryHouseholdMemberId: 99,
    resolveLineHouseholdMemberId,
  }

  it('取込に使った定義の金融機関名を、取込の記録(externalTransactionRef)にそのまま持たせる', () => {
    const input = buildConfirmedJournalEntryInput({ ...base, financialInstitutionName: '三井住友銀行' })

    expect(input.externalTransactionRef?.financialInstitutionName).toBe('三井住友銀行')
  })

  it('金融機関名を渡さなければ、取込の記録の金融機関名は null になる', () => {
    const input = buildConfirmedJournalEntryInput(base)

    expect(input.externalTransactionRef?.financialInstitutionName).toBeNull()
  })
})

describe('取込バッチ(取込の証憑、計画Issue #417)', () => {
  const base = {
    record: record(),
    externalId: 'HASH-001',
    targetAccountId: 1,
    targetAccountCategory: 'asset' as const,
    counterAccountId: 2,
    entryHouseholdMemberId: 99,
    resolveLineHouseholdMemberId,
  }

  it('取込バッチのidを渡すと、取込の記録(externalTransactionRef)に持たせる(仕訳と同じトランザクションで証憑に記録するため)', () => {
    const input = buildConfirmedJournalEntryInput({ ...base, importBatchId: 7 })

    expect(input.externalTransactionRef?.importBatchId).toBe(7)
  })

  it('取込バッチのidを渡さなければ、取込の記録は証憑を指さない(従来どおり)', () => {
    const input = buildConfirmedJournalEntryInput(base)

    expect(input.externalTransactionRef?.importBatchId).toBeUndefined()
  })
})
