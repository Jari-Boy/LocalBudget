import type { TreeSelectCategory } from '../tree-select/treeSelectModel'
import { buildTreeSelectCategories } from '../../master/buildTreeSelectCategories'
import { buildAccountTree, buildCounterpartyTree, buildProjectTree } from '../../master/masterTreeNodes'
import type { Account } from '../../../domain/account/Account'
import type { AccountGroup } from '../../../domain/account-group/AccountGroup'
import type { Counterparty } from '../../../domain/counterparty/Counterparty'
import type { CounterpartyGroup } from '../../../domain/counterparty-group/CounterpartyGroup'
import type { Project } from '../../../domain/project/Project'
import type { ProjectGroup } from '../../../domain/project-group/ProjectGroup'

export interface EditorCategoryData {
  accounts: readonly Account[]
  accountGroups: readonly AccountGroup[]
  counterparties: readonly Counterparty[]
  counterpartyGroups: readonly CounterpartyGroup[]
  projects: readonly Project[]
  projectGroups: readonly ProjectGroup[]
}

const inactiveIds = (items: ReadonlyArray<{ id: number; isActive: boolean }>) => new Set(items.filter((i) => !i.isActive).map((i) => i.id))

/**
 * 仕訳の入力欄(JournalEntryEditor)・絞り込み欄の科目・取引先・プロジェクトの選択欄に渡す、階層つきの区分。
 * 無効な項目は選択中のときだけ残る(buildTreeSelectCategories)。割勘・精算の画面(deriveSplitSettle)と編集の受け口(EntryEditHost)が共有する(計画Issue #382)。
 */
export function buildEditorCategories(data: EditorCategoryData): {
  accountCategories: TreeSelectCategory[]
  counterpartyCategories: TreeSelectCategory[]
  projectCategories: TreeSelectCategory[]
} {
  const accountCategories = buildTreeSelectCategories(
    buildAccountTree({ groups: [...data.accountGroups], accounts: [...data.accounts], memberNameById: new Map() }),
    inactiveIds(data.accounts),
  ).filter((c) => c.nodes.length > 0)
  const counterpartyCategories = buildTreeSelectCategories(
    buildCounterpartyTree({ groups: [...data.counterpartyGroups], counterparties: [...data.counterparties], patternCountById: new Map() }),
    inactiveIds(data.counterparties),
  )
  const projectCategories = buildTreeSelectCategories(
    buildProjectTree({ groups: [...data.projectGroups], projects: [...data.projects] }),
    inactiveIds(data.projects),
  )
  return { accountCategories, counterpartyCategories, projectCategories }
}
