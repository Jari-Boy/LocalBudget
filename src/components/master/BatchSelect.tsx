import { useMemo, useState } from 'react'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { SettlementBatchGroup } from '../../domain/settlement-batch-group/SettlementBatchGroup'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import { buildBatchCategories } from './buildBatchCategories'
import { NewSettlementBatchDialog } from './NewSettlementBatchDialog'
import { useSettlementBatchGroups } from './SettlementBatchGroupsContext'

export interface BatchSelectProps {
  /** 項目の名称(ボタンの前置き・検索欄・ポップアップのラベル) */
  label: string
  /** 候補のもと。絞り込み条件(filter)以外の加工は画面側でしない。並び順はそのまま使う */
  batches: readonly SettlementBatch[]
  /**
   * 精算バッチグループ(計画Issue #275)。渡して空でなければ、グループの階層(インデント)で候補を出す(グループなしのバッチは最上位)。
   * 並び順はマスタの並び順(sortOrder)に従う。渡さないときは、SettlementBatchGroupsProviderのグループを使い、それも無い(空の)ときは、batchesの並び順のままフラットに出す
   */
  groups?: readonly SettlementBatchGroup[]
  /** 画面ごとの絞り込み条件。合わないバッチは候補に出さない(現在の値は残す)。呼び出し側で安定した参照にする */
  filter?: (batch: SettlementBatch) => boolean
  /** 選択中のバッチのid(文字列)。未選択は空文字。leadingOptionsの値も入る */
  value: string
  onChange: (value: string) => void
  /** 渡すと、先頭に未選択の項目(値は空文字)を出す(「精算バッチなし」「変更しない」など) */
  emptyLabel?: string
  /** 実体ではない特別な項目(「なし(外す)」「新しいバッチを作成」など)。先頭に固定し、検索中も消えない。値はバッチのidと重ならない文字列にする。安定した参照にする */
  leadingOptions?: readonly { value: string; label: string; selectedLabel?: string; detail?: string; action?: boolean }[]
  placeholder?: string
  /** 渡すと、検索欄の直下に「+ 新規追加」の操作を出す。押すと選択欄を閉じてこれを呼ぶ(値は変えない) */
  onCreate?: () => void
  /** 「+ 」の後ろに出す文言。既定は「新規追加」 */
  createLabel?: string
  disabled?: boolean
  /**
   * 渡すと、検索欄の直下に「+ 新しいバッチ」を出し、押すとバッチ名・世帯メンバー・相手を必須で入れる「精算バッチを追加」ダイアログを開く
   * (計画Issue #340。組は作成後に変更できないため、作るときに決める)。
   * 作れたら、そのバッチを選ぶ(onChangeを呼ぶ)。やめたり失敗したりしたら選択は変えない(計画Issue #269)。
   * 呼び出し側は、作ったバッチをbatchesに反映する。onCreateと同時には使わない(onCreateが優先)
   */
  onCreateBatch?: (input: NewSettlementBatchInput) => Promise<SettlementBatch>
  /** ボタンに出す印(「新規」「既存」など)。省略時は、選んだバッチの印(クローズ済みなど)を出す。画面側で決める印のときに使う */
  selectedBadge?: string
  /** trueなら、ボタンの印を名前の前(左)に出す */
  selectedBadgeFirst?: boolean
}

/**
 * 精算バッチを1つ選ぶ共通の選択欄(計画Issue #234。MemberSelect・CounterpartySelectのバッチ版)。
 * 画面ごとに候補を組み立てず、バッチと絞り込み条件(filter)だけを渡す。groups(精算バッチグループ、計画Issue #275)を渡すと
 * グループの階層で並べ、渡さなければ元の並び順のままフラットに並べる。クローズ済みのバッチは候補に出さず、現在の値のときだけ「Close」バッジ付きで残す(計画Issue #249)。検索(ひらがな/カタカナ等を区別しない)・矢印キー・1件に絞れたときのEnter確定・「+ 新規追加」は、
 * 部品(TreeSelect)の中で行う。現在の値のバッチは、filterに合わなくても候補に残す。
 */
export function BatchSelect({
  label,
  batches,
  groups: groupsProp,
  filter,
  value,
  onChange,
  emptyLabel,
  leadingOptions,
  placeholder,
  onCreate,
  createLabel,
  disabled,
  onCreateBatch,
  selectedBadge,
  selectedBadgeFirst,
}: BatchSelectProps) {
  const [creating, setCreating] = useState(false)
  const contextGroups = useSettlementBatchGroups()
  const groups = groupsProp ?? contextGroups
  const categories = useMemo<TreeSelectCategory[]>(() => {
    // クローズ済み(is_active = false)は候補に出さない。現在の値だけは残す(計画Issue #249)
    const candidates = batches.filter((b) => String(b.id) === value || (b.isActive && (filter === undefined || filter(b))))
    return buildBatchCategories({ batches: candidates, groups, closedBadge: true })
  }, [batches, groups, filter, value])
  const openCreateDialog = onCreate === undefined && onCreateBatch !== undefined ? () => setCreating(true) : onCreate
  const sameNameNotice = (name: string) =>
    name !== '' && batches.some((b) => b.name === name) ? '同じ名前のバッチがあります(クローズ済みを含む)。このまま追加もできます。' : null
  return (
    <>
      <TreeSelect
        label={label}
        categories={categories}
        value={value}
        onChange={onChange}
        emptyLabel={emptyLabel}
        leadingOptions={leadingOptions}
        placeholder={placeholder ?? emptyLabel}
        onCreate={openCreateDialog}
        createLabel={onCreateBatch !== undefined ? '新しいバッチ' : createLabel}
        disabled={disabled}
        selectedBadge={selectedBadge}
        selectedBadgeFirst={selectedBadgeFirst}
      />
      {creating && onCreateBatch !== undefined && (
        <NewSettlementBatchDialog
          nameNotice={sameNameNotice}
          onSubmit={async (input) => {
            const created = await onCreateBatch(input)
            onChange(String(created.id))
            setCreating(false)
          }}
          onCancel={() => setCreating(false)}
        />
      )}
    </>
  )
}
