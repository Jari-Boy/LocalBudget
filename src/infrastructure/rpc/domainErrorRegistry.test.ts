/**
 * domainErrorRegistry のユニットテスト。
 * Comlinkのpostmessage(構造化複製)ではカスタムErrorサブクラスのプロトタイプチェーンが
 * 失われるため、RPC越しでも呼び出し元がinstanceof判定できるよう、ドメインエラーを
 * name/message/追加プロパティ(extra)へ分解・復元する純粋関数を検証する。
 * 外部依存なし(ドメインエラークラスのみに依存する純粋なTypeScript)。
 */
import { describe, expect, it } from 'vitest'
import { UnbalancedJournalEntryError } from '../../domain/journal/UnbalancedJournalEntryError'
import { JournalLineHouseholdMemberRequiredError } from '../../domain/journal/JournalLineHouseholdMemberRequiredError'
import { SettlementBatchOnNonAdvanceAccountError } from '../../domain/journal/SettlementBatchOnNonAdvanceAccountError'
import { SettlementBatchClosedError } from '../../domain/journal/SettlementBatchClosedError'
import { SettlementBatchMemberMismatchError } from '../../domain/journal/SettlementBatchMemberMismatchError'
import { AutoBalanceAdjustmentEntryReadOnlyError } from '../../domain/journal/AutoBalanceAdjustmentEntryReadOnlyError'
import { ExpenseSplitSourceLineLockedError } from '../../domain/journal/ExpenseSplitSourceLineLockedError'
import { InvalidRecurringScheduleError } from '../../domain/recurring-transaction/InvalidRecurringScheduleError'
import { InvalidJournalTemplateError } from '../../domain/journal-template/InvalidJournalTemplateError'
import { RecurringTransactionHouseholdMemberRequiredError } from '../../domain/recurring-transaction/RecurringTransactionHouseholdMemberRequiredError'
import { MappingColumnNotFoundError } from '../../domain/statement-import/MappingColumnNotFoundError'
import { InvalidBackupFileError } from '../backup/InvalidBackupFileError'
import {
  deserializeDomainError,
  isDomainError,
  serializeDomainError,
} from './domainErrorRegistry'

describe('isDomainError', () => {
  it('登録済みのドメインエラーをtrueと判定する', () => {
    expect(isDomainError(new UnbalancedJournalEntryError(100, 90))).toBe(true)
    expect(isDomainError(new SettlementBatchOnNonAdvanceAccountError(1))).toBe(true)
    expect(isDomainError(new SettlementBatchClosedError(1))).toBe(true)
    expect(isDomainError(new SettlementBatchMemberMismatchError(1, 2))).toBe(true)
    expect(isDomainError(new AutoBalanceAdjustmentEntryReadOnlyError(1))).toBe(true)
    expect(isDomainError(new InvalidRecurringScheduleError('invalid'))).toBe(true)
    expect(isDomainError(new RecurringTransactionHouseholdMemberRequiredError(1))).toBe(true)
    expect(isDomainError(new MappingColumnNotFoundError('date', 'A'))).toBe(true)
    expect(isDomainError(new InvalidBackupFileError('invalid'))).toBe(true)
    expect(isDomainError(new JournalLineHouseholdMemberRequiredError())).toBe(true)
  })

  it('登録されていない通常のErrorはfalseと判定する', () => {
    expect(isDomainError(new Error('plain'))).toBe(false)
  })

  it('Errorではない値はfalseと判定する', () => {
    expect(isDomainError('not an error')).toBe(false)
    expect(isDomainError(null)).toBe(false)
    expect(isDomainError(undefined)).toBe(false)
  })
})

describe('serializeDomainError / deserializeDomainError', () => {
  it('UnbalancedJournalEntryErrorのdebitTotal/creditTotalを保持して往復する', () => {
    const original = new UnbalancedJournalEntryError(1000, 900)

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(UnbalancedJournalEntryError)
    expect(revived.message).toBe(original.message)
    expect((revived as UnbalancedJournalEntryError).debitTotal).toBe(1000)
    expect((revived as UnbalancedJournalEntryError).creditTotal).toBe(900)
  })

  it('UnbalancedJournalEntryErrorの明細数不足メッセージも保持して往復する', () => {
    const original = new UnbalancedJournalEntryError(0, 0, 'at least 2 lines are required')

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived.message).toBe('at least 2 lines are required')
  })

  it('SettlementBatchOnNonAdvanceAccountErrorのaccountIdを保持して往復する(画面がinstanceofで専用メッセージを出せる)', () => {
    const original = new SettlementBatchOnNonAdvanceAccountError(12)

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(SettlementBatchOnNonAdvanceAccountError)
    expect((revived as SettlementBatchOnNonAdvanceAccountError).accountId).toBe(12)
  })

  it('SettlementBatchClosedError(クローズ済みの精算バッチの下書きの確定、計画Issue #387)のsettlementBatchIdを保持して往復する', () => {
    const revived = deserializeDomainError(serializeDomainError(new SettlementBatchClosedError(4)))

    expect(revived).toBeInstanceOf(SettlementBatchClosedError)
    expect((revived as SettlementBatchClosedError).settlementBatchId).toBe(4)
  })

  it('SettlementBatchMemberMismatchError(組に属さない世帯メンバーの明細、計画Issue #387)のバッチIDと世帯メンバーIDを保持して往復する', () => {
    const revived = deserializeDomainError(serializeDomainError(new SettlementBatchMemberMismatchError(4, 9)))

    expect(revived).toBeInstanceOf(SettlementBatchMemberMismatchError)
    expect((revived as SettlementBatchMemberMismatchError).settlementBatchId).toBe(4)
    expect((revived as SettlementBatchMemberMismatchError).householdMemberId).toBe(9)
  })

  it('JournalLineHouseholdMemberRequiredError(下書きの確定時、世帯メンバーのない明細行がある、計画Issue #169)を往復する', () => {
    const original = new JournalLineHouseholdMemberRequiredError()

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(JournalLineHouseholdMemberRequiredError)
    expect(revived.message).toBe(original.message)
  })

  it('AutoBalanceAdjustmentEntryReadOnlyErrorをentryIdごと往復する(計画Issue #205)', () => {
    const original = new AutoBalanceAdjustmentEntryReadOnlyError(42)

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(AutoBalanceAdjustmentEntryReadOnlyError)
    expect((revived as AutoBalanceAdjustmentEntryReadOnlyError).entryId).toBe(42)
  })

  it('ExpenseSplitSourceLineLockedErrorを行idごと往復する(計画Issue #271)', () => {
    const revived = deserializeDomainError(serializeDomainError(new ExpenseSplitSourceLineLockedError([3, 5])))

    expect(revived).toBeInstanceOf(ExpenseSplitSourceLineLockedError)
    expect((revived as ExpenseSplitSourceLineLockedError).lineIds).toEqual([3, 5])
  })

  it('InvalidRecurringScheduleErrorのmessageを保持して往復する', () => {
    const original = new InvalidRecurringScheduleError('monthly requires day_of_month')

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(InvalidRecurringScheduleError)
    expect(revived.message).toBe('monthly requires day_of_month')
  })

  it('InvalidJournalTemplateErrorのmessageを保持して往復する(計画Issue #201)', () => {
    const original = new InvalidJournalTemplateError('journal template must have at least 2 lines')

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(isDomainError(original)).toBe(true)
    expect(revived).toBeInstanceOf(InvalidJournalTemplateError)
    expect(revived.message).toBe('journal template must have at least 2 lines')
  })

  it('MappingColumnNotFoundErrorのfieldName/columnSpecを保持して往復する', () => {
    const original = new MappingColumnNotFoundError('entry_date', '日付')

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(MappingColumnNotFoundError)
    expect((revived as MappingColumnNotFoundError).fieldName).toBe('entry_date')
    expect((revived as MappingColumnNotFoundError).columnSpec).toBe('日付')
  })

  it('InvalidBackupFileErrorのmessageを保持して往復する', () => {
    const original = new InvalidBackupFileError('missing expected tables (journal_entries)')

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(InvalidBackupFileError)
    expect(revived.message).toBe('missing expected tables (journal_entries)')
  })

  it('RecurringTransactionHouseholdMemberRequiredErrorのruleIdを保持して往復する', () => {
    const original = new RecurringTransactionHouseholdMemberRequiredError(42)

    const revived = deserializeDomainError(serializeDomainError(original))

    expect(revived).toBeInstanceOf(RecurringTransactionHouseholdMemberRequiredError)
    expect((revived as RecurringTransactionHouseholdMemberRequiredError).ruleId).toBe(42)
  })

  it('未登録のエラー名をdeserializeしようとした場合は例外を投げる', () => {
    expect(() =>
      deserializeDomainError({ name: 'UnknownError', message: 'x', extra: {} }),
    ).toThrow()
  })
})
