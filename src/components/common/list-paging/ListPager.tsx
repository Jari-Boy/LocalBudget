import { pageNumbers, pageRange } from './pageRange'
import './ListPager.css'

export interface ListPagerProps {
  /** 一覧の全体の件数(絞り込み後) */
  total: number
  /** いまのページ(1始まり) */
  page: number
  pageSize: number
  onPage: (page: number) => void
  /**
   * 置く場所。表の枠の中の上辺(top)か下辺(bottom、既定)。罫線の向きが変わる。
   * 上と下に同時に置くので、ナビゲーションのラベルも場所ごとに変える。固定はせず、スクロールで流れる(計画Issue #318)
   */
  position?: 'top' | 'bottom'
}

/**
 * 一覧のページ送り(明細取込画面は計画Issue #263、共通部品化と仕訳一覧・割勘画面への展開は計画Issue #318)。
 * 「1–50 / N件」と、前へ・ページ番号・次へを出す(遠いページは「…」で省く)。1ページに収まるときは範囲だけ。
 * 表の枠の中の上と下に置く。上下は同じ状態を渡すので連動する。文言は、翻訳の初期化が要らないよう直接持つ(割勘・仕訳一覧の既存の部品と同じ)。
 */
export function ListPager({ total, page, pageSize, onPage, position = 'bottom' }: ListPagerProps) {
  if (total === 0) return null
  const range = pageRange({ total, page, pageSize })
  const numbers = pageNumbers(range.page, range.pageCount)
  return (
    <nav
      aria-label={position === 'top' ? 'ページ送り(表の上)' : 'ページ送り(表の下)'}
      className={`list-pager list-pager--${position}`}
    >
      <span className="list-pager__range">{`${range.from}–${range.to} / ${total}件`}</span>
      {numbers.length > 0 && (
        <span className="list-pager__nav">
          <button
            type="button"
            className="list-pager__btn"
            aria-label="前のページ"
            disabled={range.page <= 1}
            onClick={() => onPage(range.page - 1)}
          >
            ‹
          </button>
          {numbers.map((item, index) =>
            item === 'gap' ? (
              <span key={`gap-${index}`} className="list-pager__gap">
                …
              </span>
            ) : (
              <button
                key={item}
                type="button"
                className="list-pager__btn"
                aria-label={`${item}ページ目`}
                aria-current={item === range.page ? 'page' : undefined}
                onClick={() => onPage(item)}
              >
                {item}
              </button>
            ),
          )}
          <button
            type="button"
            className="list-pager__btn"
            aria-label="次のページ"
            disabled={range.page >= range.pageCount}
            onClick={() => onPage(range.page + 1)}
          >
            ›
          </button>
        </span>
      )}
    </nav>
  )
}
