import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import type { SettlementBatchGroupRepository } from '../../domain/settlement-batch-group/SettlementBatchGroupRepository'
import type { MaybeAsync } from './maybeAsync'

const NO_GROUPS: readonly SettlementBatchGroup[] = []

export const SettlementBatchGroupsContext = createContext<readonly SettlementBatchGroup[]>(NO_GROUPS)

export interface SettlementBatchGroupsProviderProps {
  repository: MaybeAsync<Pick<SettlementBatchGroupRepository, 'findAll'>>
  /** 変わると、グループを読み直す(マスタ画面での追加・移動に追従するため。例: 現在のパス) */
  refreshKey?: unknown
  children: ReactNode
}

/**
 * 精算バッチグループ(計画Issue #275)を画面全体で1か所に持つ。精算バッチの選択欄(BatchSelect)は約6つの画面にあり、
 * グループを画面ごとに読み込んで渡さずに済むよう、選択欄がここから受け取る(お気に入りのFavoritesProviderと同じ作り)。
 * 画面を移るたびに読み直して、マスタ画面での変更に追従する。読み込みに失敗したときは、グループなし(フラット)のままにする。
 */
export function SettlementBatchGroupsProvider({ repository, refreshKey, children }: SettlementBatchGroupsProviderProps) {
  const [groups, setGroups] = useState<readonly SettlementBatchGroup[]>(NO_GROUPS)

  useEffect(() => {
    let cancelled = false
    void Promise.resolve(repository.findAll())
      .then((loaded) => {
        if (!cancelled) setGroups(loaded)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [repository, refreshKey])

  return <SettlementBatchGroupsContext.Provider value={groups}>{children}</SettlementBatchGroupsContext.Provider>
}

/** 精算バッチグループ。プロバイダーの外では空(選択欄はフラットになる) */
export function useSettlementBatchGroups(): readonly SettlementBatchGroup[] {
  return useContext(SettlementBatchGroupsContext)
}
