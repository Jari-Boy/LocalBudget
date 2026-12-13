import { useEffect, useMemo, useState } from 'react'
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
import { AccountCreateForm } from '../../master/AccountCreateForm'
import type { MaybeAsync } from '../../master/maybeAsync'
import { QuickCreateDialog } from '../../statement-import/QuickCreateDialog'
import { buildEditorCategories } from './buildEditorCategories'
import { EntryEditDialog, type EntryEditCreation } from './EntryEditDialog'

/** 仕訳の編集と、選択欄の「+ 新規追加」に必要なRepository。同期の実装とWeb Worker越しの非同期の実装のどちらも受け取れる(計画Issue #382) */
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

type Applier<T> = { apply: (id: number, created?: T) => void }

/**
 * 「仕訳を編集」の共通の受け口(計画Issue #382)。仕訳画面へ移らずに、画面のその場で仕訳を編集できるようにする。
 * 編集ダイアログ(EntryEditDialog)と、保存(Repositoryの update → 画面のデータの読み直し)、選択欄の「+ 新規追加」
 * (科目・取引先・プロジェクト・精算バッチ。作成ダイアログは編集ダイアログの上に重なるため入れ子用のz-index 26)を持つ。
 * 割勘タブ(計画Issue #378で作り、ここへ載せ替えた)・分析・予算・割勘履歴・精算が共用する。削除は含めない。
 * 呼び出し側は、開いている仕訳を持ち、閉じる(onClose)とき・保存のあと(onSaved)に、自分の画面の状態を整える。
 */
export function EntryEditHost<R>({ entry, data, repositories, onChanged, onSaved, onClose, note }: EntryEditHostProps<R>) {
  const [counterpartyDialog, setCounterpartyDialog] = useState<Applier<never> | null>(null)
  const [projectDialog, setProjectDialog] = useState<Applier<never> | null>(null)
  const [accountDialog, setAccountDialog] = useState<Applier<Account> | null>(null)

  // 分析・予算では、内訳のダイアログ(ModalDialog、z-index 60)の上に編集ダイアログを重ねる。選択欄のポップアップ・確認ダイアログ(30)は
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
  const creation: EntryEditCreation = {
    onCreateBatch: createBatch,
    onRequestCreateCounterparty: (apply) => setCounterpartyDialog({ apply }),
    onRequestCreateProject: (apply) => setProjectDialog({ apply }),
    onRequestCreateAccount: (apply) => setAccountDialog({ apply }),
  }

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

      {accountDialog !== null && (
        <div className="import-dialog__backdrop import-dialog__backdrop--nested">
          <div role="dialog" aria-modal="true" aria-label="科目を登録" className="import-dialog import-dialog--wide">
            <AccountCreateForm
              accountRepository={repositories.accountRepository}
              balanceRecordRepository={repositories.accountBalanceRecordRepository}
              groups={[...data.accountGroups]}
              householdMembers={[...data.members]}
              initialCategory="expense"
              onCreateGroup={async (input) => {
                const created = await repositories.accountGroupRepository.create(input)
                await onChanged()
                return created
              }}
              onCreated={async (created) => {
                await onChanged()
                accountDialog.apply(created.id, created)
                setAccountDialog(null)
              }}
              onCancel={() => setAccountDialog(null)}
            />
          </div>
        </div>
      )}

      {projectDialog !== null && (
        <QuickCreateDialog
          nested
          title="プロジェクトを追加"
          nameLabel="プロジェクト名"
          groupField={{
            label: 'プロジェクトグループ',
            groups: [...data.projectGroups],
            onCreate: async (name, parentGroupId) => {
              const created = await repositories.projectGroupRepository.create({ name, parentGroupId })
              await onChanged()
              return created.id
            },
          }}
          onSubmit={async (name, groupId) => {
            const created = await repositories.projectRepository.create({ name, projectGroupId: groupId })
            await onChanged()
            projectDialog.apply(created.id)
            setProjectDialog(null)
          }}
          onCancel={() => setProjectDialog(null)}
        />
      )}

      {counterpartyDialog !== null && (
        <QuickCreateDialog
          nested
          title="取引先を追加"
          nameLabel="取引先名"
          groupField={{
            label: '取引先グループ',
            groups: [...data.counterpartyGroups],
            onCreate: async (name, parentGroupId) => {
              const created = await repositories.counterpartyGroupRepository.create({ name, parentGroupId })
              await onChanged()
              return created.id
            },
          }}
          onSubmit={async (name, groupId) => {
            const created = await repositories.counterpartyRepository.create({ name, counterpartyGroupId: groupId })
            await onChanged()
            counterpartyDialog.apply(created.id)
            setCounterpartyDialog(null)
          }}
          onCancel={() => setCounterpartyDialog(null)}
        />
      )}
    </>
  )
}
