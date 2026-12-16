import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account } from '../../domain/account/Account'
import type { StatementImportBatch, StatementImportBatchLine } from '../../domain/statement-import/StatementImportBatch'
import { judgeEvidenceLine, type EvidenceLineJudgement, type JudgeableEntry } from '../../domain/statement-import/judgeEvidenceLine'
import { sha256Hex } from '../../domain/statement-import/sha256Hex'
import { downloadFile as defaultDownloadFile } from '../../infrastructure/download/downloadFile'
import { formatAmount } from '../../infrastructure/i18n/formatAmount'
import { formatImportedAt } from './formatImportedAt'
import './EvidenceScreen.css'

type MaybeAsync<T> = T | Promise<T>

export interface EvidenceDetailScreenProps {
  batchId: number
  statementImportBatchRepository: {
    findById(id: number): MaybeAsync<StatementImportBatch | null>
    findLines(batchId: number): MaybeAsync<StatementImportBatchLine[]>
    findContent(batchId: number): MaybeAsync<Uint8Array | null>
  }
  journalEntryRepository: { findById(id: number): MaybeAsync<JudgeableEntry | null> }
  accountRepository: {
    findById(id: number): MaybeAsync<Pick<Account, 'id' | 'name' | 'category'> | null>
    findAll(): MaybeAsync<Pick<Account, 'id' | 'name' | 'category'>[]>
  }
  onBack: () => void
  onOpenJournalEntry: (entryId: number) => void
  downloadFile?: (name: string, bytes: Uint8Array, mimeType: string) => void
}

interface Loaded {
  batch: StatementImportBatch
  lines: { line: StatementImportBatchLine; judgement: EvidenceLineJudgement }[]
  accountNames: Map<number, string>
  content: Uint8Array | null
  hashMatches: boolean
}

type Tab = 'lines' | 'content'

function decodeContent(content: Uint8Array, encoding: string | null): string {
  try {
    return new TextDecoder(encoding ?? 'utf-8').decode(content)
  } catch {
    return new TextDecoder('utf-8').decode(content)
  }
}

/**
 * 証憑の詳細(計画Issue #417、承認済みモックアップ)。取込の記録と、取り込んだ明細(取込時の値は変わらない)を、
 * いまの仕訳と並べて見せる。状態は「取込時のまま/取込後に仕訳を編集/仕訳は削除済み」を知らせるだけで、証憑は書き換えない。
 * 原本CSVは取込時の文字コードで表示し、そのままダウンロードできる。保存した原本のSHA-256が控えと一致するかも示す。
 */
export function EvidenceDetailScreen({
  batchId,
  statementImportBatchRepository,
  journalEntryRepository,
  accountRepository,
  onBack,
  onOpenJournalEntry,
  downloadFile = defaultDownloadFile,
}: EvidenceDetailScreenProps) {
  const { t } = useTranslation('evidence')
  const [state, setState] = useState<Loaded | 'notFound' | null>(null)
  const [tab, setTab] = useState<Tab>('lines')

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const batch = await Promise.resolve(statementImportBatchRepository.findById(batchId))
      if (batch === null) {
        if (!cancelled) setState('notFound')
        return
      }
      const [lines, content, accounts, target] = await Promise.all([
        Promise.resolve(statementImportBatchRepository.findLines(batchId)),
        Promise.resolve(statementImportBatchRepository.findContent(batchId)),
        Promise.resolve(accountRepository.findAll()),
        Promise.resolve(accountRepository.findById(batch.targetAccountId)),
      ])
      const judged = await Promise.all(
        lines.map(async (line) => {
          const entry = line.journalEntryId === null ? null : await Promise.resolve(journalEntryRepository.findById(line.journalEntryId))
          const judgement = judgeEvidenceLine({
            line,
            entry,
            targetAccountId: batch.targetAccountId,
            // 取込先の科目が消えていても判定できるよう、見つからなければ資産とみなす(判定に使うのは増減の向きだけ)
            targetAccountCategory: target?.category ?? 'asset',
          })
          return { line, judgement }
        }),
      )
      if (cancelled) return
      setState({
        batch,
        lines: judged,
        accountNames: new Map(accounts.map((a) => [a.id, a.name])),
        content,
        hashMatches: content !== null && sha256Hex(content) === batch.fileSha256,
      })
    })()
    return () => {
      cancelled = true
    }
  }, [batchId, statementImportBatchRepository, journalEntryRepository, accountRepository])

  if (state === null) return null
  if (state === 'notFound') {
    return (
      <div className="evidence">
        <button type="button" className="evidence__btn" onClick={onBack}>
          {t('detail.back')}
        </button>
        <p className="evidence__empty">{t('detail.notFound')}</p>
      </div>
    )
  }
  const { batch, lines, accountNames, content, hashMatches } = state

  return (
    <div className="evidence">
      <div>
        <button type="button" className="evidence__btn" onClick={onBack}>
          {t('detail.back')}
        </button>
      </div>
      <h1 className="evidence__title">{batch.fileName}</h1>
      <dl className="evidence__meta">
        <div>
          <dt>{t('detail.importedAt')}</dt>
          <dd>{formatImportedAt(batch.importedAt)}</dd>
        </div>
        <div>
          <dt>{t('detail.account')}</dt>
          <dd>{batch.targetAccountName}</dd>
        </div>
        <div>
          <dt>{t('detail.mapping')}</dt>
          <dd>{batch.mappingLabel}</dd>
        </div>
        {batch.ownerMemberName !== null && (
          <div>
            <dt>{t('detail.owner')}</dt>
            <dd>{batch.ownerMemberName}</dd>
          </div>
        )}
        <div>
          <dt>{t('detail.file')}</dt>
          <dd>
            {t('detail.fileValue', { name: batch.fileName, size: batch.fileSize, encoding: batch.encoding ?? '—' })}{' '}
            {content !== null && (
              <span
                className={`evidence__badge ${hashMatches ? 'evidence__badge--ok' : 'evidence__badge--warn'}`}
                title={hashMatches ? t('detail.hashMatchHint') : t('detail.hashMismatchHint')}
              >
                {hashMatches ? t('detail.hashMatch') : t('detail.hashMismatch')}
              </span>
            )}
          </dd>
        </div>
      </dl>
      <details>
        <summary>{t('detail.techDetail')}</summary>
        <p>
          {t('detail.sha256')}: <code>{batch.fileSha256}</code>
        </p>
      </details>

      <div className="evidence__tabs" role="group">
        <button type="button" className="evidence__btn" aria-pressed={tab === 'lines'} onClick={() => setTab('lines')}>
          {t('detail.tabLines')}
        </button>
        <button type="button" className="evidence__btn" aria-pressed={tab === 'content'} onClick={() => setTab('content')}>
          {t('detail.tabContent')}
        </button>
      </div>

      {tab === 'lines' ? (
        lines.length === 0 ? (
          <p className="evidence__empty">{t('detail.noLines')}</p>
        ) : (
          <table className="evidence__table">
            <thead>
              <tr>
                <th>{t('detail.col.date')}</th>
                <th>{t('detail.col.description')}</th>
                <th className="evidence__num">{t('detail.col.amount')}</th>
                <th>{t('detail.col.counter')}</th>
                <th>{t('detail.col.status')}</th>
                <th aria-label={t('detail.col.entry')} />
              </tr>
            </thead>
            <tbody>
              {lines.map(({ line, judgement }) => (
                <tr key={line.id}>
                  <td>{line.entryDate}</td>
                  <td>{line.description}</td>
                  <td className="evidence__num">{formatAmount(line.amount)}</td>
                  <td>
                    {judgement.counterLines.length === 0
                      ? t('detail.noCounter')
                      : [...new Set(judgement.counterLines.map((c) => accountNames.get(c.accountId) ?? '—'))].join('、')}
                    {judgement.isSplit && (
                      <span className="evidence__badge">{t('detail.split', { count: judgement.counterLines.length })}</span>
                    )}
                  </td>
                  <td>
                    <span className={`evidence__badge ${judgement.status === 'unchanged' ? 'evidence__badge--ok' : 'evidence__badge--warn'}`}>
                      {t(`detail.status.${judgement.status}`)}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="evidence__btn"
                      disabled={line.journalEntryId === null || judgement.status === 'deleted'}
                      onClick={() => line.journalEntryId !== null && onOpenJournalEntry(line.journalEntryId)}
                    >
                      {t('detail.viewEntry')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      ) : content === null ? (
        <p className="evidence__empty">{t('detail.noContent')}</p>
      ) : (
        <>
          <p className="evidence__lead">{t('detail.contentLead', { encoding: batch.encoding ?? 'UTF-8' })}</p>
          <div>
            <button type="button" className="evidence__btn" onClick={() => downloadFile(batch.fileName, content, 'text/csv')}>
              {t('detail.download')}
            </button>
          </div>
          <pre className="evidence__csv">{decodeContent(content, batch.encoding)}</pre>
        </>
      )}
    </div>
  )
}
