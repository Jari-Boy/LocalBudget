import type { HistoryGroupApi } from '../../infrastructure/history/historyGroupRunner'
import type { Account } from '../../domain/account/Account'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../domain/account-group/AccountGroupRepository'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { AccountBalanceRecordRepository } from '../../domain/reconciliation/AccountBalanceRecordRepository'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyRepository } from '../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../domain/counterparty-group/CounterpartyGroupRepository'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { HouseholdMemberRepository } from '../../domain/household-member/HouseholdMemberRepository'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { ExpenseSplitDraftRepository } from '../../domain/expense-splitting/ExpenseSplitDraftRepository'
import type { ExpenseSplitSourceLink } from '../../domain/expense-splitting/listSplittableLineEntries'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryFilterContext } from '../../domain/journal/JournalEntryFilter'
import type { JournalEntryRepository } from '../../domain/journal/JournalEntryRepository'
import type { JournalEntryLinkGroupMembership } from '../../domain/journal-link-group/JournalEntryLinkGroup'
import type { JournalEntryLinkGroupRepository } from '../../domain/journal-link-group/JournalEntryLinkGroupRepository'
import type { Project } from '../../domain/project/Project'
import type { ProjectRepository } from '../../domain/project/ProjectRepository'
import type { ProjectGroup } from '../../domain/project-group/ProjectGroup'
import type { ProjectGroupRepository } from '../../domain/project-group/ProjectGroupRepository'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'
import type { SettlementBatchGroupRepository } from '../../domain/settlement-batch-group/SettlementBatchGroupRepository'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import type { JournalFilterOptions } from '../common/journal-filter/JournalFilterPanel'
import { buildEntryRangeOptions, buildSourceFilterChoices } from '../common/journal-filter/journalFilterModel'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { buildBatchCategories } from '../master/buildBatchCategories'
import { buildEditorCategories } from '../common/entry-edit/buildEditorCategories'
import type { MaybeAsync } from '../master/maybeAsync'

/** 割勘・精算画面が使うRepository。割勘タブ・精算タブの両方の書き込みを含む */
export interface SplitSettleRepositories {
  /** 割勘・精算(複数の書き込み)を操作履歴上1件にまとめる(計画Issue #202)。省略時はまとめない */
  history?: HistoryGroupApi
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'findAll' | 'create' | 'update' | 'delete'>> &
    Partial<MaybeAsync<Pick<JournalEntryRepository, 'findExpenseSplitSourceLinks'>>>
  journalEntryLinkGroupRepository: MaybeAsync<
    Pick<JournalEntryLinkGroupRepository, 'findAllMemberships' | 'joinOrCreateGroups' | 'linkAllAnchors'>
  >
  /** 仕訳の編集ダイアログの「+ 新規追加」(科目・グループ)に create を使う(計画Issue #378) */
  accountRepository: MaybeAsync<Pick<AccountRepository, 'findAll' | 'create'>>
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'findAll' | 'create'>>
  /** 科目を作るときの最初の残高の記録の保存先(計画Issue #378)。渡さなければ、その欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
  counterpartyRepository: MaybeAsync<Pick<CounterpartyRepository, 'findAll' | 'create'>>
  counterpartyGroupRepository: MaybeAsync<Pick<CounterpartyGroupRepository, 'findAll' | 'create'>>
  projectRepository: MaybeAsync<Pick<ProjectRepository, 'findAll' | 'create'>>
  projectGroupRepository: MaybeAsync<Pick<ProjectGroupRepository, 'findAll' | 'create'>>
  householdMemberRepository: MaybeAsync<Pick<HouseholdMemberRepository, 'findAll'>>
  /** 割勘の案件(精算バッチのグループ)を作る(計画Issue #340) */
  settlementBatchGroupRepository: MaybeAsync<Pick<SettlementBatchGroupRepository, 'create'>>
  /** 割勘の下書き(計画Issue #410)。渡さなければ、一時保存・下書きタブ・下書きに戻す選択を出さない */
  expenseSplitDraftRepository?: MaybeAsync<ExpenseSplitDraftRepository>
  settlementBatchRepository: MaybeAsync<
    Pick<
      SettlementBatchRepository,
      'findAll' | 'create' | 'update' | 'delete' | 'deactivate' | 'activate' | 'recordCloseEntries' | 'findCloseEntryIds'
    >
  >
}

export interface SplitSettleData {
  entries: JournalEntry[]
  accounts: Account[]
  accountGroups: AccountGroup[]
  counterparties: Counterparty[]
  counterpartyGroups: CounterpartyGroup[]
  projects: Project[]
  projectGroups: ProjectGroup[]
  members: HouseholdMember[]
  batches: SettlementBatch[]
  memberships: JournalEntryLinkGroupMembership[]
  /** 割勘対象行の記録(どの行が割勘済みか、計画Issue #271) */
  sourceLinks: ExpenseSplitSourceLink[]
  /** クローズ済みのバッチごとの、クローズ時に自動で作った振替仕訳のid(再オープンで削除する対象、計画Issue #249) */
  closeEntries: { batchId: number; entryIds: number[] }[]
  /** 割勘の下書き(手動の一時保存・取り消しから)。保存日時の新しい順(計画Issue #410) */
  drafts: ExpenseSplitDraft[]
  /** 入力スナップショットを持つ割勘仕訳のid。取り消しで「下書きに戻す」を選べるのはこの割勘だけ(v20以前の割勘は含まれない) */
  recordedSnapshotEntryIds: number[]
}

export async function loadSplitSettleData(repos: SplitSettleRepositories): Promise<SplitSettleData> {
  const [
    entries,
    accounts,
    accountGroups,
    counterparties,
    counterpartyGroups,
    projects,
    projectGroups,
    members,
    batches,
    memberships,
    sourceLinks,
    drafts,
    recordedSnapshotEntryIds,
  ] = await Promise.all([
    repos.journalEntryRepository.findAll(),
    repos.accountRepository.findAll(),
    repos.accountGroupRepository.findAll(),
    repos.counterpartyRepository.findAll(),
    repos.counterpartyGroupRepository.findAll(),
    repos.projectRepository.findAll(),
    repos.projectGroupRepository.findAll(),
    repos.householdMemberRepository.findAll(),
    repos.settlementBatchRepository.findAll(),
    repos.journalEntryLinkGroupRepository.findAllMemberships(),
    repos.journalEntryRepository.findExpenseSplitSourceLinks === undefined
      ? []
      : repos.journalEntryRepository.findExpenseSplitSourceLinks(),
    repos.expenseSplitDraftRepository === undefined ? [] : repos.expenseSplitDraftRepository.findAll(),
    repos.expenseSplitDraftRepository === undefined ? [] : repos.expenseSplitDraftRepository.findRecordedEntryIds(),
  ])
  const closeEntries = (
    await Promise.all(
      batches
        .filter((b) => !b.isActive)
        .map(async (b) => ({ batchId: b.id, entryIds: await repos.settlementBatchRepository.findCloseEntryIds(b.id) })),
    )
  ).filter((c) => c.entryIds.length > 0)
  return {
    entries,
    accounts,
    accountGroups,
    counterparties,
    counterpartyGroups,
    projects,
    projectGroups,
    members,
    batches,
    memberships,
    sourceLinks,
    closeEntries,
    drafts,
    recordedSnapshotEntryIds,
  }
}

export interface SplitSettleDerived {
  filterContext: JournalEntryFilterContext
  filterOptions: JournalFilterOptions
  counterpartyCategories: TreeSelectCategory[]
  accountCategories: TreeSelectCategory[]
  /** 精算の仕訳の起票ダイアログのプロジェクト欄(計画Issue #341) */
  projectCategories: TreeSelectCategory[]
}

/** 絞り込みパネルと分担相手の選択ツリーに渡す、マスタから導いた値(JournalScreenと同じ組み立て) */
export function deriveSplitSettle(data: SplitSettleData, batchGroups: readonly SettlementBatchGroup[] = []): SplitSettleDerived {
  const { accountCategories, counterpartyCategories, projectCategories } = buildEditorCategories(data)
  return {
    filterContext: {
      accountGroups: data.accountGroups,
      counterparties: data.counterparties,
      counterpartyGroups: data.counterpartyGroups,
      projects: data.projects,
      projectGroups: data.projectGroups,
    },
    filterOptions: {
      accountCategories,
      counterpartyCategories,
      projectCategories,
      members: data.members.map((m) => ({ value: String(m.id), name: m.name, isActive: m.isActive })),
      batches: data.batches.map((b) => ({ value: String(b.id), name: b.name })),
      batchCategories: buildBatchCategories({ batches: data.batches, groups: batchGroups, closedBadge: true }),
      sourceTypes: buildSourceFilterChoices(data.entries),
      ...buildEntryRangeOptions(data.entries),
    },
    counterpartyCategories,
    accountCategories,
    projectCategories,
  }
}
