/**
 * ページ番号式の一覧のページ区切り(計画Issue #318)。明細取込画面(計画Issue #263)で作ったものを共通部品に移した。
 * 仕訳一覧・割勘画面・明細取込が使う。絞り込みと並べ替えは全件に対して行い、描画だけをページ分ずつに分ける。
 */

/** ページ番号を1〜ページ数の範囲に収める。ページ数が0のときは1 */
export function clampPage(page: number, pageCount: number): number {
  return Math.min(Math.max(page, 1), Math.max(pageCount, 1))
}

export interface PageRange {
  /** 範囲に収めたあとのページ番号(1始まり) */
  page: number
  pageCount: number
  /** 行の並びから切り出す範囲(startを含み、endを含まない) */
  start: number
  end: number
  /** 「1–50 / N件」に出す、1始まりで両端を含む番号。行が無いときは0・0 */
  from: number
  to: number
}

/** 全体の件数とページ番号から、そのページの範囲を求める。範囲外のページ番号(行が減ったとき)は最終ページに収める */
export function pageRange(args: { total: number; page: number; pageSize: number }): PageRange {
  const { total, pageSize } = args
  const pageCount = Math.ceil(total / pageSize)
  const page = clampPage(args.page, pageCount)
  const start = pageCount === 0 ? 0 : (page - 1) * pageSize
  const end = Math.min(total, start + pageSize)
  return { page, pageCount, start, end, from: end === 0 ? 0 : start + 1, to: end }
}

/** ページ番号の並び。数字か、省略(…)を表す'gap' */
export type PageNumberItem = number | 'gap'

/**
 * ページ送りに並べる番号。先頭と最終ページは常に出し、いまのページの前後を添え、離れた所は'gap'(…)で省く。
 * 先頭(最終)に近いときは、その側の数ページをまとめて出す。ページが1つ以下なら並べない。
 */
export function pageNumbers(page: number, pageCount: number): PageNumberItem[] {
  if (pageCount <= 1) return []
  if (pageCount <= 5) return Array.from({ length: pageCount }, (_, i) => i + 1)
  if (page <= 3) return [1, 2, 3, 4, 'gap', pageCount]
  if (page >= pageCount - 2) return [1, 'gap', pageCount - 3, pageCount - 2, pageCount - 1, pageCount]
  return [1, 'gap', page - 1, page, page + 1, 'gap', pageCount]
}
