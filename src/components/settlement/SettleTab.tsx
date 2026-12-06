import { useEffect, useMemo, useRef, useState } from 'react'
import type { JournalEntryFilter } from '../../domain/journal/JournalEntryFilter'
import { buildSettlementCloseEntries } from '../../domain/settlement-batch/buildSettlementCloseEntries'
import { planSettlementBatchDeletion } from '../../domain/settlement-batch/planSettlementBatchDeletion'
import { isClosedWithBalance, isWaitingToClose, sortClosedWithBalanceFirst } from '../../domain/settlement-batch/settlementBatchStatus'
import type { SettlementBatchSummary } from '../../domain/settlement-batch/summarizeSettlementBatch'
import { summarizeSettlementBatches } from '../../domain/settlement-batch/summarizeSettlementBatches'
import { findAccountBySystemRole } from '../../domain/account/findAccountBySystemRole'
import { runInHistoryGroup } from '../../infrastructure/history/historyGroupRunner'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { StickyHeaderTable } from '../common/sticky/StickyHeaderTable'
import { useSettlementBatchGroups } from '../master/SettlementBatchGroupsContext'
import { buildCaseGroupRows } from './buildCaseGroupRows'
import { CaseGroupHeaderRow, caseIndent } from './CaseGroupHeaderRow'
import { closeSettlementBatch, reopenSettlementBatch } from './closeSettlementBatch'
import { EntryDetailDialog } from './EntryDetailDialog'
import { SettleBatchActionsDialog } from './SettleBatchActionsDialog'
import { SettleWorkView } from './SettleWorkView'
import type { SplitSettleData, SplitSettleDerived, SplitSettleRepositories } from './splitSettleData'
import './SplitSettleScreen.css'

/** 状態の絞り込み。精算済みはクローズ済みのこと(利用者が決める。残高が0かどうかでは決めない、計画Issue #249) */
type StatusFilter = 'open' | 'settled'

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'open', label: '未精算' },
  { key: 'settled', label: '精算済み' },
]

export interface SettleTabProps {
  data: SplitSettleData
  derived: SplitSettleDerived
  repositories: SplitSettleRepositories
  /** 精算の仕訳の取引日の既定値(YYYY-MM-DD) */
  today: string
  /** 書き込みのあとにデータを読み直す */
  onChanged: () => Promise<void>
  /** 作業画面で開いているバッチのid。nullならバッチ一覧を出す(URLにも持つ、計画Issue #342) */
  selectedBatchId: number | null
  onSelectBatch: (id: number | null) => void
  /** 作業画面の「精算する仕訳を探す」の絞り込み条件・開閉。開閉ボタンはタブの行にあるため、親が持つ */
  filter: JournalEntryFilter
  onFilterChange: (filter: JournalEntryFilter) => void
  filterOpen: boolean
}

const matchesStatus = (summary: SettlementBatchSummary, key: StatusFilter) =>
  key === 'settled' ? !summary.batch.isActive : summary.batch.isActive

/** 一覧に出す順。精算済みでは、クローズ後に残高が動いたバッチを先頭に出して気づけるようにする */
const listFor = (summaries: readonly SettlementBatchSummary[], key: StatusFilter) => {
  const matched = summaries.filter((s) => matchesStatus(s, key))
  return key === 'settled' ? sortClosedWithBalanceFirst(matched) : matched
}

/**
 * 精算タブ(計画Issue #153・#342、承認済みモックアップ)。最初にバッチの一覧(案件ごと。「残っている残高」に、誰の未収金・
 * 未払金がいくら残っているかを出す。「未精算」「精算済み」(=クローズ済み、計画Issue #249)で切り替える)を出し、バッチを押すと、
 * 同じタブの中で作業画面(SettleWorkView。紐づける仕訳の行を選ぶ)に切り替わる。作業画面のバッチは親が持ち(URLにも持つ)、
 * 「← バッチ一覧」で一覧へ戻る。残高0になったバッチは「クローズしますか?」のダイアログと一覧の印で促す(計画Issue #249)。
 * バッチ名の変更・クローズ・再オープン・削除は、一覧の行の「操作」から開くダイアログ(SettleBatchActionsDialog)で行う。
 */
export function SettleTab({
  data,
  derived,
  repositories,
  today,
  onChanged,
  selectedBatchId,
  onSelectBatch,
  filter,
  onFilterChange,
  filterOpen,
}: SettleTabProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [detailEntryId, setDetailEntryId] = useState<number | null>(null)
  /** 「操作」ダイアログを開いているバッチ */
  const [actionsBatchId, setActionsBatchId] = useState<number | null>(null)
  /** 「クローズしますか?」のダイアログを出しているバッチ(残高が0になったとき) */
  const [closeDialogId, setCloseDialogId] = useState<number | null>(null)

  const allLines = useMemo(() => data.entries.flatMap((e) => e.lines), [data.entries])
  const summaries = useMemo(
    () => summarizeSettlementBatches(data.batches, allLines, data.accounts),
    [data.batches, allLines, data.accounts],
  )
  const listed = listFor(summaries, statusFilter)
  // 一覧は、案件(精算バッチのグループ)ごとにまとめる(計画Issue #340)。閉じた見出しは、この画面の中だけで覚える
  const batchGroups = useSettlementBatchGroups()
  const [collapsedCases, setCollapsedCases] = useState<ReadonlySet<string>>(new Set())
  const toggleCaseGroup = (key: string) =>
    setCollapsedCases((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  const listRows = useMemo(
    () =>
      buildCaseGroupRows({
        groups: batchGroups,
        items: listed,
        groupIdOf: (s) => s.batch.settlementBatchGroupId,
        sortOrderOf: (s) => s.batch.sortOrder,
        summarize: (items) => ({ count: items.length }),
        collapsed: collapsedCases,
      }),
    [batchGroups, listed, collapsedCases],
  )

  const memberName = (id: number | null) => data.members.find((m) => m.id === id)?.name ?? ''
  const accountName = (id: number) => data.accounts.find((a) => a.id === id)?.name ?? ''

  // 作業画面のバッチ。開いたまま削除などで無くなったら、一覧へ戻す
  const workSummary = selectedBatchId === null ? null : (summaries.find((s) => s.batch.id === selectedBatchId) ?? null)
  useEffect(() => {
    if (selectedBatchId !== null && workSummary === null && summaries.length > 0) onSelectBatch(null)
  }, [selectedBatchId, workSummary, summaries.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // 精算して残高が0になったバッチは、未精算のまま「クローズしますか?」と促す(精算済みへ移すのは利用者のクローズ)
  const wasSettled = useRef<{ id: number; settled: boolean } | null>(null)
  useEffect(() => {
    if (workSummary === null) {
      wasSettled.current = null
      return
    }
    const before = wasSettled.current
    if (before !== null && before.id === workSummary.batch.id && !before.settled && isWaitingToClose(workSummary)) {
      setCloseDialogId(workSummary.batch.id)
    }
    wasSettled.current = { id: workSummary.batch.id, settled: workSummary.isSettled }
  }, [workSummary?.batch.id, workSummary?.isSettled]) // eslint-disable-line react-hooks/exhaustive-deps

  // 差額の計上先は名前ではなく役割で引く(計画Issue #223)
  const gainId = findAccountBySystemRole(data.accounts, 'settlement_gain')?.id ?? null
  const lossId = findAccountBySystemRole(data.accounts, 'settlement_loss')?.id ?? null

  const actionsSummary = summaries.find((s) => s.batch.id === actionsBatchId) ?? null
  const closeDialogSummary = summaries.find((s) => s.batch.id === closeDialogId && isWaitingToClose(s))
  const detailEntry = data.entries.find((e) => e.id === detailEntryId)
  const closeEntryIdsOf = (batchId: number) => data.closeEntries.find((c) => c.batchId === batchId)?.entryIds ?? []

  const run = async (action: () => Promise<void>, failed: string) => {
    if (submitting) return
    setSubmitting(true)
    setError('')
    try {
      await action()
      await onChanged()
    } catch {
      setError(failed)
    } finally {
      setSubmitting(false)
    }
  }

  // クローズする。残高があれば、残りを雑損失・雑収入へ振り替える仕訳を自動で作る(確認のあとだけ)。終わったら精算済みへ移す
  const closeBatch = (target: SettlementBatchSummary) => {
    if (!isWaitingToClose(target) && (gainId === null || lossId === null)) {
      setError('差額を計上する科目(雑収入・雑損失)が見つかりません')
      return
    }
    const taggedIds = data.entries.filter((e) => e.lines.some((l) => l.settlementBatchId === target.batch.id)).map((e) => e.id)
    void run(async () => {
      await runInHistoryGroup(repositories.history, 'settlement.close', () =>
        closeSettlementBatch({
          summary: target,
          accounts: data.accounts,
          taggedEntryIds: taggedIds,
          gainAccountId: gainId ?? 0,
          lossAccountId: lossId ?? 0,
          entryDate: today,
          repositories,
        }),
      )
      setCloseDialogId(null)
      setActionsBatchId(null)
      setStatusFilter('settled')
    }, 'クローズできませんでした')
  }

  const reopenBatch = (target: SettlementBatchSummary) =>
    void run(async () => {
      await runInHistoryGroup(repositories.history, 'settlement.reopen', () =>
        reopenSettlementBatch({ batchId: target.batch.id, repositories }),
      )
      setActionsBatchId(null)
      setStatusFilter('open')
    }, '再オープンできませんでした')

  // 割勘仕訳を消してから、最後にバッチを消す(紐づく明細があるバッチはDBが削除を拒否するため)
  const deleteBatch = async (target: SettlementBatchSummary) => {
    if (submitting) return
    const deletion = planSettlementBatchDeletion(target.batch.id, data.entries)
    setSubmitting(true)
    setError('')
    try {
      await runInHistoryGroup(repositories.history, 'settlement.deleteBatch', async () => {
        for (const id of deletion.splitEntryIds) await repositories.journalEntryRepository.delete(id)
        await repositories.settlementBatchRepository.delete(target.batch.id)
      })
      setActionsBatchId(null)
      if (selectedBatchId === target.batch.id) onSelectBatch(null)
      await onChanged()
    } catch {
      setError('精算バッチを削除できませんでした。画面を読み直して、残りを確認してください')
      await onChanged()
    } finally {
      setSubmitting(false)
    }
  }

  const renameBatch = (target: SettlementBatchSummary, name: string) =>
    void run(async () => {
      await repositories.settlementBatchRepository.update(target.batch.id, { name })
    }, 'バッチ名を変更できませんでした')

  /** 一覧の「残っている残高」。誰の未収金・未払金がいくら残っているかを、世帯メンバーごとに出す。0円・明細なしは出さない */
  const remainingOf = (s: SettlementBatchSummary) => {
    const parts: string[] = []
    for (const [d, kind] of [['payable', '未払金'], ['advance', '未収金']] as const) {
      for (const b of s[d]?.breakdown ?? []) {
        if (b.balance !== 0) parts.push(`${memberName(b.householdMemberId)}の${kind} ${formatCurrency(b.balance, 'JPY')}`)
      }
    }
    return parts
  }

  const actionsClosePreview =
    actionsSummary !== null && actionsSummary.batch.isActive && !actionsSummary.isSettled
      ? buildSettlementCloseEntries({
          summary: actionsSummary,
          accounts: data.accounts,
          gainAccountId: gainId ?? 0,
          lossAccountId: lossId ?? 0,
          entryDate: today,
          memo: null,
        })
      : []

  return (
    <>
      {workSummary !== null ? (
        <SettleWorkView
          key={workSummary.batch.id}
          summary={workSummary}
          data={data}
          derived={derived}
          repositories={repositories}
          today={today}
          onChanged={onChanged}
          filter={filter}
          onFilterChange={onFilterChange}
          filterOpen={filterOpen}
          closeEntryIds={closeEntryIdsOf(workSummary.batch.id)}
          onNavigate={(target) => onSelectBatch(target === 'list' ? null : target)}
          onOpenEntry={setDetailEntryId}
          onCloseBatch={closeBatch}
        />
      ) : summaries.length === 0 ? (
        <p className="split-settle__note">精算バッチはまだありません。割勘を記録すると作られます。</p>
      ) : (
        <div className="split-settle__stack">
          <section aria-label="精算バッチ一覧" className="split-settle__card">
            <div className="split-settle__list-head">
              <h2 className="split-settle__h2">精算バッチ</h2>
              <div role="group" aria-label="精算状況で絞り込む" className="split-settle__filters split-settle__filters--bare">
                {STATUS_FILTERS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={statusFilter === item.key}
                    className={`split-settle__btn split-settle__btn--small${statusFilter === item.key ? ' split-settle__btn--pressed' : ''}`}
                    onClick={() => setStatusFilter(item.key)}
                  >
                    {item.label} {listFor(summaries, item.key).length}
                  </button>
                ))}
              </div>
            </div>
            <StickyHeaderTable
              frameClassName="split-settle__scroll"
              tableClassName="split-settle__table"
              floatingClassName="floating-table-header--bare"
              head={
                <thead>
                  <tr>
                    <th>バッチ名</th>
                    <th>残っている残高</th>
                    <th>状態</th>
                    <th />
                  </tr>
                </thead>
              }
            >
              <tbody>
                {listRows.map((row) =>
                  row.kind === 'group' ? (
                    <CaseGroupHeaderRow key={row.key} row={row} labelColSpan={4} onToggle={toggleCaseGroup} />
                  ) : (
                    <tr key={row.item.batch.id}>
                      <td style={row.depth > 0 ? { paddingLeft: caseIndent(row.depth) } : undefined}>
                        <button type="button" className="split-settle__link" onClick={() => onSelectBatch(row.item.batch.id)}>
                          {row.item.batch.name}
                        </button>
                      </td>
                      <td>
                        {remainingOf(row.item).length === 0 ? (
                          <span className="split-settle__note">{row.item.hasLines ? '残りなし' : '明細なし'}</span>
                        ) : (
                          remainingOf(row.item).map((text) => (
                            <span key={text} className="split-settle__remain">
                              {text}
                            </span>
                          ))
                        )}
                      </td>
                      <td>
                        {isWaitingToClose(row.item) && <span className="split-settle__badge split-settle__badge--warn">残高0 · クローズ待ち</span>}
                        {isClosedWithBalance(row.item) && <span className="split-settle__badge split-settle__badge--warn">残高あり</span>}
                      </td>
                      <td className="split-settle__row-actions">
                        <button
                          type="button"
                          className="split-settle__btn split-settle__btn--small"
                          aria-label={`${row.item.batch.name}の操作`}
                          onClick={() => {
                            setError('')
                            setActionsBatchId(row.item.batch.id)
                          }}
                        >
                          操作
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </StickyHeaderTable>
            <p className="split-settle__note split-settle__note--pad split-settle__note--foot">
              バッチを押すと、紐づける行を選ぶ画面を開きます。
            </p>
          </section>
        </div>
      )}

      {actionsSummary !== null && (
        <SettleBatchActionsDialog
          key={actionsSummary.batch.id}
          summary={actionsSummary}
          closeEntryCount={closeEntryIdsOf(actionsSummary.batch.id).length}
          closePreview={actionsClosePreview}
          accountName={accountName}
          deletion={planSettlementBatchDeletion(actionsSummary.batch.id, data.entries)}
          today={today}
          submitting={submitting}
          error={error}
          onRename={(name) => renameBatch(actionsSummary, name)}
          onClose={() => closeBatch(actionsSummary)}
          onReopen={() => reopenBatch(actionsSummary)}
          onDelete={() => void deleteBatch(actionsSummary)}
          onDismiss={() => setActionsBatchId(null)}
        />
      )}

      {closeDialogSummary !== undefined && (
        <div className="split-settle__backdrop">
          <div role="dialog" aria-label="クローズの確認" className="split-settle__dialog split-settle__dialog--small">
            <h3 className="split-settle__dialog-title">クローズしますか?</h3>
            <p className="split-settle__dialog-body">
              「{closeDialogSummary.batch.name}」の残高が0になりました。
              <br />
              <span className="split-settle__nowrap-phrase">クローズすると精算済みになり、</span>
              <span className="split-settle__nowrap-phrase">選択欄の候補に出なくなります。</span>
              <br />
              あとで再オープンもできます。
            </p>
            <div className="split-settle__dialog-actions">
              <button type="button" className="split-settle__btn split-settle__btn--small" onClick={() => setCloseDialogId(null)}>
                あとで
              </button>
              <button
                type="button"
                className="split-settle__btn split-settle__btn--small split-settle__btn--primary"
                disabled={submitting}
                onClick={() => closeBatch(closeDialogSummary)}
              >
                クローズする
              </button>
            </div>
          </div>
        </div>
      )}

      {detailEntry !== undefined && (
        <EntryDetailDialog
          entry={detailEntry}
          accounts={data.accounts}
          members={data.members}
          counterparties={data.counterparties}
          batches={data.batches}
          onClose={() => setDetailEntryId(null)}
        />
      )}
    </>
  )
}
