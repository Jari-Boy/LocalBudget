import type { ExpenseSplitSnapshot } from '../expense-splitting/ExpenseSplitDraft'

export type JournalLineSide = 'debit' | 'credit'

export type JournalEntrySourceType =
  | 'manual'
  | 'external_import'
  | 'recurring_generated'
  | 'initial_balance'
  | 'balance_adjustment'
  | 'expense_splitting'
  /** 残高の基準点に合わせて自動で入る調整仕訳(元手を含む、計画Issue #205)。利用者は編集・削除・関連付けできない */
  | 'auto_balance_adjustment'
  /** 精算で自動で作る仕訳(精算完了のクローズの、相殺・振替・差額の調整。計画Issue #362)。利用者が手で起票した精算の仕訳(manual)と区別する */
  | 'settlement_close'

export interface JournalLine {
  id: number
  journalEntryId: number
  accountId: number
  projectId: number | null
  /** 誰の行か。必須(継承=nullは廃止、docs/domain/household-members.md 1.2節、計画Issue #169) */
  householdMemberId: number
  counterpartyId: number | null
  /** 精算バッチのタグ(docs/domain/settlement.md、計画Issue #133)。projectIdとは独立 */
  settlementBatchId: number | null
  side: JournalLineSide
  amount: number
  createdAt: string
}

export interface JournalEntry {
  id: number
  entryDate: string
  memo: string | null
  /** 自由な補足(計画Issue #144)。摘要(memo)とは別の任意項目で、仕訳ごとに1つ */
  comment: string | null
  currency: string
  sourceType: JournalEntrySourceType
  /**
   * 起票者(この仕訳を切った主体、docs/domain/journal.md 1.1)。NOT NULL。
   * journal_lines.householdMemberId(誰の行か)とは役割が異なり、明細行の世帯メンバーの
   * 入力時の既定値になる。明細行は常に自分の世帯メンバーを持つため、読み取り側で
   * 起票者へフォールバックはしない(household-members.md 1.2節、計画Issue #169)。
   */
  householdMemberId: number
  /**
   * 生成元の定期仕訳ルール(docs/domain/recurring-transactions.md 1.5)。参照のみで複式簿記の
   * 整合性検証には関与しない。sourceType = 'recurring_generated'の仕訳でのみ非null
   */
  generatedFromRuleId: number | null
  /**
   * 生成元の定期仕訳ルールでの期日(土日の調整でずらす前、YYYY-MM-DD)。生成した仕訳にだけ設定する
   * (docs/domain/journal.md 2.1、計画Issue #164)。entry_dateは編集や土日の調整で動くため、提案の起点は
   * この値で求める。(generatedFromRuleId, recurringDueDate)はDBの一意制約で二重生成を防ぐ
   */
  recurringDueDate: string | null
  /**
   * 取り込んだ金融機関の名前(計画Issue #289)。外部明細から取り込んだ仕訳で、取込時に分かっていた場合だけ非null
   * (取込の記録 external_transaction_refs.financial_institution_name の読み出し)。手入力など取込でない仕訳・
   * 金融機関が不明な取込済みの仕訳はnull。テストの組み立て用に省略もできる(省略はnullと同じ扱い)
   */
  financialInstitutionName?: string | null
  createdAt: string
  updatedAt: string
  lines: JournalLine[]
}

export interface JournalLineInput {
  /**
   * 既存の明細行のid(計画Issue #132)。JournalEntryRepository.updateに渡した場合のみ意味を持ち、
   * 指定された行は同じidのままUPDATEされる。
   * 未指定の行は新規INSERT、入力から消えた既存行はDELETEされる。createでは無視される。
   */
  id?: number
  accountId: number
  projectId?: number | null
  /** 誰の行か。必須。科目に既定の世帯メンバーがある行は、その既定値を明示して渡す */
  householdMemberId: number
  counterpartyId?: number | null
  settlementBatchId?: number | null
  side: JournalLineSide
  amount: number
}

export interface CreateJournalEntryInput {
  entryDate: string
  memo?: string | null
  comment?: string | null
  currency?: string
  sourceType?: JournalEntrySourceType
  /** 起票者(docs/domain/journal.md 1.1「起票者」)。必須、未指定では仕訳を作成できない */
  householdMemberId: number
  lines: JournalLineInput[]
  /**
   * 外部明細取込(docs/domain/statement-import.md 1.5 手順7)の場合、この仕訳と同一DBトランザクション
   * で書き込むexternal_transaction_refs(docs/domain/reconciliation.md 2章)のスナップショット。
   * journalEntryIdは仕訳作成後に確定するため含めない。
   */
  externalTransactionRef?: CreateExternalTransactionRefTarget
  /** 生成元の定期仕訳ルール(docs/domain/recurring-transactions.md 1.5)。参照のみ、任意 */
  generatedFromRuleId?: number | null
  /** 生成元の定期仕訳ルールでの調整前の期日(計画Issue #164)。generatedFromRuleIdとセットで指定する */
  recurringDueDate?: string | null
  /**
   * 割勘仕訳(sourceType = 'expense_splitting')が割った元の行のid(計画Issue #271)。仕訳と同じトランザクションで
   * 割勘対象行の記録(expense_split_source_lines)に保存する。割勘済みの行の判定に使う
   */
  expenseSplitSourceLineIds?: readonly number[]
  /**
   * 割勘仕訳の入力スナップショット(計画Issue #410)。仕訳と同じトランザクションで expense_split_snapshots に保存する。
   * 取り消しで「下書きに戻す」を選んだとき、これが下書きになる。割勘仕訳以外には渡さない
   */
  expenseSplitSnapshot?: ExpenseSplitSnapshot
}

export interface CreateExternalTransactionRefTarget {
  accountId: number
  externalId: string
  entryDate: string
  description: string
  amount: number
  externalBalanceAfter?: number | null
  rowOrder?: number | null
  isSettled?: boolean | null
  /** 取込時の金融機関名(計画Issue #289)。取込に使った定義の金融機関名 */
  financialInstitutionName?: string | null
  /** 取込日時。同じ取込の行で同じ値にそろえる(並び順の判定を取込単位で行うため、計画Issue #205) */
  importedAt?: string
  /**
   * この行を取り込んだ取込バッチ(取込の証憑、計画Issue #417)。指定すると、仕訳と同じトランザクションで、
   * 取込した明細(取込時の日付・摘要・金額)を証憑に記録する。省略すると証憑には記録しない
   */
  importBatchId?: number | null
}

export interface UpdateJournalEntryInput {
  entryDate: string
  memo?: string | null
  /** 未指定の場合は既存のコメントを維持する。nullを指定すると消去する(計画Issue #144) */
  comment?: string | null
  /** 起票者。未指定の場合は既存の起票者を維持する(計画Issue #169)。明細行の世帯メンバーは各行で渡す */
  householdMemberId?: number
  lines: JournalLineInput[]
}
