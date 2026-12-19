/**
 * CSS の生値の検出(計画Issue #414)。
 * 色・余白・角丸・文字サイズを、tokens.css のトークンを通さず直接書いた「生値」を見つける。
 * あわせて、旧トークン(index.css で定義した紫系の変数)と、どこにも定義が無い変数の使用も見つける。
 * 検査は rawValues.test.ts が src 配下を走査して行い、既存の違反は rawValueBaseline.json に記録する。
 *
 * 検出の対象は、CSS の宣言の値だけ(コメント・セレクタは見ない)。次は判定しない(検出漏れを許す)。
 * - font・border などの一括指定(font: 14px/1.5 …)の中の px。個別のプロパティ(font-size など)だけを見る
 * - tsx の style 属性・インラインの値
 */

export type RawKind = 'color' | 'space' | 'radius' | 'font-size'
export type ViolationKind = RawKind | 'legacy-var' | 'unknown-var'
/** migrate: トークンと同じ値で、機械的に置き換えられる / review: トークンに無く、値の判断が要る / intentional: 意図した例外 */
export type Reason = 'migrate' | 'review' | 'intentional'

export interface Violation {
  kind: ViolationKind
  value: string
}
export interface Row {
  file: string
  kind: ViolationKind
  value: string
  count: number
}
export interface BaselineEntry extends Row {
  reason: Reason
}
export interface Scale {
  space: Set<string>
  radius: Set<string>
  fontSize: Set<string>
  /** 色トークンの値(小文字・6桁の16進にそろえたもの) */
  colors: Set<string>
}

/** 同じ理由の例外を、ディレクトリ・種類・理由・(ファイル, 値)の組からキー「ファイル|種類|値」に展開する */
function exceptionsFor(
  dir: string,
  kind: RawKind,
  reason: string,
  items: [file: string, value: string][],
): Record<string, string> {
  return Object.fromEntries(items.map(([file, value]) => [`${dir}${file}|${kind}|${value}`, reason]))
}

/**
 * 意図した例外。キーは「ファイル|種類|値」(ファイルは src からの相対パス)、値は理由。
 * スケールに載せない値を、見た目の理由で残すときだけ足す。置き換え待ちのものはここへ足さず、許容リストに残す。
 */
export const INTENTIONAL_EXCEPTIONS: Readonly<Record<string, string>> = {
  ...exceptionsFor('components/common/', 'radius', '小さな図形(スライダーの溝・グラフの棒)の角丸。ボタンや枠の角丸の段階とは別', [
    ['amount-range/AmountRange.css', '2px'],
    ['chart/Chart.css', '3px'],
  ]),
  ...exceptionsFor('components/common/', 'font-size', '小さな記号(絞り込みの件数バッジ・並べ替えの矢印)の文字。本文の文字サイズの段階には載せない', [
    ['filter-toggle/FilterToggleButton.css', '10px'],
    ['tree-table/TreeTable.css', '8px'],
  ]),
  ...exceptionsFor('components/common/', 'space', '隣の要素や枠線との位置合わせ(負の余白・1px)。スケールの余白とは別', [
    ['amount-range/AmountRange.css', '-9px'],
    ['amount-range/AmountRange.css', '36px'],
    ['journal-filter/JournalFilterPanel.css', '-1px'],
    ['journal-result/JournalResultList.css', '1px'],
    ['table-sort/SortableHeaderCell.css', '-2px'],
    ['table-sort/SortableHeaderCell.css', '-4px'],
    ['tree-select/TreeSelect.css', '1px'],
  ]),
  ...exceptionsFor('components/common/', 'space', '行・バッジ・ヒントの高さの微調整(3・5・7・9px)。スケールへ寄せると全画面の表・一覧の行の高さが動くため、そろえない', [
    ['chart/Chart.css', '5px'],
    ['command-keys/commandTip.css', '5px'],
    ['command-keys/commandTip.css', '9px'],
    ['entry-detail/EntryDetailDialog.css', '7px'],
    ['journal-result/JournalResultList.css', '3px'],
    ['journal-result/JournalResultList.css', '7px'],
    ['journal-result/JournalResultList.css', '9px'],
    ['table-sort/SortableHeaderCell.css', '3px'],
    ['tree-select/TreeSelect.css', '3px'],
    ['tree-select/TreeSelect.css', '7px'],
    ['tree-table/TreeContextMenu.css', '5px'],
    ['tree-table/TreeContextMenu.css', '7px'],
    ['tree-table/TreeTable.css', '3px'],
    ['tree-table/TreeTable.css', '7px'],
    ['tree-table/TreeTable.css', '9px'],
  ]),
  ...exceptionsFor('components/journal-entry/', 'radius', '小さな図形(行の左端のしるし)の角丸と、外枠の角丸から枠線の幅を引いた内側の角丸。ボタンや枠の角丸の段階とは別', [
    ['JournalEntryEditor.css', '7px'],
    ['JournalLineTable.css', '2px'],
    ['JournalScreen.css', '1px'],
  ]),
  ...exceptionsFor('components/journal-entry/', 'font-size', '行末の記号「⋯」の文字。本文の文字サイズの段階には載せない', [
    ['RelatedEntriesSection.css', '18px'],
  ]),
  ...exceptionsFor('components/journal-entry/', 'space', '隣の要素や枠線との位置合わせ(負の余白・1px)。スケールの余白とは別', [
    ['JournalLineTable.css', '1px'],
    ['JournalScreen.css', '-12px'],
    ['JournalScreen.css', '-16px'],
    ['JournalScreen.css', '-6px'],
    ['JournalScreen.css', '-8px'],
    ['JournalScreen.css', '1px'],
  ]),
  ...exceptionsFor('components/journal-entry/', 'space', '行・バッジ・メニュー項目の高さの微調整(3・7px)。スケールへ寄せると仕訳の表・一覧の行の高さが動くため、そろえない', [
    ['EntryStartMenu.css', '7px'],
    ['JournalEntryEditor.css', '3px'],
    ['JournalLineTable.css', '7px'],
    ['JournalScreen.css', '3px'],
    ['JournalScreen.css', '7px'],
  ]),
  ...exceptionsFor('components/statement-import/', 'space', '隣の要素や枠線との位置合わせ(負の余白・1px・列の右の余白の計算値)。スケールの余白とは別', [
    ['StatementImportScreen.css', '-1px'],
    ['StatementImportScreen.css', '-10px'],
    ['StatementImportScreen.css', '-16px'],
    ['StatementImportScreen.css', '1px'],
    ['StatementImportScreen.css', '19px'],
    ['StatementImportScreen.css', '42px'],
  ]),
  ...exceptionsFor('components/statement-import/', 'space', '行・タブ・バッジの高さの微調整(5・7・9・11px)。スケールへ寄せると取込の表・タブの行の高さが動くため、そろえない', [
    ['StatementImportScreen.css', '11px'],
    ['StatementImportScreen.css', '5px'],
    ['StatementImportScreen.css', '7px'],
    ['StatementImportScreen.css', '9px'],
  ]),
  ...exceptionsFor('components/evidence/', 'space', 'バッジの高さの微調整(1px)。スケールの余白とは別', [
    ['EvidenceScreen.css', '1px'],
  ]),
  ...exceptionsFor('components/settlement/', 'color', '右端に固定した列の左の影(スクロールで隠れる列との境目)。面の色ではなく、影の濃さ', [
    ['SplitSettleScreen.css', 'rgba(0, 0, 0, 0.25)'],
  ]),
  ...exceptionsFor('components/settlement/', 'font-size', '精算の向きの金額の強調(20px)。本文の文字サイズの段階には載せない', [
    ['SplitSettleScreen.css', '20px'],
  ]),
  ...exceptionsFor('components/settlement/', 'space', '隣の要素や枠線との位置合わせ(負の余白・コメント欄の右の余白)。スケールの余白とは別', [
    ['SplitSettleScreen.css', '-16px'],
    ['SplitSettleScreen.css', '-2px'],
    ['SplitSettleScreen.css', '-6px'],
    ['SplitSettleScreen.css', '-8px'],
    ['SplitSettleScreen.css', '36px'],
  ]),
  ...exceptionsFor('components/settlement/', 'space', '行・バッジ・入力欄の高さの微調整(5・7・9・11px)。スケールへ寄せると精算の表・一覧の行の高さが動くため、そろえない', [
    ['SplitSettleScreen.css', '11px'],
    ['SplitSettleScreen.css', '5px'],
    ['SplitSettleScreen.css', '7px'],
    ['SplitSettleScreen.css', '9px'],
  ]),
  ...exceptionsFor('components/master/', 'space', '隣の要素や枠線との位置合わせ(負の余白・1px)。スケールの余白とは別', [
    ['master.css', '-10px'],
    ['master.css', '-8px'],
    ['master.css', '1px'],
  ]),
  ...exceptionsFor('components/master/', 'space', '表の行・グループ見出し・バッジの高さの微調整(7・9px)。スケールへ寄せるとマスタの一覧の行の高さが動くため、そろえない', [
    ['master.css', '7px'],
    ['master.css', '9px'],
  ]),
  ...exceptionsFor('components/settings/', 'font-size', '再接続カードの見出しの強調(20px)。本文の文字サイズの段階には載せない', [
    ['SettingsScreen.css', '20px'],
  ]),
  ...exceptionsFor('components/analysis/', 'color', 'グラフ・合計行の系列色(内訳の棒の青・合計行の彩度を抑えた緑)。面や文字の色の段階には載せない', [
    ['AnalysisScreen.css', '#2a78d6'],
    ['AnalysisScreen.css', '#4a7c70'],
  ]),
  ...exceptionsFor('components/analysis/', 'font-size', '指標カードの数値の強調(24px)。本文の文字サイズの段階には載せない', [
    ['AnalysisScreen.css', '24px'],
  ]),
  ...exceptionsFor('components/analysis/', 'space', '行・見出し・切替ボタンの高さと位置の微調整(1・3・5px)。スケールへ寄せると表や切替の高さが動くため、そろえない', [
    ['AnalysisScreen.css', '1px'],
    ['AnalysisScreen.css', '3px'],
    ['AnalysisScreen.css', '5px'],
    ['PeriodLinesSwitch.css', '3px'],
  ]),
  ...exceptionsFor('components/budget/', 'color', '予算メーターの青(通常)と赤(超過)と、それぞれの淡い溝の色。グラフの系列色で、面や文字の色の段階には載せない', [
    ['BudgetScreen.css', '#2a78d6'],
    ['BudgetScreen.css', '#cde2fb'],
    ['BudgetScreen.css', '#d03b3b'],
    ['BudgetScreen.css', '#f5d6d6'],
  ]),
  ...exceptionsFor('components/budget/', 'space', '固定した行の左右の枠を打ち消す負の余白。スケールの余白とは別', [
    ['BudgetScreen.css', '-16px'],
  ]),
  ...exceptionsFor('components/history/', 'space', '行・バッジ・差分の高さと位置の微調整(3・5・7・11px)。スケールへ寄せると履歴の行の高さが動くため、そろえない', [
    ['HistoryScreen.css', '3px'],
    ['HistoryScreen.css', '5px'],
    ['HistoryScreen.css', '7px'],
    ['HistoryScreen.css', '11px'],
  ]),
  ...exceptionsFor('components/onboarding/', 'color', '淡い緑の面(追加の印・OK の注意書き)の縁取り。面の色より少し濃い緑で、枠線の色の段階には載せない', [
    ['onboarding.css', '#bcd6cf'],
  ]),
  ...exceptionsFor('components/help/', 'color', '淡い緑の面(OK の注意書き)の縁取り。面の色より少し濃い緑で、枠線の色の段階には載せない', [
    ['GlossaryScreen.css', '#bcd6cf'],
  ]),
  ...exceptionsFor('components/help/', 'space', '用語表の行の高さの微調整(7px)。スケールへ寄せると表の行の高さが動くため、そろえない', [
    ['GlossaryScreen.css', '7px'],
  ]),
  'components/layout/AppShell.css|space|40px': '本文の下端の余白。固定の帯や一括操作バーが末尾の行を隠さないよう、左右・上の余白より広く取る',
}

const SPACE_PROPERTY = /^(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?$/
const RADIUS_PROPERTY = /^border(?:-(?:top|bottom|start|end)-(?:left|right|start|end))?-radius$/

/** 6桁の16進にそろえる(#fff → #ffffff)。4桁・8桁(透過)はそのまま小文字にする */
function normalizeColor(value: string): string {
  const lower = value.toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(lower)) return '#' + lower.slice(1).split('').map((c) => c + c).join('')
  return lower
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** 値の中の var(...) を、代替値ごと(入れ子の括弧も対応させて)取り除く */
function stripVars(value: string): string {
  let out = ''
  let i = 0
  while (i < value.length) {
    if (value.startsWith('var(', i)) {
      let depth = 0
      let j = i + 3
      for (; j < value.length; j += 1) {
        if (value[j] === '(') depth += 1
        else if (value[j] === ')') {
          depth -= 1
          if (depth === 0) break
        }
      }
      i = j + 1
    } else {
      out += value[i]
      i += 1
    }
  }
  return out
}

const COLOR_LITERAL = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|(?:rgba?|hsla?)\([^)]*\)/g
const PX_LITERAL = /-?\d*\.?\d+px/g
const DECLARATION = /(?:^|[;{}\s])(-{0,2}[a-z][a-z0-9-]*)\s*:\s*([^;{}]+)/g

/** tokens.css から、種類ごとのスケール(トークンが持つ値)を読む */
export function parseScale(tokensCss: string): Scale {
  const scale: Scale = { space: new Set(), radius: new Set(), fontSize: new Set(), colors: new Set() }
  for (const match of stripComments(tokensCss).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const [, name, raw] = match
    const value = raw.trim()
    if (/^--space-\d+$/.test(name)) scale.space.add(value)
    else if (name.startsWith('--radius-')) scale.radius.add(value)
    else if (name.startsWith('--font-size-')) scale.fontSize.add(value)
    else if (name.startsWith('--color-') && /^#[0-9a-fA-F]{3,8}$/.test(value)) scale.colors.add(normalizeColor(value))
  }
  return scale
}

/** CSS から生値を、宣言の出てくる順に集める */
export function findRawValues(css: string): Violation[] {
  const found: Violation[] = []
  for (const match of stripComments(css).matchAll(DECLARATION)) {
    const [, property, value] = match
    for (const color of value.matchAll(COLOR_LITERAL)) {
      found.push({ kind: 'color', value: color[0].toLowerCase() })
    }
    const kind: RawKind | null = SPACE_PROPERTY.test(property)
      ? 'space'
      : RADIUS_PROPERTY.test(property)
        ? 'radius'
        : property === 'font-size'
          ? 'font-size'
          : null
    if (kind === null) continue
    for (const px of stripVars(value).matchAll(PX_LITERAL)) found.push({ kind, value: px[0] })
  }
  return found
}

/** 許容リストの項目の理由を決める。トークンと同じ値なら migrate、意図した例外なら intentional、それ以外は review */
export function classifyReason(
  row: { file: string; kind: ViolationKind; value: string },
  scale: Scale,
  exceptions: Readonly<Record<string, string>> = INTENTIONAL_EXCEPTIONS,
): Reason {
  if (`${row.file}|${row.kind}|${row.value}` in exceptions) return 'intentional'
  const inScale =
    (row.kind === 'space' && scale.space.has(row.value)) ||
    (row.kind === 'radius' && scale.radius.has(row.value)) ||
    (row.kind === 'font-size' && scale.fontSize.has(row.value)) ||
    (row.kind === 'color' && scale.colors.has(normalizeColor(row.value)))
  return inScale ? 'migrate' : 'review'
}

/** 変数の定義を、定義しているファイルの一覧つきで集める(CSS の --x: と、ts(x) の文字列 '--x') */
export function collectDefinedVariables(files: { path: string; content: string }[]): Map<string, string[]> {
  const defined = new Map<string, string[]>()
  const add = (name: string, path: string) => {
    const paths = defined.get(name) ?? []
    if (!paths.includes(path)) paths.push(path)
    defined.set(name, paths)
  }
  for (const { path, content } of files) {
    const text = stripComments(content)
    for (const m of text.matchAll(/(--[a-z0-9-]+)\s*:/g)) add(m[1], path)
    for (const m of text.matchAll(/['"`](--[a-z0-9-]+)['"`]/g)) add(m[1], path)
  }
  return defined
}

const GLOBAL_LEGACY_FILE = /(?:^|\/)index\.css$/

/**
 * 旧トークン(index.css だけが定義する変数)と、どこにも定義が無い変数の使用を集める。
 * コンポーネントのCSSが自分で定義して使う変数(--sticky-banner-h など)は対象にしない。
 */
export function findUnknownVariableUses(css: string, defined: Map<string, string[]>): Violation[] {
  const found: Violation[] = []
  for (const m of stripComments(css).matchAll(/var\(\s*(--[a-z0-9-]+)/g)) {
    const paths = defined.get(m[1])
    if (paths === undefined) found.push({ kind: 'unknown-var', value: m[1] })
    else if (paths.every((p) => GLOBAL_LEGACY_FILE.test(p))) found.push({ kind: 'legacy-var', value: m[1] })
  }
  return found
}

/** 同じファイル・種類・値の違反を件数にまとめ、ファイル・種類・値の順に並べる */
export function summarize(items: { file: string; kind: ViolationKind; value: string }[]): Row[] {
  const rows = new Map<string, Row>()
  for (const item of items) {
    const key = `${item.file}|${item.kind}|${item.value}`
    const row = rows.get(key)
    if (row) row.count += 1
    else rows.set(key, { file: item.file, kind: item.kind, value: item.value, count: 1 })
  }
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return [...rows.values()].sort(
    (a, b) => order(a.file, b.file) || order(a.kind, b.kind) || order(a.value, b.value),
  )
}

/**
 * 現在の違反と許容リストを突き合わせる。added は許容より増えたもの(新しい違反)、stale は許容より減ったもの
 * (解消したのに許容リストに残っているもの)。どちらも空であれば、許容リストが現状と一致している。
 */
export function diffAgainstBaseline(
  current: Row[],
  baseline: Row[],
): { added: string[]; stale: string[] } {
  const key = (r: { file: string; kind: string; value: string }) => `${r.file}|${r.kind}|${r.value}`
  const currentCount = new Map(current.map((r) => [key(r), r.count]))
  const baselineCount = new Map(baseline.map((r) => [key(r), r.count]))
  const added = current
    .filter((r) => r.count > (baselineCount.get(key(r)) ?? 0))
    .map((r) => `${key(r)} が ${r.count} 件(許容 ${baselineCount.get(key(r)) ?? 0} 件)`)
  const stale = baseline
    .filter((r) => (currentCount.get(key(r)) ?? 0) < r.count)
    .map((r) => `${key(r)} は許容 ${r.count} 件に対し ${currentCount.get(key(r)) ?? 0} 件`)
  return { added, stale }
}
