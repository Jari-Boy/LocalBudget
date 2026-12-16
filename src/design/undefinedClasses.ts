/**
 * 未定義クラスの検出(計画Issue #421)。
 * tsx の className で使っているクラスが、どのCSSにも定義されていないものを見つける。
 * CSS が当たっていない要素(既定の大きさのまま出る文字など)が、気づかれないまま増えるのを防ぐ。
 * 検査は undefinedClasses.test.ts が src 配下を走査して行う。
 *
 * 検出の対象は、className の静的な文字列(三項演算子・&&・||・?? の結果を含む)だけ。次は判定しない(検出漏れを許す)。
 * - テンプレートリテラルの補間(`item--${kind}`)、関数や配列で組み立てるクラス(`classNames.join(' ')`・`cellClass(x)` など)
 * - 比較の文字列(`kind === 'x'`)や関数の引数(`t('x')`)。クラス名ではないので拾わない
 */

/**
 * 未定義のまま残してよいクラスと、その理由。
 * 理由は「見た目の定義が要らない(構造のフック・修飾)」ものだけを書く。見た目が要るのに無いものは、ここへ足さずCSSを書く。
 */
export const UNDEFINED_CLASS_ALLOWLIST: Readonly<Record<string, string>> = {
  'analysis-lines__memo-cell': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'analysis__breakdown-item': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'entry-detail__sources': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'entry-rows-table__footer': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'entry-rows-table__memo': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'import-desc-box': '構造のフック。摘要の文字と検索ボタンを包むだけで、配置は親の .import-desc が持つ(テストが参照)',
  'import-status__mark--done': '修飾・目印。入力済みの✓は基底の .import-status__mark の見た目で足りる(テストが参照)',
  'import-unreadable-panel': '修飾・目印。同じ要素の別のクラスが見た目を持つ',
  'journal-line-table__bar--actions': '修飾・目印。同じ要素の別のクラスが見た目を持つ',
  'journal-line-table__row--editing': '修飾・目印。同じ要素の別のクラスが見た目を持つ',
  'journal-screen__rules': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'scroll-hide-bar__inner': '構造のフック。ScrollHideBar が高さの測定に使う(テストが参照)',
  'split-settle__group-name': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
  'tree-card-list': '構造のフック。共通のクラス journal-result-list の見た目で足りる',
  'tree-card-list__category-name': '構造のフック。要素は基底のクラスや親のセレクタ(td・th など)の見た目で足りる',
}

const CLASS_TOKEN = /^[A-Za-z_][A-Za-z0-9_-]*$/
/** テンプレートリテラルの補間(${...})を置き換える目印。これを含む語は動的なので判定しない */
const DYNAMIC = '\u0000'

/**
 * 文字列リテラルが「クラス名になる値」の位置にあるか。三項演算子の結果・&&・||・??・配列の要素などはクラス名、
 * 比較(=== 'x')や関数の引数(t('x'))はクラス名ではない
 */
function isValuePosition(expression: string, index: number): boolean {
  const before = expression.slice(0, index).trimEnd()
  if (before === '') return true
  if (/(\?\?|&&|\|\||[?:,[])$/.test(before)) return true
  // 丸かっこの直後は、関数の引数(t('x'))ではなく、式をくくるかっこ((a ? 'x' : 'y'))のときだけ
  return before.endsWith('(') && !/[A-Za-z0-9_$)\]]\($/.test(before)
}

/** テンプレートリテラルの補間(${...})を、入れ子も含めて波かっこの対応で読み飛ばし、目印に置き換える */
function maskInterpolations(expression: string): string {
  let out = ''
  let i = 0
  while (i < expression.length) {
    if (expression[i] === '$' && expression[i + 1] === '{') {
      let depth = 1
      i += 2
      while (i < expression.length && depth > 0) {
        if (expression[i] === '{') depth += 1
        else if (expression[i] === '}') depth -= 1
        i += 1
      }
      out += DYNAMIC
    } else {
      out += expression[i]
      i += 1
    }
  }
  return out
}

/** 式の中の文字列リテラルから、静的なクラス名を集める */
function collectFromLiterals(rawExpression: string, into: Set<string>): void {
  const expression = maskInterpolations(rawExpression)
  for (const match of expression.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`((?:[^`\\]|\\.)*)`/g)) {
    if (!isValuePosition(expression, match.index ?? 0)) continue
    const body = (match[1] ?? match[2] ?? match[3] ?? '')
    for (const word of body.split(/\s+/)) {
      if (word !== '' && !word.includes(DYNAMIC) && CLASS_TOKEN.test(word)) into.add(word)
    }
  }
}

/** 波かっこの対応を数えて、className={ の中の式を取り出す */
function readBracedExpression(source: string, start: number): string {
  let depth = 1
  let i = start
  while (i < source.length && depth > 0) {
    const ch = source[i]
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
    i += 1
  }
  return source.slice(start, i - 1)
}

/** tsx のソースから、className で使っている静的なクラス名を集める */
export function collectUsedClasses(source: string): Set<string> {
  const used = new Set<string>()
  for (const match of source.matchAll(/\bclassName=(?:"([^"]*)"|\{)/g)) {
    if (match[1] !== undefined) {
      for (const word of match[1].split(/\s+/)) if (word !== '' && CLASS_TOKEN.test(word)) used.add(word)
    } else {
      collectFromLiterals(readBracedExpression(source, (match.index ?? 0) + match[0].length), used)
    }
  }
  return used
}

/** CSS のソースから、セレクタで定義しているクラス名を集める(コメントは除く) */
export function collectDefinedClasses(css: string): Set<string> {
  const defined = new Set<string>()
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const match of withoutComments.matchAll(/\.(-?[A-Za-z_][A-Za-z0-9_-]*)/g)) {
    defined.add(match[1])
  }
  return defined
}

/** 使われていて、定義も許容リストも無いクラスを、名前順で返す */
export function findUndefinedClasses(
  used: ReadonlySet<string>,
  defined: ReadonlySet<string>,
  allowlist: Readonly<Record<string, string>>,
): string[] {
  return [...used].filter((name) => !defined.has(name) && !(name in allowlist)).sort()
}
