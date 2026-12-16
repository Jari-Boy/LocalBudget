import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { StatementImportBatch } from '../../domain/statement-import/StatementImportBatch'
import type { StatementImportBatchRepository } from '../../domain/statement-import/StatementImportBatchRepository'
import { buildStoreZip, uniqueZipEntryNames } from '../../domain/statement-import/buildStoreZip'
import { downloadFile as defaultDownloadFile } from '../../infrastructure/download/downloadFile'
import { formatImportedAt } from './formatImportedAt'
import './EvidenceScreen.css'

type MaybeAsync<T> = T | Promise<T>

/** 一覧画面が使う取込バッチの読み取り(Worker越しなのでPromiseでもよい) */
export interface EvidenceListRepository {
  findAll(): MaybeAsync<ReturnType<StatementImportBatchRepository['findAll']>>
  findContent(batchId: number): MaybeAsync<Uint8Array | null>
}

export interface EvidenceListScreenProps {
  statementImportBatchRepository: EvidenceListRepository
  onOpenBatch: (batchId: number) => void
  /** ダウンロードの実体。テストで差し替える */
  downloadFile?: (name: string, bytes: Uint8Array, mimeType: string) => void
}

/** 取込日(UTCの'YYYY-MM-DD HH:MM:SS')を、画面の日付(ローカル)の'YYYY-MM-DD'にする */
function localDateOf(importedAt: string): string {
  return formatImportedAt(importedAt).slice(0, 10)
}

/**
 * 証憑の一覧(計画Issue #417、承認済みモックアップ)。取り込んだCSVを新しい順に出し、取込先・期間・ファイル名で絞り込む。
 * 選んだバッチ(何も選ばなければ絞り込み中の全件)の原本CSVを、ZIPにまとめてダウンロードできる。閲覧のみで、編集・削除はない。
 */
export function EvidenceListScreen({
  statementImportBatchRepository,
  onOpenBatch,
  downloadFile = defaultDownloadFile,
}: EvidenceListScreenProps) {
  const { t } = useTranslation('evidence')
  const [batches, setBatches] = useState<StatementImportBatch[] | null>(null)
  const [error, setError] = useState('')
  const [accountId, setAccountId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [fileName, setFileName] = useState('')
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())

  useEffect(() => {
    void (async () => {
      try {
        const all = await Promise.resolve(statementImportBatchRepository.findAll())
        setBatches([...all].sort((a, b) => (a.importedAt === b.importedAt ? b.id - a.id : a.importedAt < b.importedAt ? 1 : -1)))
      } catch {
        setError(t('loadError'))
        setBatches([])
      }
    })()
  }, [statementImportBatchRepository, t])

  const accounts = useMemo(() => {
    const map = new Map<number, string>()
    for (const b of batches ?? []) map.set(b.targetAccountId, b.targetAccountName)
    return [...map.entries()]
  }, [batches])

  const filtered = useMemo(
    () =>
      (batches ?? []).filter((b) => {
        if (accountId !== '' && String(b.targetAccountId) !== accountId) return false
        const date = localDateOf(b.importedAt)
        if (from !== '' && date < from) return false
        if (to !== '' && date > to) return false
        if (fileName.trim() !== '' && !b.fileName.toLowerCase().includes(fileName.trim().toLowerCase())) return false
        return true
      }),
    [batches, accountId, from, to, fileName],
  )

  const selectedInView = filtered.filter((b) => selected.has(b.id))
  const targets = selectedInView.length > 0 ? selectedInView : filtered

  const toggle = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const downloadZip = async () => {
    try {
      const contents = await Promise.all(targets.map((b) => Promise.resolve(statementImportBatchRepository.findContent(b.id))))
      const entries: { name: string; content: Uint8Array }[] = []
      const names = uniqueZipEntryNames(targets.map((b) => b.fileName))
      contents.forEach((content, i) => {
        if (content !== null) entries.push({ name: names[i], content })
      })
      const today = new Date()
      const stamp = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`
      downloadFile(`証憑_${stamp}.zip`, buildStoreZip(entries), 'application/zip')
    } catch {
      setError(t('downloadFailed'))
    }
  }

  return (
    <div className="evidence">
      <h1 className="evidence__title">{t('title')}</h1>
      <p className="evidence__lead">{t('lead')}</p>
      {error !== '' && (
        <p role="alert" className="evidence__error">
          {error}
        </p>
      )}
      {batches !== null && batches.length === 0 ? (
        <p className="evidence__empty">{t('empty')}</p>
      ) : (
        <>
          <div className="evidence__filters">
            <label>
              {t('filter.account')}
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">{t('filter.allAccounts')}</option>
                {accounts.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('filter.from')}
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              {t('filter.to')}
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label>
              {t('filter.fileName')}
              <input type="text" value={fileName} onChange={(e) => setFileName(e.target.value)} />
            </label>
            <button type="button" className="evidence__btn" disabled={targets.length === 0} onClick={() => void downloadZip()}>
              {selectedInView.length > 0
                ? t('downloadSelected', { count: selectedInView.length })
                : t('downloadFiltered', { count: filtered.length })}
            </button>
          </div>
          <table className="evidence__table">
            <thead>
              <tr>
                <th aria-label={t('col.select')} />
                <th>{t('col.importedAt')}</th>
                <th>{t('col.fileName')}</th>
                <th>{t('col.account')}</th>
                <th>{t('col.mapping')}</th>
                <th>{t('col.rows')}</th>
                <th aria-label={t('col.open')} />
              </tr>
            </thead>
            <tbody>
              {filtered.map((b) => (
                <tr key={b.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${t('col.select')} ${b.fileName}`}
                      checked={selected.has(b.id)}
                      onChange={() => toggle(b.id)}
                    />
                  </td>
                  <td>{formatImportedAt(b.importedAt)}</td>
                  <td>{b.fileName}</td>
                  <td>{b.targetAccountName}</td>
                  <td>{b.mappingLabel}</td>
                  <td>{t('rowsValue', { lines: b.lineCount, csv: b.csvRowCount })}</td>
                  <td>
                    <button type="button" className="evidence__btn" onClick={() => onOpenBatch(b.id)}>
                      {t('open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
