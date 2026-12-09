/**
 * サイドナビの領域と、領域内のタブ(旧ハブ画面の入口)の定義(計画Issue #150)。
 * 各領域は「入口のパス」と、その領域に属するパスの接頭辞(prefixes)を持つ。
 * 定期仕訳のルールの管理と、提案の承認は、どちらも仕訳画面内のタブに置く(計画Issue #180。計画Issue #154で
 * 一度マスタ配下の/master/recurringへ移したが、仕訳から定期仕訳を作る流れや承認待ちと同じ画面のほうが
 * 自然なため、仕訳画面の「定期仕訳」タブに移した)。
 * 設定(計画Issue #173)は日々の記帳の領域ではないため、区切り線の後ろ(サイドナビの一番下)に置く。
 */
export type AreaKey = 'journal' | 'master' | 'split' | 'budget' | 'analysis' | 'history' | 'glossary' | 'settings'

export interface AreaTab {
  /** common.jsonのnav.tab.*のキー */
  labelKey: string
  to: string
}

export interface Area {
  key: AreaKey
  to: string
  prefixes: string[]
  tabs: AreaTab[]
  /** trueなら区切り線の後ろ(サイドナビの一番下)に置く */
  separated?: boolean
  /** trueなら枠が左上に領域のタイトル(見出し)を出す。タブ帯を持つ領域は、各画面ではなく枠が出す */
  showTitle?: boolean
}

/**
 * サイドナビの並び順は、仕訳・マスタ・割勘・精算・予算・分析、区切って設定。明細取込(計画Issue #214)はサイドナビから外し、
 * 仕訳画面の「明細から起票」から入る。明細取込の画面は「仕訳」の領域に属する(開いている間も「仕訳」が強調される)。
 */
export const AREAS: Area[] = [
  // 仕訳領域の「仕訳一覧」「下書き」「承認待ち」「定期仕訳」は、画面内のタブにした(計画Issue #152・#180)
  { key: 'journal', to: '/journal/entries', prefixes: ['/journal/entries', '/journal/create/import'], tabs: [] },
  {
    key: 'master',
    to: '/master/accounts',
    prefixes: ['/master'],
    showTitle: true,
    tabs: [
      { labelKey: 'accounts', to: '/master/accounts' },
      { labelKey: 'counterparties', to: '/master/counterparties' },
      { labelKey: 'householdMembers', to: '/master/household-members' },
      { labelKey: 'projects', to: '/master/projects' },
      { labelKey: 'settlementBatches', to: '/master/settlement-batches' },
      { labelKey: 'keywords', to: '/master/keywords' },
      { labelKey: 'mappings', to: '/master/mappings' },
    ],
  },
  // 割勘・精算の「割勘」「精算」は、画面内のタブにした(計画Issue #153)
  { key: 'split', to: '/journal/splitting', prefixes: ['/journal/splitting'], tabs: [] },
  // 予算(計画Issue #339 フェーズC)。予算の設定と、予算と実績の比較(予実比較)を、領域内のタブに置く
  {
    key: 'budget',
    to: '/budget/settings',
    prefixes: ['/budget'],
    showTitle: true,
    tabs: [
      { labelKey: 'budgetSettings', to: '/budget/settings' },
      { labelKey: 'budgetComparison', to: '/budget/comparison' },
    ],
  },
  { key: 'analysis', to: '/reports/analysis', prefixes: ['/reports'], tabs: [] },
  // 操作履歴(計画Issue #202)は日々の記帳ではなく取り消しの道具なので、設定と並べて区切り線の後ろに置く
  { key: 'history', to: '/history', prefixes: ['/history'], tabs: [], separated: true },
  // 用語集(計画Issue #177)は、LocalBudget特有の言葉を調べる場所なので、操作履歴・設定と並べて区切り線の後ろに置く
  { key: 'glossary', to: '/glossary', prefixes: ['/glossary'], tabs: [] },
  // 「このアプリについて」(/about、計画Issue #334 項目4)は設定の一部として扱い、開いている間も「設定」を強調する
  { key: 'settings', to: '/settings', prefixes: ['/settings', '/about'], tabs: [] },
]

/** パスが接頭辞(セグメント境界で)に一致するか。 */
function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/** 現在のパスが属する領域。どれにも属さなければundefined。 */
export function findArea(pathname: string): Area | undefined {
  return AREAS.find((area) => area.prefixes.some((p) => matchesPrefix(pathname, p)))
}

/** 領域内で現在のパスに対応するタブ(最長一致)。 */
export function findActiveTab(area: Area, pathname: string): AreaTab | undefined {
  return area.tabs
    .filter((tab) => matchesPrefix(pathname, tab.to))
    .sort((a, b) => b.to.length - a.to.length)[0]
}
