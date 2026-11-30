import { useMemo } from 'react'
import type { Project } from '../../domain/project/Project'
import type { ProjectGroup } from '../../domain/project-group/ProjectGroup'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import { buildTreeSelectCategories } from './buildTreeSelectCategories'
import { buildProjectTree } from './masterTreeNodes'

export interface ProjectSelectProps {
  /** 項目の名称(ボタンの前置き・検索欄・ポップアップのラベル) */
  label: string
  projects: readonly Project[]
  projectGroups: readonly ProjectGroup[]
  /** 画面ごとの絞り込み条件(有効なプロジェクトだけ、など)。呼び出し側で安定した参照にする */
  filter?: (project: Project) => boolean
  /** 選択中のプロジェクトのid(文字列)。未選択は空文字。filterに合わなくても、現在の値は候補に残す */
  value: string
  onChange: (value: string) => void
  /** 渡すと、先頭に未選択の項目(値は空文字)を出す */
  emptyLabel?: string
  placeholder?: string
  disabled?: boolean
}

/**
 * プロジェクトを1つ選ぶ共通の選択欄(CounterpartySelectのプロジェクト版、計画Issue #315)。グループの階層・検索・
 * Enter確定・非アクティブの扱いは、部品(TreeSelect)の中で行う。
 */
export function ProjectSelect({
  label,
  projects,
  projectGroups,
  filter,
  value,
  onChange,
  emptyLabel,
  placeholder,
  disabled,
}: ProjectSelectProps) {
  const categories = useMemo(() => {
    const candidates = filter === undefined ? projects : projects.filter((p) => filter(p) || String(p.id) === value)
    const tree = buildProjectTree({ groups: projectGroups, projects: candidates })
    const inactive = new Set(candidates.filter((p) => !p.isActive).map((p) => p.id))
    return buildTreeSelectCategories(tree, inactive).filter((category) => category.nodes.length > 0)
  }, [projects, projectGroups, filter, value])
  return (
    <TreeSelect
      label={label}
      categories={categories}
      value={value}
      onChange={onChange}
      emptyLabel={emptyLabel}
      placeholder={placeholder ?? emptyLabel}
      disabled={disabled}
    />
  )
}
