import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TreeTable } from '../common/tree-table/TreeTable'
import type { TreeTableNode } from '../common/tree-table/treeTableModel'
import type { Account } from '../../domain/account/Account'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../domain/account-group/AccountGroupRepository'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyRepository } from '../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../domain/counterparty-group/CounterpartyGroupRepository'
import type { KeywordRule } from '../../domain/keyword-rule/KeywordRule'
import type { KeywordRuleRepository } from '../../domain/keyword-rule/KeywordRuleRepository'
import type { AccountBalanceRecordRepository } from '../../domain/reconciliation/AccountBalanceRecordRepository'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { HouseholdMemberRepository } from '../../domain/household-member/HouseholdMemberRepository'
import { useEntityCreation } from '../common/entity-create/useEntityCreation'
import { AccountSelect } from './AccountSelect'
import { CounterpartySelect } from './CounterpartySelect'
import { KeywordBulkPanel } from './KeywordBulkPanel'
import {
  nextSortState,
  planBulkChange,
  type BulkChoice,
  sortKeywordRules,
  toStoredKeyword,
  validateKeywordRuleInput,
  type KeywordSortState,
} from './keywordRuleForm'
import type { MaybeAsync } from './maybeAsync'
import { StickyToolbar } from '../common/sticky/StickyToolbar'
import './master.css'

/** キーワードの取引先に選べるのは、有効な取引先(現在の値は、無効でも残る) */
const isActiveCounterparty = (counterparty: Counterparty) => counterparty.isActive

/** キーワードの科目に選べるのは、有効で、システム管理ではない科目 */
const isSelectableAccount = (account: Account) => account.isActive && !account.isSystemManaged

export interface KeywordMasterTabProps {
  keywordRuleRepository: MaybeAsync<Pick<KeywordRuleRepository, 'findAll' | 'create' | 'update' | 'delete'>>
  counterpartyRepository: MaybeAsync<Pick<CounterpartyRepository, 'findAll' | 'create'>>
  /** 取引先の選択欄で、取引先をグループの階層で見せるための取引先グループ */
  counterpartyGroupRepository: MaybeAsync<Pick<CounterpartyGroupRepository, 'findAll' | 'create'>>
  accountRepository: MaybeAsync<Pick<AccountRepository, 'findAll' | 'create'>>
  /** 科目の選択欄で、科目をグループの階層で見せるための科目グループ */
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'findAll' | 'create'>>
  /** 科目の登録フォームの名義の選択肢(世帯メンバー)。選択欄の「+ 新規追加」で科目を作るときに使う */
  householdMemberRepository: MaybeAsync<Pick<HouseholdMemberRepository, 'findAll'>>
  /** 科目を作るときの最初の残高の記録の保存先。渡さなければ、その欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
}

interface Draft {
  /** 編集中のルールのid。新規追加ならnull */
  id: number | null
  pattern: string
  counterpartyId: number | null
  accountId: number | null
}

const nodeId = (ruleId: number) => `kw:${ruleId}`
const ruleIdOf = (id: string) => Number(id.slice(3))

const NEW_DRAFT: Draft = { id: null, pattern: '', counterpartyId: null, accountId: null }

const isPlCategory = (account: Pick<Account, 'category'> | null | undefined) =>
  account?.category === 'revenue' || account?.category === 'expense'

/**
 * マスタ画面の「キーワード」タブ(計画Issue #219)。摘要のキーワードから取引先(任意)と相手科目(任意)を
 * 推定するルール(keyword_rules)を、左に一覧・右に編集パネルで扱う。列見出しを押すと、その列で昇順・降順に並べ替える。
 * 相手科目が資産・負債のときは取引先を指定できない。検証は勘定科目・取引先タブと共通(keywordRuleForm)。
 */
export function KeywordMasterTab(props: KeywordMasterTabProps) {
  const {
    keywordRuleRepository,
    counterpartyRepository,
    counterpartyGroupRepository,
    accountRepository,
    accountGroupRepository,
    householdMemberRepository,
  } = props
  const { t } = useTranslation('master')
  const [rules, setRules] = useState<KeywordRule[]>([])
  const [counterparties, setCounterparties] = useState<Counterparty[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountGroups, setAccountGroups] = useState<AccountGroup[]>([])
  const [counterpartyGroups, setCounterpartyGroups] = useState<CounterpartyGroup[]>([])
  const [members, setMembers] = useState<HouseholdMember[]>([])
  const [sort, setSort] = useState<KeywordSortState>({ key: 'pattern', direction: 'asc' })
  const [query, setQuery] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checkedIds, setCheckedIds] = useState<readonly string[]>([])

  const load = useCallback(async () => {
    const [nextRules, nextCounterparties, nextAccounts, nextAccountGroups, nextCounterpartyGroups, nextMembers] = await Promise.all([
      Promise.resolve(keywordRuleRepository.findAll()),
      Promise.resolve(counterpartyRepository.findAll()),
      Promise.resolve(accountRepository.findAll()),
      Promise.resolve(accountGroupRepository.findAll()),
      Promise.resolve(counterpartyGroupRepository.findAll()),
      Promise.resolve(householdMemberRepository.findAll()),
    ])
    setRules(nextRules)
    setCounterparties(nextCounterparties)
    setAccounts(nextAccounts)
    setAccountGroups(nextAccountGroups)
    setCounterpartyGroups(nextCounterpartyGroups)
    setMembers(nextMembers)
  }, [keywordRuleRepository, counterpartyRepository, counterpartyGroupRepository, accountRepository, accountGroupRepository, householdMemberRepository])

  /** 取引先・科目の選択欄の「+ 新規追加」。作ったものは、読み込み済みのデータに足す */
  const { requests: creation, dialogs: creationDialogs } = useEntityCreation({
    repositories: {
      accountRepository,
      accountGroupRepository,
      accountBalanceRecordRepository: props.accountBalanceRecordRepository,
      counterpartyRepository,
      counterpartyGroupRepository,
    },
    data: { accountGroups, members, counterpartyGroups, projectGroups: [] },
    onCreated: {
      account: (created) => setAccounts((prev) => [...prev, created]),
      accountGroup: (created) => setAccountGroups((prev) => [...prev, created]),
      counterparty: (created) => setCounterparties((prev) => [...prev, created]),
      counterpartyGroup: (created) => setCounterpartyGroups((prev) => [...prev, created]),
      project: () => {},
      projectGroup: () => {},
    },
  })

  useEffect(() => {
    void load()
  }, [load])

  const counterpartyName = useCallback((id: number | null) => counterparties.find((c) => c.id === id)?.name ?? '', [counterparties])
  const accountName = useCallback((id: number | null) => accounts.find((a) => a.id === id)?.name ?? '', [accounts])
  const visibleRules = useMemo(() => {
    const keyword = toStoredKeyword(query)
    const filtered =
      keyword === ''
        ? rules
        : rules.filter((r) =>
            [r.pattern, counterpartyName(r.counterpartyId), accountName(r.accountId)].some((text) => toStoredKeyword(text).includes(keyword)),
          )
    return sortKeywordRules(filtered, sort, { counterparty: counterpartyName, account: accountName })
  }, [rules, query, sort, counterpartyName, accountName])

  const selectedAccount = draft?.accountId == null ? null : (accounts.find((a) => a.id === draft.accountId) ?? null)
  const counterpartyLocked = selectedAccount !== null && !isPlCategory(selectedAccount)

  const save = async () => {
    if (!draft) return
    const problem = validateKeywordRuleInput({
      pattern: draft.pattern,
      counterpartyId: draft.counterpartyId,
      accountId: draft.accountId,
      account: selectedAccount,
      siblings: rules.filter((r) => r.id !== draft.id),
    })
    if (problem) {
      setError(t(`keywordTab.errors.${problem}`))
      return
    }
    setBusy(true)
    setError('')
    try {
      const input = { pattern: toStoredKeyword(draft.pattern), counterpartyId: draft.counterpartyId, accountId: draft.accountId }
      if (draft.id === null) await Promise.resolve(keywordRuleRepository.create(input))
      else await Promise.resolve(keywordRuleRepository.update(draft.id, input))
      setDraft(null)
      await load()
    } catch {
      setError(t('keywordTab.saveError'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!draft || draft.id === null) return
    setBusy(true)
    try {
      await Promise.resolve(keywordRuleRepository.delete(draft.id))
      setDraft(null)
      setError('')
      await load()
    } catch {
      setError(t('keywordTab.saveError'))
    } finally {
      setBusy(false)
    }
  }

  /** TreeTableの並び替えの列(名称列='name'、取引先=0、相手科目=1)と、キーワードタブの並び替えのキーの対応 */
  const sortColumn = sort.key === 'pattern' ? 'name' : sort.key === 'counterparty' ? 0 : 1
  const pressSortColumn = (column: 'name' | number) =>
    setSort(nextSortState(sort, column === 'name' ? 'pattern' : column === 0 ? 'counterparty' : 'account'))

  /** 世帯メンバー・取引先タブと同じツリー表で出すためのノード(区分は1つ、グループなし) */
  const nodes: TreeTableNode[] = visibleRules.map((rule) => ({
    id: nodeId(rule.id),
    kind: 'leaf',
    category: 'all',
    parentId: null,
    name: rule.pattern,
    cells: [counterpartyName(rule.counterpartyId), accountName(rule.accountId)],
  }))

  const checkedRuleIds = checkedIds.map(ruleIdOf)
  const checkedRules = rules.filter((r) => checkedRuleIds.includes(r.id))
  /** 2件以上チェックしたら、編集パネルの代わりに一括操作パネルを出す(科目・プロジェクトタブと同じ) */
  const bulkOpen = checkedRules.length >= 2

  const applyBulk = async (change: { counterparty: BulkChoice; account: BulkChoice }) => {
    const plan = planBulkChange({ rules, checkedIds: checkedRuleIds, change, accounts })
    if (!plan.ok) {
      setError(t(`keywordTab.errors.${plan.error}`))
      return
    }
    setBusy(true)
    setError('')
    try {
      for (const update of plan.updates) {
        await Promise.resolve(
          keywordRuleRepository.update(update.id, { counterpartyId: update.counterpartyId, accountId: update.accountId }),
        )
      }
      setCheckedIds([])
      await load()
    } catch {
      setError(t('keywordTab.saveError'))
    } finally {
      setBusy(false)
    }
  }

  const removeChecked = async () => {
    setBusy(true)
    try {
      for (const id of checkedRuleIds) await Promise.resolve(keywordRuleRepository.delete(id))
      setCheckedIds([])
      setDraft(null)
      setError('')
      await load()
    } catch {
      setError(t('keywordTab.saveError'))
    } finally {
      setBusy(false)
    }
  }

  const title = draft?.id === null ? t('keywordTab.newTitle') : t('keywordTab.editTitle')

  return (
    <div className="master-split">
      <div className="master-split__main">
        {/* 検索・追加ボタンの行は、スクロールしても画面の上部に固定する(計画Issue #266) */}
        <StickyToolbar className="master-actions">
          <button
            type="button"
            className="master-btn"
            onClick={() => {
              setDraft(NEW_DRAFT)
              setError('')
            }}
            aria-label={t('keywordTab.add')}
          >
            {t('keywordTab.addShort')}
          </button>
          <input
            className="master-field__control"
            aria-label={t('keywordTab.search')}
            style={{ flex: '1 1 220px' }}
            placeholder={t('keywordTab.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </StickyToolbar>
        {rules.length === 0 ? (
          <p className="master-note">{t('keywordTab.empty')}</p>
        ) : (
          <TreeTable
            categories={[{ key: 'all', name: '' }]}
            showCategoryRows={false}
            nodes={nodes}
            columns={[t('keywordTab.colCounterparty'), t('keywordTab.colAccount')]}
            nameColumn={t('keywordTab.colPattern')}
            sort={{ column: sortColumn, direction: sort.direction }}
            onSortChange={pressSortColumn}
            draggable={false}
            checkedIds={checkedIds}
            selectedId={draft?.id == null ? null : nodeId(draft.id)}
            onSelect={(id) => {
              const rule = rules.find((r) => r.id === ruleIdOf(id))
              if (!rule) return
              setDraft({ id: rule.id, pattern: rule.pattern, counterpartyId: rule.counterpartyId, accountId: rule.accountId })
              setError('')
            }}
            onCheckedChange={setCheckedIds}
            onMove={() => undefined}
          />
        )}
        <p className="master-note">{t('keywordTab.sortHint')}</p>
      </div>
      {bulkOpen && (
        <KeywordBulkPanel
          rules={checkedRules}
          counterparties={counterparties}
          counterpartyGroups={counterpartyGroups}
          accounts={accounts}
          accountGroups={accountGroups}
          busy={busy}
          error={error}
          onRequestCreateCounterparty={creation.onRequestCreateCounterparty}
          onRequestCreateAccount={creation.onRequestCreateAccount}
          onApply={(change) => void applyBulk(change)}
          onDelete={() => void removeChecked()}
          onClear={() => {
            setCheckedIds([])
            setError('')
          }}
        />
      )}
      {!bulkOpen && draft && (
        <section className="master-panel" aria-label={title}>
          <h2 className="master-panel__title">{title}</h2>
          <div className="master-field">
            <label className="master-field__label" htmlFor="kw-pattern">
              {t('keywordTab.patternLabel')}
            </label>
            <input
              id="kw-pattern"
              className="master-field__control"
              value={draft.pattern}
              onChange={(e) => setDraft({ ...draft, pattern: e.target.value })}
            />
          </div>
          <div className="master-field">
            <span className="master-field__label">{t('keywordTab.counterpartyLabel')}</span>
            <CounterpartySelect
              label={t('keywordTab.counterpartyLabel')}
              counterparties={counterparties}
              counterpartyGroups={counterpartyGroups}
              filter={isActiveCounterparty}
              disabled={counterpartyLocked}
              value={counterpartyLocked || draft.counterpartyId === null ? '' : String(draft.counterpartyId)}
              emptyLabel={t('keywordTab.none')}
              onChange={(value) => setDraft({ ...draft, counterpartyId: value === '' ? null : Number(value) })}
              onCreate={
                creation.onRequestCreateCounterparty === undefined
                  ? undefined
                  : () => creation.onRequestCreateCounterparty?.((id) => setDraft((d) => (d === null ? d : { ...d, counterpartyId: id })))
              }
            />
            {counterpartyLocked && <span className="master-note">{t('keywordTab.counterpartyDisabledNote')}</span>}
          </div>
          <div className="master-field">
            <span className="master-field__label">{t('keywordTab.accountLabel')}</span>
            <AccountSelect
              label={t('keywordTab.accountLabel')}
              accounts={accounts}
              accountGroups={accountGroups}
              filter={isSelectableAccount}
              value={draft.accountId === null ? '' : String(draft.accountId)}
              emptyLabel={t('keywordTab.none')}
              onChange={(value) => {
                const accountId = value === '' ? null : Number(value)
                const next = accounts.find((a) => a.id === accountId)
                // 資産・負債の科目に変えたら、併記できない取引先は外す
                setDraft({ ...draft, accountId, counterpartyId: next !== undefined && !isPlCategory(next) ? null : draft.counterpartyId })
              }}
              onCreate={
                creation.onRequestCreateAccount === undefined
                  ? undefined
                  : () =>
                      creation.onRequestCreateAccount?.((id, created) =>
                        // 作った科目が資産・負債なら、併記できない取引先は外す(既存の科目を選んだときと同じ)
                        setDraft((d) => (d === null ? d : { ...d, accountId: id, counterpartyId: created !== undefined && !isPlCategory(created) ? null : d.counterpartyId })),
                      )
              }
            />
          </div>
          {error && (
            <p role="alert" className="master-error">
              {error}
            </p>
          )}
          <div className="master-actions">
            <button type="button" className="master-btn master-btn--primary" disabled={busy} onClick={() => void save()}>
              {t('keywordTab.save')}
            </button>
            {draft.id !== null && (
              <button type="button" className="master-btn" disabled={busy} onClick={() => void remove()}>
                {t('keywordTab.delete')}
              </button>
            )}
            <button type="button" className="master-btn" onClick={() => setDraft(null)}>
              {t('keywordTab.cancel')}
            </button>
          </div>
        </section>
      )}
      {creationDialogs}
    </div>
  )
}
