import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorDialog } from '../common/error-dialog/ErrorDialog'
import { useEscapeDiscard } from '../common/unsaved-changes/useEscapeDiscard'
import { useGuardedAction, useUnsavedEditGuard } from '../common/unsaved-changes/useUnsavedEditGuard'
import type { Account, AccountCategory } from '../../domain/account/Account'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../domain/account-group/AccountGroupRepository'
import type { BudgetRepository } from '../../domain/budget/BudgetRepository'
import type { Budget } from '../../domain/budget/Budget'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { HouseholdMemberRepository } from '../../domain/household-member/HouseholdMemberRepository'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryRepository } from '../../domain/journal/JournalEntryRepository'
import { listDeletionBlocks, summarizeMasterUsage } from '../../domain/master/summarizeMasterUsage'
import type { RecurringTransactionRule } from '../../domain/recurring-transaction/RecurringTransactionRule'
import type { RecurringTransactionRuleRepository } from '../../domain/recurring-transaction/RecurringTransactionRuleRepository'
import {
  summarizeAccountRegistration,
  type AccountRegistrationSummary,
} from '../../domain/account/summarizeAccountRegistration'
import type { ImportMappingDefinition } from '../../domain/statement-import/ImportMappingDefinition'
import type { ImportMappingDefinitionRepository } from '../../domain/statement-import/ImportMappingDefinitionRepository'
import type { KeywordRuleRepository } from '../../domain/keyword-rule/KeywordRuleRepository'
import { FavoriteStarButton, FavoriteStarPlaceholder } from '../common/favorites/FavoriteStarButton'
import { computeTreeNodeUpdates } from '../common/tree-table/computeTreeNodeUpdates'
import { TreeTable } from '../common/tree-table/TreeTable'
import {
  bulkSelectionCount,
  CATEGORY_ID_PREFIX,
  isExplicitGroupCheck,
  resolveTreeMove,
  type TreeTableNode,
} from '../common/tree-table/treeTableModel'
import { AccountCreateForm } from './AccountCreateForm'
import { AccountMergePanel } from './AccountMergePanel'
import { ActiveToggleButton } from './ActiveToggleButton'
import { BulkSelectionPanel } from './BulkSelectionPanel'
import { AccountReconciliationSection, type ReconciliationRepository } from './AccountReconciliationSection'
import { AccountMappingSection, AccountRegistrationInfo } from './AccountRegistrationSections'
import { TreeSearchInput } from '../common/tree-table/TreeSearchInput'
import { filterTreeNodes } from '../common/tree-table/filterTreeNodes'
import { AccountKeywordSection } from './AccountKeywordSection'
import { GroupNodeSelect } from './GroupNodeSelect'
import { MemberSelect } from './MemberSelect'
import { DefaultMemberChangeDialog } from './DefaultMemberChangeDialog'
import { buildAccountTree, groupNodeId, leafNodeId, parseNodeId } from './masterTreeNodes'
import type { MaybeAsync } from './maybeAsync'
import { StickyToolbar } from '../common/sticky/StickyToolbar'
import '../common/segmented/segmented.css'
import './master.css'
import { LoadingText } from '../common/loading-text/LoadingText'

export interface AccountMasterTabProps {
  accountRepository: MaybeAsync<
    Pick<AccountRepository, 'findAll' | 'create' | 'update' | 'delete' | 'deactivate' | 'activate' | 'merge'>
  >
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'findAll' | 'create' | 'update' | 'delete'>>
  householdMemberRepository: MaybeAsync<Pick<HouseholdMemberRepository, 'findAll'>>
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'findAll' | 'create' | 'delete'>>
  budgetRepository: MaybeAsync<Pick<BudgetRepository, 'findAll'>>
  recurringTransactionRuleRepository: MaybeAsync<Pick<RecurringTransactionRuleRepository, 'findAll'>>
  /** 資産・負債科目の明細マッピングの紐づけ・解除(計画Issue #189) */
  importMappingDefinitionRepository: MaybeAsync<
    Pick<ImportMappingDefinitionRepository, 'findAll' | 'linkAccount' | 'unlinkAccount'>
  >
  /** 資産・負債科目のキーワード(その科目を相手科目に指定したキーワードルール、計画Issue #219)。省略時はキーワードの欄を出さない */
  keywordRuleRepository?: MaybeAsync<Pick<KeywordRuleRepository, 'findByAccount' | 'create' | 'update' | 'delete'>>
  /** 手で記録した残高(基準点)の操作(計画Issue #205)。省略時は「残高の照合」欄と最初の残高の欄を出さない */
  accountBalanceRecordRepository?: ReconciliationRepository
  /** 最初から選んでおく科目のid(仕訳の詳細の「科目の照合を見る」から開くとき、計画Issue #205) */
  initialAccountId?: number
  /** 最初の残高の記録の日付の初期値(YYYY-MM-DD)。省略時は今日 */
  today?: string
}

interface LoadedData {
  accounts: Account[]
  groups: AccountGroup[]
  members: HouseholdMember[]
  entries: JournalEntry[]
  budgets: Budget[]
  rules: RecurringTransactionRule[]
  definitions: ImportMappingDefinition[]
}

/** ノードとその配下のid */
function withDescendants(nodes: readonly TreeTableNode[], id: string): string[] {
  return [id, ...nodes.filter((n) => n.parentId === id).flatMap((n) => withDescendants(nodes, n.id))]
}

/** 区分のサブタブの並び(左から 費用・収益・資産・負債・資本。ツリーの区分の並びとは別。計画Issue #322) */
const CATEGORY_TAB_ORDER: readonly AccountCategory[] = ['expense', 'revenue', 'asset', 'liability', 'equity']

/**
 * マスタ画面の「勘定科目」タブ(計画Issue #154)。区分(費用・収益・資産・負債・資本)をサブタブで1区分ずつ切り替え、
 * 選んだ区分のグループと科目をツリー表で表示し、選んだ行を右パネルで編集する(計画Issue #322)。画面遷移なしで、名称・所属
 * グループ・名義・並び順の変更、グループの新設、科目の新規登録(AccountCreateForm)、有効/無効の
 * 切り替え、2回押しの削除ができる。ドラッグ・複数選択・右パネルのどの方法でも、区分をまたぐ移動と
 * 循環参照は拒否される(resolveTreeMove)。システム管理の科目も名称・グループ・並び順を変更できるが、
 * 区分の変更・削除・無効化はできない。削除は使われていない項目だけで、使用中は理由を表示する
 * (summarizeMasterUsage / listDeletionBlocks)。初期残高の仕訳だけが紐づく口座は、その仕訳と
 * 一緒に削除する。
 */
export function AccountMasterTab({
  accountRepository,
  accountGroupRepository,
  householdMemberRepository,
  journalEntryRepository,
  budgetRepository,
  recurringTransactionRuleRepository,
  importMappingDefinitionRepository,
  keywordRuleRepository,
  accountBalanceRecordRepository,
  initialAccountId,
  today,
}: AccountMasterTabProps) {
  const { t } = useTranslation('master')
  const { t: tCommon } = useTranslation('common')
  const [data, setData] = useState<LoadedData | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    initialAccountId === undefined ? null : leafNodeId(initialAccountId),
  )
  const [checkedIds, setCheckedIds] = useState<readonly string[]>([])
  /** 直近のチェックの変更が、グループのチェックを直接押したものか(一括操作パネルに切り替える件数の数え方が変わる) */
  const [explicitGroupCheck, setExplicitGroupCheck] = useState(false)
  /** 検索欄の文字列(計画Issue #219)。空でなければ一覧を絞り込み、その間はドラッグを無効にする */
  const [query, setQuery] = useState('')
  /** 開いている科目の登録フォーム。groupIdは、グループの右パネルの「+ 科目」で入れる所属グループ(計画Issue #257) */
  const [creating, setCreating] = useState<{ category: AccountCategory; groupId: number | null } | null>(null)
  /** 利用者が選んだ区分のサブタブ。未選択なら、開いている科目の区分、それも無ければ資産(計画Issue #322) */
  const [pickedCategory, setPickedCategory] = useState<AccountCategory | null>(null)
  const [armedId, setArmedId] = useState<string | null>(null)
  const [flash, setFlash] = useState('')
  const [mergeResult, setMergeResult] = useState('')
  const [error, setError] = useState('')
  /** 並べ替えの失敗(ダイアログで出す。計画Issue #326)。原因は例外のメッセージ */
  const [failure, setFailure] = useState<{ message: string; detail: string } | null>(null)
  const [busy, setBusy] = useState(false)
  /** 保存中かどうかの同期的な判定。stateは再描画までクロージャの値が古いままなので、ドロップの二重実行はこちらで防ぐ(計画Issue #326) */
  const savingRef = useRef(false)
  /** 既定の世帯メンバーを変えるときの、過去の明細行の扱いの確認待ち(計画Issue #169) */
  const [memberChange, setMemberChange] = useState<MemberChangePlan | null>(null)
  /** 未保存の編集があれば、行の選択・新規作成の開始の前に確認を通す(計画Issue #190) */
  const guarded = useGuardedAction()

  const load = useCallback(async () => {
    const [accounts, groups, members, entries, budgets, rules, definitions] = await Promise.all([
      accountRepository.findAll(),
      accountGroupRepository.findAll(),
      householdMemberRepository.findAll(),
      journalEntryRepository.findAll(),
      budgetRepository.findAll(),
      recurringTransactionRuleRepository.findAll(),
      importMappingDefinitionRepository.findAll(),
    ])
    setData({ accounts, groups, members, entries, budgets, rules, definitions })
  }, [
    accountRepository,
    accountGroupRepository,
    householdMemberRepository,
    journalEntryRepository,
    budgetRepository,
    recurringTransactionRuleRepository,
    importMappingDefinitionRepository,
  ])

  useEffect(() => {
    void load()
  }, [load])

  const tree = useMemo(
    () =>
      data
        ? buildAccountTree({
            groups: data.groups,
            accounts: data.accounts,
            memberNameById: new Map(data.members.map((m) => [m.id, m.name])),
          })
        : null,
    [data],
  )
  const usage = useMemo(
    () =>
      data
        ? summarizeMasterUsage({
            entries: data.entries,
            budgets: data.budgets,
            rules: data.rules,
            settlementBatches: [],
            accounts: data.accounts,
          })
        : null,
    [data],
  )

  if (data === null || tree === null || usage === null) {
    return <LoadingText>{tCommon('loading')}</LoadingText>
  }

  /** 操作を実行する。成功したらtrue、失敗してエラー文言を出したらfalse */
  const run = async (
    action: () => Promise<void>,
    errorMessage: string,
    successMessage = '',
    /** trueなら、失敗を画面の上のメッセージではなくダイアログで知らせる(下の方で作業していても気づけるように。計画Issue #326) */
    asDialog = false,
  ): Promise<boolean> => {
    savingRef.current = true
    setBusy(true)
    setError('')
    setFlash('')
    try {
      await action()
      await load()
      setFlash(successMessage)
      return true
    } catch (e) {
      if (asDialog) setFailure({ message: errorMessage, detail: e instanceof Error ? e.message : String(e) })
      else setError(errorMessage)
      return false
    } finally {
      savingRef.current = false
      setBusy(false)
    }
  }

  /** 科目の有効/無効を切り替える。右パネルのボタンと、一覧の状態の目のボタンで共通(計画Issue #322) */
  const toggleActive = (accountId: number) =>
    run(async () => {
      const account = data.accounts.find((a) => a.id === accountId)!
      if (account.isActive) await accountRepository.deactivate(account.id)
      else await accountRepository.activate(account.id)
    }, t('accountTab.toggleError'))

  const select = (id: string | null) => {
    setSelectedId(id)
    setCreating(null)
    setArmedId(null)
    setFlash('')
    setError('')
    setMergeResult('')
  }

  /** ツリー表で組み立てた移動後のノード配列を、DBの親グループと並び順に書き戻す */
  // 保存中のドロップは無視する(古い一覧から並びを計算して保存すると、循環参照の検証などで失敗するため。計画Issue #326)
  const applyMove = async (next: TreeTableNode[]): Promise<boolean> => {
    if (savingRef.current) return false
    return run(async () => {
      for (const update of computeTreeNodeUpdates(tree.nodes, next, tree.sortOrders)) {
        const { kind, id } = parseNodeId(update.id)
        const parentId = update.parentId === null ? null : parseNodeId(update.parentId).id
        if (kind === 'group') {
          await accountGroupRepository.update(id, { parentGroupId: parentId, sortOrder: update.sortOrder })
        } else {
          await accountRepository.update(id, { accountGroupId: parentId, sortOrder: update.sortOrder })
        }
      }
    }, t('accountTab.moveError'), '', true)
  }

  const moveInto = (id: string, targetId: string) => {
    const result = resolveTreeMove(tree.nodes, [id], { id: targetId, zone: 'inside' })
    if (!result.ok) {
      setError(result.reason)
      return
    }
    void applyMove(result.nodes)
  }

  const shift = (node: TreeTableNode, delta: -1 | 1) => {
    const siblings = tree.nodes.filter((n) => n.category === node.category && n.parentId === node.parentId)
    const other = siblings[siblings.indexOf(node) + delta]
    if (!other) return
    const next = tree.nodes.map((n) => (n === node ? other : n === other ? node : n))
    void applyMove(next)
  }

  const addGroup = (category: AccountCategory, parentGroupId: number | null) =>
    run(async () => {
      const group = await accountGroupRepository.create({
        name: t('accountTab.newGroupName'),
        category,
        parentGroupId,
      })
      select(groupNodeId(group.id))
    }, t('accountTab.createError'))

  // 消えた行のチェックは捨てる
  const liveCheckedIds = checkedIds.filter((id) => tree.nodes.some((n) => n.id === id))
  // 右パネルを一括操作パネルに切り替える条件は、チェックした「一番上の行」(グループと配下を同時にチェックしたときはグループ1件)が2件以上
  // (グループのチェックは配下に連動するため、行の数ではなく一番上の行の数で数える。計画Issue #235 E)。
  // 配下の葉をすべてチェックしてグループも自動でチェックされたときも、葉が2件以上なら切り替える(bulkSelectionCount、計画Issue #315)
  const bulkCount = bulkSelectionCount(tree.nodes, liveCheckedIds, explicitGroupCheck)
  // チェックの変更。グループのチェックを直接押したかを覚え、一括操作パネルへ切り替える件数の数え方を変える(計画Issue #315)
  const changeChecked = (ids: readonly string[]) => {
    const explicit = isExplicitGroupCheck(tree.nodes, liveCheckedIds, ids)
    const apply = () => {
      setExplicitGroupCheck(explicit)
      setCheckedIds(ids)
    }
    if (bulkSelectionCount(tree.nodes, ids, explicit) >= 2) guarded(apply)
    else apply()
  }
  const searching = query.trim() !== ''
  const shownNodes = filterTreeNodes(tree.nodes, query)
  const selected = selectedId ? tree.nodes.find((n) => n.id === selectedId) : undefined
  const selectedAccount =
    selected?.kind === 'leaf' ? data.accounts.find((a) => a.id === parseNodeId(selected.id).id) : undefined
  const categoryName = (key: string) => tree.categories.find((c) => c.key === key)?.name ?? key
  /** いま表示している区分。ここだけの行・追加ボタンを出す */
  const activeCategory = pickedCategory ?? (selected?.category as AccountCategory | undefined) ?? 'asset'
  const activeNodes = shownNodes.filter((n) => n.category === activeCategory)
  /** タブに出す件数。検索中は一致した科目の数(グループは数えない) */
  const leafCountOf = (category: string) => shownNodes.filter((n) => n.category === category && n.kind === 'leaf').length

  /** 区分のタブを切り替える。編集パネル・チェック・登録フォームは、切り替える前の区分のものなので閉じる(未保存の編集は確認を通す) */
  const pickCategory = (category: AccountCategory) =>
    guarded(() => {
      setPickedCategory(category)
      setCheckedIds([])
      select(null)
    })

  return (
    <div className="master-split">
      <div className="master-split__main">
        <div role="tablist" aria-label={t('accountTab.categoryTabs')} className="segmented master-subtabs">
          {CATEGORY_TAB_ORDER.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={category === activeCategory}
              className={`segmented__item master-subtabs__tab${category === activeCategory ? ' segmented__item--active master-subtabs__tab--active' : ''}`}
              onClick={() => pickCategory(category)}
            >
              {categoryName(category)}
              <small className="master-subtabs__count">{leafCountOf(category)}</small>
            </button>
          ))}
        </div>
        {/* 検索・追加ボタンの行は、スクロールしても画面の上部に固定する(計画Issue #266) */}
        <StickyToolbar className="master-actions">
          <button
            type="button"
            className="master-btn"
            disabled={busy}
            aria-label={t('accountTab.addGroupLabel', { category: categoryName(activeCategory) })}
            onClick={() => guarded(() => void addGroup(activeCategory, null))}
          >
            {t('accountTab.addGroup')}
          </button>
          <button
            type="button"
            className="master-btn"
            disabled={busy}
            aria-label={t('accountTab.addAccountLabel', { category: categoryName(activeCategory) })}
            onClick={() =>
              guarded(() => {
                setSelectedId(null)
                setCreating({ category: activeCategory, groupId: null })
              })
            }
          >
            {t('accountTab.addAccount')}
          </button>
          <TreeSearchInput
            value={query}
            onChange={(next) => {
              setQuery(next)
              // 絞り込みで隠れた行が一括操作の対象に残らないよう、チェックを外す
              setCheckedIds([])
            }}
            leafLabel={t('accountTab.searchLeaf')}
          />
        </StickyToolbar>
        <TreeTable
          // 区分は、サブタブで選んだ1つだけを出す。区分の見出し行は、タブがあるので出さない(計画Issue #322)
          categories={tree.categories.filter((c) => c.key === activeCategory)}
          showCategoryRows={false}
          nodes={activeNodes}
          // 検索で絞り込んでいても、グループのチェックは絞り込み前の全ノードで配下に連動させる(計画Issue #235 E)
          cascadeNodes={tree.nodes}
          draggable={!searching}
          // グループは閉じて始める。検索で絞り込んでいる間は、一致した行が隠れないようすべて開く(計画Issue #322)
          defaultOpen={false}
          expandAll={searching}
          columns={['名義', '状態']}
          // 状態の列は、文字でなく目のボタンにして、右パネルを開かずに有効/無効を切り替えられるようにする(計画Issue #322)
          stateColumn={1}
          stateBusy={busy}
          onToggleActive={(node) => void toggleActive(parseNodeId(node.id).id)}
          checkedIds={liveCheckedIds}
          selectedId={selectedId}
          onSelect={(id) => guarded(() => select(id))}
          // 2件以上のチェックは右パネルを一括操作パネルに差し替えるため、未保存の編集があれば確認を通す
          onCheckedChange={changeChecked}
          onMove={(next) => {
            setCheckedIds([])
            // 表に渡したのは選んでいる区分の行だけなので、ほかの区分の行はそのまま足して、全体の並びに直す
            void applyMove([...tree.nodes.filter((n) => n.category !== activeCategory), ...next])
          }}
          onMoveRejected={setError}
          // お気に入りの★(計画Issue #231 フェーズ4)。システム管理の科目は手入力の選択欄に出ないので、★は出さず、場所だけ空ける
          renderLeafLeading={(node) => {
            const { id } = parseNodeId(node.id)
            return data.accounts.find((a) => a.id === id)?.isSystemManaged === true ? (
              <FavoriteStarPlaceholder />
            ) : (
              <FavoriteStarButton kind="account" id={id} name={node.name} />
            )
          }}
        />
        <p className="master-note">{t('accountTab.dragHintTabbed')}</p>
        {mergeResult !== '' && (
          <p role="status" className="master-flash">
            {mergeResult}
          </p>
        )}
      </div>

      {failure !== null && (
        <ErrorDialog
          title={t('accountTab.moveErrorTitle')}
          message={failure.message}
          detail={failure.detail}
          closeLabel={t('accountTab.errorClose')}
          detailLabel={t('accountTab.errorShowDetail')}
          onClose={() => setFailure(null)}
        />
      )}

      {error && (
        <p role="alert" className="master-error master-split__alert">
          {error}
        </p>
      )}

      {bulkCount >= 2 && (
        <BulkSelectionPanel
          nodes={tree.nodes}
          categories={tree.categories}
          checkedIds={liveCheckedIds}
          busy={busy}
          onMove={(next) => {
            setCheckedIds([])
            void applyMove(next)
          }}
          onMoveRejected={setError}
          onClear={() => setCheckedIds([])}
        >
          <AccountMergePanel
            accounts={data.accounts.filter((a) => liveCheckedIds.includes(leafNodeId(a.id)))}
            accountGroups={data.groups}
            lineCountOf={(accountId) =>
              data.entries.flatMap((e) => e.lines).filter((l) => l.accountId === accountId).length
            }
            repository={accountRepository}
            onMerged={async (message) => {
              setMergeResult(message)
              setCheckedIds([])
              await load()
            }}
          />
        </BulkSelectionPanel>
      )}

      {bulkCount < 2 && creating !== null && (
        <AccountCreateForm
          key={`${creating.category}:${creating.groupId ?? ''}`}
          accountRepository={accountRepository}
          balanceRecordRepository={accountBalanceRecordRepository}
          groups={data.groups}
          householdMembers={data.members}
          initialCategory={creating.category}
          initialGroupId={creating.groupId}
          today={today}
          mappingLinking={{ definitions: data.definitions, repository: importMappingDefinitionRepository }}
          onCreated={(account, options) => {
            // 未保存の確認の「保存して移動」で登録したときは、移動先を優先して、登録した科目を選び直さない
            if (options?.leaving) void load()
            else {
              // 登録フォームで別の区分を選んだときは、登録した科目が見えるよう、その区分のタブへ移る
              setPickedCategory(account.category)
              void load().then(() => select(leafNodeId(account.id)))
            }
          }}
          onCancel={() => setCreating(null)}
        />
      )}

      {bulkCount < 2 && creating === null && selected && (
        <EditPanel
          key={selected.id}
          node={selected}
          account={selected.kind === 'leaf' ? data.accounts.find((a) => a.id === parseNodeId(selected.id).id) : undefined}
          nodes={tree.nodes}
          members={data.members}
          categoryName={categoryName(selected.category)}
          busy={busy}
          flash={flash}
          armed={armedId === selected.id}
          deleteBlockedText={deleteBlockedText(selected, tree.nodes, data, usage, t)}
          hasInitialBalanceEntries={
            selected.kind === 'leaf' &&
            usage.get('account', parseNodeId(selected.id).id).initialBalanceEntryIds.length > 0
          }
          reconciliation={
            accountBalanceRecordRepository && selected.kind === 'leaf' && selectedAccount && !selectedAccount.isSystemManaged && summarizeAccountRegistration(selectedAccount)
              ? {
                  repository: accountBalanceRecordRepository,
                  reloadToken: data.entries,
                  today,
                  onToggleAutoAdjust: (next: boolean) =>
                    Promise.resolve(accountRepository.update(selectedAccount.id, { autoBalanceAdjustment: next })).then(() => true),
                  onChanged: load,
                }
              : null
          }
          registration={
            selected.kind === 'leaf' && selectedAccount
              ? summarizeAccountRegistration(selectedAccount)
              : null
          }
          keywordRuleRepository={keywordRuleRepository}
          definitions={data.definitions}
          onLinkDefinition={(definitionId) =>
            run(
              async () => {
                await importMappingDefinitionRepository.linkAccount(definitionId, selectedAccount!.id)
              },
              t('accountTab.mappingError'),
              t('accountTab.mappingLinked'),
            )
          }
          onUnlinkDefinition={(definitionId) =>
            run(
              async () => {
                await importMappingDefinitionRepository.unlinkAccount(definitionId, selectedAccount!.id)
              },
              t('accountTab.mappingError'),
              t('accountTab.mappingUnlinked'),
            )
          }
          onMoveInto={(targetId) => moveInto(selected.id, targetId)}
          onShift={(delta) => shift(selected, delta)}
          onSave={async (patch) => {
            const { kind, id } = parseNodeId(selected.id)
            if (kind === 'leaf') {
              const change = planMemberChange(data, id, patch)
              if (change !== null) {
                // 過去の明細行に影響するときは、更新するか残すかを選んでもらってから保存する
                // 「保存して移動」のときは、確認が済むまで移動を止める
                setMemberChange(change)
                return false
              }
            }
            return run(
              async () => {
                if (kind === 'group') {
                  await accountGroupRepository.update(id, { name: patch.name })
                } else {
                  await accountRepository.update(id, patch.householdMemberId === undefined
                    ? { name: patch.name }
                    : { name: patch.name, householdMemberId: patch.householdMemberId })
                }
              },
              t('accountTab.saveError'),
              t('accountTab.saved'),
            )
          }}
          onToggleActive={() => toggleActive(parseNodeId(selected.id).id)}
          onAddSubgroup={() =>
            guarded(() => void addGroup(selected.category as AccountCategory, parseNodeId(selected.id).id))
          }
          onAddAccount={() =>
            guarded(() => setCreating({ category: selected.category as AccountCategory, groupId: parseNodeId(selected.id).id }))
          }
          onDelete={() => {
            if (armedId !== selected.id) {
              setArmedId(selected.id)
              return
            }
            void run(async () => {
              const { kind, id } = parseNodeId(selected.id)
              if (kind === 'group') {
                await accountGroupRepository.delete(id)
              } else {
                // 自動調整仕訳は科目の削除と一緒にRepositoryが消す。旧初期残高の仕訳だけここで消す
                const autoEntryIds = new Set(
                  data.entries.filter((e) => e.sourceType === 'auto_balance_adjustment').map((e) => e.id),
                )
                for (const entryId of usage.get('account', id).initialBalanceEntryIds) {
                  if (!autoEntryIds.has(entryId)) await journalEntryRepository.delete(entryId)
                }
                await accountRepository.delete(id)
              }
              setSelectedId(null)
              setArmedId(null)
            }, t('accountTab.deleteError'))
          }}
        />
      )}

      {memberChange !== null && (
        <DefaultMemberChangeDialog
          accountName={memberChange.accountName}
          fromName={memberChange.fromName}
          toName={memberChange.toName}
          lineCount={memberChange.lineCount}
          busy={busy}
          onCancel={() => setMemberChange(null)}
          onConfirm={(updateExistingLines) => {
            const change = memberChange
            setMemberChange(null)
            void run(
              async () => {
                await accountRepository.update(
                  change.accountId,
                  { name: change.name, householdMemberId: change.toId },
                  { updateExistingLines },
                )
              },
              t('accountTab.saveError'),
              t('accountTab.saved'),
            )
          }}
        />
      )}
    </div>
  )
}

/** 既定の世帯メンバーの変更で、過去の明細行の扱いを選んでもらう必要があるときの内容 */
interface MemberChangePlan {
  accountId: number
  accountName: string
  name: string
  fromName: string
  toId: number
  toName: string
  lineCount: number
}

/**
 * 既定の世帯メンバーを非nullの別のメンバーへ変えるとき、新しい既定メンバーと異なる世帯メンバーを持つ
 * この科目の明細行が1行でもあれば、確認の内容を返す。確認が要らなければ(変更なし・解除・対象の行なし)null
 */
function planMemberChange(
  data: LoadedData,
  accountId: number,
  patch: { name: string; householdMemberId?: number | null },
): MemberChangePlan | null {
  const account = data.accounts.find((a) => a.id === accountId)
  const nextMemberId = patch.householdMemberId
  if (account === undefined || nextMemberId === undefined || nextMemberId === null) return null
  if (nextMemberId === account.householdMemberId) return null
  const lineCount = data.entries
    .flatMap((e) => e.lines)
    .filter((l) => l.accountId === accountId && l.householdMemberId !== nextMemberId).length
  if (lineCount === 0) return null
  const nameOf = (memberId: number | null) =>
    memberId === null ? 'なし' : (data.members.find((m) => m.id === memberId)?.name ?? '')
  return {
    accountId,
    accountName: account.name,
    name: patch.name,
    fromName: nameOf(account.householdMemberId),
    toId: nextMemberId,
    toName: nameOf(nextMemberId),
    lineCount,
  }
}

/** 削除できない理由の文言。削除できるときは空文字 */
function deleteBlockedText(
  node: TreeTableNode,
  nodes: readonly TreeTableNode[],
  data: LoadedData,
  usage: ReturnType<typeof summarizeMasterUsage>,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (node.kind === 'group') {
    return nodes.some((n) => n.parentId === node.id) ? t('accountTab.groupNotEmpty') : ''
  }
  const account = data.accounts.find((a) => a.id === parseNodeId(node.id).id)
  if (!account || account.isSystemManaged) return ''
  const blocks = listDeletionBlocks('account', usage.get('account', account.id))
  if (blocks.length === 0) return ''
  const reasons = blocks
    .map((b) => t(`accountTab.block${b.source[0].toUpperCase()}${b.source.slice(1)}`, { count: b.count }))
    .join('、')
  return t('accountTab.deleteBlocked', { reasons })
}

interface EditPanelProps {
  node: TreeTableNode
  account: Account | undefined
  nodes: readonly TreeTableNode[]
  members: readonly HouseholdMember[]
  categoryName: string
  busy: boolean
  flash: string
  armed: boolean
  deleteBlockedText: string
  hasInitialBalanceEntries: boolean
  /** 資産・負債科目の登録時の設定。それ以外(収益・費用・資本・グループ)はnull */
  registration: AccountRegistrationSummary | null
  /** 資産・負債科目の「残高の照合」欄(計画Issue #205)。渡さなければ欄を出さない */
  reconciliation: {
    repository: ReconciliationRepository
    reloadToken: unknown
    today?: string
    onToggleAutoAdjust: (next: boolean) => Promise<boolean>
    onChanged: () => Promise<void>
  } | null
  /** 資産・負債科目のキーワード欄の保存先。渡さなければ欄を出さない */
  keywordRuleRepository: AccountMasterTabProps['keywordRuleRepository']
  definitions: readonly ImportMappingDefinition[]
  onLinkDefinition: (definitionId: number) => void
  onUnlinkDefinition: (definitionId: number) => void
  onMoveInto: (targetId: string) => void
  onShift: (delta: -1 | 1) => void
  onSave: (patch: { name: string; householdMemberId?: number | null }) => Promise<boolean>
  onToggleActive: () => void
  onAddSubgroup: () => void
  onAddAccount: () => void
  onDelete: () => void
}

/** 選んだグループ・科目の右パネル。名称・名義は下書きを持ち、「保存」で確定する */
function EditPanel(props: EditPanelProps) {
  const { node, account, nodes, members, busy } = props
  const { t } = useTranslation('master')
  const isGroup = node.kind === 'group'
  const isSystem = account?.isSystemManaged === true
  const [name, setName] = useState(node.name)
  const [memberInput, setMemberInput] = useState(account?.householdMemberId?.toString() ?? '')
  const memberEditable = !isGroup && account !== undefined && !isSystem
  const buildPatch = () => ({
    name: name.trim(),
    ...(memberEditable ? { householdMemberId: memberInput === '' ? null : Number(memberInput) } : {}),
  })
  // 名称・名義が保存済みの値と違う間は、画面を離れる前に確認する。所属グループ・並び順・有効/無効・
  // 明細マッピングの紐づけは選んだ時点で即時に反映されるため、対象外(計画Issue #190)
  const dirty =
    name.trim() !== node.name || (memberEditable && memberInput !== (account?.householdMemberId?.toString() ?? ''))
  /** 名称・名義を保存済みの値に戻す(計画Issue #237)。所属グループ・並び順などは選んだ時点で保存済みなので対象外 */
  const cancel = () => {
    setName(node.name)
    setMemberInput(account?.householdMemberId?.toString() ?? '')
  }
  const escape = useEscapeDiscard({ dirty, onDiscard: cancel })
  const unsavedDialog = useUnsavedEditGuard({
    dirty,
    save: () => (name.trim() === '' ? Promise.resolve(false) : props.onSave(buildPatch())),
  })
  const siblings = nodes.filter((n) => n.category === node.category && n.parentId === node.parentId)
  const index = siblings.findIndex((n) => n.id === node.id)
  const excludedIds = isGroup ? withDescendants(nodes, node.id) : []
  const blocked = props.deleteBlockedText !== ''
  const title = t(isGroup ? 'accountTab.editGroup' : 'accountTab.editAccount')

  return (
    <section className="master-panel" aria-label={title} onKeyDown={escape.onKeyDown}>
      <h2 className="master-panel__title">{title}</h2>

      <div className="master-field">
        <label className="master-field__label" htmlFor="master-edit-name">
          {t('accountTab.name')}
        </label>
        <input
          id="master-edit-name"
          className="master-field__control"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <div className="master-field">
        <span className="master-field__label">{t('accountTab.categoryFixed')}</span>
        <span className="master-field__value">{props.categoryName}</span>
      </div>

      <div className="master-field">
        <span className="master-field__label">{t(isGroup ? 'accountTab.parentGroup' : 'accountTab.group')}</span>
        <GroupNodeSelect
          label={t(isGroup ? 'accountTab.parentGroup' : 'accountTab.group')}
          nodes={nodes}
          categoryKey={node.category}
          excludedIds={excludedIds}
          topId={`${CATEGORY_ID_PREFIX}${node.category}`}
          topLabel={t(isGroup ? 'accountTab.top' : 'accountTab.groupNone')}
          value={node.parentId ?? `${CATEGORY_ID_PREFIX}${node.category}`}
          disabled={busy}
          onChange={props.onMoveInto}
        />
      </div>

      <div className="master-actions">
        <span className="master-field__label">{t('accountTab.order')}</span>
        <button type="button" className="master-btn" disabled={busy || index <= 0} onClick={() => props.onShift(-1)}>
          {t('accountTab.up')}
        </button>
        <button
          type="button"
          className="master-btn"
          disabled={busy || index >= siblings.length - 1}
          onClick={() => props.onShift(1)}
        >
          {t('accountTab.down')}
        </button>
      </div>

      {isSystem && <p className="master-note">{t('accountTab.systemNote')}</p>}

      {!isGroup && account && !isSystem && (
        <div className="master-field">
          <span className="master-field__label">{t('accountTab.member')}</span>
          <MemberSelect
            label={t('accountTab.member')}
            members={members}
            value={memberInput}
            onChange={setMemberInput}
            emptyLabel={t('accountTab.memberAll')}
          />
        </div>
      )}

      {isGroup && (
        <div className="master-actions">
          <button type="button" className="master-btn" disabled={busy} onClick={props.onAddSubgroup}>
            {t('accountTab.addSubgroup')}
          </button>
          <button type="button" className="master-btn" disabled={busy} onClick={props.onAddAccount}>
            {t('accountTab.addAccount')}
          </button>
        </div>
      )}

      {account && props.registration && (
        <>
          <AccountRegistrationInfo summary={props.registration} />
          {props.reconciliation && (
            <AccountReconciliationSection
              account={account}
              repository={props.reconciliation.repository}
              busy={busy}
              today={props.reconciliation.today}
              reloadToken={props.reconciliation.reloadToken}
              onToggleAutoAdjust={props.reconciliation.onToggleAutoAdjust}
              onChanged={props.reconciliation.onChanged}
            />
          )}
          {/* 取込先になれるのは外部明細がある科目だけなので、紐づけも外部明細ありの科目にだけ出す */}
          {props.registration.hasExternalStatement && (
            <AccountMappingSection
              accountId={account.id}
              definitions={props.definitions}
              busy={busy}
              onLink={props.onLinkDefinition}
              onUnlink={props.onUnlinkDefinition}
            />
          )}
          {props.keywordRuleRepository && !account.isSystemManaged && (
            <AccountKeywordSection account={account} repository={props.keywordRuleRepository} busy={busy} />
          )}
        </>
      )}

      <div className="master-actions">
        <button
          type="button"
          className="master-btn master-btn--primary"
          disabled={busy || name.trim() === ''}
          onClick={() => void props.onSave(buildPatch())}
        >
          {t('accountTab.save')}
        </button>
        <button type="button" className="master-btn" disabled={busy || !dirty} title={t('accountTab.cancelTitle')} onClick={cancel}>
          {t('accountTab.cancel')}
        </button>
        {!isSystem && (
          <button
            type="button"
            className={`master-btn${props.armed ? ' master-btn--danger' : ''}`}
            disabled={busy || blocked}
            onClick={props.onDelete}
          >
            {props.armed ? t('accountTab.deleteConfirm') : t(isGroup ? 'accountTab.deleteGroup' : 'accountTab.delete')}
          </button>
        )}
        {account && !isSystem && <ActiveToggleButton active={account.isActive} disabled={busy} onClick={props.onToggleActive} />}
        <span role="status" className="master-flash">
          {props.flash}
        </span>
      </div>

      {blocked && <p className="master-note">{props.deleteBlockedText}</p>}
      {props.armed && props.hasInitialBalanceEntries && (
        <p className="master-note">{t('accountTab.deleteInitialBalanceNote')}</p>
      )}
      {unsavedDialog}
      {escape.dialog}
    </section>
  )
}
