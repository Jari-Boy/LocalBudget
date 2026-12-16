import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import { countClosedWithBalance } from '../../domain/settlement-batch/settlementBatchStatus'
import { summarizeSettlementBatches } from '../../domain/settlement-batch/summarizeSettlementBatches'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { SettleTab } from './SettleTab'
import { SplitDraftsTab } from './SplitDraftsTab'
import { SplitHistoryTab } from './SplitHistoryTab'
import { SplitTab } from './SplitTab'
import { SettlementBatchGroupsContext, useSettlementBatchGroups } from '../master/SettlementBatchGroupsContext'
import type { ExpenseSplitDraft } from '../../domain/expense-splitting/ExpenseSplitDraft'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { deriveSplitSettle, loadSplitSettleData, type SplitSettleData, type SplitSettleRepositories } from './splitSettleData'
import './SplitSettleScreen.css'
import { LoadingText } from '../common/loading-text/LoadingText'
import { localToday } from '../../domain/shared/localToday'

export type SplitSettleTab = 'split' | 'drafts' | 'settle' | 'history'

export interface SplitSettleScreenProps {
  repositories: SplitSettleRepositories
  /** 最初に開くタブ。省略時は割勘 */
  initialTab?: SplitSettleTab
  /** 割勘仕訳・精算の取引日の既定値(YYYY-MM-DD)。省略時は本日 */
  today?: string
  /** 割勘タブで最初から選んだ状態にする仕訳(`state.entryIds`で渡す入口。送る画面は今はない。計画Issue #385) */
  initialCheckedEntryIds?: readonly number[]
  /** 精算タブで最初から作業画面で開くバッチのid(URLの`batch`から来たとき)。省略時はバッチ一覧(計画Issue #342) */
  initialSettleBatchId?: number | null
  /** 精算タブの作業画面で開くバッチが変わったとき(一覧へ戻ったときはnull)。URLに持つために使う */
  onSettleBatchChange?: (id: number | null) => void
  /** 各タブの仕訳の詳細ダイアログの「この仕訳に移動」で、仕訳一覧のその仕訳へ移る(計画Issue #391)。省略時はボタンを出さない */
  onOpenJournalEntry?: (entryId: number) => void
}

const TABS: { key: SplitSettleTab; label: string }[] = [
  { key: 'split', label: '割勘' },
  { key: 'drafts', label: '下書き' },
  { key: 'settle', label: '精算' },
  { key: 'history', label: '履歴' },
]

/**
 * 割勘・精算画面(計画Issue #153、承認済みモックアップ)。旧「割勘の対象選択」「割勘フォーム」
 * 「精算」「割勘履歴」の4画面を、「割勘」「精算」の2タブにまとめた1画面。割勘の下書き(一時保存・取り消しから)は、
 * 割勘の右どなりの「下書き」タブに置く(計画Issue #410)。下書きの「再開」は割勘タブへ移り、入力を戻す。割勘履歴は、割勘タブの最下部に埋もれないよう
 * 精算の右どなりの「履歴」タブに置く(計画Issue #268)。タブの切り替えではURLを変えず、データはこの画面で1回読み込んで
 * 各タブに渡す。書き込みのあとは読み直す。
 */
export function SplitSettleScreen({
  repositories,
  initialTab = 'split',
  today,
  initialCheckedEntryIds,
  initialSettleBatchId = null,
  onSettleBatchChange,
  onOpenJournalEntry,
}: SplitSettleScreenProps) {
  const [tab, setTab] = useState<SplitSettleTab>(initialTab)
  /** 下書きタブの「再開」で割勘タブへ渡す下書き(計画Issue #410)。割勘タブは開くたびに作り直されるので、開いた時点の入力にだけ使う。別のタブへ移ると終える */
  const [resumeDraft, setResumeDraft] = useState<ExpenseSplitDraft | null>(null)
  const selectTab = (next: SplitSettleTab) => {
    setResumeDraft(null)
    setTab(next)
  }
  const resume = (draft: ExpenseSplitDraft) => {
    setResumeDraft(draft)
    setTab('split')
  }
  /** 精算タブの作業画面で開いているバッチ(nullなら一覧)と、その「精算する仕訳を探す」の絞り込み条件・開閉(計画Issue #342) */
  const [settleBatchId, setSettleBatchId] = useState<number | null>(initialSettleBatchId)
  const [settleFilter, setSettleFilter] = useState<JournalEntryFilter>({})
  const [settleFilterOpen, setSettleFilterOpen] = useState(false)
  const selectSettleBatch = (id: number | null) => {
    setSettleBatchId(id)
    setSettleFilter({})
    setSettleFilterOpen(false)
    onSettleBatchChange?.(id)
  }
  /** 割勘タブの絞り込み条件と開閉。タブの行のボタンで開閉するため、ここで持ち、タブを行き来しても保つ(初期は閉、計画Issue #266) */
  const [filter, setFilter] = useState<JournalEntryFilter>({})
  const [filterOpen, setFilterOpen] = useState(false)
  /** 上部に固定するタブの行と、その高さ(絞り込み欄の top に使う、計画Issue #266) */
  const [tabbarElement, setTabbarElement] = useState<HTMLDivElement | null>(null)
  const tabbarHeight = useElementHeight(tabbarElement)
  const [data, setData] = useState<SplitSettleData | null>(null)

  /** データを読み直して画面に反映し、読み直したデータを返す(割勘タブの仕訳の編集が、選んだ行の変化を調べるのに使う、計画Issue #378) */
  const reloadData = async () => {
    const next = await loadSplitSettleData(repositories)
    setData(next)
    return next
  }
  const reload = async () => {
    await reloadData()
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repositories])

  const contextGroups = useSettlementBatchGroups()
  /** この画面で追加した案件。画面全体の読み込み(contextGroups)に反映されるまで補い、履歴・精算タブにも案件の名前が出るようにする */
  const [createdGroups, setCreatedGroups] = useState<readonly SettlementBatchGroup[]>([])
  const batchGroups = useMemo(
    () => [...contextGroups, ...createdGroups.filter((c) => !contextGroups.some((g) => g.id === c.id))],
    [contextGroups, createdGroups],
  )
  const derived = useMemo(() => (data === null ? null : deriveSplitSettle(data, batchGroups)), [data, batchGroups])
  // クローズ済みなのに残高があるバッチの数。精算タブの赤丸に出す(計画Issue #249)
  const closedWithBalance = useMemo(
    () =>
      data === null
        ? 0
        : countClosedWithBalance(
            summarizeSettlementBatches(
              data.batches,
              data.entries.flatMap((e) => e.lines),
              data.accounts,
            ),
          ),
    [data],
  )

  if (data === null || derived === null) return <LoadingText>読み込み中...</LoadingText>

  const date = today ?? localToday()
  /** 下書きのRepositoryが無いときは、下書きタブを出さない */
  const shownTabs = TABS.filter((item) => item.key !== 'drafts' || repositories.expenseSplitDraftRepository !== undefined)

  return (
    <SettlementBatchGroupsContext.Provider value={batchGroups}>
      <div className="split-settle" style={{ '--sticky-head-h': `calc(${tabbarHeight}px + var(--sticky-banner-h, 0px))` } as CSSProperties}>
        <h1 className="split-settle__title">割勘・精算</h1>
        <div className="split-settle__tabbar" ref={setTabbarElement}>
          <div role="tablist" aria-label="割勘・下書き・精算・履歴" className="split-settle__tabs">
            {shownTabs.map((item) => (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={tab === item.key}
                className={`split-settle__tab${tab === item.key ? ' split-settle__tab--current' : ''}`}
                onClick={() => selectTab(item.key)}
              >
                {item.label}
                {item.key === 'drafts' && data.drafts.length > 0 && (
                  <span className="split-settle__count" aria-label={`、下書きが${data.drafts.length}件`}>
                    {data.drafts.length}
                  </span>
                )}
                {item.key === 'settle' && closedWithBalance > 0 && (
                  <span className="split-settle__dot" aria-label={`、精算済みなのに残高があるバッチが${closedWithBalance}件`}>
                    {closedWithBalance}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        {tab === 'split' ? (
          <SplitTab
            data={data}
            derived={derived}
            repositories={repositories}
            today={date}
            onChanged={reloadData}
            onCaseCreated={(group) => setCreatedGroups((prev) => [...prev, group])}
            initialCheckedEntryIds={initialCheckedEntryIds}
            filter={filter}
            onFilterChange={setFilter}
            filterOpen={filterOpen}
            onFilterOpenChange={setFilterOpen}
            onOpenJournalEntry={onOpenJournalEntry}
            resumeDraft={resumeDraft}
            onResumeEnd={() => setResumeDraft(null)}
          />
        ) : tab === 'drafts' ? (
          <SplitDraftsTab drafts={data.drafts} repositories={repositories} onChanged={reload} onResume={resume} />
        ) : tab === 'history' ? (
          <SplitHistoryTab data={data} repositories={repositories} onChanged={reload} onOpenJournalEntry={onOpenJournalEntry} />
        ) : (
          <SettleTab
            data={data}
            derived={derived}
            repositories={repositories}
            today={date}
            onChanged={reload}
            selectedBatchId={settleBatchId}
            onSelectBatch={selectSettleBatch}
            filter={settleFilter}
            onFilterChange={setSettleFilter}
            filterOpen={settleFilterOpen}
            onFilterOpenChange={setSettleFilterOpen}
            onOpenJournalEntry={onOpenJournalEntry}
          />
        )}
      </div>
    </SettlementBatchGroupsContext.Provider>
  )
}
