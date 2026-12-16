import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatImportedAt } from '../../evidence/formatImportedAt'
import { useEntryImportSources, type EntryImportSource } from './EntryImportSourcesContext'

/** 取込元として並べる最大の件数。これを超える分は「ほかN件」にまとめる */
const MAX_SHOWN = 3

/**
 * 仕訳の詳細ダイアログの「取込元」(計画Issue #417)。その仕訳を取り込んだCSVのファイル名をリンクにし、
 * 下に取込日時を出す。取込でない仕訳や、文脈が無い画面では何も出さない。
 */
export function ImportSourceField({ entryId }: { entryId: number }) {
  const { t } = useTranslation('common')
  const context = useEntryImportSources()
  const [sources, setSources] = useState<EntryImportSource[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const found = context === null ? [] : await Promise.resolve(context.findSources(entryId))
        if (!cancelled) setSources(found)
      } catch {
        if (!cancelled) setSources([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [context, entryId])

  if (context === null || sources.length === 0) return null
  const shown = sources.slice(0, MAX_SHOWN)
  const rest = sources.length - shown.length

  return (
    <div className="entry-detail__summary-item entry-detail__summary-item--full">
      <dt>{t('entryDetail.importSource')}</dt>
      <dd className="entry-detail__sources">
        {shown.map((s) => (
          <div key={s.batchId}>
            <button type="button" className="entry-detail__link" onClick={() => context.openSource(s.batchId)}>
              {s.fileName}
            </button>
            <div className="entry-detail__source-at">{t('entryDetail.importedAt', { at: formatImportedAt(s.importedAt) })}</div>
          </div>
        ))}
        {rest > 0 && <div>{t('entryDetail.importSourceMore', { count: rest })}</div>}
      </dd>
    </div>
  )
}
