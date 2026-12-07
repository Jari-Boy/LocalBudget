import { useMemo } from 'react'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { SettlementBatchPartner } from '../../domain/settlement-batch/SettlementBatch'
import { buildPartnerCategories, parsePartnerValue, toPartnerValue } from '../settlement/splitSettleModel'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import { buildTreeSelectCategories } from './buildTreeSelectCategories'
import { buildCounterpartyTree } from './masterTreeNodes'

export interface PartnerSelectProps {
  /** 項目の名称(ボタンの前置き・検索欄・ポップアップのラベル) */
  label: string
  members: readonly HouseholdMember[]
  counterparties: readonly Counterparty[]
  counterpartyGroups: readonly CounterpartyGroup[]
  /** 選んだ相手。未選択はnull */
  value: SettlementBatchPartner | null
  onChange: (partner: SettlementBatchPartner | null) => void
  /** 選べない世帯メンバー(組の世帯メンバー自身など)。現在の値は残す */
  excludedMemberIds?: ReadonlySet<number>
  placeholder?: string
  disabled?: boolean
}

/**
 * 精算バッチの相手(世帯メンバーまたは取引先のどちらか1つ)を選ぶ共通の選択欄(計画Issue #340)。
 * 割勘タブの分担相手と同じ候補の組み立て(世帯メンバーと、取引先をグループの階層のまま)で、画面ごとに候補を作らない。
 * 検索・矢印キー・1件に絞れたときのEnter確定は、部品(TreeSelect)の中で行う。
 */
export function PartnerSelect({
  label,
  members,
  counterparties,
  counterpartyGroups,
  value,
  onChange,
  excludedMemberIds,
  placeholder,
  disabled,
}: PartnerSelectProps) {
  const categories = useMemo(() => {
    const tree = buildCounterpartyTree({ groups: counterpartyGroups, counterparties, patternCountById: new Map() })
    const inactive = new Set(counterparties.filter((c) => !c.isActive).map((c) => c.id))
    const counterpartyCategories = buildTreeSelectCategories(tree, inactive).filter((category) => category.nodes.length > 0)
    const excluded = new Set([...(excludedMemberIds ?? [])].filter((id) => !(value?.kind === 'householdMember' && value.id === id)))
    return buildPartnerCategories(members, counterpartyCategories, excluded)
  }, [members, counterparties, counterpartyGroups, excludedMemberIds, value])
  return (
    <TreeSelect
      label={label}
      categories={categories}
      value={value === null ? '' : toPartnerValue({ kind: value.kind, targetId: value.id })}
      onChange={(next) => {
        const parsed = parsePartnerValue(next)
        onChange(parsed.targetId === null ? null : { kind: parsed.kind, id: parsed.targetId })
      }}
      placeholder={placeholder ?? '相手を選ぶ'}
      disabled={disabled}
    />
  )
}
