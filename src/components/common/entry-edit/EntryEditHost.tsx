import { useEffect, useMemo } from 'react'
import type { Account } from '../../../domain/account/Account'
import type { AccountGroup } from '../../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../../domain/account-group/AccountGroupRepository'
import type { AccountRepository } from '../../../domain/account/AccountRepository'
import type { AccountBalanceRecordRepository } from '../../../domain/reconciliation/AccountBalanceRecordRepository'
import type { Counterparty } from '../../../domain/counterparty/Counterparty'
import type { CounterpartyRepository } from '../../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../../domain/counterparty-group/CounterpartyGroupRepository'
import type { HouseholdMember } from '../../../domain/household-member/HouseholdMember'
import type { JournalEntry, UpdateJournalEntryInput } from '../../../domain/journal/JournalEntry'
import type { JournalEntryRepository } from '../../../domain/journal/JournalEntryRepository'
import type { Project } from '../../../domain/project/Project'
import type { ProjectRepository } from '../../../domain/project/ProjectRepository'
import type { ProjectGroup } from '../../../domain/project-group/ProjectGroup'
import type { ProjectGroupRepository } from '../../../domain/project-group/ProjectGroupRepository'
import type { NewSettlementBatchInput, SettlementBatch } from '../../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../../domain/settlement-batch/SettlementBatchRepository'
import type { JournalEditorMaster } from '../../journal-entry/JournalEntryEditor'
import { useEntityCreation } from '../entity-create/useEntityCreation'
import type { MaybeAsync } from '../../master/maybeAsync'
import { buildEditorCategories } from './buildEditorCategories'
import { EntryEditDialog, type EntryEditCreation } from './EntryEditDialog'

/** 仕訳の編集と、選択欄の「+ 〜を追加」に必要なRepository。同期の実装とWeb Worker越しの非同期の実装のどちらも受け取れる(計画Issue #382) */
export interface EntryEditRepositories {
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'update'>>
  accountRepository: MaybeAsync<Pick<AccountRepository, 'create'>>
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'create'>>
  /** 科目を作るときの最初の残高の記録の保存先。渡さなければ、その欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
  counterpartyRepository: MaybeAsync<Pick<CounterpartyRepository, 'create'>>
  counterpartyGroupRepository: MaybeAsync<Pick<CounterpartyGroupRepository, 'create'>>
  projectRepository: MaybeAsync<Pick<ProjectRepository, 'create'>>
  projectGroupRepository: MaybeAsync<Pick<ProjectGroupRepository, 'create'>>
  settlementBatchRepository: MaybeAsync<Pick<SettlementBatchRepository, 'create'>>
}

/** 編集ダイアログの選択欄に出すマスタ(画面が読み込み済みのもの) */
export interface EntryEditData {
  accounts: readonly Account[]
  accountGroups: readonly AccountGroup[]
  counterparties: readonly Counterparty[]
  counterpartyGroups: readonly CounterpartyGroup[]
  projects: readonly Project[]
  projectGroups: readonly ProjectGroup[]
  members: readonly HouseholdMember[]
  batches: readonly SettlementBatch[]
}

export interface EntryEditHostProps<R> {
  entry: JournalEntry
  data: EntryEditData
  repositories: EntryEditRepositories
  /** 書き込みのあとに、画面のデータを読み直す。読み直した結果を返せるときは返す(onSaved に渡す) */
  onChanged: () => Promise<R>
  /** 保存に成功したあと、閉じる前に呼ぶ。編集前の仕訳と、読み直した結果を渡す(割勘タブの、選んだ行が対象でなくなったことの検出に使う) */
  onSaved?: (before: JournalEntry, fresh: R) => void
  onClose: () => void
  /** 編集ダイアログの注記(その画面で保たれるものを伝える) */
  note?: string
}

/**
 * 「仕訳を編集」の共通の受け口(計画Issue #382)。仕訳画面へ移らずに、画面のその場で仕訳を編集できるようにする。
 * 編集ダイアログ(EntryEditDialog)と、保存(Repositoryの update → 画面のデータの読み直し)、選択欄の「+ 〜を追加」
 * (科目・取引先・プロジェクト・精算バッチ。作成ダイアログは編集ダイアログの上に重なるため入れ子用のz-index 26)を持つ。
 * 割勘タブ(計画Issue #378で作り、ここへ載せ替えた)・分析・予算・割勘履歴・精算が共用する。削除は含めない。
 * 呼び出し側は、開いている仕訳を持ち、閉じる(onClose)とき・保存のあと(onSaved)に、自分の画面の状態を整える。
 */
export function EntryEditHost<R>({ entry, data, repositories, onChanged, onSaved, onClose, note }: EntryEditHostProps<R>) {

  // 分析・予算では、内訳のダイアログ(ModalDialog、z-index 60)の上に編集ダイアログを重ねる。選択欄のポップアップ(65)・確認ダイアログ(30)は
  // 編集ダイアログの上に出す必要があるので、編集ダイアログを60より上げるのではなく、開いている間だけ読み物のダイアログを下げる(ModalDialog.css)
  useEffect(() => {
    document.body.setAttribute('data-entry-edit-open', '')
    return () => document.body.removeAttribute('data-entry-edit-open')
  }, [])

  const categories = useMemo(() => buildEditorCategories(data), [data])
  const master = useMemo<JournalEditorMaster>(
    () => ({
      accounts: data.accounts,
      accountCategories: categories.accountCategories,
      counterpartyCategories: categories.counterpartyCategories,
      projectCategories: categories.projectCategories,
      members: data.members,
      batches: data.batches,
    }),
    [data.accounts, data.members, data.batches, categories],
  )

  /** 精算バッチをその場で作る(行の精算バッチの選択肢の「+ 新しいバッチ」)。作ったあとデータを読み直し、選択肢に出す */
  const createBatch = async (input: NewSettlementBatchInput) => {
    const created = await repositories.settlementBatchRepository.create({ ...input, type: 'expense_splitting' })
    await onChanged()
    return created
  }
  // 作ったものは、画面のデータの読み直しで選択肢に出す。作成ダイアログは編集ダイアログの上に重なる(入れ子)
  const reload = async () => {
    await onChanged()
  }
  const { requests, dialogs: creationDialogs } = useEntityCreation({
    repositories,
    data,
    nested: true,
    onCreated: {
      account: reload,
      accountGroup: reload,
      counterparty: reload,
      counterpartyGroup: reload,
      project: reload,
      projectGroup: reload,
    },
  })
  const creation: EntryEditCreation = { onCreateBatch: createBatch, ...requests }

  /** 仕訳画面の保存と同じ update(行のidによる差分更新)で書き、データを読み直す。失敗は例外のまま返し、ダイアログの中にエラーを出して開いたままにする */
  const save = async (input: UpdateJournalEntryInput) => {
    await repositories.journalEntryRepository.update(entry.id, input)
    const fresh = await onChanged()
    onSaved?.(entry, fresh)
    onClose()
  }

  return (
    <>
      <EntryEditDialog key={entry.id} entry={entry} master={master} creation={creation} note={note} onSave={save} onClose={onClose} />

      {creationDialogs}
    </>
  )
}
