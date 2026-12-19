import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '../../domain/account/Account'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import type { AccountGroupRepository } from '../../domain/account-group/AccountGroupRepository'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyRepository } from '../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../domain/counterparty-group/CounterpartyGroupRepository'
import { traceExpenseSplittingHistory } from '../../domain/expense-splitting/traceExpenseSplittingHistory'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { HouseholdMemberRepository } from '../../domain/household-member/HouseholdMemberRepository'
import type { JournalEntry, JournalLineSide } from '../../domain/journal/JournalEntry'
import type { JournalEntryDraft } from '../../domain/journal/JournalEntryDraft'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import type { JournalEntryRepository } from '../../domain/journal/JournalEntryRepository'
import { filterJournalEntries } from '../../domain/journal/filterJournalEntries'
import { filterJournalEntriesWithPinned, pinFilteredEntryIds } from '../../domain/journal/pinFilteredEntries'
import { SettlementBatchOnNonAdvanceAccountError } from '../../domain/journal/SettlementBatchOnNonAdvanceAccountError'
import { SettlementBatchClosedError } from '../../domain/journal/SettlementBatchClosedError'
import { SettlementBatchMemberMismatchError } from '../../domain/journal/SettlementBatchMemberMismatchError'
import { UnbalancedJournalEntryError } from '../../domain/journal/UnbalancedJournalEntryError'
import type { JournalEntryLinkGroup, JournalEntryLinkGroupMembership } from '../../domain/journal-link-group/JournalEntryLinkGroup'
import type { JournalEntryLinkGroupRepository } from '../../domain/journal-link-group/JournalEntryLinkGroupRepository'
import { buildRelatedEntryIdsByEntryId } from '../../domain/journal-link-group/buildRelatedEntryIdsByEntryId'
import { groupRelatedEntriesByLinkGroup } from '../../domain/journal-link-group/groupRelatedEntriesByLinkGroup'
import type { Project } from '../../domain/project/Project'
import type { ProjectRepository } from '../../domain/project/ProjectRepository'
import type { ProjectGroup } from '../../domain/project-group/ProjectGroup'
import type { ProjectGroupRepository } from '../../domain/project-group/ProjectGroupRepository'
import type {
  PendingRecurringTransactionProposal,
  RecurringTransactionProposalRpcApi,
} from '../../infrastructure/rpc/createRecurringTransactionProposalApi'
import type { JournalEntryDraftRpcApi } from '../../infrastructure/rpc/createRepositoryRegistry'
import { RecurringTransactionHouseholdMemberRequiredError } from '../../domain/recurring-transaction/RecurringTransactionHouseholdMemberRequiredError'
import type {
  RecurringTransactionRule,
  RecurringTransactionRuleLine,
} from '../../domain/recurring-transaction/RecurringTransactionRule'
import type { RecurringTransactionRuleRepository } from '../../domain/recurring-transaction/RecurringTransactionRuleRepository'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'
import { FilterToggleButton } from '../common/filter-toggle/FilterToggleButton'
import { ResetColumnsButton } from '../common/reset-columns-button/ResetColumnsButton'
import { ScrollHideBar } from '../common/sticky/ScrollHideBar'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { KeepRowsInPlace } from '../common/sticky/useKeepRowsInPlace'
import { JournalFilterPanel, type JournalFilterOptions } from '../common/journal-filter/JournalFilterPanel'
import { buildEntryRangeOptions, buildSourceFilterChoices, countActiveConditions } from '../common/journal-filter/journalFilterModel'
import { JournalResultList } from '../common/journal-result/JournalResultList'
import { AutoBalanceAdjustmentDetail } from './AutoBalanceAdjustmentDetail'
import { describeAutoBalanceAdjustment } from '../../domain/journal/describeAutoBalanceAdjustment'
import { SOURCE_TAGS, DRAFT_TAG, resolveSourceTag, type JournalResultItem } from '../common/journal-result/journalResultModel'
import { buildBatchCategories } from '../master/buildBatchCategories'
import { buildTreeSelectCategories } from '../master/buildTreeSelectCategories'
import { useSettlementBatchGroups } from '../master/SettlementBatchGroupsContext'
import { buildAccountTree, buildCounterpartyTree, buildProjectTree } from '../master/masterTreeNodes'
import type { MaybeAsync } from '../master/maybeAsync'
import { useEscapeToClear } from '../common/range-selection/useEscapeToClear'
import { UnsavedChangesDialog } from '../common/unsaved-changes/UnsavedChangesDialog'
import { useUnsavedChangesGuard } from '../common/unsaved-changes/unsavedChangesGuard'
import { useEscapeDiscard } from '../common/unsaved-changes/useEscapeDiscard'
import { commandTipProps } from '../common/command-keys/commandTip'
import { handleEditCommandKey } from '../common/command-keys/useEditCommandKeys'
import '../common/command-keys/commandTip.css'
import { loadUnsavedWarningEnabled } from '../common/unsaved-changes/unsavedWarningSetting'
import { canCreateRuleFromEntry } from '../../domain/recurring-transaction/canCreateRuleFromEntry'
import { useEntityCreation } from '../common/entity-create/useEntityCreation'
import { CreateRuleFromEntryDialog } from './CreateRuleFromEntryDialog'
import { JournalEntryEditor, type JournalEditorLine, type JournalEditorMaster, type JournalEditorValue } from './JournalEntryEditor'
import {
  createEmptyJournalEntryFormLine,
  fromJournalEntryDraftLine,
  fromJournalLine,
  hasNonPositiveAmountInput,
  isCounterpartyEligibleCategory,
  toJournalEntryDraftLineInput,
  toJournalLineInput,
  type JournalEntryFormLine,
} from './journalEntryFormLine'
import {
  buildDeleteImpactNotes,
  describeIncompleteReason,
  findIncompleteReason,
  isProposalBlocked,
  proposalKey,
  matchedAccountIdsOf,
  pickSelectionAfterDelete,
  sortProposalsOldestFirst,
  reconcileProposalChecked,
  toggleAllProposals,
  toMatchedResultItem,
} from './journalScreenModel'
import {
  EMPTY_BULK_PICK,
  bulkEditRules,
  buildBulkUpdates,
  sanitizeBulkPick,
  type BulkPick,
  type BulkSelectedLine,
} from './journalBulkEditModel'
import { JournalLineBulkBar } from './JournalLineBulkBar'
import { JournalLineTable, type JournalLineTableEditing, type JournalLineTableLookup } from './JournalLineTable'
import { JournalMemberSelect } from './JournalMemberSelect'
import { useJournalLineTableColumns } from './useJournalLineTableColumns'
import { loadJournalViewMode, saveJournalViewMode, type JournalViewMode } from './journalViewMode'
import { compareJournalSort, cycleJournalSort, type JournalSort } from './journalEntrySort'
import { ListPager } from '../common/list-paging/ListPager'
import { pageRange } from '../common/list-paging/pageRange'
import { JOURNAL_LIST_PAGE_SIZE } from './journalListPaging'
import { EntryDetailDialog } from '../common/entry-detail/EntryDetailDialog'
import { EntryEditHost } from '../common/entry-edit/EntryEditHost'
import { RelatedEntriesSection } from './RelatedEntriesSection'
import { describeTemplateExpansionWarnings, expandJournalTemplate } from './expandJournalTemplate'
import {
  checkEntryReversible,
  deriveEntryFromExisting,
  describeDeriveWarnings,
  type EntryStartMode,
} from './deriveEntryFromExisting'
import { EntryStartMenu } from './EntryStartMenu'
import type { JournalTemplate } from '../../domain/journal-template/JournalTemplate'
import type { JournalTemplateRepository } from '../../domain/journal-template/JournalTemplateRepository'
import type { JournalTemplateGroup } from '../../domain/journal-template-group/JournalTemplateGroup'
import type { JournalTemplateGroupRepository } from '../../domain/journal-template-group/JournalTemplateGroupRepository'
import { TemplatePickerDialog } from '../journal-template/TemplatePickerDialog'
import { TrashIcon } from '../icons/ActionIcons'
import './JournalScreen.css'

import type { AccountBalanceRecordRepository } from '../../domain/reconciliation/AccountBalanceRecordRepository'
import { localToday } from '../../domain/shared/localToday'
import { LoadingText } from '../common/loading-text/LoadingText'

export type JournalScreenTab = 'list' | 'drafts' | 'proposals' | 'rules' | 'templates'

export interface JournalScreenProps {
  /** 科目の登録フォームで最初の残高を記録する先(計画Issue #205)。省略時は最初の残高の欄を出さない */
  accountBalanceRecordRepository?: MaybeAsync<Pick<AccountBalanceRecordRepository, 'create'>>
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'findAll' | 'create' | 'update' | 'delete'>>
  journalEntryDraftRepository: MaybeAsync<
    Pick<JournalEntryDraftRpcApi, 'findAll' | 'create' | 'update' | 'delete' | 'confirm'>
  >
  journalEntryLinkGroupRepository: MaybeAsync<
    Pick<
      JournalEntryLinkGroupRepository,
      | 'findAllMemberships'
      | 'findAllGroups'
      | 'createGroup'
      | 'addMember'
      | 'joinOrCreateGroups'
      /** 相殺仕訳の保存時に、元の仕訳と新しい仕訳だけを結ぶ(計画Issue #385) */
      | 'linkAllAnchors'
      | 'renameGroup'
      | 'removeMembers'
      | 'moveMembers'
    >
  >
  accountRepository: MaybeAsync<Pick<AccountRepository, 'findAll' | 'create'>>
  accountGroupRepository: MaybeAsync<Pick<AccountGroupRepository, 'findAll' | 'create'>>
  counterpartyRepository: MaybeAsync<Pick<CounterpartyRepository, 'findAll' | 'create'>>
  counterpartyGroupRepository: MaybeAsync<Pick<CounterpartyGroupRepository, 'findAll' | 'create'>>
  projectRepository: MaybeAsync<Pick<ProjectRepository, 'findAll' | 'create'>>
  projectGroupRepository: MaybeAsync<Pick<ProjectGroupRepository, 'findAll' | 'create'>>
  householdMemberRepository: MaybeAsync<Pick<HouseholdMemberRepository, 'findAll'>>
  settlementBatchRepository: MaybeAsync<Pick<SettlementBatchRepository, 'findAll' | 'create'>>
  recurringTransactionProposalApi: MaybeAsync<Pick<RecurringTransactionProposalRpcApi, 'listPending' | 'confirm' | 'confirmMany' | 'skip'>>
  recurringTransactionRuleRepository: MaybeAsync<Pick<RecurringTransactionRuleRepository, 'findAll' | 'create'>>
  /**
   * 「明細(CSV)から」を押したとき、明細取込画面へ移る(計画Issue #214・#231・#446)。未保存の警告を通してから呼ぶ。
   * CSVはここでは選ばず、明細取込画面の開始状態で選ぶ(そこには、一時保存の再開の一覧もある)。
   * 省略時は「明細(CSV)から」を出さない
   */
  onStartStatementImport?: () => void
  /** 自動調整仕訳の詳細から、対象科目の「残高の照合」欄を開く(計画Issue #205)。省略時は導線を出さない */
  onOpenAccountReconciliation?: (accountId: number) => void
  /** 提案を確定・見送りしたとき(サイドナビのバッジの件数を取り直すため) */
  onProposalsChanged?: () => void
  initialTab?: JournalScreenTab
  /**
   * 「定期仕訳」タブ(定期仕訳のルールの管理、計画Issue #180)の中身。ルールの一覧・作成・編集は専用の画面部品が
   * 受け持つため、呼び出し側(ルート)が組み立てて渡す。省略時はタブを出さない
   */
  rulesPanel?: React.ReactNode
  /** 見出し(と操作ボタン)の下、タブの上に出す案内(はじめのチェックリスト、計画Issue #177)。省略時は何も出さない */
  banner?: React.ReactNode
  /**
   * 「テンプレート」タブ(仕訳テンプレートの管理、計画Issue #201)の中身。一覧・作成・編集は専用の画面部品が
   * 受け持つため、呼び出し側(ルート)が組み立てて渡す。省略時はタブを出さない
   */
  templatesPanel?: React.ReactNode
  /**
   * 「テンプレートから起票」(計画Issue #201)に使う。両方渡したときだけ、画面上部の「テンプレートから」のボタンを出す(押すと題名「テンプレートから起票」のダイアログが開く)。
   * 選んだテンプレートの内容は、下書きを作らず「新規仕訳」のフォームへ展開する
   */
  journalTemplateRepository?: MaybeAsync<Pick<JournalTemplateRepository, 'findAll'>>
  journalTemplateGroupRepository?: MaybeAsync<Pick<JournalTemplateGroupRepository, 'findAll'>>
  /** 最初に選ぶ仕訳(割勘の履歴などから開くとき) */
  initialEntryId?: number
  /** 最初の絞り込み条件(分析画面から、期間と選んだ条件を引き継いで開くとき。計画Issue #155) */
  initialFilter?: JournalEntryFilter
}

interface LoadedData {
  entries: JournalEntry[]
  drafts: JournalEntryDraft[]
  accounts: Account[]
  accountGroups: AccountGroup[]
  counterparties: Counterparty[]
  counterpartyGroups: CounterpartyGroup[]
  projects: Project[]
  projectGroups: ProjectGroup[]
  members: HouseholdMember[]
  batches: SettlementBatch[]
  memberships: JournalEntryLinkGroupMembership[]
  groups: JournalEntryLinkGroup[]
  proposals: PendingRecurringTransactionProposal[]
  rules: RecurringTransactionRule[]
  /** 仕訳テンプレートとそのグループ(計画Issue #201)。リポジトリを渡さないときは空 */
  templates: JournalTemplate[]
  templateGroups: JournalTemplateGroup[]
}

type Selection =
  | { kind: 'entry'; id: number }
  /**
   * templateIdがあるときは、そのテンプレートの内容を展開した新規仕訳(計画Issue #201)。
   * fromがあるときは、確定済みの仕訳(entryId)を、modeの方法で展開した新規仕訳(計画Issue #385)。
   * mode = 'reverse'・'copyLinked'のときだけ、保存すると元の仕訳と関連仕訳のグループで結ぶ
   */
  | { kind: 'new'; templateId?: number; from?: { entryId: number; mode: EntryStartMode } }
  | { kind: 'draft'; id: number }
  | { kind: 'proposal'; ruleId: number; dueDate: string }

interface ProposalRow {
  id: number
  ruleId: number
  /** 土日の調整前の期日 */
  dueDate: string
  /** 土日の調整後の日付(確定すると仕訳の取引日になる) */
  entryDate: string
  /** 一覧に出す金額(初期値の借方の合計) */
  defaultAmount: number
  /** 確認パネルの行の初期値(固定ならルールの行、前回確定額なら前回の仕訳と対応づけた金額、計画Issue #180) */
  defaultLines: RecurringTransactionRuleLine[]
  rule: RecurringTransactionRule
}

/** YYYY-MM-DDを「2026/11/1」の形に(一覧の日付表示と同じ、ゼロ埋めなし) */
const slashDate = (date: string) => date.split('-').map(Number).join('/')

const today = () => localToday()

/** 保存すると、元の仕訳と関連仕訳で結ぶ「この仕訳から起票」の方法(計画Issue #385) */
const LINKED_MODES: ReadonlySet<EntryStartMode> = new Set(['reverse', 'copyLinked'])

/** 詳細パネルの編集内容の比較用の文字列。行の通し番号(key)は含めず、入力値だけを見る */
function serializeEditor(value: JournalEditorValue): string {
  return JSON.stringify({ ...value, lines: value.lines.map((l) => l.line) })
}

const NO_PINNED_ENTRY_IDS: ReadonlySet<number> = new Set()

function inactiveIds(items: ReadonlyArray<{ id: number; isActive: boolean }>): Set<number> {
  return new Set(items.filter((i) => !i.isActive).map((i) => i.id))
}

/**
 * 右の詳細パネルを先頭へスクロールする(計画Issue #382)。幅が広く、パネルが画面に追従して中だけスクロールするとき(2026-11-14-02)は、
 * パネルの中を先頭に戻す。幅が狭く、パネルが一覧の下へ折り返しているときは、パネルの上端が見えるよう画面もスクロールする
 * (追従していて上端が見えているときは、画面を動かさない)。
 */
function scrollPanelToTop(panel: HTMLElement) {
  panel.scrollTop = 0
  const top = panel.getBoundingClientRect().top
  if (top < 0 || top >= window.innerHeight) panel.scrollIntoView?.({ block: 'start' })
}

/**
 * 仕訳画面(計画Issue #152)。絞り込み・結果一覧・詳細を1画面にまとめ、「仕訳一覧」「下書き」
 * 「承認待ちの定期仕訳」の3つのタブが同じ詳細パネルを使う。確定済みの仕訳は編集・削除・「この仕訳から起票」(コピー・相殺)、
 * 下書きは貸借が合わなくても保存でき完成すれば確定、定期仕訳の提案は金額を直して確定か「今回は見送る」
 * で処理する。保存時は精算バッチのタグとコメントを行に保持したまま更新する(計画Issue #144)。
 * 確定済みの仕訳の削除は物理削除で元に戻せない(docs/domain/journal.md 1.5)ため、2回押して確定し、
 * 確認中は影響を表示する。関連仕訳は詳細の最下部に常に出す。旧画面(一覧・詳細・入力フォーム・
 * 下書き一覧・提案の確認・関連仕訳ダイアログ)を置き換えた。
 */
export function JournalScreen(props: JournalScreenProps) {
  const {
    journalEntryRepository,
    journalEntryDraftRepository,
    journalEntryLinkGroupRepository,
    recurringTransactionProposalApi,
    settlementBatchRepository,
    counterpartyRepository,
    onProposalsChanged,
  } = props
  const { t } = useTranslation('journal')
  const { t: tCommon } = useTranslation('common')

  const [data, setData] = useState<LoadedData | null>(null)
  /** 精算バッチの絞り込みの候補を、グループの階層で出す(計画Issue #275) */
  const batchGroups = useSettlementBatchGroups()
  const [tab, setTab] = useState<JournalScreenTab>(props.initialTab ?? 'list')
  /** 仕訳一覧タブの表示方式(計画Issue #182)。localStorageに保存し、再訪時に復元する。初期値は仕訳単位 */
  const [viewMode, setViewMode] = useState<JournalViewMode>(() =>
    // 仕訳を指定して開いたとき(/journal/entries/:id)は、その訪問だけ仕訳単位で開く。明細行単位の表は詳細パネルを持たず、
    // 指定した仕訳の詳細が見えないため。保存値は書き換えない(画面内のトグルで切り替えたときだけ保存する。計画Issue #391)
    props.initialEntryId !== undefined ? 'entry' : loadJournalViewMode(),
  )
  /** 明細行単位の表で、選択中の仕訳をインライン編集しているか。仕訳を開き直す(open)たびに解除する */
  const [lineEditing, setLineEditing] = useState(false)
  /** 明細行単位の一括編集(計画Issue #182): 選択中の明細行のid(仕訳をまたぐ)、変える項目の選択、適用の確認中か */
  const [bulkLineIds, setBulkLineIds] = useState<number[]>([])
  const [bulkPick, setBulkPick] = useState<BulkPick>(EMPTY_BULK_PICK)
  const [bulkConfirming, setBulkConfirming] = useState(false)
  /** 明細行単位の表の列幅(「列幅を初期値に戻す」ボタンと表で共有する) */
  const lineColumns = useJournalLineTableColumns()
  const [filter, setFilter] = useState<JournalEntryFilter>(props.initialFilter ?? {})
  /** 絞り込み欄の開閉。初期状態は閉(条件があるときはボタンの件数バッジで分かる、計画Issue #266) */
  const [filterOpen, setFilterOpen] = useState(false)
  /** 上部に固定するタブ・絞り込み欄の容器と、その高さ(下の固定要素の top に使う、計画Issue #266) */
  const [stickyElement, setStickyElement] = useState<HTMLDivElement | null>(null)
  /** タブの行の高さ(絞り込み欄を含まない)。絞り込み欄の固定位置になる(計画Issue #355) */
  const tabsHeight = useElementHeight(stickyElement)
  /** 明細行単位の表の枠。一括編集バーの出入りで表が上下にずれる分を、ページのスクロールで補正する位置の基準にする(計画Issue #266) */
  const [lineRegion, setLineRegion] = useState<HTMLDivElement | null>(null)
  /** いまのページ(1始まり、計画Issue #318)。範囲外は pageRange が収める。絞り込み条件を変えると先頭に戻す。保存しない */
  const [page, setPage] = useState(1)
  /**
   * 絞り込み条件を変えた時点で条件に合っていた仕訳のID(計画Issue #303)。編集で仕訳が条件から外れても、
   * 条件を変えるまでは一覧に残すために持つ。null は、まだデータを読めておらず取っていない状態
   */
  const [pinnedEntryIds, setPinnedEntryIds] = useState<ReadonlySet<number> | null>(null)
  /**
   * 明細行単位の表の、列見出しでの並び替え(計画Issue #302)。見出しを押した時点に描画している仕訳(1ページ分)の値で並びを決め、
   * そのあと編集で値が変わっても行は動かない。絞り込み条件・表示方式を変えると解除する。保存・削除・「さらに表示」では保つ
   */
  const [lineSort, setLineSort] = useState<JournalSort | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [editor, setEditor] = useState<JournalEditorValue | null>(null)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState('')
  const [deleteArmed, setDeleteArmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [proposalMemberId, setProposalMemberId] = useState<number | ''>('')
  /** まとめて確定のチェック(提案のキー、計画Issue #164)。詳細の選択とは別に持つ */
  const [checkedProposalKeys, setCheckedProposalKeys] = useState<string[]>([])
  /** まとめて確定で、起票者が決まっていないルールの分に使う起票者 */
  const [bulkMemberId, setBulkMemberId] = useState<number | ''>('')
  /** 「定期仕訳にする」のダイアログ(計画Issue #180)。元にする仕訳 */
  const [ruleDialogEntry, setRuleDialogEntry] = useState<JournalEntry | null>(null)
  /** 行の科目・取引先・プロジェクトをその場で追加する導線(選択ツリーの「+ 〜を追加」、計画Issue #180) */
  const { requests: creationRequests, dialogs: creationDialogs } = useEntityCreation({
    repositories: props,
    data: {
      accountGroups: data?.accountGroups ?? [],
      members: data?.members ?? [],
      counterpartyGroups: data?.counterpartyGroups ?? [],
      projectGroups: data?.projectGroups ?? [],
    },
    onCreated: {
      account: (created) => setData((prev) => (prev === null ? prev : { ...prev, accounts: [...prev.accounts, created] })),
      accountGroup: (created) => setData((prev) => (prev === null ? prev : { ...prev, accountGroups: [...prev.accountGroups, created] })),
      counterparty: (created) => setData((prev) => (prev === null ? prev : { ...prev, counterparties: [...prev.counterparties, created] })),
      counterpartyGroup: (created) =>
        setData((prev) => (prev === null ? prev : { ...prev, counterpartyGroups: [...prev.counterpartyGroups, created] })),
      project: (created) => setData((prev) => (prev === null ? prev : { ...prev, projects: [...prev.projects, created] })),
      projectGroup: (created) => setData((prev) => (prev === null ? prev : { ...prev, projectGroups: [...prev.projectGroups, created] })),
    },
  })
  /** 詳細を開いた時点の編集内容。現在の内容と違えば、未保存の変更がある */
  const [baseline, setBaseline] = useState('')
  /** 「テンプレートから起票」のダイアログを開いているか(計画Issue #201) */
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false)
  /** テンプレート・既存の仕訳を展開した新規仕訳の案内(メッセージと、使えない項目の警告)。他の仕訳を開くと消える */
  const [startNotice, setStartNotice] = useState<{ message: string | null; warnings: string[] } | null>(null)
  /** 未保存の変更があるまま移動しようとしたときの、保存か破棄の後に実行する移動 */
  const [leaveRequest, setLeaveRequest] = useState<(() => void) | null>(null)
  /** 関連仕訳の行を押して詳細ダイアログに出している仕訳のid(画面は移動しない。計画Issue #364) */
  const [relatedDetailId, setRelatedDetailId] = useState<number | null>(null)
  /** 関連仕訳の詳細の「この仕訳を編集」で、編集ダイアログに出している仕訳のid。右パネルの仕訳は変えない(計画Issue #382) */
  const [relatedEditId, setRelatedEditId] = useState<number | null>(null)
  /** 右の詳細パネル。URLで直接仕訳を開いたとき、その仕訳の先頭(編集する行)が見えるよう先頭へスクロールするのに使う(計画Issue #382) */
  const detailPanelRef = useRef<HTMLElement>(null)
  /** 次に仕訳を開いたとき、右パネルを先頭へスクロールする。URLでの直接指定のときだけ立て、一覧の行の選択など、ほかの選択ではスクロールしない */
  const scrollPanelOnOpen = useRef(false)
  const guard = useUnsavedChangesGuard()
  const lineKey = useRef(0)
  const selectionRef = useRef<Selection | null>(null)
  selectionRef.current = selection

  const fetchAll = async (): Promise<LoadedData> => {
    const [entries, drafts, accounts, accountGroups, counterparties, counterpartyGroups, projects, projectGroups, members, batches, memberships, groups, proposals, rules, templates, templateGroups] =
      await Promise.all([
        journalEntryRepository.findAll(),
        journalEntryDraftRepository.findAll(),
        props.accountRepository.findAll(),
        props.accountGroupRepository.findAll(),
        counterpartyRepository.findAll(),
        props.counterpartyGroupRepository.findAll(),
        props.projectRepository.findAll(),
        props.projectGroupRepository.findAll(),
        props.householdMemberRepository.findAll(),
        settlementBatchRepository.findAll(),
        journalEntryLinkGroupRepository.findAllMemberships(),
        journalEntryLinkGroupRepository.findAllGroups(),
        recurringTransactionProposalApi.listPending(),
        props.recurringTransactionRuleRepository.findAll(),
        props.journalTemplateRepository === undefined ? [] : props.journalTemplateRepository.findAll(),
        props.journalTemplateGroupRepository === undefined ? [] : props.journalTemplateGroupRepository.findAll(),
      ])
    return {
      entries, drafts, accounts, accountGroups, counterparties, counterpartyGroups, projects, projectGroups,
      members, batches, memberships, groups, proposals: [...proposals], rules, templates, templateGroups,
    }
  }

  // ---- 派生データ ----
  const derived = useMemo(() => {
    if (data === null) return null
    const accountById = new Map(data.accounts.map((a) => [a.id, a]))
    const accountNameOf = (id: number) => accountById.get(id)?.name ?? '(不明な科目)'
    const filterContext = {
      accountGroups: data.accountGroups,
      counterparties: data.counterparties,
      counterpartyGroups: data.counterpartyGroups,
      projects: data.projects,
      projectGroups: data.projectGroups,
    }
    const accountCategories = buildTreeSelectCategories(
      buildAccountTree({ groups: data.accountGroups, accounts: data.accounts, memberNameById: new Map() }),
      inactiveIds(data.accounts),
    ).filter((c) => c.nodes.length > 0)
    const counterpartyCategories = buildTreeSelectCategories(
      buildCounterpartyTree({
        groups: data.counterpartyGroups,
        counterparties: data.counterparties,
        patternCountById: new Map(),
      }),
      inactiveIds(data.counterparties),
    )
    const projectCategories = buildTreeSelectCategories(
      buildProjectTree({ groups: data.projectGroups, projects: data.projects }),
      inactiveIds(data.projects),
    )
    const filterOptions: JournalFilterOptions = {
      accountCategories,
      counterpartyCategories,
      projectCategories,
      members: data.members.map((m) => ({ value: String(m.id), name: m.name, isActive: m.isActive })),
      batches: data.batches.map((b) => ({ value: String(b.id), name: b.name })),
      batchCategories: buildBatchCategories({ batches: data.batches, groups: batchGroups, closedBadge: true }),
      sourceTypes: buildSourceFilterChoices(data.entries),
      ...buildEntryRangeOptions(data.entries),
    }
    const master: JournalEditorMaster = {
      accounts: data.accounts,
      accountCategories,
      counterpartyCategories,
      projectCategories,
      members: data.members,
      batches: data.batches,
    }
    const relatedIdsByEntryId = buildRelatedEntryIdsByEntryId(data.memberships)
    const proposalRows: ProposalRow[] = sortProposalsOldestFirst(data.proposals).flatMap((p, index) => {
      const rule = data.rules.find((r) => r.id === p.ruleId)
      return rule === undefined
        ? []
        : [{ id: index + 1, ruleId: p.ruleId, dueDate: p.dueDate, entryDate: p.entryDate, defaultAmount: p.defaultAmount, defaultLines: p.defaultLines, rule }]
    })
    return { accountById, accountNameOf, filterContext, filterOptions, master, relatedIdsByEntryId, proposalRows }
  }, [data, batchGroups])

  const matchedIds = useMemo(
    () => (data === null ? undefined : matchedAccountIdsOf(filter, data.accounts, data.accountGroups)),
    [data, filter],
  )

  /** 並び替えが効いているか。明細行単位の表だけで(見出しのボタンがあるため)、「新規仕訳」を仕訳単位の画面で開いている間は効かせない */
  const lineSortActive = tab === 'list' && viewMode === 'line' && selection?.kind !== 'new'

  /** 絞り込み後の全仕訳(新しい順)。件数表示の元で、描画するのはこのうち先頭の `visibleEntries` だけ */
  const matchedEntries = useMemo(() => {
    if (data === null || derived === null) return []
    return filterJournalEntriesWithPinned(
      data.entries,
      data.accounts,
      filter,
      derived.filterContext,
      pinnedEntryIds ?? NO_PINNED_ENTRY_IDS,
    ).sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id)
  }, [data, derived, filter, pinnedEntryIds])

  // 最初にデータが読めた時点の絞り込み結果を固定する(分析画面から条件つきで開いた場合も、編集で一覧から消えないように)
  useEffect(() => {
    if (pinnedEntryIds !== null || data === null || derived === null) return
    setPinnedEntryIds(pinFilteredEntryIds(data.entries, data.accounts, filter, derived.filterContext))
  }, [pinnedEntryIds, data, derived, filter])

  /**
   * 一覧に描画する仕訳(計画Issue #253・#318)。絞り込みと並べ替えは全件に対して行い、描画だけを1ページ分ずつに分ける。
   * ページの移動は表の上下のページ送りで行う(「さらにN件表示」は廃止)。
   */
  const pageSize = JOURNAL_LIST_PAGE_SIZE[viewMode]
  const listPage = useMemo(
    () => pageRange({ total: matchedEntries.length, page, pageSize }),
    [matchedEntries.length, page, pageSize],
  )
  /**
   * 描画する仕訳。明細行単位の表で列見出しを押しているときは、描画中の1ページ分の中だけを、その並び(押した時点の値で固定)に
   * 並べ替える(計画Issue #302)。全件の並び替えは、値の計算も重くなるため行わない。ページを移ると並び替えは解除する
   * (並び替えの値は押した時点の1ページ分に対して作るため、別のページの仕訳には値が無い)
   */
  const visibleEntries = useMemo(() => {
    const entries = matchedEntries.slice(listPage.start, listPage.end)
    return lineSortActive && lineSort !== null ? entries.sort((a, b) => compareJournalSort(lineSort, a.id, b.id)) : entries
  }, [matchedEntries, listPage, lineSort, lineSortActive])

  /** ページを移る。並び替えと適用の確認は解く。一括編集のチェックは保つ(ページをまたぐ、計画Issue #318) */
  const goToPage = (next: number) => {
    setPage(next)
    setLineSort(null)
    setBulkConfirming(false)
  }

  /**
   * 選択中の仕訳(詳細に開いている仕訳)が別のページへ動いたとき(日付を変えて保存した、新規に作った、関連仕訳を開いたなど)は、
   * その仕訳があるページへ移る。ページ送りでユーザーが移ったときは、選択中の仕訳のページは変わらないので動かさない。
   * 絞り込み条件を変えたときは先頭ページに戻す決まりなので、その変化では動かさない(計画Issue #318)
   */
  const selectedEntryId = selection?.kind === 'entry' ? selection.id : null
  const selectedEntryPage = useMemo(() => {
    if (selectedEntryId === null) return null
    const index = matchedEntries.findIndex((e) => e.id === selectedEntryId)
    return index < 0 ? null : Math.floor(index / pageSize) + 1
  }, [matchedEntries, selectedEntryId, pageSize])
  const revealedFilter = useRef(filter)
  useEffect(() => {
    if (revealedFilter.current === filter && selectedEntryPage !== null) setPage(selectedEntryPage)
  }, [selectedEntryId, selectedEntryPage]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    revealedFilter.current = filter
  }, [filter])

  /** 表示中のページの明細行のid。選択のうち、ここに無いものが「他のページ」(絞り込みで隠れた行を含む)の選択になる */
  const visibleLineIds = useMemo(
    () => new Set(visibleEntries.flatMap((e) => e.lines.map((l) => l.id))),
    [visibleEntries],
  )

  /**
   * 選択中の明細行は、ページをまたいで保つ(計画Issue #318)。表示中のページの外の行(絞り込みで隠れた行を含む)も数え、
   * 一括編集の対象にする。見えない行への意図しない更新を防ぐため、件数を常に出し(うち他のページ○行)、確認画面にも出す
   */
  const bulkLineIdSet = useMemo(() => new Set(bulkLineIds), [bulkLineIds])
  const bulkSelected: BulkSelectedLine[] = useMemo(
    () =>
      data === null || bulkLineIdSet.size === 0
        ? []
        : data.entries
            .filter((entry) => entry.sourceType !== 'auto_balance_adjustment') // 自動調整仕訳は一括編集の対象にしない(計画Issue #205)
            .flatMap((entry) => entry.lines.filter((line) => bulkLineIdSet.has(line.id)).map((line) => ({ entry, line }))),
    [data, bulkLineIdSet],
  )

  /**
   * 絞り込み条件を変える。先頭のページに戻し、列見出しでの並び替えは解除する
   * (並び替えの値は見出しを押した時点の対象に対して作るため、対象が変わったら作り直す。計画Issue #302)
   */
  const changeFilter = (next: JournalEntryFilter) => {
    setFilter(next)
    // 条件を変えた時点の該当仕訳を固定する。編集で条件から外れても、次に条件を変えるまで一覧に残す(計画Issue #303)
    setPinnedEntryIds(
      data === null || derived === null
        ? null
        : pinFilteredEntryIds(data.entries, data.accounts, next, derived.filterContext),
    )
    setPage(1)
    setLineSort(null)
  }

  const sortedDrafts = useMemo(
    () => [...(data?.drafts ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id),
    [data],
  )

  // ---- 詳細パネルに載せる値の組み立て ----
  const withKeys = (lines: JournalEntryFormLine[]): JournalEditorLine[] =>
    lines.map((line) => ({ key: (lineKey.current += 1), line }))

  /** 新しい仕訳の空の2行。明細行の世帯メンバーの既定値は起票者(計画Issue #169) */
  const emptyLines = (memberId: number | null) =>
    withKeys([
      { ...createEmptyJournalEntryFormLine(), side: 'debit', householdMemberId: memberId },
      { ...createEmptyJournalEntryFormLine(), side: 'credit', householdMemberId: memberId },
    ])

  /** テンプレートを新規仕訳の初期値へ展開する(計画Issue #201)。無いテンプレートはnull */
  function expandTemplateById(templateId: number, d: LoadedData) {
    const found = d.templates.find((x) => x.id === templateId)
    if (found === undefined) return null
    return {
      template: found,
      expansion: expandJournalTemplate({
        template: found,
        today: today(),
        accounts: d.accounts,
        members: d.members,
        projects: d.projects,
        counterparties: d.counterparties,
      }),
    }
  }

  /** 確定済みの仕訳を新規仕訳の初期値へ展開する(計画Issue #385)。元の仕訳が無ければnull */
  function deriveFromEntry(from: { entryId: number; mode: EntryStartMode }, d: LoadedData) {
    const source = d.entries.find((e) => e.id === from.entryId)
    if (source === undefined) return null
    return {
      source,
      derived: deriveEntryFromExisting({
        entry: source,
        mode: from.mode,
        today: today(),
        accounts: d.accounts,
        members: d.members,
        projects: d.projects,
        counterparties: d.counterparties,
        batches: d.batches,
      }),
    }
  }

  function buildValue(sel: Selection, d: LoadedData): JournalEditorValue | null {
    const firstMember = d.members.find((m) => m.isActive)?.id ?? null
    if (sel.kind === 'new') {
      const fromEntry = sel.from === undefined ? null : deriveFromEntry(sel.from, d)
      if (fromEntry !== null) {
        const { derived } = fromEntry
        return {
          entryDate: derived.entryDate,
          memo: derived.memo,
          comment: derived.comment,
          householdMemberId: derived.householdMemberId,
          lines: withKeys(derived.lines),
        }
      }
      const expanded = sel.templateId === undefined ? null : expandTemplateById(sel.templateId, d)
      if (expanded !== null) {
        const { expansion } = expanded
        return {
          entryDate: expansion.entryDate,
          memo: expansion.memo,
          comment: expansion.comment,
          householdMemberId: expansion.householdMemberId,
          lines: withKeys(expansion.lines),
        }
      }
      return { entryDate: today(), memo: '', comment: '', householdMemberId: firstMember, lines: emptyLines(firstMember) }
    }
    if (sel.kind === 'entry') {
      const entry = d.entries.find((e) => e.id === sel.id)
      if (entry === undefined) return null
      return {
        entryDate: entry.entryDate,
        memo: entry.memo ?? '',
        comment: entry.comment ?? '',
        householdMemberId: entry.householdMemberId,
        lines: withKeys(entry.lines.map(fromJournalLine)),
      }
    }
    if (sel.kind === 'draft') {
      const draft = d.drafts.find((x) => x.id === sel.id)
      if (draft === undefined) return null
      const draftMember = draft.householdMemberId ?? firstMember
      const accountDefaultOf = (accountId: number | null) =>
        accountId === null ? null : (d.accounts.find((a) => a.id === accountId)?.householdMemberId ?? null)
      return {
        entryDate: draft.entryDate ?? today(),
        memo: draft.memo ?? '',
        comment: draft.comment ?? '',
        householdMemberId: draftMember,
        // 下書きの未入力の世帯メンバーは、再開時に科目の既定メンバー、無ければ起票者で補う(明細行は常に世帯メンバーを持つ)
        lines:
          draft.lines.length > 0
            ? withKeys(
                draft.lines.map((l) => {
                  const formLine = fromJournalEntryDraftLine(l)
                  return {
                    ...formLine,
                    householdMemberId: formLine.householdMemberId ?? accountDefaultOf(formLine.accountId) ?? draftMember,
                  }
                }),
              )
            : emptyLines(draftMember),
      }
    }
    const rule = d.rules.find((r) => r.id === sel.ruleId)
    if (rule === undefined) return null
    const proposal = d.proposals.find((p) => p.ruleId === sel.ruleId && p.dueDate === sel.dueDate)
    const accountById = new Map(d.accounts.map((a) => [a.id, a]))
    // 行の世帯メンバーは、行で決まっていればそれ、無ければ科目の既定メンバー、起票者、先頭のメンバーの順(計画Issue #169・#180)
    const bookkeeper = rule.bookkeeperHouseholdMemberId
    const formLines: JournalEntryFormLine[] = (proposal?.defaultLines ?? rule.lines).map((line) => {
      const account = accountById.get(line.accountId)
      return {
        accountId: line.accountId,
        side: line.side,
        amountInput: String(line.amount),
        projectId: line.projectId,
        householdMemberId: line.householdMemberId ?? account?.householdMemberId ?? bookkeeper ?? firstMember,
        counterpartyId: account !== undefined && isCounterpartyEligibleCategory(account.category) ? line.counterpartyId : null,
        settlementBatchId: line.settlementBatchId,
      }
    })
    return {
      entryDate: proposal?.entryDate ?? sel.dueDate,
      memo: rule.name,
      comment: '',
      householdMemberId: bookkeeper,
      lines: withKeys(formLines),
    }
  }

  function open(sel: Selection | null, d: LoadedData) {
    setFlash('')
    setError('')
    setDeleteArmed(false)
    setProposalMemberId('')
    setLineEditing(false)
    const value = sel === null ? null : buildValue(sel, d)
    const expanded = sel?.kind === 'new' && sel.templateId !== undefined ? expandTemplateById(sel.templateId, d) : null
    const fromEntry = sel?.kind === 'new' && sel.from !== undefined ? deriveFromEntry(sel.from, d) : null
    if (expanded !== null) {
      setStartNotice({
        message: `テンプレート「${expanded.template.name}」の内容を入れました。金額を入力してください。`,
        warnings: describeTemplateExpansionWarnings(expanded.expansion.warnings),
      })
    } else if (fromEntry !== null && sel?.kind === 'new' && sel.from !== undefined) {
      const label = [slashDate(fromEntry.source.entryDate), fromEntry.source.memo ?? ''].filter((x) => x !== '').join(' ')
      const message =
        sel.from.mode === 'reverse'
          ? `「${label}」の相殺として起票します。保存すると元の仕訳と関連仕訳に結ばれます。`
          : sel.from.mode === 'copyLinked'
            ? `「${label}」の関連仕訳として起票します。保存すると元の仕訳と関連仕訳に結ばれます。`
            : sel.from.mode === 'copyWithoutAmount'
              ? '金額欄を空にして開きました。金額を入力してください。'
              : null
      setStartNotice({ message, warnings: describeDeriveWarnings(fromEntry.derived.warnings) })
    } else {
      setStartNotice(null)
    }
    setSelection(sel)
    setEditor(value)
    setBaseline(value === null ? '' : serializeEditor(value))
  }

  const firstOf = (which: JournalScreenTab, d: LoadedData, entries: JournalEntry[]): Selection | null => {
    if (which === 'list') return entries[0] ? { kind: 'entry', id: entries[0].id } : null
    if (which === 'drafts') {
      const first = [...d.drafts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id)[0]
      return first ? { kind: 'draft', id: first.id } : null
    }
    if (which === 'rules' || which === 'templates') return null
    const first = sortProposalsOldestFirst(d.proposals).find((p) => d.rules.some((r) => r.id === p.ruleId))
    return first ? { kind: 'proposal', ruleId: first.ruleId, dueDate: first.dueDate } : null
  }

  useEffect(() => {
    let cancelled = false
    void fetchAll().then((d) => {
      if (cancelled) return
      setData(d)
      const sorted = [...d.entries].sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id)
      const initialTab = props.initialTab ?? 'list'
      const target: Selection | null =
        props.initialEntryId !== undefined && d.entries.some((e) => e.id === props.initialEntryId)
          ? { kind: 'entry', id: props.initialEntryId }
          : firstOf(initialTab, d, sorted)
      // URLで直接仕訳を指定したときは、その仕訳の編集欄が見える位置まで右パネルをスクロールする(計画Issue #382)
      scrollPanelOnOpen.current = props.initialEntryId !== undefined && target?.kind === 'entry' && target.id === props.initialEntryId
      open(target, d)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // URLでの直接指定で仕訳を開いたあと、描画が済んでから右パネルを先頭へスクロールする(計画Issue #382)
  useEffect(() => {
    if (!scrollPanelOnOpen.current || editor === null) return
    const panel = detailPanelRef.current
    if (panel === null) return
    scrollPanelOnOpen.current = false
    scrollPanelToTop(panel)
  }, [selection, editor])

  // 定期仕訳の提案は確定か見送りで処理するもので保存の対象ではないため、未保存の判定から外す
  const dirty =
    editor !== null && selection !== null && selection.kind !== 'proposal' && serializeEditor(editor) !== baseline

  // 設定が「出さない」のときは、未保存でも確認(画面内・画面外)とリロードの警告を出さない(計画Issue #190)
  const warnOnLeave = dirty && loadUnsavedWarningEnabled()

  // 画面の外(サイドナビなど)への移動と、リロード・タブを閉じる操作の前に確認を挟む
  useEffect(() => {
    if (!warnOnLeave) return
    guard.register((proceed) => {
      setLeaveRequest(() => proceed)
      return true
    })
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => {
      guard.register(null)
      window.removeEventListener('beforeunload', warnBeforeUnload)
    }
  }, [warnOnLeave, guard])

  // 選択(明細行単位の一括編集・承認待ちのまとめて確定)を Esc で全解除する(計画Issue #235 C・D)。選択中は行を押しても編集に
  // 入れないため、解除の導線を用意する。解除する処理は、早期 return のあとで決まる(選択がなければ null)ため ref に入れ、
  // フックには、その ref を呼ぶだけの処理を渡す
  const clearSelectionOnEscape = useRef<(() => void) | null>(null)
  useEscapeToClear(() => clearSelectionOnEscape.current?.())

  // 詳細パネルの「キャンセル」(確定済みの仕訳・新規入力。下書き・提案には出さない)。開いた時点の値で開き直す。
  // 開き直す処理は、早期 return のあとで決まる(データが無ければ null)ため ref に入れる(計画Issue #237)
  const cancelEdit = useRef<(() => void) | null>(null)
  const canCancel = dirty && (selection?.kind === 'entry' || selection?.kind === 'new')
  const escapeDiscard = useEscapeDiscard({ dirty: canCancel, onDiscard: () => cancelEdit.current?.() })

  if (data === null || derived === null) {
    return <LoadingText>{tCommon('loading')}</LoadingText>
  }

  const { accountNameOf, master, filterOptions, relatedIdsByEntryId, proposalRows } = derived
  const relatedDetail = relatedDetailId === null ? null : (data.entries.find((e) => e.id === relatedDetailId) ?? null)
  const relatedEdit = relatedEditId === null ? null : (data.entries.find((e) => e.id === relatedEditId) ?? null)

  /** 画面内の移動。未保存の変更があれば、保存か破棄かを聞いてから実行する */
  const guarded = (action: () => void) => {
    if (warnOnLeave) setLeaveRequest(() => action)
    else action()
  }

  /** 保存・削除などの後にデータを取り直し、指定の選択で詳細を開き直す */
  async function reloadAndOpen(pick: (d: LoadedData) => Selection | null, message = '') {
    const d = await fetchAll()
    setData(d)
    open(pick(d), d)
    setFlash(message)
  }

  const mapError = (err: unknown, fallback: string): string => {
    if (err instanceof UnbalancedJournalEntryError) {
      return err.message.includes('at least 2 lines') ? t('insufficientLinesError') : t('unbalancedError')
    }
    if (err instanceof SettlementBatchOnNonAdvanceAccountError) return t('settlementBatchOnNonAdvanceAccountError')
    if (err instanceof SettlementBatchClosedError) return t('settlementBatchClosedError')
    if (err instanceof SettlementBatchMemberMismatchError) return t('settlementBatchMemberMismatchError')
    if (err instanceof RecurringTransactionHouseholdMemberRequiredError) return '起票者を選んでください'
    return fallback
  }

  /** 操作を実行する。最後まで成功したか(actionがtrueを返したか)を返す */
  const run = async (action: () => Promise<boolean | void>, fallback: string): Promise<boolean> => {
    if (busy) return false
    setBusy(true)
    setError('')
    setFlash('')
    try {
      return (await action()) === true
    } catch (err) {
      setError(mapError(err, fallback))
      return false
    } finally {
      setBusy(false)
    }
  }

  // ---- 詳細パネルの操作 ----
  const lineInputs = () => (editor?.lines ?? []).map((l) => l.line)

  /** 確定できるかを検証する。問題があれば画面に出して null を返す */
  function validatedLines() {
    if (editor === null) return null
    if (lineInputs().some(hasNonPositiveAmountInput)) {
      setError(t('negativeAmountError'))
      return null
    }
    const reason = findIncompleteReason(lineInputs())
    if (reason !== null) {
      setError(`${describeIncompleteReason(reason)}ため保存できません`)
      return null
    }
    return lineInputs().map(toJournalLineInput).filter((l) => l !== null)
  }

  const saveEntry = (andNew: boolean) =>
    run(async () => {
      if (editor === null || selection === null) return
      const lines = validatedLines()
      if (lines === null) return
      const common = {
        entryDate: editor.entryDate,
        memo: editor.memo === '' ? null : editor.memo,
        comment: editor.comment === '' ? null : editor.comment,
        lines,
      }
      let savedId: number
      let linkFailed = false
      if (selection.kind === 'new') {
        const created = await journalEntryRepository.create({
          ...common,
          householdMemberId: editor.householdMemberId as number,
        })
        savedId = created.id
        // 相殺・関連仕訳の起票は、元の仕訳と新しい仕訳だけの新しいグループで結ぶ(元の仕訳の既存のグループには触れない。計画Issue #385・決定2026-12-10-08)。
        // 元の仕訳が保存前に消えていたら結ぶ相手がいないので、結ばない
        const linkTo = selection.from !== undefined && LINKED_MODES.has(selection.from.mode) ? selection.from.entryId : null
        if (linkTo !== null && data.entries.some((e) => e.id === linkTo)) {
          try {
            await journalEntryLinkGroupRepository.linkAllAnchors([linkTo], [savedId])
          } catch {
            // 仕訳はもう作られているので、保存し直させない。結べなかったことだけ伝える
            linkFailed = true
          }
        }
      } else {
        await journalEntryRepository.update((selection as { id: number }).id, {
          ...common,
          ...(editor.householdMemberId === null ? {} : { householdMemberId: editor.householdMemberId }),
        })
        savedId = (selection as { id: number }).id
      }
      await reloadAndOpen(
        () => (andNew ? { kind: 'new' } : { kind: 'entry', id: savedId }),
        linkFailed
          ? '保存しました。関連仕訳に結べませんでした。関連仕訳から手で追加してください'
          : andNew
            ? '保存しました。続けて入力できます'
            : '保存しました',
      )
      return true
    }, t('updateError'))

  const saveDraft = (after: 'stay' | 'new') =>
    run(async () => {
      if (editor === null || selection === null) return
      const input = {
        entryDate: editor.entryDate === '' ? null : editor.entryDate,
        memo: editor.memo === '' ? null : editor.memo,
        comment: editor.comment === '' ? null : editor.comment,
        householdMemberId: editor.householdMemberId,
        lines: editor.lines.map((l) => toJournalEntryDraftLineInput(l.line)),
      }
      let draftId: number
      if (selection.kind === 'draft') {
        await journalEntryDraftRepository.update(selection.id, input)
        draftId = selection.id
      } else {
        draftId = (await journalEntryDraftRepository.create(input)).id
      }
      await reloadAndOpen(
        () => (after === 'new' ? { kind: 'new' } : { kind: 'draft', id: draftId }),
        '下書きを保存しました',
      )
      return true
    }, t('updateError'))

  const confirmDraft = () =>
    run(async () => {
      if (editor === null || selection?.kind !== 'draft') return
      if (validatedLines() === null) return
      await journalEntryDraftRepository.update(selection.id, {
        entryDate: editor.entryDate,
        memo: editor.memo === '' ? null : editor.memo,
        comment: editor.comment === '' ? null : editor.comment,
        householdMemberId: editor.householdMemberId,
        lines: editor.lines.map((l) => toJournalEntryDraftLineInput(l.line)),
      })
      const entry = await journalEntryDraftRepository.confirm(selection.id)
      await reloadAndOpen((d) => firstOf('drafts', d, []) ?? { kind: 'entry', id: entry.id }, '仕訳を確定しました')
      if (!(await hasDraftsLeft())) setTab('list')
    }, t('confirmError'))

  const hasDraftsLeft = async () => (await journalEntryDraftRepository.findAll()).length > 0

  const deleteDraft = () =>
    run(async () => {
      if (selection?.kind !== 'draft') return
      const nextId = pickSelectionAfterDelete(sortedDrafts.map((d) => d.id), selection.id)
      await journalEntryDraftRepository.delete(selection.id)
      await reloadAndOpen(() => (nextId === null ? null : { kind: 'draft', id: nextId }))
    }, t('updateError'))

  const deleteEntry = () => {
    if (selection?.kind !== 'entry') return
    if (!deleteArmed) {
      setDeleteArmed(true)
      setFlash('')
      return
    }
    void run(async () => {
      const nextId = pickSelectionAfterDelete(visibleEntries.map((e) => e.id), selection.id)
      await journalEntryRepository.delete(selection.id)
      await reloadAndOpen(() => (nextId === null ? null : { kind: 'entry', id: nextId }), '仕訳を削除しました')
    }, t('updateError'))
  }

  const selectedProposal =
    selection?.kind === 'proposal'
      ? proposalRows.find((p) => p.ruleId === selection.ruleId && p.dueDate === selection.dueDate)
      : undefined
  const proposalBlocked = selectedProposal !== undefined && isProposalBlocked(selectedProposal, proposalRows)

  const afterProposal = async (message: string) => {
    const current = selectedProposal
    await reloadAndOpen((d) => {
      const rows = sortProposalsOldestFirst(d.proposals).filter((p) => d.rules.some((r) => r.id === p.ruleId))
      const next = rows.find((p) => !(p.ruleId === current?.ruleId && p.dueDate === current?.dueDate)) ?? null
      return next ? { kind: 'proposal', ruleId: next.ruleId, dueDate: next.dueDate } : null
    }, message)
    onProposalsChanged?.()
  }

  const confirmProposal = () =>
    run(async () => {
      if (editor === null || selectedProposal === undefined) return
      const lines = validatedLines()
      if (lines === null) return
      const memberId = selectedProposal.rule.bookkeeperHouseholdMemberId === null ? proposalMemberId : ''
      await Promise.resolve().then(() =>
        recurringTransactionProposalApi.confirm({
          ruleId: selectedProposal.ruleId,
          dueDate: selectedProposal.dueDate,
          lines,
          householdMemberId: memberId === '' ? undefined : memberId,
          memo: editor.memo,
          comment: editor.comment,
        }),
      )
      await afterProposal('仕訳帳に反映しました')
    }, t('confirmError'))

  const skipProposal = () =>
    run(async () => {
      if (selectedProposal === undefined) return
      await Promise.resolve().then(() =>
        recurringTransactionProposalApi.skip({ ruleId: selectedProposal.ruleId, dueDate: selectedProposal.dueDate }),
      )
      await afterProposal('この回を見送りました。仕訳は作られません')
    }, t('updateError'))

  // ---- 提案のまとめて確定(計画Issue #164) ----
  /** チェックされている提案(消えた提案のキーは捨てる)。古い順に並ぶ */
  const checkedRows = proposalRows.filter((p) => checkedProposalKeys.includes(proposalKey(p)))
  const bulkNoMemberRows = checkedRows.filter((p) => p.rule.bookkeeperHouseholdMemberId === null)
  const bulkNeedsMember = bulkNoMemberRows.length > 0
  const bulkNoMemberNames = [...new Set(bulkNoMemberRows.map((p) => p.rule.name))].join('、')

  /**
   * 一覧のチェックが変わったとき(1件・範囲選択・Ctrl/Cmd+クリック・Shift+↑↓、計画Issue #235 D)。同じルールの提案が
   * 古い順に途切れず選ばれた状態を保つよう、変わった提案ごとに連動させてから反映する
   */
  const changeCheckedProposals = (ids: number[]) => {
    const nextKeys = proposalRows.filter((p) => ids.includes(p.id)).map(proposalKey)
    setCheckedProposalKeys(reconcileProposalChecked(proposalRows, checkedProposalKeys, nextKeys))
  }

  const confirmChecked = () =>
    run(async () => {
      if (checkedRows.length === 0) return
      const count = checkedRows.length
      const householdMemberId = bulkNeedsMember && bulkMemberId !== '' ? bulkMemberId : undefined
      await Promise.resolve().then(() =>
        recurringTransactionProposalApi.confirmMany({
          items: checkedRows.map(({ ruleId, dueDate }) => ({ ruleId, dueDate })),
          householdMemberId,
        }),
      )
      setCheckedProposalKeys([])
      setBulkMemberId('')
      await reloadAndOpen((d) => {
        const next = sortProposalsOldestFirst(d.proposals).find((p) => d.rules.some((r) => r.id === p.ruleId))
        return next ? { kind: 'proposal', ruleId: next.ruleId, dueDate: next.dueDate } : null
      }, `${count}件の仕訳を仕訳帳に反映しました`)
      onProposalsChanged?.()
    }, t('confirmError'))

  /** 提案は1借方・1貸方で同額のため、片方の金額を直したらもう片方も合わせる */
  const changeEditor = (next: JournalEditorValue) => {
    if (selection?.kind === 'proposal' && editor !== null) {
      const changed = next.lines.find((l, i) => l.line.amountInput !== editor.lines[i]?.line.amountInput)
      if (changed) {
        setEditor({ ...next, lines: next.lines.map((l) => ({ ...l, line: { ...l.line, amountInput: changed.line.amountInput } })) })
        return
      }
    }
    setEditor(next)
  }

  // ---- 関連仕訳 ----
  const selectedEntry = selection?.kind === 'entry' ? data.entries.find((e) => e.id === selection.id) : undefined
  const entriesById = new Map(data.entries.map((e) => [e.id, e]))
  const relatedIds = selectedEntry ? (relatedIdsByEntryId.get(selectedEntry.id) ?? new Set<number>()) : new Set<number>()
  const relatedGroups = selectedEntry
    ? groupRelatedEntriesByLinkGroup(selectedEntry.id, data.memberships, new Map(data.groups.map((g) => [g.id, g])), entriesById)
    : []

  const relationAction = (action: () => Promise<void> | void) =>
    run(async () => {
      try {
        await action()
      } finally {
        // 複数件の追加が途中で失敗しても、保存できた分を画面と候補に反映するため、成否にかかわらず読み直す(計画Issue #367)
        const current = selectionRef.current
        try {
          const d = await fetchAll()
          setData(d)
          setDeleteArmed(false)
          if (current?.kind === 'entry') setSelection(current)
        } catch {
          // 読み直しの失敗で、元のエラーを隠さない
        }
      }
      return true
    }, t('relateEntryError'))

  const findCandidates = (candidateFilter: JournalEntryFilter) =>
    filterJournalEntries(
      data.entries.filter((e) => e.id !== selectedEntry?.id && !relatedIds.has(e.id)),
      data.accounts,
      candidateFilter,
      derived.filterContext,
    ).sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.id - a.id)

  // ---- この仕訳から起票(計画Issue #385) ----
  const reversible = selectedEntry ? checkEntryReversible(selectedEntry) : ({ ok: true } as const)
  const startFromEntry = (mode: EntryStartMode) => {
    if (selectedEntry === undefined) return
    const entryId = selectedEntry.id
    guarded(() => {
      setTab('list')
      open({ kind: 'new', from: { entryId, mode } }, data)
    })
  }

  // ---- 割勘の足跡 ----
  const trails = selectedEntry
    ? traceExpenseSplittingHistory(selectedEntry, data.entries, data.accounts, relatedIdsByEntryId)
    : []

  // ---- 一覧の行 ----
  const listItems: JournalResultItem[] = visibleEntries.map((e) => toMatchedResultItem(e, accountNameOf, matchedIds))
  const draftItems: JournalResultItem[] = sortedDrafts.map((d) => ({
    id: d.id,
    sourceType: 'draft',
    memo: d.memo && d.memo !== '' ? d.memo : '(摘要なし)',
    amount: d.lines.filter((l) => l.side === 'debit').reduce((sum, l) => sum + (l.amount ?? 0), 0),
    currency: d.currency ?? 'JPY',
    entryDate: d.entryDate ?? d.updatedAt.slice(0, 10),
    debitSummary: '',
    creditSummary: '',
  }))
  const proposalItems: JournalResultItem[] = proposalRows.map((p) => ({
    id: p.id,
    sourceType: 'recurring_generated',
    memo: p.rule.name,
    amount: p.defaultAmount,
    currency: 'JPY',
    entryDate: p.entryDate,
    // 一覧には科目を出さない(hideAccounts)。土日の調整でずらした提案には、調整前の期日を添える
    debitSummary: '',
    creditSummary: '',
    note: p.entryDate === p.dueDate ? undefined : `期日 ${slashDate(p.dueDate)}`,
  }))

  /**
   * ページ送り(計画Issue #318)。固定せず、一覧と一緒にスクロールで流れる。件数が0のときは出さない。
   * 仕訳単位・明細行単位とも、枠つきの箱で、上はタブの直下の行(全幅)、下は一覧・表の下に置く
   */
  const pagerBox = (position: 'top' | 'bottom') =>
    matchedEntries.length === 0 ? null : (
      <div className="journal-screen__pager">
        <ListPager position={position} total={matchedEntries.length} page={listPage.page} pageSize={pageSize} onPage={goToPage} />
      </div>
    )

  /** 一括編集の選択と、変える項目の選択・確認をすべて解く(タブ・表示方式の切替、インライン編集の開始のとき) */
  const resetBulk = () => {
    setBulkLineIds([])
    setBulkPick(EMPTY_BULK_PICK)
    setBulkConfirming(false)
  }

  const switchTab = (next: JournalScreenTab) =>
    guarded(() => {
      resetBulk()
      setTab(next)
      open(firstOf(next, data, visibleEntries), data)
    })

  /** 精算バッチをその場で作る(行の精算バッチの選択肢の「+ 新しいバッチ」) */
  const createBatch = async (input: NewSettlementBatchInput) => {
    const created = await settlementBatchRepository.create({ ...input, type: 'expense_splitting' })
    setData((prev) => (prev === null ? prev : { ...prev, batches: [...prev.batches, created] }))
    return created
  }

  /**
   * 「テンプレートから起票」のダイアログを開く(計画Issue #201)。「テンプレート」タブでの追加・変更は
   * この画面の読み込み済みのデータに反映されないため、開く時点でテンプレートとグループを読み直す。
   * 読み直しに失敗したら、読み込み済みの内容のまま開く
   */
  const openTemplatePicker = async () => {
    const { journalTemplateRepository, journalTemplateGroupRepository } = props
    if (journalTemplateRepository !== undefined && journalTemplateGroupRepository !== undefined) {
      try {
        const [templates, templateGroups] = await Promise.all([
          journalTemplateRepository.findAll(),
          journalTemplateGroupRepository.findAll(),
        ])
        setData((prev) => (prev === null ? prev : { ...prev, templates, templateGroups }))
      } catch {
        // 読み込み済みの内容で開く
      }
    }
    setTemplatePickerOpen(true)
  }

  const cancelLeave = () => setLeaveRequest(null)

  const discardAndLeave = () => {
    const next = leaveRequest
    setLeaveRequest(null)
    next?.()
  }

  /**
   * 編集中の内容を保存し、保存できたときだけ移動する(保存できなければ理由を出して編集に残る)。
   * 下書きと新規仕訳は下書きとして保存する(未入力があっても検証で止めない。新規仕訳を仕訳として保存するのは
   * 「保存」ボタンの明示的な操作のみ。計画Issue #183)。確定済みの仕訳の編集は、従来どおり検証つきで保存する。
   */
  const saveAndLeave = async () => {
    const next = leaveRequest
    if (next === null) return
    setLeaveRequest(null)
    const asDraft = selection?.kind === 'draft' || selection?.kind === 'new'
    const saved = asDraft ? await saveDraft('stay') : await saveEntry(false)
    if (saved) next()
  }

  const tabs: { key: JournalScreenTab; label: string }[] = [
    { key: 'list', label: '仕訳一覧' },
    { key: 'drafts', label: `下書き ${data.drafts.length}` },
    { key: 'proposals', label: `承認待ち ${proposalRows.length}` },
    ...(props.rulesPanel === undefined ? [] : [{ key: 'rules' as const, label: '定期仕訳' }]),
    ...(props.templatesPanel === undefined ? [] : [{ key: 'templates' as const, label: 'テンプレート' }]),
  ]

  const selectedIds =
    selection === null
      ? []
      : selection.kind === 'entry' || selection.kind === 'draft'
        ? [selection.id]
        : selection.kind === 'proposal'
          ? selectedProposal
            ? [selectedProposal.id]
            : []
          : []

  /** 「定期仕訳にする」を押せるか(割勘・初期残高・残高調整の仕訳は作れない、計画Issue #180) */
  const ruleCheck = selectedEntry ? canCreateRuleFromEntry(selectedEntry) : ({ allowed: true } as const)
  const incompleteReason = editor === null ? null : findIncompleteReason(lineInputs())
  const stagedReason = (() => {
    if (selection?.kind === 'proposal') {
      if (proposalBlocked) return '先に同じルールの古い提案を確定するか見送ってください'
      if (selectedProposal?.rule.bookkeeperHouseholdMemberId === null && proposalMemberId === '') return '起票者を選んでください'
    }
    return incompleteReason === null ? '' : describeIncompleteReason(incompleteReason)
  })()

  const deleteNotes =
    selectedEntry === undefined
      ? []
      : buildDeleteImpactNotes({
          sourceType: selectedEntry.sourceType,
          batchNames: [
            ...new Set(
              selectedEntry.lines
                .map((l) => l.settlementBatchId)
                .filter((id): id is number => id !== null)
                .map((id) => data.batches.find((b) => b.id === id)?.name)
                .filter((n): n is string => n !== undefined),
            ),
          ],
          isRelated: relatedIds.size > 0 || data.memberships.some((m) => m.journalEntryId === selectedEntry.id),
        })

  // ---- 明細行単位の表示(計画Issue #182) ----
  /**
   * 明細行単位の表を出しているか。「新規仕訳」の入力欄は詳細パネルにあるため、新規のときだけは
   * 保存した表示方式にかかわらず仕訳単位の画面で開く(保存して仕訳が選ばれると表に戻る)
   */
  const lineView = tab === 'list' && viewMode === 'line' && selection?.kind !== 'new'

  /** 表示方式を切り替える。未保存の変更があれば先に聞き、切り替えたら開いている仕訳を開き直して編集を解く */
  const changeViewMode = (mode: JournalViewMode) => {
    if (mode === (lineView ? 'line' : 'entry')) return
    guarded(() => {
      resetBulk()
      setLineSort(null)
      setViewMode(mode)
      saveJournalViewMode(mode)
      open(selection?.kind === 'entry' ? selection : firstOf('list', data, visibleEntries), data)
    })
  }

  /**
   * 表の行を押す: その仕訳を選び、そのまま全行を入力欄にする(編集ボタンはない)。別の仕訳を編集中で
   * 未保存なら、先に保存か破棄かを聞く
   */
  const startLineEdit = (id: number) =>
    guarded(() => {
      // 一括編集の選択は、インライン編集を始めるときに解く(同時には使わない)
      resetBulk()
      // 自動調整仕訳は編集できないので、行の入力欄にはせず、読み取り専用の詳細(仕訳単位の表示)で開く(計画Issue #205)
      if (data.entries.find((e) => e.id === id)?.sourceType === 'auto_balance_adjustment') {
        setViewMode('entry')
        setLineSort(null)
        saveJournalViewMode('entry')
        open({ kind: 'entry', id }, data)
        return
      }
      open({ kind: 'entry', id }, data)
      setLineEditing(true)
    })

  /** 編集をやめて、編集前の内容に戻す */
  const cancelLineEdit = () => open(selection, data)

  const lineLookup: JournalLineTableLookup = (() => {
    const nameMap = (items: ReadonlyArray<{ id: number; name: string }>) => new Map(items.map((i) => [i.id, i.name]))
    const projects = nameMap(data.projects)
    const counterparties = nameMap(data.counterparties)
    const batches = nameMap(data.batches)
    const members = nameMap(data.members)
    return {
      accountName: accountNameOf,
      projectName: (id) => projects.get(id) ?? '',
      counterpartyName: (id) => counterparties.get(id) ?? '',
      batchName: (id) => batches.get(id) ?? '',
      memberName: (id) => members.get(id) ?? '',
    }
  })()

  // ---- 一括編集(計画Issue #182) ----
  /** 表示中のページの明細行(選べる行)。見出しのチェック・仕訳の切り替えの対象はこの行だけ */
  const visibleLines: BulkSelectedLine[] = visibleEntries
    .filter((entry) => entry.sourceType !== 'auto_balance_adjustment') // 自動調整仕訳は一括編集の対象にしない(計画Issue #205)
    .flatMap((entry) => entry.lines.map((line) => ({ entry, line })))
  const bulkOtherPageCount = bulkSelected.filter((s) => !visibleLineIds.has(s.line.id)).length
  const bulkBarShown = lineView && bulkSelected.length > 0
  const bulkSelectedIds = new Set(bulkSelected.map((s) => s.line.id))
  /** 選択した行に合わせて、選べなくなった項目の選択を外した、変える項目の選択 */
  const effectiveBulkPick = sanitizeBulkPick(bulkPick, bulkEditRules(bulkSelected, bulkPick, derived.accountById))

  // 「この仕訳から起票」で開いた新規仕訳(コピー・相殺)は、開いた直後(未編集)でも起票をやめられる。
  // やめると、編集を捨てて元の仕訳の詳細へ戻る(計画Issue #385)。それ以外は、開いた時点の値で開き直す
  const startedFromEntryId = selection?.kind === 'new' ? (selection.from?.entryId ?? null) : null
  cancelEdit.current = () =>
    open(
      startedFromEntryId !== null && data.entries.some((e) => e.id === startedFromEntryId)
        ? { kind: 'entry', id: startedFromEntryId }
        : selection,
      data,
    )
  /** 保存系のボタンの並びの末尾に置く(押し間違いを避ける) */
  const cancelButton = (
    <button
      type="button"
      className="journal-screen__button"
      disabled={busy || !(canCancel || startedFromEntryId !== null)}
      onClick={() => cancelEdit.current?.()}
      {...commandTipProps('キャンセル', 'Esc', 'Escape', startedFromEntryId !== null ? '起票をやめて、元の仕訳に戻ります' : '未保存の変更を元に戻します')}
    >
      キャンセル
    </button>
  )

  clearSelectionOnEscape.current =
    lineView && bulkSelected.length > 0 && !busy
      ? resetBulk
      : tab === 'proposals' && checkedRows.length > 0
        ? () => setCheckedProposalKeys([])
        : null

  /** 選択する行を変える。選択が変わると、確認は取り消し、結果の表示は消す */
  const changeBulkSelection = (ids: number[]) => {
    setBulkLineIds(ids)
    setBulkConfirming(false)
    setFlash('')
    setError('')
  }

  /** 見出しのチェック: その側の表示中の行をすべて選ぶ(すべて選択済みなら外す) */
  const toggleBulkSide = (side: JournalLineSide) => {
    const ids = visibleLines.filter((s) => s.line.side === side).map((s) => s.line.id)
    const allOn = ids.length > 0 && ids.every((id) => bulkSelectedIds.has(id))
    changeBulkSelection(allOn ? [...bulkSelectedIds].filter((id) => !ids.includes(id)) : [...new Set([...bulkSelectedIds, ...ids])])
  }

  /**
   * 選択中に、行の左側(日付・摘要など)を押したとき: その仕訳の表示中の全明細行を切り替える
   * (全行が選ばれていれば外し、そうでなければすべて選ぶ、計画Issue #235 C)
   */
  const toggleBulkEntry = (entryId: number) => {
    const ids = visibleLines.filter((s) => s.entry.id === entryId).map((s) => s.line.id)
    if (ids.length === 0) return
    const allOn = ids.every((id) => bulkSelectedIds.has(id))
    changeBulkSelection(allOn ? [...bulkSelectedIds].filter((id) => !ids.includes(id)) : [...new Set([...bulkSelectedIds, ...ids])])
  }

  /**
   * 一括編集を適用する。仕訳ごとに1件ずつ保存し、結果を報告する。一部の仕訳で失敗したら、成功した分はそのまま
   * 反映し、失敗した仕訳と理由を示して、その仕訳の行は選択したまま残す(変える項目の選択も残し、やり直せる)。
   */
  const applyBulk = () =>
    run(async () => {
      const updates = buildBulkUpdates(bulkSelected, effectiveBulkPick, derived.accountById)
      const failed: { entry: JournalEntry; reason: string }[] = []
      for (const update of updates) {
        try {
          await journalEntryRepository.update(update.entry.id, update.input)
        } catch (err) {
          failed.push({ entry: update.entry, reason: mapError(err, t('updateError')) })
        }
      }
      setData(await fetchAll())
      const failedIds = new Set(failed.map((f) => f.entry.id))
      setBulkConfirming(false)
      setBulkLineIds(bulkSelected.filter((s) => failedIds.has(s.entry.id)).map((s) => s.line.id))
      if (failed.length === 0) setBulkPick(EMPTY_BULK_PICK)
      else {
        const detail = failed.map((f) => `「${f.entry.memo ?? '(摘要なし)'}」(${slashDate(f.entry.entryDate)})… ${f.reason}`).join(' / ')
        setError(`${failed.length}件の仕訳は更新できませんでした: ${detail}。更新できなかった仕訳の行は、選択したままです`)
      }
      if (updates.length > failed.length) {
        const doneLines = bulkSelected.filter((s) => !failedIds.has(s.entry.id)).length
        setFlash(`${doneLines}行(${updates.length - failed.length}件の仕訳)を更新しました`)
      }
      return true
    }, t('updateError'))

  const lineEditingProps: JournalLineTableEditing | undefined =
    lineView && lineEditing && selection?.kind === 'entry' && editor !== null
      ? {
          entryId: selection.id,
          value: editor,
          onChange: changeEditor,
          master,
          busy,
          dirty,
          onSave: () => void saveEntry(false),
          onCancel: cancelLineEdit,
          onDelete: deleteEntry,
          onDeleteCancel: () => setDeleteArmed(false),
          deleteArmed,
          deleteNotes,
          error,
          onRequestCreateCounterparty: creationRequests.onRequestCreateCounterparty,
          onRequestCreateProject: creationRequests.onRequestCreateProject,
          onRequestCreateAccount: creationRequests.onRequestCreateAccount,
          onCreateBatch: createBatch,
        }
      : undefined

  /** 自動調整仕訳(計画Issue #205)は読み取り専用の詳細を出す。相手科目は元手・調整のシステム管理科目 */
  const autoDescription =
    selection?.kind === 'entry' && selectedEntry
      ? describeAutoBalanceAdjustment(selectedEntry, (accountId) => {
          const account = data.accounts.find((a) => a.id === accountId)
          return account !== undefined && (account.category === 'equity' || (account.category === 'expense' && account.isSystemManaged))
        })
      : null

  const sourceTag =
    selection?.kind === 'entry' && selectedEntry
      ? resolveSourceTag(selectedEntry.sourceType, selectedEntry.financialInstitutionName)
      : selection?.kind === 'draft'
        ? DRAFT_TAG
        : selection?.kind === 'proposal'
          ? SOURCE_TAGS.recurring_generated
          : selection?.kind === 'new'
            ? SOURCE_TAGS.manual
            : null

  // 保存(Ctrl+Enter)と仕訳の削除(Ctrl+Delete。確認を開くだけ)のキー操作の中身(計画Issue #411)
  const detailKeyOptions = {
    onSave: busy
      ? undefined
      : selection?.kind === 'entry' || selection?.kind === 'new'
        ? () => void saveEntry(false)
        : selection?.kind === 'draft'
          ? () => void saveDraft('stay')
          : undefined,
    onDelete: busy || selection?.kind !== 'entry' || selectedEntry === undefined || deleteArmed ? undefined : deleteEntry,
  }

  const title =
    selection?.kind === 'new'
      ? '新しい仕訳'
      : selection?.kind === 'draft'
        ? '下書き'
        : selection?.kind === 'proposal'
          ? `承認待ちの定期仕訳: ${selectedProposal?.rule.name ?? ''}`
          : editor?.memo
            ? `仕訳の詳細: ${editor.memo}`
            : '仕訳の詳細'

  const note =
    tab === 'proposals'
      ? '起票時期がきた定期仕訳です。内容を編集して承認すると、仕訳帳に反映されます。不要な回は見送れます。同じ定期仕訳は古い順に処理します。チェックを付けて、まとめて承認もできます。'
      : tab === 'drafts'
        ? '保存前の仕訳です。貸借が合わなくても下書きとして残せます。'
        : ''

  return (
    <div
      className={`journal-screen${bulkBarShown ? ' journal-screen--bulk' : ''}`}
      // 上部に固定した領域(タブの行 + 見えている絞り込み欄)の高さ。下の固定要素(一括編集バー・表の見出しの複製・右のパネル)の top になる。
      // 見えている高さは、ScrollHideBar が --scroll-hide-visible-h としてこの要素に入れる(閉じているときは変数が無く0)
      style={{ '--sticky-head-h': `calc(${tabsHeight}px + var(--sticky-banner-h, 0px) + var(--scroll-hide-visible-h, 0px))` } as CSSProperties}
    >
      <div className="journal-screen__head">
        <h1 className="journal-screen__title">仕訳</h1>
        {/* 起票の入口(計画Issue #446)。ラベルを1回だけ出し、ボタンは方法だけを書く。緑の主ボタンは「明細(CSV)から」。
            押した先のダイアログの題名(「テンプレートから起票」など)は変えない */}
        <div className="journal-screen__actions">
          <span className="journal-screen__actions-label">仕訳を起票する:</span>
          {props.onStartStatementImport !== undefined && (
            <button
              type="button"
              className="journal-screen__button journal-screen__button--primary"
              onClick={() => guarded(() => props.onStartStatementImport?.())}
            >
              明細(CSV)から
            </button>
          )}
          {props.journalTemplateRepository !== undefined && props.journalTemplateGroupRepository !== undefined && (
            <button
              type="button"
              className="journal-screen__button"
              aria-haspopup="dialog"
              onClick={() => guarded(() => void openTemplatePicker())}
            >
              テンプレートから
            </button>
          )}
          <button
            type="button"
            className="journal-screen__button"
            onClick={() =>
              guarded(() => {
                setTab('list')
                open({ kind: 'new' }, data)
              })
            }
          >
            手入力で
          </button>
        </div>
      </div>

      {props.banner}

      {/* タブの行と絞り込み欄は、スクロールしても画面の上部に固定する(計画Issue #266)。高さは下の固定要素(一括編集バー)の top に渡す */}
      <div className="journal-screen__sticky" ref={setStickyElement}>
      <div className="journal-screen__tabbar">
        <div role="tablist" aria-label="仕訳の種類" className="journal-screen__tabs">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              className={`journal-screen__tab${tab === item.key ? ' journal-screen__tab--current' : ''}`}
              onClick={() => switchTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        {tab === 'list' && (
          <div role="group" aria-label="表示方式" className="journal-screen__view-toggle">
            {(
              [
                ['entry', '仕訳単位'],
                ['line', '明細行単位'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={(lineView ? 'line' : 'entry') === mode}
                className="journal-screen__view-toggle-button"
                onClick={() => changeViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {tab === 'list' && (
          <FilterToggleButton
            open={filterOpen}
            activeCount={countActiveConditions(filter)}
            onToggle={() => setFilterOpen((v) => !v)}
            controlsId="journal-screen-filter"
          />
        )}
      </div>
      </div>
      {/* 絞り込み欄(計画Issue #355)。タブの行の下に固定し、下スクロールで隠れ・上スクロールで出る。開閉ボタンはタブの行に残る */}
      {tab === 'list' && filterOpen && (
        <ScrollHideBar
          id="journal-screen-filter"
          className="journal-screen__filter"
          top={`calc(${tabsHeight}px + var(--sticky-banner-h, 0px))`}
          scopeSelector=".journal-screen"
        >
          <JournalFilterPanel filter={filter} onChange={changeFilter} options={filterOptions} resultCount={matchedEntries.length} />
        </ScrollHideBar>
      )}

      {tab === 'rules' && props.rulesPanel !== undefined ? (
        <div className="journal-screen__rules">{props.rulesPanel}</div>
      ) : tab === 'templates' && props.templatesPanel !== undefined ? (
        <div className="journal-screen__rules">{props.templatesPanel}</div>
      ) : (
        <>
      {note !== '' && <p className="journal-screen__note">{note}</p>}

      {tab === 'list' && (
        <div className="journal-screen__view-bar">
          {/* 上側のページ送り。タブの直下の行の全幅に置く(表示方式の切替はタブの行へ移した、計画Issue #318)。固定せず、スクロールで流れる */}
          {pagerBox('top')}
        </div>
      )}

      <div
        className="journal-screen__body"
        onKeyDown={(event) => {
          // 一覧の行を押した直後などフォーカスが右パネルの外にあっても、保存・削除の確認のキーを効かせる(計画Issue #411)。
          // 入力欄の中・右パネルの中(パネル側で扱う)・明細行単位の表示では扱わない
          if (lineView || event.defaultPrevented) return
          const target = event.target as HTMLElement
          if (detailPanelRef.current?.contains(target)) return
          if (target.closest('input,textarea,select,[contenteditable="true"]')) return
          handleEditCommandKey(event, detailKeyOptions)
        }}
      >
        <div className={lineView ? 'journal-screen__list journal-screen__list--wide' : 'journal-screen__list'}>
          {tab === 'list' && matchedIds !== undefined && !lineView && (
            <p className="journal-screen__note">科目に一致した明細の金額を表示しています</p>
          )}
          {tab === 'proposals' && (
            <div role="group" aria-label="まとめて確定" className="journal-screen__bulk">
              <div className="journal-screen__bulk-row">
                <label className="journal-screen__bulk-all">
                  <input
                    type="checkbox"
                    checked={proposalRows.length > 0 && checkedRows.length === proposalRows.length}
                    onChange={() => setCheckedProposalKeys(toggleAllProposals(proposalRows, checkedProposalKeys))}
                  />
                  すべて選択
                </label>
                <span className="journal-screen__note">{checkedRows.length}件を選択中</span>
              </div>
              {bulkNeedsMember && (
                <div className="journal-screen__inline-field">
                  起票者(未定のルール用)
                  <JournalMemberSelect
                    label="まとめて確定の起票者"
                    members={data.members}
                    memberId={bulkMemberId === '' ? null : bulkMemberId}
                    onChange={(id) => setBulkMemberId(id ?? '')}
                  />
                </div>
              )}
              <div className="journal-screen__bulk-row">
                <button
                  type="button"
                  className="journal-screen__button journal-screen__button--primary"
                  disabled={busy || checkedRows.length === 0 || (bulkNeedsMember && bulkMemberId === '')}
                  onClick={() => void confirmChecked()}
                >
                  選択した定期仕訳を承認して反映
                </button>
              </div>
              {bulkNeedsMember && bulkMemberId === '' && (
                <p className="journal-screen__note">
                  起票者が決まっていない提案({bulkNoMemberNames})があります。まとめて起票者を選んでください。
                </p>
              )}
              <p className="journal-screen__note">
                内容は初期値のまま承認します。内容を直す定期仕訳は、開いて1件ずつ承認してください。
              </p>
            </div>
          )}
          {lineView ? (
            <>
              {flash !== '' && (
                <span role="status" className="journal-screen__flash">
                  {flash}
                </span>
              )}
              {/* 編集中のエラーは、編集中の仕訳の操作バーに出る。それ以外(一括編集の一部失敗など)はここに出す */}
              {error !== '' && lineEditingProps === undefined && (
                <p role="alert" className="journal-screen__error">
                  {error}
                </p>
              )}
              {/* バーは選んだときだけ出て、タブの行・絞り込み欄の下に固定する。出入りで表の枠が上下にずれても、行は動かさない(KeepRowsInPlace、計画Issue #266) */}
              <KeepRowsInPlace visible={bulkBarShown} anchor={lineRegion} />
              {bulkSelected.length > 0 && (
                <div className="journal-screen__bulk-bar">
                  <JournalLineBulkBar
                    selected={bulkSelected}
                    otherPageCount={bulkOtherPageCount}
                    pick={effectiveBulkPick}
                    onPickChange={(next) => {
                      setBulkPick(next)
                      setBulkConfirming(false)
                    }}
                    master={master}
                    confirming={bulkConfirming}
                    onAskConfirm={() => setBulkConfirming(true)}
                    onCancelConfirm={() => setBulkConfirming(false)}
                    onApply={() => void applyBulk()}
                    onClearSelection={resetBulk}
                    busy={busy}
                    onCreateBatch={createBatch}
                    onRequestCreateAccount={creationRequests.onRequestCreateAccount}
                    onRequestCreateProject={creationRequests.onRequestCreateProject}
                    onRequestCreateCounterparty={creationRequests.onRequestCreateCounterparty}
                  />
                </div>
              )}
              <JournalLineTable
                scrollRegionRef={setLineRegion}
                // 表の見出しの内側の左上(日付の列の上)に置く(計画Issue #318)
                headLeading={
                  <ResetColumnsButton isDefault={lineColumns.isDefault} onReset={lineColumns.resetAll} />
                }
                columns={lineColumns}
                sort={{
                  current: lineSort,
                  // 押した時点に描画している仕訳(1ページ分)の値で並びを決める
                  onSort: (key) => setLineSort((prev) => cycleJournalSort(prev, key, visibleEntries, lineLookup)),
                }}
                entries={visibleEntries}
                lookup={lineLookup}
                selectedId={selection?.kind === 'entry' ? selection.id : null}
                onSelect={startLineEdit}
                editing={lineEditingProps}
                bulk={{
                  selectedLineIds: bulkSelectedIds,
                  disabled: lineEditing || busy,
                  onChangeSelection: changeBulkSelection,
                  onToggleSide: toggleBulkSide,
                  onToggleEntry: toggleBulkEntry,
                }}
              />
              {pagerBox('bottom')}
            </>
          ) : (
          <>
          <JournalResultList
            items={tab === 'list' ? listItems : tab === 'drafts' ? draftItems : proposalItems}
            hideAccounts={tab === 'proposals'}
            checkable={
              tab === 'proposals'
                ? { checkedIds: checkedRows.map((p) => p.id), onChange: changeCheckedProposals }
                : undefined
            }
            selectionMode="single"
            selectedIds={selectedIds}
            onSelectionChange={(ids) => {
              const id = ids[0]
              if (id === undefined) return
              if (tab === 'list') guarded(() => open({ kind: 'entry', id }, data))
              else if (tab === 'drafts') guarded(() => open({ kind: 'draft', id }, data))
              else {
                const row = proposalRows.find((p) => p.id === id)
                if (row) guarded(() => open({ kind: 'proposal', ruleId: row.ruleId, dueDate: row.dueDate }, data))
              }
            }}
          />
          </>
          )}
          {tab === 'list' && !lineView && pagerBox('bottom')}
        </div>

        {!lineView && (
        <section ref={detailPanelRef} aria-label="仕訳の詳細" className="journal-screen__detail" onKeyDown={(event) => {
            escapeDiscard.onKeyDown(event)
            // 保存(Ctrl+Enter)と仕訳の削除(Ctrl+Delete。確認を開くだけ)のキー操作(計画Issue #411)。Esc は上の破棄の確認が扱う
            handleEditCommandKey(event, detailKeyOptions)
          }}
        >
          {editor === null || selection === null ? (
            <p className="journal-screen__note">仕訳を選ぶか、「手入力で」を押してください</p>
          ) : (
            <>
              <div className="journal-screen__detail-head">
                <div className="journal-screen__detail-title">
                  {sourceTag && (
                    <span className="journal-screen__tag" style={{ background: sourceTag.bg, color: sourceTag.fg }}>
                      {sourceTag.label}
                    </span>
                  )}
                  <h2>{title}</h2>
                </div>
                {selectedEntry && autoDescription === null && (
                  <a
                    className="journal-screen__button"
                    href="#related-entries"
                    onClick={(event) => {
                      event.preventDefault()
                      document.getElementById('related-entries')?.scrollIntoView({ block: 'start' })
                    }}
                  >
                    関連仕訳 {relatedIds.size}件
                  </a>
                )}
              </div>

              {selection.kind === 'new' && startNotice !== null && (
                <>
                  {startNotice.message !== null && <p className="journal-screen__note">{startNotice.message}</p>}
                  {startNotice.warnings.map((warning) => (
                    <p key={warning} className="journal-screen__error">
                      {warning}
                    </p>
                  ))}
                </>
              )}

              {autoDescription !== null && selectedEntry ? (
                <AutoBalanceAdjustmentDetail
                  value={editor}
                  master={master}
                  description={autoDescription}
                  accountNameOf={accountNameOf}
                  onShowPeriod={() => {
                    const from = autoDescription.periodStart ?? autoDescription.periodEnd
                    changeFilter({ accountIds: [autoDescription.accountId], dateFrom: from, dateTo: autoDescription.periodEnd })
                  }}
                  onOpenReconciliation={
                    props.onOpenAccountReconciliation === undefined
                      ? undefined
                      : () => props.onOpenAccountReconciliation!(autoDescription.accountId)
                  }
                />
              ) : (
              <>
              <JournalEntryEditor
                value={editor}
                onChange={changeEditor}
                master={master}
                lockEntryDate={selection.kind === 'proposal'}
                onCreateBatch={createBatch}
                onRequestCreateCounterparty={creationRequests.onRequestCreateCounterparty}
                onRequestCreateProject={creationRequests.onRequestCreateProject}
                onRequestCreateAccount={creationRequests.onRequestCreateAccount}
              />

              {selection.kind === 'proposal' && selectedProposal !== undefined && selectedProposal.entryDate !== selectedProposal.dueDate && (
                <p className="journal-screen__note">
                  期日 {slashDate(selectedProposal.dueDate)} を土日の調整でずらしています
                </p>
              )}

              {selection.kind === 'proposal' && selectedProposal?.rule.bookkeeperHouseholdMemberId === null && (
                <div className="journal-screen__inline-field">
                  起票者
                  <JournalMemberSelect
                    label="起票者"
                    members={data.members}
                    memberId={proposalMemberId === '' ? null : proposalMemberId}
                    onChange={(id) => setProposalMemberId(id ?? '')}
                  />
                </div>
              )}

              <div className="journal-screen__actions">
                {(selection.kind === 'entry' || selection.kind === 'new') && (
                  <>
                    <button
                      type="button"
                      className="journal-screen__button journal-screen__button--primary"
                      disabled={busy}
                      onClick={() => void saveEntry(false)}
                      {...commandTipProps('保存', 'Ctrl+Enter', 'Control+Enter')}
                    >
                      保存
                    </button>
                    {selection.kind === 'entry' && cancelButton}
                    {selection.kind === 'new' && (
                      <button type="button" className="journal-screen__button" disabled={busy} onClick={() => void saveEntry(true)}>
                        保存して続けて入力
                      </button>
                    )}
                  </>
                )}
                {selection.kind === 'new' && (
                  <button type="button" className="journal-screen__button" disabled={busy} onClick={() => void saveDraft('new')}>
                    下書きに保存
                  </button>
                )}
                {selection.kind === 'new' && cancelButton}
                {selection.kind === 'entry' && selectedEntry && (
                  <EntryStartMenu
                    reversible={reversible}
                    ruleCheck={ruleCheck}
                    disabled={busy}
                    onPick={startFromEntry}
                    onCreateRule={() => guarded(() => setRuleDialogEntry(selectedEntry))}
                  />
                )}
                {selection.kind === 'draft' && (
                  <>
                    <button
                      type="button"
                      className="journal-screen__button journal-screen__button--primary"
                      disabled={busy || incompleteReason !== null}
                      onClick={() => void confirmDraft()}
                    >
                      確定して仕訳にする
                    </button>
                    <button type="button" className="journal-screen__button" disabled={busy} onClick={() => void saveDraft('stay')}>
                      下書きを保存
                    </button>
                    <button type="button" className="journal-screen__button" disabled={busy} onClick={() => void deleteDraft()}>
                      削除
                    </button>
                  </>
                )}
                {selection.kind === 'proposal' && (
                  <>
                    <button
                      type="button"
                      className="journal-screen__button journal-screen__button--primary"
                      disabled={busy || stagedReason !== ''}
                      onClick={() => void confirmProposal()}
                    >
                      承認して仕訳帳に反映
                    </button>
                    <button type="button" className="journal-screen__button" disabled={busy || proposalBlocked} onClick={() => void skipProposal()}>
                      今回は見送る
                    </button>
                  </>
                )}
                {(selection.kind === 'draft' || selection.kind === 'proposal') && stagedReason !== '' && (
                  <span className="journal-screen__note">{stagedReason}</span>
                )}
                {flash !== '' && (
                  <span role="status" className="journal-screen__flash">
                    {flash}
                  </span>
                )}
                {/* 確定済みの仕訳の削除は、保存ボタンと同じ行の右端に離して置く。押すと下に確認の枠が出る(2回押し。計画Issue #321 B) */}
                {selection.kind === 'entry' && selectedEntry && !deleteArmed && (
                  <span className="journal-screen__actions-end">
                    <button
                      type="button"
                      className="journal-screen__button journal-screen__button--danger"
                      disabled={busy}
                      onClick={deleteEntry}
                      {...commandTipProps('この仕訳を削除', 'Ctrl+Delete', 'Control+Delete', '確認を開きます')}
                    >
                      <TrashIcon />
                      この仕訳を削除
                    </button>
                  </span>
                )}
              </div>
              {selection.kind === 'entry' && selectedEntry && deleteArmed && (
                <div role="alert" className="journal-screen__delete-box">
                  <div className="journal-screen__delete-title">この仕訳を削除します。元に戻せません。</div>
                  {deleteNotes.map((note) => (
                    <div key={note}>{note}</div>
                  ))}
                  <div className="journal-screen__delete-actions">
                    <button type="button" className="journal-screen__button" onClick={() => setDeleteArmed(false)}>
                      やめる
                    </button>
                    <button
                      type="button"
                      className="journal-screen__button journal-screen__button--danger-solid"
                      disabled={busy}
                      onClick={deleteEntry}
                    >
                      <TrashIcon />
                      本当に削除する
                    </button>
                  </div>
                </div>
              )}
              {error !== '' && (
                <p role="alert" className="journal-screen__error">
                  {error}
                </p>
              )}
              {escapeDiscard.dialog}
              {selection.kind === 'entry' && trails.length > 0 && (
                <section aria-label="この支出から生まれた割勘" className="journal-screen__history">
                  <h3 className="journal-screen__history-title">この支出から生まれた割勘</h3>
                  <ul>
                    {trails.map(({ splitEntry, settlementEntries }) => (
                      <li key={splitEntry.id}>
                        <span>{splitEntry.entryDate}</span> <span>{splitEntry.memo ?? '(摘要なし)'}</span>
                        {settlementEntries.length > 0 && (
                          <ul>
                            {settlementEntries.map((settlement) => (
                              <li key={settlement.id}>
                                <span>{settlement.entryDate}</span> <span>{settlement.memo ?? '(摘要なし)'}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {selection.kind === 'entry' && selectedEntry && (
                <RelatedEntriesSection
                  groups={relatedGroups}
                  memberNameOf={(id) => data.members.find((m) => m.id === id)?.name ?? ''}
                  findCandidates={findCandidates}
                  filterOptions={filterOptions}
                  onOpenEntry={(entry) => setRelatedDetailId(entry.id)}
                  onRename={(groupId, name) => void relationAction(() => journalEntryLinkGroupRepository.renameGroup(groupId, name))}
                  onRemove={(groupId, entryIds) =>
                    void relationAction(() => journalEntryLinkGroupRepository.removeMembers(groupId, entryIds))
                  }
                  onMove={(sourceGroupId, targetGroupId, entryIds) =>
                    void relationAction(() =>
                      journalEntryLinkGroupRepository.moveMembers(sourceGroupId, targetGroupId, selectedEntry.id, entryIds),
                    )
                  }
                  accountNameOf={accountNameOf}
                  onAdd={(entryIds) =>
                    relationAction(() => journalEntryLinkGroupRepository.joinOrCreateGroups([selectedEntry.id], entryIds))
                  }
                  onAddToNewGroup={async (entryIds, groupId) => {
                    // 最初の追加でグループを作り、続けての追加はそのグループへ合流させる(計画Issue #367)
                    let resultGroupId = groupId
                    const done = await relationAction(async () => {
                      if (groupId === null) {
                        resultGroupId = (await journalEntryLinkGroupRepository.createGroup([selectedEntry.id, ...entryIds])).id
                      } else {
                        for (const entryId of entryIds) await journalEntryLinkGroupRepository.addMember(groupId, entryId)
                      }
                    })
                    return done ? resultGroupId : null
                  }}
                />
              )}
              </>
              )}
            </>
          )}
        </section>
        )}
      </div>
        </>
      )}

      {leaveRequest !== null && (
        <UnsavedChangesDialog saving={busy} onCancel={cancelLeave} onDiscard={discardAndLeave} onSave={() => void saveAndLeave()} />
      )}

      {ruleDialogEntry !== null && derived !== null && (
        <CreateRuleFromEntryDialog
          entry={ruleDialogEntry}
          master={derived.master}
          today={today()}
          onCreate={async (input) => {
            const created = await Promise.resolve(props.recurringTransactionRuleRepository.create(input))
            setData((prev) => (prev === null ? prev : { ...prev, rules: [...prev.rules, created] }))
            setRuleDialogEntry(null)
            setFlash('定期仕訳を作成しました')
            onProposalsChanged?.()
          }}
          onCancel={() => setRuleDialogEntry(null)}
          onCreateBatch={createBatch}
          onRequestCreateCounterparty={creationRequests.onRequestCreateCounterparty}
          onRequestCreateProject={creationRequests.onRequestCreateProject}
          onRequestCreateAccount={creationRequests.onRequestCreateAccount}
        />
      )}
      {creationDialogs}
      {templatePickerOpen && (
        <TemplatePickerDialog
          groups={data.templateGroups}
          templates={data.templates}
          accountNameById={new Map(data.accounts.map((a) => [a.id, a.name]))}
          counterpartyNameById={new Map(data.counterparties.map((c) => [c.id, c.name]))}
          onCancel={() => setTemplatePickerOpen(false)}
          onSelect={(selected) => {
            setTemplatePickerOpen(false)
            resetBulk()
            setTab('list')
            open({ kind: 'new', templateId: selected.id }, data)
          }}
        />
      )}

      {relatedDetail && (
        <EntryDetailDialog
          entry={relatedDetail}
          accounts={data.accounts}
          members={data.members}
          counterparties={data.counterparties}
          batches={data.batches}
          projects={data.projects}
          onClose={() => setRelatedDetailId(null)}
          onNavigate={(entryId) => {
            // すでに仕訳画面にいるので、ルートは変えず右パネルをその仕訳に切り替える。未保存の変更があれば先に聞く(計画Issue #391)
            setRelatedDetailId(null)
            guarded(() => {
              // 移動したら、右パネルは一番上から見せる(前の仕訳のスクロール位置を引き継がない)
              scrollPanelOnOpen.current = true
              open({ kind: 'entry', id: entryId }, data)
            })
          }}
          onEdit={(entryId) => {
            // 右パネルの仕訳(未保存の変更を含む)は変えずに、その仕訳を編集ダイアログで直す(計画Issue #382)
            setRelatedDetailId(null)
            setRelatedEditId(entryId)
          }}
        />
      )}

      {relatedEdit && (
        <EntryEditHost
          entry={relatedEdit}
          data={data}
          repositories={props}
          onChanged={async () => {
            const d = await fetchAll()
            setData(d)
            return d
          }}
          onClose={() => setRelatedEditId(null)}
        />
      )}
    </div>
  )
}
