import { useState, type ReactNode } from 'react'
import { ModalDialog } from '../common/modal-dialog/ModalDialog'
import { PeriodLinesSwitch, type LineSide } from './PeriodLinesSwitch'

export interface PointLinesDialogProps {
  /** 当期の月の見出し(例: 2026年7月)。タイトルは「見出しの内訳」 */
  heading: string
  /** 比較月の見出し(例: 2026年6月)。比較が無い(null)ときは切替を出さず、当期だけを出す */
  compareHeading: string | null
  /** 見ている側(当期・比較期)の本文を作る。仕訳行の区画をつくる側が、月の期間を側で替える */
  renderBody: (side: LineSide) => ReactNode
  onClose: () => void
}

/**
 * グラフの月の点(月次の収益と費用・純資産の推移・費用の推移)を押して開く内訳のダイアログ(計画Issue #409)。
 * 財務諸表・費用の内訳のダイアログと同じ「当期｜比較期」の切替(PeriodLinesSwitch)を持ち、押すとタイトルの月と本文が替わる。
 * 開くたびに当期から始まる(閉じて開き直すと作り直されるため)。点の比較月は呼び出し側が決める(comparisonMonthOf)。
 */
export function PointLinesDialog({ heading, compareHeading, renderBody, onClose }: PointLinesDialogProps) {
  const [side, setSide] = useState<LineSide>('current')
  // 比較が無いときは、見ていた側にかかわらず当期
  const shown: LineSide = compareHeading === null ? 'current' : side
  return (
    <ModalDialog title={`${shown === 'compare' ? compareHeading : heading}の内訳`} width="wide" onClose={onClose}>
      {compareHeading !== null && <PeriodLinesSwitch currentLabel={heading} compareLabel={compareHeading} value={shown} onChange={setSide} />}
      {renderBody(shown)}
    </ModalDialog>
  )
}
