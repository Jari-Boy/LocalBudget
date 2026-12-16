import { useParams } from 'react-router'
import { EvidenceDetailScreen, type EvidenceDetailScreenProps } from './EvidenceDetailScreen'

/** /evidence/:batchId のURLから取込バッチのidを読んで、詳細画面を出す(計画Issue #417)。idが数でなければ「見つからない」 */
export function EvidenceDetailRoute(props: Omit<EvidenceDetailScreenProps, 'batchId'>) {
  const { batchId } = useParams()
  const id = Number(batchId)
  return <EvidenceDetailScreen key={batchId} batchId={Number.isInteger(id) ? id : -1} {...props} />
}
