import type { AreaKey } from './areas'

/**
 * サイドナビの領域のアイコン(計画Issue #416)。折り畳んだアイコンレールでは、これだけで領域を見分ける。
 * 外部のアイコンライブラリは使わず、線画のSVGを自作する(共通部品は自作の方針、決定 2026-11-07-06)。
 * 領域名は隣の文字(折り畳み中は視覚的に隠した文字)が持つので、アイコンは読み上げの対象外にする。
 */
const ICON_PATHS: Record<AreaKey, string> = {
  // 帳簿
  journal: 'M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2V4z M9 8h6 M9 12h6',
  // データベース
  master:
    'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6 M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6',
  // 交換の矢印
  split: 'M4 8h14 M14 4l4 4-4 4 M20 16H6 M10 12l-4 4 4 4',
  // 円グラフ
  budget: 'M12 3a9 9 0 1 0 9 9h-9z M15 3.5A9 9 0 0 1 20.5 9H15z',
  // 棒グラフ
  analysis: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  // 時計
  history: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4l3 2',
  // 書類(折り目つき)
  evidence: 'M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6',
  // 開いた本
  glossary: 'M3 5h7a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H3z M21 5h-7a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h7z',
  // スライダー
  settings:
    'M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M16 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M10 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M18 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
}

export function AreaIcon({ area }: { area: AreaKey }) {
  return (
    <svg
      className="app-shell__icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICON_PATHS[area]} />
    </svg>
  )
}

/** 開閉ボタンの矢印。向きは「折り畳む」が左向き、「開く」が右向き。 */
export function ToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={collapsed ? 'M13 17l5-5-5-5M6 17l5-5-5-5' : 'M11 17l-5-5 5-5M18 17l-5-5 5-5'} />
    </svg>
  )
}
