import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyRepository } from '../../domain/counterparty/CounterpartyRepository'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { CounterpartyGroupRepository } from '../../domain/counterparty-group/CounterpartyGroupRepository'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { JournalEntryRepository } from '../../domain/journal/JournalEntryRepository'
import type { SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchRepository } from '../../domain/settlement-batch/SettlementBatchRepository'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import type { SettlementBatchGroupRepository } from '../../domain/settlement-batch-group/SettlementBatchGroupRepository'
import { describeSettlementBatchPair } from '../../domain/settlement-batch/describeSettlementBatchPair'
import { describeDeletionBlocks } from './describeDeletionBlocks'
import { GroupedMasterTab, type GroupedMasterActions } from './GroupedMasterTab'
import { buildSettlementBatchTree, parseNodeId } from './masterTreeNodes'
import type { MaybeAsync } from './maybeAsync'
import { NewSettlementBatchDialog } from './NewSettlementBatchDialog'
import { useSettlementBatchPartners } from './SettlementBatchPartnersContext'
import { uniqueName } from './uniqueName'

export interface SettlementBatchMasterTabProps {
  settlementBatchRepository: MaybeAsync<Pick<SettlementBatchRepository, 'findAll' | 'create' | 'update' | 'delete'>>
  settlementBatchGroupRepository: MaybeAsync<
    Pick<SettlementBatchGroupRepository, 'findAll' | 'create' | 'update' | 'delete'>
  >
  counterpartyRepository: MaybeAsync<Pick<CounterpartyRepository, 'findAll'>>
  counterpartyGroupRepository: MaybeAsync<Pick<CounterpartyGroupRepository, 'findAll'>>
  journalEntryRepository: MaybeAsync<Pick<JournalEntryRepository, 'findAll'>>
}

interface LoadedData {
  batches: SettlementBatch[]
  groups: SettlementBatchGroup[]
  counterparties: Counterparty[]
  counterpartyGroups: CounterpartyGroup[]
  entries: JournalEntry[]
}

const LEAF_LABEL = '精算バッチ'

/**
 * マスタ画面の「精算バッチ」タブ(計画Issue #275)。グループと精算バッチをツリー表で表示し、右パネルで
 * 名称・所属グループ・並び順を編集する(世帯メンバーと相手の組は作成後に変更できず、読み取り専用で出す。計画Issue #340)(共通の画面はGroupedMasterTab)。グループは表示専用の整理で、
 * 精算の残高・クローズの判定には関与しない。クローズ・再オープン(有効/無効)は振替仕訳を伴うので精算タブで行い、
 * このタブには出さない。仕訳の明細が紐づく精算バッチは削除できず、理由を表示する。
 */
export function SettlementBatchMasterTab({
  settlementBatchRepository,
  settlementBatchGroupRepository,
  counterpartyRepository,
  counterpartyGroupRepository,
  journalEntryRepository,
}: SettlementBatchMasterTabProps) {
  const { t } = useTranslation('master')
  const { t: tCommon } = useTranslation('common')
  const [data, setData] = useState<LoadedData | null>(null)
  const { members } = useSettlementBatchPartners()
  /** 追加ダイアログを開いているあいだの、追加先のグループと、結果(作ったバッチのid、やめたらnull)を返す関数 */
  const [pendingCreate, setPendingCreate] = useState<{
    settlementBatchGroupId: number | null
    resolve: (id: number | null) => void
  } | null>(null)

  const load = useCallback(async () => {
    const [batches, groups, counterparties, counterpartyGroups, entries] = await Promise.all([
      settlementBatchRepository.findAll(),
      settlementBatchGroupRepository.findAll(),
      counterpartyRepository.findAll(),
      counterpartyGroupRepository.findAll(),
      journalEntryRepository.findAll(),
    ])
    setData({ batches, groups, counterparties, counterpartyGroups, entries })
  }, [
    settlementBatchRepository,
    settlementBatchGroupRepository,
    counterpartyRepository,
    counterpartyGroupRepository,
    journalEntryRepository,
  ])

  useEffect(() => {
    void load()
  }, [load])

  const tree = useMemo(
    () =>
      data
        ? buildSettlementBatchTree({
            groups: data.groups,
            batches: data.batches,
            memberNameById: new Map(members.map((m) => [m.id, m.name])),
            counterpartyNameById: new Map(data.counterparties.map((c) => [c.id, c.name])),
          })
        : null,
    [data, members],
  )
  /** 精算バッチごとの、紐づく仕訳明細の行数 */
  const lineCountByBatchId = useMemo(() => {
    const counts = new Map<number, number>()
    for (const entry of data?.entries ?? []) {
      for (const line of entry.lines) {
        if (line.settlementBatchId != null) {
          counts.set(line.settlementBatchId, (counts.get(line.settlementBatchId) ?? 0) + 1)
        }
      }
    }
    return counts
  }, [data])

  if (data === null || tree === null) {
    return <p role="status">{tCommon('loading')}</p>
  }

  const actions: GroupedMasterActions = {
    applyUpdate: async (update) => {
      const { kind, id } = parseNodeId(update.id)
      const parentId = update.parentId === null ? null : parseNodeId(update.parentId).id
      if (kind === 'group') {
        await settlementBatchGroupRepository.update(id, { parentGroupId: parentId, sortOrder: update.sortOrder })
      } else {
        await settlementBatchRepository.update(id, { settlementBatchGroupId: parentId, sortOrder: update.sortOrder })
      }
    },
    createGroup: async (parentGroupId) =>
      (
        await settlementBatchGroupRepository.create({
          name: uniqueName(t('accountTab.newGroupName'), data.groups.map((g) => g.name)),
          parentGroupId,
        })
      ).id,
    // 組(世帯メンバー・相手)は作成後に変更できないため、作る前にダイアログで決める(計画Issue #340)。やめたらnull
    createLeaf: (settlementBatchGroupId) =>
      new Promise<number | null>((resolve) => setPendingCreate({ settlementBatchGroupId, resolve })),
    rename: async (nodeId, name) => {
      const { kind, id } = parseNodeId(nodeId)
      if (kind === 'group') await settlementBatchGroupRepository.update(id, { name })
      else await settlementBatchRepository.update(id, { name })
    },
    // 有効/無効(クローズ)は精算タブの操作。このタブには出さない(hideActiveToggle)
    setLeafActive: async () => {},
    remove: async (nodeId) => {
      const { kind, id } = parseNodeId(nodeId)
      if (kind === 'group') await settlementBatchGroupRepository.delete(id)
      else await settlementBatchRepository.delete(id)
    },
  }

  return (
    <>
    <GroupedMasterTab
      tree={tree}
      columns={['組', '精算']}
      leafLabel={LEAF_LABEL}
      actions={actions}
      hideActiveToggle
      isLeafActive={(id) => data.batches.find((b) => b.id === id)?.isActive ?? true}
      leafBlockedText={(id) => {
        const count = lineCountByBatchId.get(id) ?? 0
        return describeDeletionBlocks(count > 0 ? [{ source: 'journalLines', count }] : [], t)
      }}
      onChanged={load}
      renderLeafExtra={(id) => {
        const batch = data.batches.find((b) => b.id === id)
        if (!batch) return null
        return <BatchPairField batch={batch} memberNameById={new Map(members.map((m) => [m.id, m.name]))} counterpartyNameById={new Map(data.counterparties.map((c) => [c.id, c.name]))} />
      }}
    />
    {pendingCreate !== null && (
      <NewSettlementBatchDialog
        nameNotice={(name) => (name !== '' && data.batches.some((b) => b.name === name) ? '同じ名前のバッチがあります(クローズ済みを含む)。このまま追加もできます。' : null)}
        onSubmit={async (input) => {
          const created = await settlementBatchRepository.create({
            ...input,
            type: 'expense_splitting',
            settlementBatchGroupId: pendingCreate.settlementBatchGroupId,
          })
          pendingCreate.resolve(created.id)
          setPendingCreate(null)
        }}
        onCancel={() => {
          pendingCreate.resolve(null)
          setPendingCreate(null)
        }}
      />
    )}
    </>
  )
}

interface BatchPairFieldProps {
  batch: SettlementBatch
  memberNameById: ReadonlyMap<number, string>
  counterpartyNameById: ReadonlyMap<number, string>
}

/**
 * 精算バッチの組(世帯メンバー × 相手)の表示。組は作成後に変更できないため、読み取り専用で出す(計画Issue #340)。
 * 間違えたときは、割勘履歴で割勘を取り消し(精算の仕訳があれば削除し)、このバッチを削除して作り直す。
 */
function BatchPairField({ batch, memberNameById, counterpartyNameById }: BatchPairFieldProps) {
  return (
    <div className="master-field">
      <span className="master-field__label">世帯メンバー × 相手</span>
      <span className="master-field__value">{describeSettlementBatchPair(batch, memberNameById, counterpartyNameById)}</span>
      <span className="master-field__note">
        組は作成後に変更できません。間違えたときは、割勘履歴で割勘を取り消し(精算の仕訳があれば削除し)、このバッチを削除して作り直します。
      </span>
    </div>
  )
}
