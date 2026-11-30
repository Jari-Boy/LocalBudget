import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '../../domain/account/Account'
import type { AccountRepository } from '../../domain/account/AccountRepository'
import type { AccountGroup } from '../../domain/account-group/AccountGroup'
import { findAccountMergeBlock } from '../../domain/account/findAccountMergeBlock'
import { AccountSelect } from './AccountSelect'
import { MergeDeleteCheck } from './MergeDeleteCheck'
import type { MaybeAsync } from './maybeAsync'
import { summarizeNames } from './summarizeNames'
import './master.css'

/** 統合先に選べるのは有効な科目だけ */
const isActiveAccount = (account: Account) => account.isActive

export interface AccountMergePanelProps {
  /** チェックされた科目(2件以上のときだけ表示する) */
  accounts: readonly Account[]
  /** 統合先の選択欄で、科目をグループの階層で見せるための科目グループ */
  accountGroups: readonly AccountGroup[]
  /** 統合元の科目に紐づく明細行の件数(確認の文言用) */
  lineCountOf: (accountId: number) => number
  repository: MaybeAsync<Pick<AccountRepository, 'merge'>>
  onMerged: (message: string) => Promise<void>
}

/**
 * チェックした勘定科目(2件以上)を1つに統合する(計画Issue #97)。一括操作パネルの中に置く欄で、取引先の統合と同じ流れで、
 * 統合先を選び、付け替える明細行の件数を示す確認を経て実行する。統合できない組み合わせ
 * (システム管理・区分違い・照合可否違い、findAccountMergeBlock)は理由だけを表示する。
 * 統合先に選べるのは有効な科目だけ。
 */
export function AccountMergePanel({ accounts, accountGroups, lineCountOf, repository, onMerged }: AccountMergePanelProps) {
  const { t } = useTranslation('master')
  const [targetId, setTargetId] = useState('')
  const [deleteSources, setDeleteSources] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)

  if (accounts.length < 2) return null

  const block = findAccountMergeBlock(accounts)
  const title = t('bulk.mergeTitle', { kind: t('bulk.mergeKindAccount') })
  const region = t('accountTab.mergeRegion')

  if (block !== null) {
    return (
      <section className="master-subsection" aria-label={region}>
        <h3 className="master-subsection__title">{title}</h3>
        <p className="master-note">{t(`accountTab.mergeBlock${block[0].toUpperCase()}${block.slice(1)}`)}</p>
      </section>
    )
  }

  const target = accounts.find((a) => String(a.id) === targetId)
  const sources = accounts.filter((a) => a.id !== target?.id)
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
        t(deleteSources ? 'bulk.mergeDoneDelete' : 'accountTab.mergeDone', { sources: sourceNames, target: target.name }),
      )
    } catch {
      setConfirming(false)
      setError(t('accountTab.mergeError'))
    } finally {
      setWorking(false)
    }
  }

  return (
    <section className="master-subsection" aria-label={region}>
      <h3 className="master-subsection__title">{title}</h3>
      <div className="master-field">
        <span className="master-field__label">{t('accountTab.mergeTarget')}</span>
        <AccountSelect
          label={t('accountTab.mergeTarget')}
          accounts={accounts}
          accountGroups={accountGroups}
          filter={isActiveAccount}
          value={targetId}
          emptyLabel={t('accountTab.mergeChoose')}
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
            {t(deleteSources ? 'bulk.mergeConfirmDelete' : 'accountTab.mergeConfirm', {
              sources: sourceNames,
              target: target.name,
              count: sources.reduce((sum, s) => sum + lineCountOf(s.id), 0),
            })}
          </p>
          <div className="master-actions">
            <button type="button" className="master-btn master-btn--danger" disabled={working} onClick={() => void execute()}>
              {t(deleteSources ? 'bulk.mergeRunDelete' : 'accountTab.mergeRun')}
            </button>
            <button type="button" className="master-btn" onClick={() => setConfirming(false)}>
              {t('accountTab.mergeCancel')}
            </button>
          </div>
        </>
      ) : (
        <div className="master-actions">
          <button type="button" className="master-btn" disabled={!target} onClick={() => setConfirming(true)}>
            {t('accountTab.mergeStart')}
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
