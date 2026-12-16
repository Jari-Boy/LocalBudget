import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '../../domain/account/Account'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../domain/account-group/AccountGroupRepository'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { KeywordRule } from '../../domain/keyword-rule/KeywordRule'
import type { KeywordRuleRepository } from '../../domain/keyword-rule/KeywordRuleRepository'
import type { CounterpartyRepository } from '../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../domain/counterparty-group/CounterpartyGroupRepository'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryRepository } from '../../domain/journal/JournalEntryRepository'
import { listDeletionBlocks, summarizeMasterUsage } from '../../domain/master/summarizeMasterUsage'
import type { RecurringTransactionRule } from '../../domain/recurring-transaction/RecurringTransactionRule'
import type { RecurringTransactionRuleRepository } from '../../domain/recurring-transaction/RecurringTransactionRuleRepository'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { HouseholdMemberRepository } from '../../domain/household-member/HouseholdMemberRepository'
import type { AccountBalanceRecordRepository } from '../../domain/reconciliation/AccountBalanceRecordRepository'
import { useEntityCreation } from '../common/entity-create/useEntityCreation'
import { AccountSelect } from './AccountSelect'
import { MergeDeleteCheck } from './MergeDeleteCheck'
import { summarizeNames } from './summarizeNames'
import { CounterpartySelect } from './CounterpartySelect'
import { describeDeletionBlocks } from './describeDeletionBlocks'
import { GroupedMasterTab, type GroupedMasterActions } from './GroupedMasterTab'
import { buildCounterpartyTree, parseNodeId } from './masterTreeNodes'
import type { MaybeAsync } from './maybeAsync'
import { toStoredKeyword, validateKeywordRuleInput } from './keywordRuleForm'
import { uniqueName } from './uniqueName'
import './master.css'
import { LoadingText } from '../common/loading-text/LoadingText'

export interface CounterpartyMasterTabProps {
  counterpartyRepository: MaybeAsync<
    Pick<
      CounterpartyRepository,
      | 'findAll'
      | 'create'
      | 'update'
      | 'delete'
      | 'deactivate'
      | 'activate'
      | 'merge'
    >
  >
  /** 取引先のキーワード(ルール)の表示・編集(計画Issue #219) */
  keywordRuleRepository: MaybeAsync<Pick<KeywordRuleRepository, 'findByCounterparty' | 'create' | 'update' | 'delete'>>
  counterpartyGroupRepository: MaybeAsync<
    Pick<CounterpartyGroupRepository, 'findAll' | 'create' | 'update' | 'delete'>
  >
  accountRepository: MaybeAsync<Pick<AccountRepository, 'findAll' | 'create'>>
  /** キーワードの科目の選択欄で、科目をグループの階層で見せるための科目グループ */
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'findAll' | 'create'>>
  /** 科目の登録フォームの名義の選択肢(世帯メンバー)。選択欄の「+ 新規追加」で科目を作るときに使う */
  householdMemberRepository: MaybeAsync<Pick<HouseholdMemberRepository, 'findAll'>>
  /** 科目を作るときの最初の残高の記録の保存先。渡さなければ、その欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'findAll'>>
  recurringTransactionRuleRepository: MaybeAsync<Pick<RecurringTransactionRuleRepository, 'findAll'>>
  settlementBatchRepository: MaybeAsync<Pick<SettlementBatchRepository, 'findAll'>>
}

interface LoadedData {
  counterparties: Counterparty[]
  groups: CounterpartyGroup[]
  accounts: Account[]
  accountGroups: AccountGroup[]
  members: HouseholdMember[]
  entries: JournalEntry[]
  rules: RecurringTransactionRule[]
  batches: SettlementBatch[]
  rulesById: Map<number, KeywordRule[]>
}

const LEAF_LABEL = '取引先'

/**
 * マスタ画面の「取引先」タブ(計画Issue #154)。グループと取引先をツリー表で表示し、右パネルで
 * 編集する(共通の画面はGroupedMasterTab)。取引先に固有の機能として、既定の科目の選択、
 * 登録済みパターンの追加・編集・削除、チェックした取引先の統合(いずれも現行の取引先管理画面から
 * 引き継ぐ)を持つ。仕訳・定期仕訳ルール・精算バッチの相手で使用中の取引先は削除できず、
 * 理由を表示する。パターンの削除は現行どおり確認なしで行う。
 */
export function CounterpartyMasterTab(props: CounterpartyMasterTabProps) {
  const {
    counterpartyRepository,
    keywordRuleRepository,
    counterpartyGroupRepository,
    accountRepository,
    accountGroupRepository,
    householdMemberRepository,
    journalEntryRepository,
    recurringTransactionRuleRepository,
    settlementBatchRepository,
  } = props
  const { t } = useTranslation('master')
  const { t: tCommon } = useTranslation('common')
  const [data, setData] = useState<LoadedData | null>(null)
  const [mergeResult, setMergeResult] = useState('')

  const load = useCallback(async () => {
    const [counterparties, groups, accounts, accountGroups, members, entries, rules, batches] = await Promise.all([
      counterpartyRepository.findAll(),
      counterpartyGroupRepository.findAll(),
      accountRepository.findAll(),
      accountGroupRepository.findAll(),
      householdMemberRepository.findAll(),
      journalEntryRepository.findAll(),
      recurringTransactionRuleRepository.findAll(),
      settlementBatchRepository.findAll(),
    ])
    const ruleLists = await Promise.all(counterparties.map((c) => keywordRuleRepository.findByCounterparty(c.id)))
    setData({
      counterparties,
      groups,
      accounts,
      accountGroups,
      members,
      entries,
      rules,
      batches,
      rulesById: new Map(counterparties.map((c, i) => [c.id, ruleLists[i]])),
    })
  }, [
    counterpartyRepository,
    keywordRuleRepository,
    counterpartyGroupRepository,
    accountRepository,
    accountGroupRepository,
    householdMemberRepository,
    journalEntryRepository,
    recurringTransactionRuleRepository,
    settlementBatchRepository,
  ])

  useEffect(() => {
    void load()
  }, [load])

  /** キーワードの科目の選択欄の「+ 新規追加」。作ったものは、読み込み済みのデータに足す */
  const { requests: creation, dialogs: creationDialogs } = useEntityCreation({
    repositories: { accountRepository, accountGroupRepository, accountBalanceRecordRepository: props.accountBalanceRecordRepository },
    data: { accountGroups: data?.accountGroups ?? [], members: data?.members ?? [], counterpartyGroups: [], projectGroups: [] },
    onCreated: {
      account: (created) => setData((prev) => (prev === null ? prev : { ...prev, accounts: [...prev.accounts, created] })),
      accountGroup: (created) => setData((prev) => (prev === null ? prev : { ...prev, accountGroups: [...prev.accountGroups, created] })),
      counterparty: () => {},
      counterpartyGroup: () => {},
      project: () => {},
      projectGroup: () => {},
    },
  })
  /** この画面の科目の選択欄は費用・収益だけ(取引先を持てるため)なので、作る科目の区分も費用・収益だけにする */
  const requestCreateAccount =
    creation.onRequestCreateAccount === undefined
      ? undefined
      : (apply: (id: number) => void) => creation.onRequestCreateAccount?.(apply, { categories: ['expense', 'revenue'], initialCategory: 'expense' })

  const tree = useMemo(
    () =>
      data
        ? buildCounterpartyTree({
            groups: data.groups,
            counterparties: data.counterparties,
            patternCountById: new Map([...data.rulesById].map(([id, list]) => [id, list.length])),
          })
        : null,
    [data],
  )
  const usage = useMemo(
    () =>
      data
        ? summarizeMasterUsage({
            entries: data.entries,
            budgets: [],
            rules: data.rules,
            settlementBatches: data.batches,
            accounts: [],
          })
        : null,
    [data],
  )

  if (data === null || tree === null || usage === null) {
    return <LoadingText>{tCommon('loading')}</LoadingText>
  }

  const actions: GroupedMasterActions = {
    applyUpdate: async (update) => {
      const { kind, id } = parseNodeId(update.id)
      const parentId = update.parentId === null ? null : parseNodeId(update.parentId).id
      if (kind === 'group') {
        await counterpartyGroupRepository.update(id, { parentGroupId: parentId, sortOrder: update.sortOrder })
      } else {
        await counterpartyRepository.update(id, { counterpartyGroupId: parentId, sortOrder: update.sortOrder })
      }
    },
    createGroup: async (parentGroupId) =>
      (
        await counterpartyGroupRepository.create({
          name: uniqueName(t('accountTab.newGroupName'), data.groups.map((g) => g.name)),
          parentGroupId,
        })
      ).id,
    createLeaf: async (counterpartyGroupId) =>
      (
        await counterpartyRepository.create({
          name: uniqueName(t('groupedTab.newLeafName', { leaf: LEAF_LABEL }), data.counterparties.map((c) => c.name)),
          counterpartyGroupId,
        })
      ).id,
    rename: async (nodeId, name) => {
      const { kind, id } = parseNodeId(nodeId)
      if (kind === 'group') await counterpartyGroupRepository.update(id, { name })
      else await counterpartyRepository.update(id, { name })
    },
    setLeafActive: async (id, active) => {
      if (active) await counterpartyRepository.activate(id)
      else await counterpartyRepository.deactivate(id)
    },
    remove: async (nodeId) => {
      const { kind, id } = parseNodeId(nodeId)
      if (kind === 'group') await counterpartyGroupRepository.delete(id)
      else await counterpartyRepository.delete(id)
    },
  }

  return (
    <>
    <GroupedMasterTab
      tree={tree}
      columns={['キーワード', '状態']}
      leafLabel={LEAF_LABEL}
      favoriteKind="counterparty"
      actions={actions}
      isLeafActive={(id) => data.counterparties.find((c) => c.id === id)?.isActive ?? true}
      leafBlockedText={(id) =>
        describeDeletionBlocks(listDeletionBlocks('counterparty', usage.get('counterparty', id)), t)
      }
      onChanged={load}
      renderLeafExtra={(id, { reload, busy }) => {
        const counterparty = data.counterparties.find((c) => c.id === id)
        if (!counterparty) return null
        return (
          <CounterpartyExtra
            counterparty={counterparty}
            accounts={data.accounts}
            accountGroups={data.accountGroups}
            rules={data.rulesById.get(id) ?? []}
            repository={keywordRuleRepository}
            reload={reload}
            busy={busy}
            onRequestCreateAccount={requestCreateAccount}
          />
        )
      }}
      notice={mergeResult}
      renderSelection={(checkedIds, { reload }) => (
        <MergePanel
          counterparties={data.counterparties.filter((c) => checkedIds.includes(c.id))}
          counterpartyGroups={data.groups}
          repository={counterpartyRepository}
          onMerged={async (message) => {
            setMergeResult(message)
            await reload()
          }}
        />
      )}
    />
    {creationDialogs}
    </>
  )
}

interface CounterpartyExtraProps {
  counterparty: Counterparty
  accounts: readonly Account[]
  /** キーワードの科目の選択欄で、科目をグループの階層で見せるための科目グループ */
  accountGroups: readonly AccountGroup[]
  /** この取引先のキーワードルール */
  rules: readonly KeywordRule[]
  repository: CounterpartyMasterTabProps['keywordRuleRepository']
  reload: () => Promise<void>
  busy: boolean
  /** 渡すと、科目の選択欄に「+ 新規追加」を出す。作った科目のidを受け取る関数を渡して呼ぶ */
  onRequestCreateAccount?: (apply: (id: number) => void) => void
}

/**
 * 取引先の右パネルに足す欄: この取引先のキーワード(ルール)の管理(計画Issue #219)。キーワードごとに
 * 科目(費用・収益)を選べる。「既定の科目」の欄は無い(科目の対応はキーワードマスタに一本化した)。
 * 追加・編集・削除はキーワードタブ・勘定科目タブと共通の検証(keywordRuleForm)を通る。
 */
function CounterpartyExtra({ counterparty, accounts, accountGroups, rules, repository, reload, busy, onRequestCreateAccount }: CounterpartyExtraProps) {
  const { t } = useTranslation('master')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [newPattern, setNewPattern] = useState('')
  const [newAccountId, setNewAccountId] = useState<number | null>(null)
  /** 「キーワードを追加」を押すと、入力欄(キーワードと科目)が出る(計画Issue #219) */
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  /** 取引先を持てる科目(費用・収益)。有効なもの、およびすでにキーワードに選ばれているもの */
  const rulesAccountKey = rules.flatMap((r) => (r.accountId === null ? [] : [r.accountId])).join(',')
  const isOptionAccount = useMemo(() => {
    const usedAccountIds = new Set(rulesAccountKey === '' ? [] : rulesAccountKey.split(',').map(Number))
    return (a: Account) => (a.category === 'expense' || a.category === 'revenue') && (a.isActive || usedAccountIds.has(a.id))
  }, [rulesAccountKey])
  const trimmedNew = newPattern.trim()
  const trimmedEdit = editDraft.trim()
  const accountOf = (id: number | null) => (id === null ? null : (accounts.find((a) => a.id === id) ?? null))

  /** キーワードタブ・勘定科目タブと共通の検証(keywordRuleForm)。問題があれば理由を表示して保存しない */
  const validate = (text: string, accountId: number | null, selfId: number | null): boolean => {
    const problem = validateKeywordRuleInput({
      pattern: text,
      counterpartyId: counterparty.id,
      accountId,
      account: accountOf(accountId),
      siblings: rules.filter((r) => r.id !== selfId),
    })
    setError(problem === null ? '' : t(`keywordTab.errors.${problem}`))
    return problem === null
  }

  const run = async (action: () => unknown) => {
    setWorking(true)
    setError('')
    try {
      await action()
      await reload()
    } catch {
      setError(t('counterpartyTab.patternError'))
    } finally {
      setWorking(false)
    }
  }
  const disabled = busy || working

  const accountSelect = (label: string, value: number | null, onChange: (accountId: number | null) => void) => (
    <AccountSelect
      label={label}
      accounts={accounts}
      accountGroups={accountGroups}
      filter={isOptionAccount}
      disabled={disabled}
      value={value === null ? '' : String(value)}
      emptyLabel={t('counterpartyTab.accountNone')}
      onChange={(next) => onChange(next === '' ? null : Number(next))}
      onCreate={onRequestCreateAccount === undefined ? undefined : () => onRequestCreateAccount((id) => onChange(id))}
    />
  )

  return (
    <section className="master-subsection" aria-label={t('counterpartyTab.patternsTitle', { count: rules.length })}>
      <h3 className="master-subsection__title">{t('counterpartyTab.patternsTitle', { count: rules.length })}</h3>
      <p className="master-note">{t('counterpartyTab.patternsNote')}</p>
      {rules.length === 0 && <p className="master-note">{t('counterpartyTab.patternsEmpty')}</p>}
      <ul className="master-list">
        {rules.map((rule) =>
          editingId === rule.id ? (
            <li key={rule.id} className="master-list__item">
              <input
                className="master-field__control"
                aria-label={t('counterpartyTab.patternInput')}
                value={editDraft}
                onChange={(event) => setEditDraft(event.target.value)}
              />
              <button
                type="button"
                className="master-btn master-btn--primary"
                disabled={disabled || trimmedEdit === ''}
                onClick={() =>
                  void run(async () => {
                    if (!validate(trimmedEdit, rule.accountId, rule.id)) return
                    await repository.update(rule.id, { pattern: toStoredKeyword(trimmedEdit) })
                    setEditingId(null)
                  })
                }
              >
                {t('counterpartyTab.patternSave')}
              </button>
              <button type="button" className="master-btn" onClick={() => setEditingId(null)}>
                {t('counterpartyTab.patternCancel')}
              </button>
            </li>
          ) : (
            <li key={rule.id} className="master-list__item">
              <span className="master-list__text">{rule.pattern}</span>
              {accountSelect(t('counterpartyTab.patternAccountLabel', { pattern: rule.pattern }), rule.accountId, (accountId) =>
                void run(async () => {
                  if (!validate(rule.pattern, accountId, rule.id)) return
                  await repository.update(rule.id, { accountId })
                }),
              )}
              <button
                type="button"
                className="master-btn"
                disabled={disabled}
                aria-label={t('counterpartyTab.patternEditLabel', { pattern: rule.pattern })}
                onClick={() => {
                  setEditingId(rule.id)
                  setEditDraft(rule.pattern)
                  setError('')
                }}
              >
                {t('counterpartyTab.patternEdit')}
              </button>
              <button
                type="button"
                className="master-btn"
                disabled={disabled}
                aria-label={t('counterpartyTab.patternDeleteLabel', { pattern: rule.pattern })}
                onClick={() => void run(() => repository.delete(rule.id))}
              >
                {t('counterpartyTab.patternDelete')}
              </button>
            </li>
          ),
        )}
      </ul>
      {adding ? (
        <div className="master-list__item">
          <input
            className="master-field__control"
            aria-label={t('counterpartyTab.patternNewInput')}
            placeholder={t('counterpartyTab.patternPlaceholder')}
            value={newPattern}
            onChange={(event) => setNewPattern(event.target.value)}
          />
          {accountSelect(t('counterpartyTab.patternNewAccountLabel'), newAccountId, setNewAccountId)}
          <button
            type="button"
            className="master-btn master-btn--primary"
            disabled={disabled || trimmedNew === ''}
            onClick={() =>
              void run(async () => {
                if (!validate(trimmedNew, newAccountId, null)) return
                await repository.create({ pattern: toStoredKeyword(trimmedNew), counterpartyId: counterparty.id, accountId: newAccountId })
                setNewPattern('')
                setNewAccountId(null)
                setAdding(false)
              })
            }
          >
            {t('counterpartyTab.patternAddSubmit')}
          </button>
          <button
            type="button"
            className="master-btn"
            onClick={() => {
              setAdding(false)
              setNewPattern('')
              setNewAccountId(null)
              setError('')
            }}
          >
            {t('counterpartyTab.patternCancel')}
          </button>
        </div>
      ) : (
        <div className="master-actions">
          <button
            type="button"
            className="master-btn"
            disabled={disabled}
            onClick={() => {
              setAdding(true)
              setEditingId(null)
              setError('')
            }}
          >
            {t('counterpartyTab.patternAdd')}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="master-error">
          {error}
        </p>
      )}
    </section>
  )
}

interface MergePanelProps {
  counterparties: readonly Counterparty[]
  /** 統合先の選択欄で、取引先をグループの階層で見せるための取引先グループ */
  counterpartyGroups: readonly CounterpartyGroup[]
  repository: CounterpartyMasterTabProps['counterpartyRepository']
  onMerged: (message: string) => Promise<void>
}

/** チェックした取引先(2件以上)を1つに統合する。統合先を選び、確認を経て実行する(現行画面と同じ流れ) */
function MergePanel({ counterparties, counterpartyGroups, repository, onMerged }: MergePanelProps) {
  const { t } = useTranslation('master')
  const [targetId, setTargetId] = useState('')
  const [deleteSources, setDeleteSources] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  if (counterparties.length < 2) return null
  const target = counterparties.find((c) => String(c.id) === targetId)
  const sources = counterparties.filter((c) => c.id !== target?.id)
  const sourceNames = summarizeNames(sources.map((s) => s.name))

  const execute = async () => {
    if (!target) return
    setWorking(true)
    setError('')
    try {
      await repository.merge(target.id, sources.map((s) => s.id), { deleteSources })
      setConfirming(false)
      setTargetId('')
      await onMerged(
        t(deleteSources ? 'bulk.mergeDoneDelete' : 'counterpartyTab.mergeDone', { sources: sourceNames, target: target.name }),
      )
    } catch {
      setConfirming(false)
      setError(t('counterpartyTab.mergeError'))
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="master-subsection" aria-label={t('counterpartyTab.mergeRegion')}>
      <h3 className="master-subsection__title">{t('bulk.mergeTitle', { kind: t('bulk.mergeKindCounterparty') })}</h3>
      <div className="master-field">
        <span className="master-field__label">{t('counterpartyTab.mergeTarget')}</span>
        <CounterpartySelect
          label={t('counterpartyTab.mergeTarget')}
          counterparties={counterparties}
          counterpartyGroups={counterpartyGroups}
          value={targetId}
          emptyLabel={t('counterpartyTab.mergeChoose')}
          onChange={(value) => {
            setTargetId(value)
            setConfirming(false)
          }}
        />
      </div>
      <MergeDeleteCheck
        checked={deleteSources}
        onChange={(checked) => {
          setDeleteSources(checked)
          setConfirming(false)
        }}
        sourceNames={sourceNames}
        disabled={working}
      />
      {confirming && target ? (
        <>
          <p className="master-note master-note--lines">
            {t(deleteSources ? 'bulk.mergeConfirmDelete' : 'counterpartyTab.mergeConfirm', {
              sources: sourceNames,
              target: target.name,
            })}
          </p>
          <div className="master-actions">
            <button type="button" className="master-btn master-btn--danger" disabled={working} onClick={() => void execute()}>
              {t(deleteSources ? 'bulk.mergeRunDelete' : 'counterpartyTab.mergeRun')}
            </button>
            <button type="button" className="master-btn" onClick={() => setConfirming(false)}>
              {t('counterpartyTab.patternCancel')}
            </button>
          </div>
        </>
      ) : (
        <div className="master-actions">
          <button type="button" className="master-btn" disabled={!target} onClick={() => setConfirming(true)}>
            {t('counterpartyTab.mergeStart')}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="master-error">
          {error}
        </p>
      )}
    </section>
  )
}
