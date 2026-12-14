import { UnbalancedJournalEntryError } from '../../domain/journal/UnbalancedJournalEntryError'
import { AutoBalanceAdjustmentEntryReadOnlyError } from '../../domain/journal/AutoBalanceAdjustmentEntryReadOnlyError'
import { ExpenseSplitSourceLineLockedError } from '../../domain/journal/ExpenseSplitSourceLineLockedError'
import { JournalLineHouseholdMemberRequiredError } from '../../domain/journal/JournalLineHouseholdMemberRequiredError'
import { SettlementBatchOnNonAdvanceAccountError } from '../../domain/journal/SettlementBatchOnNonAdvanceAccountError'
import { SettlementBatchClosedError } from '../../domain/journal/SettlementBatchClosedError'
import { SettlementBatchMemberMismatchError } from '../../domain/journal/SettlementBatchMemberMismatchError'
import { InvalidRecurringScheduleError } from '../../domain/recurring-transaction/InvalidRecurringScheduleError'
import { InvalidJournalTemplateError } from '../../domain/journal-template/InvalidJournalTemplateError'
import { RecurringTransactionHouseholdMemberRequiredError } from '../../domain/recurring-transaction/RecurringTransactionHouseholdMemberRequiredError'
import { MappingColumnNotFoundError } from '../../domain/statement-import/MappingColumnNotFoundError'
import { InvalidBackupFileError } from '../backup/InvalidBackupFileError'
import { ReadOnlyStorageError } from '../storage/ReadOnlyStorageError'

export interface SerializedDomainError {
  name: string
  message: string
  extra: Record<string, unknown>
}

type DomainErrorReviver = (message: string, extra: Record<string, unknown>) => Error

/**
 * ドメインエラーのnameから、元のコンストラクタ引数を復元するレジストリ。新しい
 * ドメインエラー型を追加する際はここに1エントリ追加するだけでよい(RPC層の
 * レジストリパターンと同じ思想)。docs/decisions/2026-07-31-08.md「エラー型の使い分け基準」で
 * 列挙された6種に加え、InvalidBackupFileError(計画Issue #26)・
 * SettlementBatchOnNonAdvanceAccountError(計画Issue #144・#167)・
 * JournalLineHouseholdMemberRequiredError(計画Issue #169)を登録済み。
 */
const DOMAIN_ERROR_REVIVERS: Record<string, DomainErrorReviver> = {
  UnbalancedJournalEntryError: (message, extra) =>
    new UnbalancedJournalEntryError(
      extra.debitTotal as number,
      extra.creditTotal as number,
      message,
    ),
  SettlementBatchOnNonAdvanceAccountError: (_message, extra) =>
    new SettlementBatchOnNonAdvanceAccountError(extra.accountId as number),
  SettlementBatchClosedError: (_message, extra) =>
    new SettlementBatchClosedError(extra.settlementBatchId as number),
  SettlementBatchMemberMismatchError: (_message, extra) =>
    new SettlementBatchMemberMismatchError(extra.settlementBatchId as number, extra.householdMemberId as number),
  AutoBalanceAdjustmentEntryReadOnlyError: (_message, extra) =>
    new AutoBalanceAdjustmentEntryReadOnlyError(extra.entryId as number),
  ExpenseSplitSourceLineLockedError: (_message, extra) =>
    new ExpenseSplitSourceLineLockedError((extra.lineIds as number[] | undefined) ?? []),
  JournalLineHouseholdMemberRequiredError: () => new JournalLineHouseholdMemberRequiredError(),
  InvalidRecurringScheduleError: (message) => new InvalidRecurringScheduleError(message),
  InvalidJournalTemplateError: (message) => new InvalidJournalTemplateError(message),
  RecurringTransactionHouseholdMemberRequiredError: (_message, extra) =>
    new RecurringTransactionHouseholdMemberRequiredError(extra.ruleId as number),
  MappingColumnNotFoundError: (_message, extra) =>
    new MappingColumnNotFoundError(extra.fieldName as string, extra.columnSpec as string),
  InvalidBackupFileError: (message) => new InvalidBackupFileError(message),
  ReadOnlyStorageError: () => new ReadOnlyStorageError(),
}

const NON_EXTRA_KEYS = new Set(['name'])

export function isDomainError(value: unknown): value is Error {
  return value instanceof Error && value.name in DOMAIN_ERROR_REVIVERS
}

/**
 * ドメインエラーをname/message/追加プロパティ(extra)に分解する。extraはコンストラクタで
 * 設定されたown enumerableプロパティ(debitTotal等)から、name(別途保持)を除いたもの。
 * messageはError標準のnon-enumerableプロパティのためObject.keysには含まれない。
 */
export function serializeDomainError(error: Error): SerializedDomainError {
  const extra: Record<string, unknown> = {}
  for (const key of Object.keys(error)) {
    if (!NON_EXTRA_KEYS.has(key)) {
      extra[key] = (error as unknown as Record<string, unknown>)[key]
    }
  }
  return { name: error.name, message: error.message, extra }
}

export function deserializeDomainError(serialized: SerializedDomainError): Error {
  const revive = DOMAIN_ERROR_REVIVERS[serialized.name]
  if (!revive) {
    throw new Error(`unknown domain error: ${serialized.name}`)
  }
  return revive(serialized.message, serialized.extra)
}
