import type { AccountCategory } from '../../domain/account/Account'
import type { JournalEntry, JournalLineSide } from '../../domain/journal/JournalEntry'
import { isCounterpartyEligibleCategory, type JournalEntryFormLine } from './journalEntryFormLine'

/**
 * 確定済みの仕訳から新規仕訳を起こす方法(計画Issue #385)。
 * - copy: 同じ内容で起票(金額あり)。日付は今日
 * - copyWithoutAmount: 同じ内容で起票(金額なし)。金額欄を空にする。日付は今日
 * - copyLinked: 関連仕訳として起票。展開する内容はcopyと同じで、保存すると元の仕訳と関連仕訳で結ぶ(結ぶのは画面)
 * - reverse: 打ち消す仕訳を起票(相殺)。借方・貸方を入れ替えた同額で、日付は元の仕訳と同じ
 */
export type EntryStartMode = 'copy' | 'copyWithoutAmount' | 'copyLinked' | 'reverse'

/** 展開したときの警告。lineNoは1始まりの行番号で、起票者(bookkeeper)の警告はnull */
export interface DeriveWarning {
  lineNo: number | null
  kind: 'account' | 'counterparty' | 'project' | 'member' | 'bookkeeper' | 'batch'
  name: string
}

export interface DeriveEntryParams {
  entry: JournalEntry
  mode: EntryStartMode
  /** コピーした仕訳の日付(YYYY-MM-DD)。呼び出し側が今日を渡す */
  today: string
  accounts: ReadonlyArray<{ id: number; name: string; category: AccountCategory; isActive: boolean }>
  members: ReadonlyArray<{ id: number; name: string; isActive: boolean }>
  projects: ReadonlyArray<{ id: number; name: string; isActive: boolean }>
  counterparties: ReadonlyArray<{ id: number; name: string; isActive: boolean }>
  /** 精算バッチ。isActive = falseはクローズ済み */
  batches: ReadonlyArray<{ id: number; name: string; isActive: boolean }>
}

export interface DerivedEntry {
  entryDate: string
  memo: string
  comment: string
  householdMemberId: number | null
  lines: JournalEntryFormLine[]
  warnings: DeriveWarning[]
}

const oppositeSide = (side: JournalLineSide): JournalLineSide => (side === 'debit' ? 'credit' : 'debit')

/**
 * 確定済みの仕訳を「新規仕訳」フォームの初期値へ展開する純粋関数(計画Issue #385)。
 * 展開するのは内容(摘要・起票者・明細行)だけで、明細行のid・取込の記録・割勘対象行の記録・定期仕訳の生成元などは
 * 引き継がない(保存すると source_type = 'manual' の新しい仕訳になる)。
 * 無効な(または一覧に無い)科目・取引先・プロジェクト・世帯メンバー・クローズ済みの精算バッチは、不正な値を
 * フォームに入れず空(世帯メンバーは起票者)にして警告として返す。DB・DOM非依存。
 */
export function deriveEntryFromExisting(params: DeriveEntryParams): DerivedEntry {
  const { entry, mode, today } = params
  const accountById = new Map(params.accounts.map((a) => [a.id, a]))
  const memberById = new Map(params.members.map((m) => [m.id, m]))
  const projectById = new Map(params.projects.map((p) => [p.id, p]))
  const counterpartyById = new Map(params.counterparties.map((c) => [c.id, c]))
  const batchById = new Map(params.batches.map((b) => [b.id, b]))
  const warnings: DeriveWarning[] = []

  let bookkeeper = params.members.find((m) => m.isActive)?.id ?? null
  const entryBookkeeper = memberById.get(entry.householdMemberId)
  if (entryBookkeeper?.isActive) {
    bookkeeper = entryBookkeeper.id
  } else {
    warnings.push({ lineNo: null, kind: 'bookkeeper', name: entryBookkeeper?.name ?? '不明なメンバー' })
  }

  const lines = entry.lines.map((source, index): JournalEntryFormLine => {
    const lineNo = index + 1
    const account = accountById.get(source.accountId)
    const accountUsable = account?.isActive === true
    if (!accountUsable) warnings.push({ lineNo, kind: 'account', name: account?.name ?? '不明な科目' })

    let projectId: number | null = null
    if (source.projectId !== null) {
      const project = projectById.get(source.projectId)
      if (project?.isActive) projectId = project.id
      else warnings.push({ lineNo, kind: 'project', name: project?.name ?? '不明なプロジェクト' })
    }

    let counterpartyId: number | null = null
    if (source.counterpartyId !== null && account !== undefined && isCounterpartyEligibleCategory(account.category)) {
      const counterparty = counterpartyById.get(source.counterpartyId)
      if (counterparty?.isActive) counterpartyId = counterparty.id
      else warnings.push({ lineNo, kind: 'counterparty', name: counterparty?.name ?? '不明な取引先' })
    }

    let householdMemberId = bookkeeper
    const member = memberById.get(source.householdMemberId)
    if (member?.isActive) householdMemberId = member.id
    else warnings.push({ lineNo, kind: 'member', name: member?.name ?? '不明なメンバー' })

    let settlementBatchId: number | null = null
    if (source.settlementBatchId !== null) {
      const batch = batchById.get(source.settlementBatchId)
      if (batch?.isActive) settlementBatchId = batch.id
      else warnings.push({ lineNo, kind: 'batch', name: batch?.name ?? '不明な精算バッチ' })
    }

    return {
      accountId: accountUsable ? source.accountId : null,
      side: mode === 'reverse' ? oppositeSide(source.side) : source.side,
      amountInput: mode === 'copyWithoutAmount' ? '' : String(source.amount),
      projectId,
      householdMemberId,
      counterpartyId,
      settlementBatchId,
    }
  })

  const memo = entry.memo ?? ''
  return {
    entryDate: mode === 'reverse' ? entry.entryDate : today,
    memo: mode === 'reverse' ? `(相殺)${memo}` : memo,
    comment: mode === 'reverse' ? '' : (entry.comment ?? ''),
    householdMemberId: bookkeeper,
    lines,
    warnings,
  }
}

/** 相殺できない仕訳の作成経路(割勘・精算クローズ・初期残高・残高調整) */
const NOT_REVERSIBLE_SOURCES: ReadonlySet<JournalEntry['sourceType']> = new Set([
  'expense_splitting',
  'settlement_close',
  'initial_balance',
  'balance_adjustment',
  'auto_balance_adjustment',
])

/**
 * 相殺の仕訳を起票できるかを判定する(計画Issue #385)。割勘・精算クローズ・初期残高・残高調整の仕訳は、
 * 精算や残高の整合を崩しかねないため相殺できない(コピーはできる)。
 */
export function checkEntryReversible(entry: Pick<JournalEntry, 'sourceType'>): { ok: true } | { ok: false; reason: string } {
  if (NOT_REVERSIBLE_SOURCES.has(entry.sourceType)) {
    return { ok: false, reason: '割勘・精算・初期残高・残高調整の仕訳は相殺できません' }
  }
  return { ok: true }
}

/** 展開時の警告を、画面に出す日本語の文にする。警告が無ければ空配列 */
export function describeDeriveWarnings(warnings: readonly DeriveWarning[]): string[] {
  return warnings.map((w) => {
    switch (w.kind) {
      case 'account':
        return `${w.lineNo}行目の科目「${w.name}」は使えないため、選び直してください`
      case 'counterparty':
        return `${w.lineNo}行目の取引先「${w.name}」は無効のため、空にしました`
      case 'project':
        return `${w.lineNo}行目のプロジェクト「${w.name}」は無効のため、空にしました`
      case 'member':
        return `${w.lineNo}行目の世帯メンバー「${w.name}」は無効のため、起票者にしました`
      case 'batch':
        return `${w.lineNo}行目の精算バッチ「${w.name}」はクローズ済みのため、空にしました`
      case 'bookkeeper':
        return `起票者「${w.name}」は無効のため、別のメンバーにしました`
    }
  })
}
