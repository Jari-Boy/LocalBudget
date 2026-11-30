import type { JournalViewMode } from './journalViewMode'

/**
 * 仕訳一覧の分割表示(計画Issue #253)の1ページの件数。ページ番号式のページ送り(計画Issue #318)に変えた。
 * ページ区切りの関数とページ送りの部品は、割勘画面・明細取込画面と共通で `common/list-paging/` にある。
 */

/**
 * 1ページに表示する仕訳の件数(表示方式ごと)。計測の結果(計画Issue #253のコメント。2000件のデータで、100件・150件・200件の
 * 順に明細行の行クリックが約170ms・約300ms・約430ms)から150件にした。明細行単位は行クリックのたびに全行を描き直すため、
 * 重くなったら仕訳単位より少なくできる。
 */
export const JOURNAL_LIST_PAGE_SIZE: Record<JournalViewMode, number> = {
  entry: 150,
  line: 150,
}
