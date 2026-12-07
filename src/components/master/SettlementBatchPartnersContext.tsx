import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Counterparty } from '../../domain/counterparty/Counterparty'
import type { CounterpartyGroup } from '../../domain/counterparty-group/CounterpartyGroup'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { MaybeAsync } from './maybeAsync'

/** 精算バッチの組(世帯メンバー・相手)の選択肢のもと(計画Issue #340)。世帯メンバー・取引先・取引先グループ */
export interface SettlementBatchPartnerOptions {
  members: readonly HouseholdMember[]
  counterparties: readonly Counterparty[]
  counterpartyGroups: readonly CounterpartyGroup[]
}

const NO_OPTIONS: SettlementBatchPartnerOptions = { members: [], counterparties: [], counterpartyGroups: [] }

export const SettlementBatchPartnersContext = createContext<SettlementBatchPartnerOptions>(NO_OPTIONS)

export interface SettlementBatchPartnersProviderProps {
  householdMemberRepository: MaybeAsync<{ findAll(): HouseholdMember[] }>
  counterpartyRepository: MaybeAsync<{ findAll(): Counterparty[] }>
  counterpartyGroupRepository: MaybeAsync<{ findAll(): CounterpartyGroup[] }>
  /** 変わると、選択肢を読み直す(マスタ画面での追加・変更に追従するため。例: 現在のパス) */
  refreshKey?: unknown
  children: ReactNode
}

/**
 * 「その場で新しいバッチを作る」ダイアログ(BatchSelect)が、世帯メンバーと相手(取引先)を選ぶための選択肢を、
 * 画面全体で1か所に持つ。精算バッチの選択欄は約6つの画面にあり、選択肢を画面ごとに渡さずに済むようにする
 * (SettlementBatchGroupsProviderと同じ作り)。読み込みに失敗したときは、空のままにする。
 */
export function SettlementBatchPartnersProvider({
  householdMemberRepository,
  counterpartyRepository,
  counterpartyGroupRepository,
  refreshKey,
  children,
}: SettlementBatchPartnersProviderProps) {
  const [options, setOptions] = useState<SettlementBatchPartnerOptions>(NO_OPTIONS)

  useEffect(() => {
    let cancelled = false
    void Promise.all([householdMemberRepository.findAll(), counterpartyRepository.findAll(), counterpartyGroupRepository.findAll()])
      .then(([members, counterparties, counterpartyGroups]) => {
        if (!cancelled) setOptions({ members, counterparties, counterpartyGroups })
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [householdMemberRepository, counterpartyRepository, counterpartyGroupRepository, refreshKey])

  return <SettlementBatchPartnersContext.Provider value={options}>{children}</SettlementBatchPartnersContext.Provider>
}

/** 組の選択肢。プロバイダーの外では空 */
export function useSettlementBatchPartners(): SettlementBatchPartnerOptions {
  return useContext(SettlementBatchPartnersContext)
}
