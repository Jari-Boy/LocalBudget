import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { describeDeletionBlocks } from './describeDeletionBlocks'
import { CounterpartySelect } from './CounterpartySelect'
import { GroupedMasterTab, type GroupedMasterActions, type LeafFormState } from './GroupedMasterTab'
import { buildSettlementBatchTree, parseNodeId } from './masterTreeNodes'
import type { MaybeAsync } from './maybeAsync'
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
 * 名称・所属グループ・相手(取引先)・並び順を編集する(共通の画面はGroupedMasterTab)。グループは表示専用の整理で、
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
            counterpartyNameById: new Map(data.counterparties.map((c) => [c.id, c.name])),
          })
        : null,
    [data],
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
    createLeaf: async (settlementBatchGroupId) =>
      (
        await settlementBatchRepository.create({
          name: uniqueName(t('groupedTab.newLeafName', { leaf: LEAF_LABEL }), data.batches.map((b) => b.name)),
          type: 'expense_splitting',
          settlementBatchGroupId,
        })
      ).id,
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
    <GroupedMasterTab
      tree={tree}
      columns={['相手', '精算']}
      leafLabel={LEAF_LABEL}
      actions={actions}
      hideActiveToggle
      isLeafActive={(id) => data.batches.find((b) => b.id === id)?.isActive ?? true}
      leafBlockedText={(id) => {
        const count = lineCountByBatchId.get(id) ?? 0
        return describeDeletionBlocks(count > 0 ? [{ source: 'journalLines', count }] : [], t)
      }}
      onChanged={load}
      renderLeafExtra={(id, { setFormState, busy }) => {
        const batch = data.batches.find((b) => b.id === id)
        if (!batch) return null
        return (
          <CounterpartyField
            batch={batch}
            counterparties={data.counterparties}
            counterpartyGroups={data.counterpartyGroups}
            busy={busy}
            setFormState={setFormState}
            save={async (counterpartyId) => {
              await settlementBatchRepository.update(id, { counterpartyId })
            }}
          />
        )
      }}
    />
  )
}

interface CounterpartyFieldProps {
  batch: SettlementBatch
  counterparties: readonly Counterparty[]
  counterpartyGroups: readonly CounterpartyGroup[]
  busy: boolean
  /** 右パネルの「保存」「キャンセル」「未保存の警告」と連動するため、フォームの状態を親へ渡す */
  setFormState: (state: LeafFormState | null) => void
  save: (counterpartyId: number | null) => Promise<void>
}

/**
 * 精算バッチの相手(取引先)の選択欄。選んだ内容は下書きとして持ち、右パネルの「保存」で名称と一緒に保存する
 * (「キャンセル」で保存済みの値に戻り、未保存のまま別の行へ移ろうとすると確認が出る)。所属グループ・並び順は、
 * ほかのマスタタブと同じく選んだ時点で保存済みなので、ここでは扱わない。
 */
function CounterpartyField({ batch, counterparties, counterpartyGroups, busy, setFormState, save }: CounterpartyFieldProps) {
  const [value, setValue] = useState(batch.counterpartyId === null ? '' : String(batch.counterpartyId))
  const saveRef = useRef(save)
  saveRef.current = save
  const valueRef = useRef(value)
  valueRef.current = value
  const dirty = value !== (batch.counterpartyId === null ? '' : String(batch.counterpartyId))

  useEffect(() => {
    setFormState({
      dirty,
      valid: true,
      save: () => saveRef.current(valueRef.current === '' ? null : Number(valueRef.current)),
    })
  }, [dirty, setFormState])

  return (
    <div className="master-field">
      <span className="master-field__label">相手</span>
      <CounterpartySelect
        label="相手"
        counterparties={counterparties}
        counterpartyGroups={counterpartyGroups}
        emptyLabel="(なし)"
        value={value}
        disabled={busy}
        onChange={setValue}
      />
    </div>
  )
}
