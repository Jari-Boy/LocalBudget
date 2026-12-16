import type * as Comlink from 'comlink'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { FavoritesProvider } from '../components/common/favorites/FavoritesContext'
import type { AccountRepository } from '../domain/account/AccountRepository'
import type { AccountGroupRepository } from '../domain/account-group/AccountGroupRepository'
import type { BudgetRepository } from '../domain/budget/BudgetRepository'
import type { RecurringTransactionRuleRepository } from '../domain/recurring-transaction/RecurringTransactionRuleRepository'
import type { KeywordRuleRepository } from '../domain/keyword-rule/KeywordRuleRepository'
import type { CounterpartyRepository } from '../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroupRepository } from '../domain/counterparty-group/CounterpartyGroupRepository'
import type { JournalEntryRepository } from '../domain/journal/JournalEntryRepository'
import type { JournalEntryLinkGroupRepository } from '../domain/journal-link-group/JournalEntryLinkGroupRepository'
import type { HouseholdMemberRepository } from '../domain/household-member/HouseholdMemberRepository'
import type { ProjectRepository } from '../domain/project/ProjectRepository'
import type { ProjectGroupRepository } from '../domain/project-group/ProjectGroupRepository'
import type { JournalTemplateRepository } from '../domain/journal-template/JournalTemplateRepository'
import type { JournalTemplateGroupRepository } from '../domain/journal-template-group/JournalTemplateGroupRepository'
import type { SettlementBatchRepository } from '../domain/settlement-batch/SettlementBatchRepository'
import type { ImportMappingDefinitionRepository } from '../domain/statement-import/ImportMappingDefinitionRepository'
import type { ExternalTransactionRefRepository } from '../domain/reconciliation/ExternalTransactionRefRepository'
import type { StatementImportBatchRepository } from '../domain/statement-import/StatementImportBatchRepository'
import type { StatementImportDraftRepository } from '../domain/statement-import/StatementImportDraftRepository'
import type { ExpenseSplitDraftRepository } from '../domain/expense-splitting/ExpenseSplitDraftRepository'
import type { HistoryRpcApi, JournalEntryDraftRpcApi } from '../infrastructure/rpc/createRepositoryRegistry'
import type { RecurringTransactionProposalRpcApi } from '../infrastructure/rpc/createRecurringTransactionProposalApi'
import type { AccountBalanceRecordRepository } from '../domain/reconciliation/AccountBalanceRecordRepository'
import { useDbClient } from '../infrastructure/rpc/DbClientProvider'
import { AnalysisScreen } from '../components/analysis/AnalysisScreen'
import type { AnalysisRepositories } from '../components/analysis/analysisData'
import type { EntryEditRepositories } from '../components/common/entry-edit/EntryEditHost'
import { BudgetScreen } from '../components/budget/BudgetScreen'
import type { JournalEntryFilter } from '../domain/journal/JournalEntryFilter'
import { JournalScreen, type JournalScreenProps, type JournalScreenTab } from '../components/journal-entry/JournalScreen'
import { SplitSettleScreen, type SplitSettleTab } from '../components/settlement/SplitSettleScreen'
import type { SplitSettleRepositories } from '../components/settlement/splitSettleData'
import { StatementImportScreen } from '../components/statement-import/StatementImportScreen'
import { AppShell } from '../components/layout/AppShell'
import { AccountMasterTab } from '../components/master/AccountMasterTab'
import { CounterpartyMasterTab } from '../components/master/CounterpartyMasterTab'
import { MemberMasterTab } from '../components/master/MemberMasterTab'
import { SettlementBatchGroupsProvider } from '../components/master/SettlementBatchGroupsContext'
import { SettlementBatchPartnersProvider } from '../components/master/SettlementBatchPartnersContext'
import { SettlementBatchMasterTab } from '../components/master/SettlementBatchMasterTab'
import type { SettlementBatchGroupRepository } from '../domain/settlement-batch-group/SettlementBatchGroupRepository'
import { ProjectMasterTab } from '../components/master/ProjectMasterTab'
import { MappingMasterTab } from '../components/master/MappingMasterTab'
import { KeywordMasterTab } from '../components/master/KeywordMasterTab'
import { RuleMasterTab } from '../components/master/RuleMasterTab'
import { JournalTemplateTab } from '../components/journal-template/JournalTemplateTab'
import { EntryImportSourcesContext, type EntryImportSourcesValue } from '../components/common/entry-detail/EntryImportSourcesContext'
import { EvidenceDetailRoute } from '../components/evidence/EvidenceDetailRoute'
import { EvidenceListScreen } from '../components/evidence/EvidenceListScreen'
import { HistoryScreen } from '../components/history/HistoryScreen'
import { GlossaryScreen } from '../components/help/GlossaryScreen'
import { AboutScreen } from '../components/about/AboutScreen'
import { OnboardingChecklist } from '../components/onboarding/OnboardingChecklist'
import type { OnboardingRpcApi } from '../infrastructure/rpc/createOnboardingApi'
import { SettingsScreen, type BackupApi } from '../components/settings/SettingsScreen'
import { ExternalChangeBanner } from '../components/settings/ExternalChangeBanner'
import { StickyBanners } from '../components/layout/StickyBanners'
import { ReadOnlyBanner } from '../components/settings/ReadOnlyBanner'
import type { StorageApi } from '../components/settings/StorageSection'
import { browserFolderPicker } from '../infrastructure/storage/browserFolderPicker'
import { sessionNoticeStorage } from '../components/settings/importNotice'
import { downloadDatabaseBackup } from '../infrastructure/backup/downloadDatabaseBackup'

/**
 * 承認待ちの定期仕訳提案の件数(サイドナビの「仕訳」のバッジ用、計画Issue #150)。
 * 提案は永続化せず都度評価される(listPendingが毎回DBから再評価)ため、画面遷移のたびに
 * 取り直す。確認・見送りの直後に件数が古いまま残らないようにするため。取得に失敗しても
 * 画面操作は妨げず、バッジを出さない(0件扱い)。
 */
function usePendingProposalCount(
  api: { listPending(): Promise<readonly unknown[]> },
  pathname: string,
  refreshKey: number,
): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const pending = await api.listPending()
        if (!cancelled) setCount(pending.length)
      } catch {
        if (!cancelled) setCount(0)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [api, pathname, refreshKey])
  return count
}

/**
 * ウィザードの起動と完了後の遷移を扱うルート定義
 * (計画Issue #118)。旧`Screen`型union + `useState`による分岐をreact-routerの
 * 宣言的なルート定義に置き換えた。ウィザードが引き継ぐ複雑な中間データ
 * (下書き・取込結果・割勘対象仕訳)は、URLパラメータ化せず`navigate()`の`state`
 * 経由で引き継ぐ(計画Issue #118の制約)。リロード等でstateが失われた場合は
 * 各ウィザードの入口相当の画面へフォールバックする(旧実装のuseStateガード
 * 条件を踏襲)。
 */
export function AppRoutes() {
  const client = useDbClient()
  const navigate = useNavigate()

  /**
   * Comlinkの型定義上、RepositoryRegistryのネストしたRepositoryプロパティは
   * Comlink.proxy()でマークされていないため、型上はPromisify<T>(Remote<T>ではない)
   * と推論される(createRepositoryRegistry.tsのautoSaveと同じ制約、docs/decisions/2026-08-02-09.md参照)。
   * 実行時にはExpose対象オブジェクトのプロパティとして正しくRemoteオブジェクトになる
   * (e2e/worker-rpc.spec.tsで検証済み)ため、Comlink.Remote<T>を経由した型アサーションで
   * ウィザードコンポーネントが要求する構造的型(AccountCreator等)に合わせる。
   *
   * clientへのプロパティアクセス(client.account等)自体をuseMemoでclientにのみ依存させて
   * 安定化する。Comlinkのプロキシ実装(createProxy)はプロパティアクセスのたびに新しい
   * Proxyオブジェクトを生成するため、メモ化しないと毎レンダーで全リポジトリが別オブジェクト
   * になる。通常は問題にならないが、同じルートパターン内でURLパラメータだけが変わる遷移
   * (例: 関連仕訳ダイアログの行から別のentryIdへの遷移)では対象のRoute配下コンポーネントが
   * 再マウントされず同一Fiberのまま再レンダーされるため、React 19.2のdevログ機構
   * (logComponentRender、Chrome PerformanceパネルのComponentsトラック用)がpropsの差分を
   * 検出して文字列化しようとし、ComlinkのプロキシがSymbol.toPrimitive相当のアクセスを
   * 正しく処理できないため例外を投げる。この例外によりpassiveエフェクト(データ再読み込みの
   * useEffect)がコミットされず、画面が古い仕訳のまま固まる実機不具合があった
   * (計画Issue #138のUIレビューで発覚)。
   */
  const {
    accountRepository,
    accountBalanceRecordRepository,
    journalEntryRepository,
    journalEntryLinkGroupRepository,
    householdMemberRepository,
    accountGroupRepository,
    projectRepository,
    settlementBatchRepository,
    settlementBatchGroupRepository,
    counterpartyRepository,
    counterpartyGroupRepository,
    keywordRuleRepository,
    projectGroupRepository,
    journalEntryDraftRepository,
    importMappingDefinitionRepository,
    externalTransactionRefRepository,
    statementImportDraftRepository,
    statementImportBatchRepository,
    expenseSplitDraftRepository,
    budgetRepository,
    recurringTransactionRuleRepository,
    recurringTransactionProposalApi,
    journalTemplateRepository,
    journalTemplateGroupRepository,
    backupApi,
    storageApi,
    historyApi,
    onboardingApi,
  } = useMemo(
    () => ({
      accountRepository: client.account as unknown as Comlink.Remote<AccountRepository>,
      accountBalanceRecordRepository:
        client.accountBalanceRecord as unknown as Comlink.Remote<AccountBalanceRecordRepository>,
      journalEntryRepository: client.journalEntry as unknown as Comlink.Remote<JournalEntryRepository>,
      journalEntryLinkGroupRepository:
        client.journalEntryLinkGroup as unknown as Comlink.Remote<JournalEntryLinkGroupRepository>,
      householdMemberRepository:
        client.householdMember as unknown as Comlink.Remote<HouseholdMemberRepository>,
      accountGroupRepository: client.accountGroup as unknown as Comlink.Remote<AccountGroupRepository>,
      projectRepository: client.project as unknown as Comlink.Remote<ProjectRepository>,
      settlementBatchRepository:
        client.settlementBatch as unknown as Comlink.Remote<SettlementBatchRepository>,
      settlementBatchGroupRepository:
        client.settlementBatchGroup as unknown as Comlink.Remote<SettlementBatchGroupRepository>,
      counterpartyRepository: client.counterparty as unknown as Comlink.Remote<CounterpartyRepository>,
      counterpartyGroupRepository:
        client.counterpartyGroup as unknown as Comlink.Remote<CounterpartyGroupRepository>,
      keywordRuleRepository: client.keywordRule as unknown as Comlink.Remote<KeywordRuleRepository>,
      projectGroupRepository: client.projectGroup as unknown as Comlink.Remote<ProjectGroupRepository>,
      journalEntryDraftRepository:
        client.journalEntryDraft as unknown as Comlink.Remote<JournalEntryDraftRpcApi>,
      importMappingDefinitionRepository:
        client.importMappingDefinition as unknown as Comlink.Remote<ImportMappingDefinitionRepository>,
      externalTransactionRefRepository:
        client.externalTransactionRef as unknown as Comlink.Remote<ExternalTransactionRefRepository>,
      statementImportDraftRepository:
        client.statementImportDraft as unknown as Comlink.Remote<StatementImportDraftRepository>,
      statementImportBatchRepository:
        client.statementImportBatch as unknown as Comlink.Remote<StatementImportBatchRepository>,
      expenseSplitDraftRepository:
        client.expenseSplitDraft as unknown as Comlink.Remote<ExpenseSplitDraftRepository>,
      budgetRepository: client.budget as unknown as Comlink.Remote<BudgetRepository>,
      recurringTransactionRuleRepository:
        client.recurringTransactionRule as unknown as Comlink.Remote<RecurringTransactionRuleRepository>,
      recurringTransactionProposalApi:
        client.recurringTransactionProposal as unknown as Comlink.Remote<RecurringTransactionProposalRpcApi>,
      journalTemplateRepository:
        client.journalTemplate as unknown as Comlink.Remote<JournalTemplateRepository>,
      journalTemplateGroupRepository:
        client.journalTemplateGroup as unknown as Comlink.Remote<JournalTemplateGroupRepository>,
      backupApi: client.backup as unknown as Comlink.Remote<BackupApi>,
      storageApi: client.storage as unknown as Comlink.Remote<StorageApi>,
      historyApi: client.history as unknown as Comlink.Remote<HistoryRpcApi>,
      onboardingApi: client.onboarding as unknown as Comlink.Remote<OnboardingRpcApi>,
    }),
    [client],
  )

  const location = useLocation()
  // お気に入りの読み書きだけを渡す(clientのプロキシは、メモ化済みのものを使う)
  /** 仕訳の詳細ダイアログの「取込元」(計画Issue #417)。取込の証憑を開くと、証憑の詳細画面へ移る */
  const entryImportSources = useMemo<EntryImportSourcesValue>(
    () => ({
      findSources: async (entryId) =>
        (await Promise.resolve(statementImportBatchRepository.findByJournalEntryId(entryId))).map((b) => ({
          batchId: b.id,
          fileName: b.fileName,
          importedAt: b.importedAt,
        })),
      openSource: (batchId) => navigate(`/evidence/${batchId}`),
    }),
    [statementImportBatchRepository, navigate],
  )

  const favoriteRepositories = useMemo(
    () => ({ account: accountRepository, counterparty: counterpartyRepository, project: projectRepository }),
    [accountRepository, counterpartyRepository, projectRepository],
  )
  // 仕訳画面で提案を確定・見送りしたときに、サイドナビのバッジの件数を取り直す
  const [proposalRefreshKey, setProposalRefreshKey] = useState(0)
  const pendingProposalCount = usePendingProposalCount(
    recurringTransactionProposalApi,
    location.pathname,
    proposalRefreshKey,
  )

  /** 仕訳画面の「定期仕訳」タブ(定期仕訳のルールの管理)の中身(計画Issue #180) */
  const rulesPanel = (
    <RuleMasterTab
      recurringTransactionRuleRepository={recurringTransactionRuleRepository}
      accountRepository={accountRepository}
      accountGroupRepository={accountGroupRepository}
      counterpartyRepository={counterpartyRepository}
      counterpartyGroupRepository={counterpartyGroupRepository}
      projectRepository={projectRepository}
      projectGroupRepository={projectGroupRepository}
      householdMemberRepository={householdMemberRepository}
      settlementBatchRepository={settlementBatchRepository}
      journalEntryRepository={journalEntryRepository}
      accountBalanceRecordRepository={accountBalanceRecordRepository}
    />
  )

  /** 仕訳画面の「テンプレート」タブ(仕訳テンプレートの管理)の中身(計画Issue #201) */
  const templatesPanel = (
    <JournalTemplateTab
      journalTemplateRepository={journalTemplateRepository}
      journalTemplateGroupRepository={journalTemplateGroupRepository}
      accountRepository={accountRepository}
      accountGroupRepository={accountGroupRepository}
      counterpartyRepository={counterpartyRepository}
      counterpartyGroupRepository={counterpartyGroupRepository}
      projectRepository={projectRepository}
      projectGroupRepository={projectGroupRepository}
      householdMemberRepository={householdMemberRepository}
      settlementBatchRepository={settlementBatchRepository}
      accountBalanceRecordRepository={accountBalanceRecordRepository}
    />
  )

  /** はじめのチェックリスト(計画Issue #177)。初回セットアップを済ませた利用者の仕訳画面の見出しの下に出す */
  const checklist = <OnboardingChecklist api={onboardingApi} onOpen={(path) => navigate(path)} />

  return (
    <>
    {/* 警告は2本とも1つの固定コンテナに入れ、スクロールしても画面の上端に残す(計画Issue #413) */}
    <StickyBanners>
      {/* 別のタブが書き込みの権利を持つとき、このタブの変更が保存されないことを画面の上部に知らせる(計画Issue #174) */}
      <ReadOnlyBanner storage={storageApi} reload={() => window.location.reload()} />
      {/* フォルダのファイルが別の端末で更新され、保存を止めているとき、入力が保存されないことを常駐で知らせる(計画Issue #175) */}
      <ExternalChangeBanner
        storage={storageApi}
        backup={backupApi}
        download={downloadDatabaseBackup}
        reload={() => window.location.reload()}
      />
    </StickyBanners>
    {/* お気に入り(計画Issue #231 フェーズ4)。選択欄とマスタ画面の★が同じ状態を見る。画面を移るたびに読み直して、統合・削除などの変更に追従する */}
    <FavoritesProvider repositories={favoriteRepositories} refreshKey={location.pathname}>
    {/* 精算バッチグループ(計画Issue #275)。精算バッチの選択欄が階層で候補を出す。画面を移るたびに読み直す */}
    <SettlementBatchGroupsProvider repository={settlementBatchGroupRepository} refreshKey={location.pathname}>
    {/* 「+ 新しいバッチ」の組(世帯メンバー・相手)の選択肢(計画Issue #340)。画面を移るたびに読み直す */}
    <SettlementBatchPartnersProvider
      householdMemberRepository={householdMemberRepository}
      counterpartyRepository={counterpartyRepository}
      counterpartyGroupRepository={counterpartyGroupRepository}
      refreshKey={location.pathname}
    >
    <EntryImportSourcesContext.Provider value={entryImportSources}>
    <Routes>
      {/* 中継(ハブ)画面とホーム画面は廃止した。旧URLは各領域の入口画面へリダイレクトする */}
      <Route path="/" element={<Navigate to="/journal/entries" replace />} />
      <Route path="/master" element={<Navigate to="/master/accounts" replace />} />
      {/* 科目の一覧・追加・グループは、マスタ画面のタブに統合した(計画Issue #154)。定期仕訳ルールは仕訳画面の「定期仕訳」タブへ(計画Issue #180) */}
      <Route path="/master/accounts/list" element={<Navigate to="/master/accounts" replace />} />
      <Route path="/master/accounts/new" element={<Navigate to="/master/accounts" replace />} />
      <Route path="/master/accounts/groups" element={<Navigate to="/master/accounts" replace />} />
      <Route path="/journal/recurring/rules" element={<Navigate to="/journal/entries?tab=rules" replace />} />
      {/* 定期仕訳のルールの管理は、マスタ画面のタブから仕訳画面の「定期仕訳」タブへ移した(計画Issue #180) */}
      <Route path="/master/recurring" element={<Navigate to="/journal/entries?tab=rules" replace />} />
      <Route path="/journal" element={<Navigate to="/journal/entries" replace />} />
      {/* 手入力・下書き・承認待ちの定期仕訳は、仕訳画面のタブに統合した(計画Issue #152) */}
      <Route path="/journal/recurring" element={<Navigate to="/journal/entries?tab=proposals" replace />} />
      <Route path="/journal/recurring/proposals" element={<Navigate to="/journal/entries?tab=proposals" replace />} />
      <Route path="/journal/create/manual" element={<Navigate to="/journal/entries?tab=drafts" replace />} />
      <Route path="/journal/create/manual/*" element={<Navigate to="/journal/entries?tab=drafts" replace />} />
      {/* 割勘の対象選択・フォーム・精算・履歴は、割勘・精算画面の2タブに統合した(計画Issue #153) */}
      <Route path="/journal/splitting/new" element={<Navigate to="/journal/splitting" replace />} />
      <Route path="/journal/splitting/new/form" element={<Navigate to="/journal/splitting" replace />} />
      <Route path="/journal/splitting/settlement" element={<Navigate to="/journal/splitting?tab=settle" replace />} />
      <Route path="/journal/splitting/history" element={<Navigate to="/journal/splitting?tab=history" replace />} />

      <Route element={<AppShell pendingProposalCount={pendingProposalCount} />}>
      <Route
        path="/master/accounts"
        element={
          <AccountMasterRoute
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            householdMemberRepository={householdMemberRepository}
            journalEntryRepository={journalEntryRepository}
            budgetRepository={budgetRepository}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
            importMappingDefinitionRepository={importMappingDefinitionRepository}
            keywordRuleRepository={keywordRuleRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
          />
        }
      />
      <Route
        path="/master/counterparties"
        element={
          <CounterpartyMasterTab
            counterpartyRepository={counterpartyRepository}
            keywordRuleRepository={keywordRuleRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            householdMemberRepository={householdMemberRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            journalEntryRepository={journalEntryRepository}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
            settlementBatchRepository={settlementBatchRepository}
          />
        }
      />
      <Route
        path="/master/household-members"
        element={
          <MemberMasterTab
            householdMemberRepository={householdMemberRepository}
            accountRepository={accountRepository}
            journalEntryRepository={journalEntryRepository}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
          />
        }
      />
      <Route
        path="/master/projects"
        element={
          <ProjectMasterTab
            accountRepository={accountRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            journalEntryRepository={journalEntryRepository}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
          />
        }
      />
      <Route
        path="/master/settlement-batches"
        element={
          <SettlementBatchMasterTab
            settlementBatchRepository={settlementBatchRepository}
            settlementBatchGroupRepository={settlementBatchGroupRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            journalEntryRepository={journalEntryRepository}
          />
        }
      />
      <Route
        path="/master/keywords"
        element={
          <KeywordMasterTab
            keywordRuleRepository={keywordRuleRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            householdMemberRepository={householdMemberRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
          />
        }
      />
      <Route
        path="/master/mappings"
        element={
          <MappingMasterTab
            importMappingDefinitionRepository={importMappingDefinitionRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            householdMemberRepository={householdMemberRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
          />
        }
      />
      <Route path="/journal/create/import/review" element={<Navigate to="/journal/create/import" replace />} />
      <Route
        path="/journal/create/import"
        element={
          <StatementImportScreen
            history={historyApi}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            importMappingDefinitionRepository={importMappingDefinitionRepository}
            externalTransactionRefRepository={externalTransactionRefRepository}
            statementImportDraftRepository={statementImportDraftRepository}
            statementImportBatchRepository={statementImportBatchRepository}
            journalEntryRepository={journalEntryRepository}
            counterpartyRepository={counterpartyRepository}
            keywordRuleRepository={keywordRuleRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            householdMemberRepository={householdMemberRepository}
            settlementBatchRepository={settlementBatchRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            onEditMappings={() => navigate('/master/mappings')}
            onOpenEvidence={(batchId) => navigate(`/evidence/${batchId}`)}
          />
        }
      />
      <Route
        path="/journal/entries"
        element={
          <JournalScreenRoute
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            journalEntryRepository={journalEntryRepository}
            journalEntryDraftRepository={journalEntryDraftRepository}
            journalEntryLinkGroupRepository={journalEntryLinkGroupRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            householdMemberRepository={householdMemberRepository}
            settlementBatchRepository={settlementBatchRepository}
            recurringTransactionProposalApi={recurringTransactionProposalApi}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
            rulesPanel={rulesPanel}
            banner={checklist}
            templatesPanel={templatesPanel}
            journalTemplateRepository={journalTemplateRepository}
            journalTemplateGroupRepository={journalTemplateGroupRepository}
            onProposalsChanged={() => setProposalRefreshKey((key) => key + 1)}
          />
        }
      />
      <Route
        path="/journal/entries/:id"
        element={
          <JournalScreenRoute
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            journalEntryRepository={journalEntryRepository}
            journalEntryDraftRepository={journalEntryDraftRepository}
            journalEntryLinkGroupRepository={journalEntryLinkGroupRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            householdMemberRepository={householdMemberRepository}
            settlementBatchRepository={settlementBatchRepository}
            recurringTransactionProposalApi={recurringTransactionProposalApi}
            recurringTransactionRuleRepository={recurringTransactionRuleRepository}
            rulesPanel={rulesPanel}
            banner={checklist}
            templatesPanel={templatesPanel}
            journalTemplateRepository={journalTemplateRepository}
            journalTemplateGroupRepository={journalTemplateGroupRepository}
            onProposalsChanged={() => setProposalRefreshKey((key) => key + 1)}
          />
        }
      />
      <Route
        path="/journal/splitting"
        element={
          <SplitSettleScreenRoute
            history={historyApi}
            journalEntryRepository={journalEntryRepository}
            journalEntryLinkGroupRepository={journalEntryLinkGroupRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            householdMemberRepository={householdMemberRepository}
            settlementBatchGroupRepository={settlementBatchGroupRepository}
            settlementBatchRepository={settlementBatchRepository}
            expenseSplitDraftRepository={expenseSplitDraftRepository}
          />
        }
      />

      {/* 予算画面(計画Issue #339 フェーズC)。期間バーの下の2タブ(予算設定・予実比較)は画面内の状態で、URLは変えない */}
      <Route
        path="/budget"
        element={
          <BudgetScreenRoute
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            journalEntryRepository={journalEntryRepository}
            householdMemberRepository={householdMemberRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            settlementBatchRepository={settlementBatchRepository}
            settlementBatchGroupRepository={settlementBatchGroupRepository}
            budgetRepository={budgetRepository}
          />
        }
      />

      {/* 分析画面は、財務諸表・グラフ分析の2タブを画面内に持つ(計画Issue #155、予算は#339 フェーズCで予算の領域へ移した)。旧URLも同じ画面へ */}
      <Route path="/reports" element={<Navigate to="/reports/analysis" replace />} />
      <Route path="/reports/financial-statements" element={<Navigate to="/reports/analysis" replace />} />
      <Route
        path="/reports/analysis"
        element={
          <AnalysisScreenRoute
            accountBalanceRecordRepository={accountBalanceRecordRepository}
            accountRepository={accountRepository}
            accountGroupRepository={accountGroupRepository}
            journalEntryRepository={journalEntryRepository}
            householdMemberRepository={householdMemberRepository}
            projectRepository={projectRepository}
            projectGroupRepository={projectGroupRepository}
            counterpartyRepository={counterpartyRepository}
            counterpartyGroupRepository={counterpartyGroupRepository}
            settlementBatchRepository={settlementBatchRepository}
            settlementBatchGroupRepository={settlementBatchGroupRepository}
            budgetRepository={budgetRepository}
          />
        }
      />

      {/* 操作履歴画面(計画Issue #202)。履歴はWorkerのメモリ上にだけあり、再読み込みで消える */}
      <Route path="/history" element={<HistoryScreen history={historyApi} />} />

      {/* 証憑(計画Issue #417)。取り込んだCSVの原本と明細の記録。閲覧のみ */}
      <Route
        path="/evidence"
        element={<EvidenceListScreen statementImportBatchRepository={statementImportBatchRepository} onOpenBatch={(id) => navigate(`/evidence/${id}`)} />}
      />
      <Route
        path="/evidence/:batchId"
        element={
          <EvidenceDetailRoute
            statementImportBatchRepository={statementImportBatchRepository}
            journalEntryRepository={journalEntryRepository}
            accountRepository={accountRepository}
            onBack={() => navigate('/evidence')}
            onOpenJournalEntry={(id) => navigate(journalEntryPath(id))}
          />
        }
      />

      {/* 用語集(計画Issue #177)。LocalBudget特有の言葉の解説で、DBには依存しない */}
      <Route path="/glossary" element={<GlossaryScreen />} />

      {/* 設定画面(計画Issue #173)。読み込みの成功後は、ページを再読み込みしてWorkerに新しいDBを読み直させる */}
      <Route
        path="/settings"
        element={
          <SettingsScreen
            backup={backupApi}
            storage={storageApi}
            folderPicker={browserFolderPicker}
            download={downloadDatabaseBackup}
            reload={() => window.location.reload()}
            noticeStorage={sessionNoticeStorage}
            onOpenAbout={() => navigate('/about')}
          />
        }
      />

      {/* 「このアプリについて」(計画Issue #334 項目4)。サイドナビの「設定」を強調したまま開く */}
      <Route path="/about" element={<AboutScreen onOpenSettings={() => navigate('/settings')} />} />

      </Route>

      <Route path="*" element={<Navigate to="/journal/entries" replace />} />
    </Routes>
    </EntryImportSourcesContext.Provider>
    </SettlementBatchPartnersProvider>
    </SettlementBatchGroupsProvider>
    </FavoritesProvider>
    </>
  )
}

type AccountMasterRouteProps = Parameters<typeof AccountMasterTab>[0]

/** 勘定科目マスタのルート(/master/accounts)。URLの`account`は最初に選ぶ科目の指定にだけ使う(計画Issue #205) */
function AccountMasterRoute(props: AccountMasterRouteProps) {
  const [searchParams] = useSearchParams()
  const accountParam = Number(searchParams.get('account'))
  const initialAccountId = Number.isInteger(accountParam) && accountParam > 0 ? accountParam : undefined
  return <AccountMasterTab key={initialAccountId ?? ''} {...props} initialAccountId={initialAccountId} />
}

type JournalScreenRouteProps = Omit<JournalScreenProps, 'initialTab' | 'initialEntryId' | 'onStatementFilesPicked'>

/**
 * 仕訳画面のルート(/journal/entries、/journal/entries/:id)。URLの`tab`(drafts・proposals)と
 * :idは最初に開くタブと仕訳の指定にだけ使い、画面内でのタブ・選択の切り替えではURLを変えない
 * (割勘の履歴など他の画面から特定の仕訳を開くため、計画Issue #152)。URLが変わったら作り直す。
 */
function JournalScreenRoute(props: JournalScreenRouteProps) {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const initialTab: JournalScreenTab = tabParam === 'drafts' || tabParam === 'proposals' || tabParam === 'rules' || tabParam === 'templates'
      ? tabParam
      : 'list'
  const initialFilter = (useLocation().state as { filter?: JournalEntryFilter } | null)?.filter
  const entryId = id === undefined ? undefined : Number(id)

  if (entryId !== undefined && !Number.isFinite(entryId)) {
    return <Navigate to="/journal/entries" replace />
  }

  return (
    <JournalScreen
      key={`${initialTab}:${entryId ?? ''}:${JSON.stringify(initialFilter ?? null)}`}
      {...props}
      initialTab={initialTab}
      initialEntryId={entryId}
      initialFilter={initialFilter}
      onOpenAccountReconciliation={(accountId) => navigate(`/master/accounts?account=${accountId}`)}
      // CSVは、明細取込画面の開始状態で選ぶ(一時保存の再開の一覧もそこにある。計画Issue #231)
      onStartStatementImport={() => navigate('/journal/create/import')}
    />
  )
}

type SplitSettleScreenRouteProps = SplitSettleRepositories

/**
 * 割勘・精算画面のルート(/journal/splitting)。URLの`tab`(settle・history)は最初に開くタブにだけ使い、
 * 画面内でのタブ切り替えではURLを変えない。`navigate()`の`state`で対象の仕訳のid(entryIds)を渡されたら、
 * 割勘タブで最初から選んだ状態にする(計画Issue #153。仕訳画面の「この仕訳を割勘」は計画Issue #385で廃止した)。
 * 画面は渡されたRepositoryが変わるとデータを読み直すため、オブジェクトは作り直さない。
 */
function SplitSettleScreenRoute(props: SplitSettleScreenRouteProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const initialTab: SplitSettleTab = tabParam === 'settle' || tabParam === 'history' || tabParam === 'drafts' ? tabParam : 'split'
  const entryIds = (location.state as { entryIds?: number[] } | null)?.entryIds
  // 精算タブの作業画面で開くバッチ(`batch`)。最初に開くときにだけ使い、画面内で変わったらURLに書く(履歴は積まない、計画Issue #342)
  const batchParam = Number(searchParams.get('batch'))
  const initialSettleBatchId = initialTab === 'settle' && Number.isInteger(batchParam) && batchParam > 0 ? batchParam : null
  // 画面が自分でURLを書いたとき(バッチを開く・一覧へ戻る)は、画面を作り直さない(読み直しと入力の消去を避ける)。
  // 外からURLが変わったとき(サイドナビ・他の画面のリンク)だけ、新しい最初の状態で作り直す
  const selfWritten = useRef<string | null>(null)
  const screenKey = useRef('')
  const nextKey = `${initialTab}:${(entryIds ?? []).join(',')}`
  if (selfWritten.current === null || selfWritten.current !== searchParams.toString()) {
    screenKey.current = nextKey
    selfWritten.current = null
  }

  const repositories = useMemo(
    () => props,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    Object.values(props),
  )

  return (
    <SplitSettleScreen
      key={screenKey.current}
      repositories={repositories}
      initialTab={initialTab}
      initialCheckedEntryIds={entryIds}
      initialSettleBatchId={initialSettleBatchId}
      onOpenJournalEntry={(id) => navigate(journalEntryPath(id))}
      onSettleBatchChange={(id) => {
        const next: Record<string, string> = id === null ? { tab: 'settle' } : { tab: 'settle', batch: String(id) }
        selfWritten.current = new URLSearchParams(next).toString()
        setSearchParams(next, { replace: true })
      }}
    />
  )
}

/**
 * 分析画面のルート(/reports/analysis)。仕訳の詳細の「この仕訳を編集」は、仕訳画面へ移らず、その場で編集ダイアログを開く
 * (期間・タブ・開いた内訳などの作業を失わないため、計画Issue #382)。そのため、読み取りに加えて仕訳の編集・「+ 新規追加」に使うRepositoryも渡す。
 * 画面は渡されたRepositoryが変わるとデータを読み直すため、オブジェクトは作り直さない。
 */
function AnalysisScreenRoute(props: AnalysisRepositories & EntryEditRepositories) {
  const repositories = useMemo(
    () => props,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    Object.values(props),
  )
  const navigate = useNavigate()
  return <AnalysisScreen repositories={repositories} entryEdit={repositories} onOpenJournalEntry={(id) => navigate(journalEntryPath(id))} />
}

/**
 * 予算画面のルート(/budget)。仕訳の詳細の「この仕訳を編集」は、仕訳画面へ移らず、その場で編集ダイアログを開く(計画Issue #382)。
 * 画面は渡されたRepositoryが変わるとデータを読み直すため、オブジェクトは作り直さない(計画Issue #339 フェーズC)。
 */
function BudgetScreenRoute(props: AnalysisRepositories & EntryEditRepositories) {
  const repositories = useMemo(
    () => props,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    Object.values(props),
  )
  const navigate = useNavigate()
  return <BudgetScreen repositories={repositories} entryEdit={repositories} onOpenJournalEntry={(id) => navigate(journalEntryPath(id))} />
}

/** 仕訳一覧で、指定した仕訳を仕訳単位の表示で開く先(仕訳の詳細ダイアログの「この仕訳に移動」、計画Issue #391) */
const journalEntryPath = (entryId: number) => `/journal/entries/${entryId}`
