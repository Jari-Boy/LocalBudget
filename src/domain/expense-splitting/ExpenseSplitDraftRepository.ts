import type { ExpenseSplitDraft, ExpenseSplitSnapshot } from './ExpenseSplitDraft'

/**
 * 割勘の下書きのRepository(ドメイン層のポート、計画Issue #410)。
 * 割勘仕訳を記録するときのスナップショットは、仕訳の作成と同じトランザクションで保存する
 * (CreateJournalEntryInput.expenseSplitSnapshot)ため、ここには書き込みの口を持たない。
 * 取り消しで「下書きに戻す」を選ぶと、そのスナップショットを下書きへ昇格する(promoteRecordedToDraft)。
 * 書き込みは操作履歴に残さない(untracked。docs/decisions/2026-12-16-06.md)。
 */
export interface ExpenseSplitDraftRepository {
  /** 下書きの一覧。最後に保存した日時の新しい順 */
  findAll(): ExpenseSplitDraft[]
  findById(id: number): ExpenseSplitDraft | null
  /** スナップショットを持つ割勘仕訳のid(取り消しで下書きに戻せる割勘)。v20以前に記録した割勘は含まれない */
  findRecordedEntryIds(): number[]
  /** 割勘タブの「一時保存」。新しい下書きを作る */
  create(snapshot: ExpenseSplitSnapshot): ExpenseSplitDraft
  /** 再開中の下書きへ「一時保存」し直す。idと作成日時を保ち、中身と保存日時を更新する。無い下書きはエラー */
  update(id: number, snapshot: ExpenseSplitSnapshot): ExpenseSplitDraft
  /**
   * 割勘仕訳のスナップショットを下書き(取り消しから)にして、仕訳との結びつきを外す。仕訳の削除の前に呼ぶ
   * (結びつきが残ったまま仕訳を消すと、スナップショットも連鎖して消える)。スナップショットが無ければnull
   */
  promoteRecordedToDraft(splitEntryId: number): ExpenseSplitDraft | null
  /** 下書きを破棄する */
  delete(id: number): void
  /** 割勘仕訳のスナップショットを消す(取り消しで「完全に削除する」を選んだとき) */
  deleteRecorded(splitEntryId: number): void
}
