import type { AutoBalanceAdjustmentDescription } from '../../domain/journal/describeAutoBalanceAdjustment'
import { JournalEntryEditor, type JournalEditorMaster, type JournalEditorValue } from './JournalEntryEditor'

export interface AutoBalanceAdjustmentDetailProps {
  /** 詳細パネルに出す仕訳の内容(通常の仕訳の詳細と同じ、JournalScreen が仕訳から組み立てた値) */
  value: JournalEditorValue
  description: AutoBalanceAdjustmentDescription
  master: JournalEditorMaster
  accountNameOf: (accountId: number) => string
  /** ずれた期間の、その科目の仕訳を一覧で見る */
  onShowPeriod: () => void
  /** 科目の「残高の照合」欄を開く。省略時は導線を出さない */
  onOpenReconciliation?: () => void
}

/**
 * 自動調整仕訳(計画Issue #205)の詳細パネル。計算で導出されるデータなので読み取り専用にする。
 * 日付・摘要・借方・貸方の表は、通常の仕訳の詳細と同じ部品(JournalEntryEditor の表示専用モード)で出し(計画Issue #383)、
 * その上に「自動で作られた仕訳であること」の説明文と種類・基準点の日/ずれた期間の1行の補足、下にその期間の仕訳・科目の照合への導線だけを置く。
 * 編集・削除・関連付けの操作は出さない。
 */
export function AutoBalanceAdjustmentDetail({
  value,
  description,
  master,
  accountNameOf,
  onShowPeriod,
  onOpenReconciliation,
}: AutoBalanceAdjustmentDetailProps) {
  const accountName = accountNameOf(description.accountId)
  const isCapital = description.kind === 'capital'
  const summary = isCapital
    ? `種類: 初期残高(最初の基準点) ／ 基準点の日: ${description.periodEnd}`
    : `種類: 残高の自動調整 ／ ずれた期間: ${description.periodStart}〜${description.periodEnd}`

  return (
    <div className="journal-screen__auto" role="group" aria-label="自動調整の内容">
      <div className="journal-screen__auto-note">
        <p>
          この仕訳は、{accountName}の残高の基準点に合わせて自動で作られました。編集・削除・関連付けはできません。
          {isCapital ? '基準点の日の残高に合わせた、最初の残高(元手)の仕訳です。' : '原因を直すと、この仕訳は消えるか金額が変わります。'}
        </p>
        <p className="journal-screen__auto-summary">{summary}</p>
      </div>
      <JournalEntryEditor value={value} onChange={() => {}} master={master} displayOnly />
      <div className="journal-screen__actions">
        {!isCapital && (
          <button type="button" className="journal-screen__button" onClick={onShowPeriod}>
            この期間の仕訳を見る
          </button>
        )}
        {onOpenReconciliation && (
          <button type="button" className="journal-screen__button" onClick={onOpenReconciliation}>
            科目の照合を見る
          </button>
        )}
      </div>
    </div>
  )
}
