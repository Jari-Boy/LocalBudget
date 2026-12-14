import { useState, type ReactNode } from 'react'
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
import type { Project } from '../../../domain/project/Project'
import type { ProjectRepository } from '../../../domain/project/ProjectRepository'
import type { ProjectGroup } from '../../../domain/project-group/ProjectGroup'
import type { ProjectGroupRepository } from '../../../domain/project-group/ProjectGroupRepository'
import { AccountCreateForm, type CreatableAccountCategory } from '../../master/AccountCreateForm'
import type { MaybeAsync } from '../../master/maybeAsync'
import { QuickCreateDialog } from '../../statement-import/QuickCreateDialog'

/**
 * 作成ダイアログが書き込むRepository。同期の実装とWeb Worker越しの非同期の実装のどちらも受け取れる。
 * 種類(科目・取引先・プロジェクト)ごとに、本体とグループの2つが揃っていれば、その種類の要求を返す。
 * 画面が使わない種類のRepositoryは渡さなくてよい(キーワードの画面は、プロジェクトを作らない)
 */
export interface EntityCreationRepositories {
  accountRepository?: MaybeAsync<Pick<AccountRepository, 'create'>>
  accountGroupRepository?: MaybeAsync<Pick<AccountGroupRepository, 'create'>>
  /** 科目を作るときの最初の残高の記録の保存先。渡さなければ、その欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
  counterpartyRepository?: MaybeAsync<Pick<CounterpartyRepository, 'create'>>
  counterpartyGroupRepository?: MaybeAsync<Pick<CounterpartyGroupRepository, 'create'>>
  projectRepository?: MaybeAsync<Pick<ProjectRepository, 'create'>>
  projectGroupRepository?: MaybeAsync<Pick<ProjectGroupRepository, 'create'>>
}

/** 作成ダイアログの選択欄に出す、画面が読み込み済みのマスタ */
export interface EntityCreationData {
  accountGroups: readonly AccountGroup[]
  members: readonly HouseholdMember[]
  counterpartyGroups: readonly CounterpartyGroup[]
  projectGroups: readonly ProjectGroup[]
}

/**
 * 作ったものを、呼び出し側の画面のデータに反映する通知。画面が読み直す方式なら全部を読み直しにつなぎ、
 * ローカルの state に足す方式なら、渡された実体を足す。作成の完了(適用・ダイアログを閉じる)は、この通知が終わってから行う
 */
export interface EntityCreatedHandlers {
  account: (created: Account) => void | Promise<void>
  accountGroup: (created: AccountGroup) => void | Promise<void>
  counterparty: (created: Counterparty) => void | Promise<void>
  counterpartyGroup: (created: CounterpartyGroup) => void | Promise<void>
  project: (created: Project) => void | Promise<void>
  projectGroup: (created: ProjectGroup) => void | Promise<void>
}

export interface EntityCreationOptions {
  repositories: EntityCreationRepositories
  data: EntityCreationData
  onCreated: EntityCreatedHandlers
  /** 別のダイアログの上に重ねて出すとき true(背面の重なり順を1段上げる) */
  nested?: boolean
  /** 科目の登録フォームの「今日」(初期残高の日付などの基準)。省略時はフォームの既定 */
  today?: string
}

/**
 * 科目の登録フォームの区分の指定。選択欄に出る科目の区分に合わせる(選べない区分の科目を作って、作った科目が選択欄に出ない、を防ぐ)。
 * 例: 取引先の既定の科目は費用・収益だけ、取込マッピングは資産・負債だけ(資本を出さない)。省略時は全区分で、初期は費用
 */
export interface AccountCreationScope {
  categories?: readonly CreatableAccountCategory[]
  initialCategory?: CreatableAccountCategory
}

/** 選択欄の「+ 新規追加」へつなぐ要求。作ったもののidを適用する関数を受け取り、作成ダイアログを開く。Repositoryが揃わない種類は undefined */
export interface EntityCreationRequests {
  onRequestCreateAccount?: (apply: (id: number, created?: Account) => void, scope?: AccountCreationScope) => void
  onRequestCreateProject?: (apply: (id: number) => void) => void
  onRequestCreateCounterparty?: (apply: (id: number) => void) => void
}

type Applier<T> = { apply: (id: number, created?: T) => void }
type AccountApplier = Applier<Account> & { scope?: AccountCreationScope }

/**
 * 科目・取引先・プロジェクトを、選択欄の「+ 新規追加」からその場で作る導線の共通部品。
 * 画面は、requests を JournalLinesEditor などの onRequestCreate* に渡し、dialogs を画面のどこかに描く。
 * 以前は仕訳画面・定期仕訳・仕訳の編集ダイアログがそれぞれ同じ組み立てを持っていた。
 */
export function useEntityCreation({
  repositories,
  data,
  onCreated,
  nested = false,
  today,
}: EntityCreationOptions): { requests: EntityCreationRequests; dialogs: ReactNode } {
  const [accountDialog, setAccountDialog] = useState<AccountApplier | null>(null)
  const [projectDialog, setProjectDialog] = useState<Applier<never> | null>(null)
  const [counterpartyDialog, setCounterpartyDialog] = useState<Applier<never> | null>(null)

  const { accountRepository, accountGroupRepository, counterpartyRepository, counterpartyGroupRepository, projectRepository, projectGroupRepository } =
    repositories
  const canAccount = accountRepository !== undefined && accountGroupRepository !== undefined
  const canProject = projectRepository !== undefined && projectGroupRepository !== undefined
  const canCounterparty = counterpartyRepository !== undefined && counterpartyGroupRepository !== undefined

  const requests: EntityCreationRequests = {
    onRequestCreateAccount: canAccount ? (apply, scope) => setAccountDialog({ apply, scope }) : undefined,
    onRequestCreateProject: canProject ? (apply) => setProjectDialog({ apply }) : undefined,
    onRequestCreateCounterparty: canCounterparty ? (apply) => setCounterpartyDialog({ apply }) : undefined,
  }

  const dialogs = (
    <>
      {canAccount && accountDialog !== null && (
        <div className={nested ? 'import-dialog__backdrop import-dialog__backdrop--nested' : 'import-dialog__backdrop'}>
          <div role="dialog" aria-modal="true" aria-label="科目を登録" className="import-dialog import-dialog--wide">
            <AccountCreateForm
              accountRepository={accountRepository}
              balanceRecordRepository={repositories.accountBalanceRecordRepository}
              groups={[...data.accountGroups]}
              householdMembers={[...data.members]}
              initialCategory={accountDialog.scope?.initialCategory ?? 'expense'}
              categories={accountDialog.scope?.categories}
              today={today}
              onCreateGroup={async (input) => {
                const created = await accountGroupRepository.create(input)
                await onCreated.accountGroup(created)
                return created
              }}
              onCreated={async (created) => {
                await onCreated.account(created)
                accountDialog.apply(created.id, created)
                setAccountDialog(null)
              }}
              onCancel={() => setAccountDialog(null)}
            />
          </div>
        </div>
      )}

      {canProject && projectDialog !== null && (
        <QuickCreateDialog
          nested={nested}
          title="プロジェクトを追加"
          nameLabel="プロジェクト名"
          groupField={{
            label: 'プロジェクトグループ',
            groups: [...data.projectGroups],
            onCreate: async (name, parentGroupId) => {
              const created = await projectGroupRepository.create({ name, parentGroupId })
              await onCreated.projectGroup(created)
              return created.id
            },
          }}
          onSubmit={async (name, groupId) => {
            const created = await projectRepository.create({ name, projectGroupId: groupId })
            await onCreated.project(created)
            projectDialog.apply(created.id)
            setProjectDialog(null)
          }}
          onCancel={() => setProjectDialog(null)}
        />
      )}

      {canCounterparty && counterpartyDialog !== null && (
        <QuickCreateDialog
          nested={nested}
          title="取引先を追加"
          nameLabel="取引先名"
          groupField={{
            label: '取引先グループ',
            groups: [...data.counterpartyGroups],
            onCreate: async (name, parentGroupId) => {
              const created = await counterpartyGroupRepository.create({ name, parentGroupId })
              await onCreated.counterpartyGroup(created)
              return created.id
            },
          }}
          onSubmit={async (name, groupId) => {
            const created = await counterpartyRepository.create({ name, counterpartyGroupId: groupId })
            await onCreated.counterparty(created)
            counterpartyDialog.apply(created.id)
            setCounterpartyDialog(null)
          }}
          onCancel={() => setCounterpartyDialog(null)}
        />
      )}
    </>
  )

  return { requests, dialogs }
}
