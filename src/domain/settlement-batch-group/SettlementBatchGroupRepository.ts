import type {
  CreateSettlementBatchGroupInput,
  SettlementBatchGroup,
  UpdateSettlementBatchGroupInput,
} from './SettlementBatchGroup'

/**
 * 精算バッチグループ(settlement_batch_groups)の永続化を担うRepositoryのポート(インターフェース)。
 * 子グループ・所属精算バッチが存在するグループの物理削除禁止・グループ名のユニーク制約は
 * DDL側(docs/schema/settlement_batches.sql)で強制され、実装(インフラ層)は制約違反時の例外を
 * そのまま伝播させる。親グループ変更時の循環参照検証はisDescendantGroup(ドメイン層の
 * 純粋関数)を用いて実装側で行う。
 */
export interface SettlementBatchGroupRepository {
  create(input: CreateSettlementBatchGroupInput): SettlementBatchGroup
  findById(id: number): SettlementBatchGroup | null
  findAll(): SettlementBatchGroup[]
  update(id: number, input: UpdateSettlementBatchGroupInput): SettlementBatchGroup
  delete(id: number): void
  deactivate(id: number): SettlementBatchGroup
}
