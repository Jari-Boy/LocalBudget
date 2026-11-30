import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Project } from '../../domain/project/Project'
import type { ProjectRepository } from '../../domain/project/ProjectRepository'
import type { ProjectGroup } from '../../domain/project-group/ProjectGroup'
import { MergeDeleteCheck } from './MergeDeleteCheck'
import type { MaybeAsync } from './maybeAsync'
import { ProjectSelect } from './ProjectSelect'
import { summarizeNames } from './summarizeNames'
import './master.css'

export interface ProjectMergePanelProps {
  /** チェックされたプロジェクト(2件以上のときだけ表示する) */
  projects: readonly Project[]
  /** 統合先の選択欄で、プロジェクトをグループの階層で見せるためのプロジェクトグループ */
  projectGroups: readonly ProjectGroup[]
  repository: MaybeAsync<Pick<ProjectRepository, 'merge'>>
  onMerged: (message: string) => Promise<void>
}

/**
 * チェックしたプロジェクト(2件以上)を1つに統合する(計画Issue #315で新設)。科目・取引先の統合と同じ流れで、
 * 統合先を選び、画面内の2段階ボタンで確認してから実行する。「統合元を削除する」は既定でオンで、オンの確認文・
 * 完了メッセージには統合元が削除される旨を出す。
 */
export function ProjectMergePanel({ projects, projectGroups, repository, onMerged }: ProjectMergePanelProps) {
  const { t } = useTranslation('master')
  const [targetId, setTargetId] = useState('')
  const [deleteSources, setDeleteSources] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  if (projects.length < 2) return null
  const target = projects.find((p) => String(p.id) === targetId)
  const sources = projects.filter((p) => p.id !== target?.id)
  const sourceNames = summarizeNames(sources.map((s) => s.name))

  const execute = async () => {
    if (!target) return
    setWorking(true)
    setError('')
    try {
      await repository.merge(target.id, sources.map((s) => s.id), { deleteSources })
      setConfirming(false)
      setTargetId('')
      await onMerged(
        t(deleteSources ? 'bulk.mergeDoneDelete' : 'projectTab.mergeDone', { sources: sourceNames, target: target.name }),
      )
    } catch {
      setConfirming(false)
      setError(t('projectTab.mergeError'))
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="master-subsection" aria-label={t('projectTab.mergeRegion')}>
      <h3 className="master-subsection__title">{t('bulk.mergeTitle', { kind: t('bulk.mergeKindProject') })}</h3>
      <div className="master-field">
        <span className="master-field__label">{t('projectTab.mergeTarget')}</span>
        <ProjectSelect
          label={t('projectTab.mergeTarget')}
          projects={projects}
          projectGroups={projectGroups}
          value={targetId}
          emptyLabel={t('projectTab.mergeChoose')}
          onChange={(value) => {
            setTargetId(value)
            setConfirming(false)
          }}
        />
      </div>
      <MergeDeleteCheck
        checked={deleteSources}
        onChange={(checked) => {
          setDeleteSources(checked)
          setConfirming(false)
        }}
        sourceNames={sourceNames}
        disabled={working}
      />
      {confirming && target ? (
        <>
          <p className="master-note master-note--lines">
            {t(deleteSources ? 'bulk.mergeConfirmDelete' : 'projectTab.mergeConfirm', {
              sources: sourceNames,
              target: target.name,
            })}
          </p>
          <div className="master-actions">
            <button type="button" className="master-btn master-btn--danger" disabled={working} onClick={() => void execute()}>
              {t(deleteSources ? 'bulk.mergeRunDelete' : 'projectTab.mergeRun')}
            </button>
            <button type="button" className="master-btn" onClick={() => setConfirming(false)}>
              {t('projectTab.mergeCancel')}
            </button>
          </div>
        </>
      ) : (
        <div className="master-actions">
          <button type="button" className="master-btn" disabled={!target} onClick={() => setConfirming(true)}>
            {t('projectTab.mergeStart')}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="master-error">
          {error}
        </p>
      )}
    </section>
  )
}
