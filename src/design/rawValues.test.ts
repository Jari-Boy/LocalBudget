/**
 * CSS の生値の検出(src/design/rawValues.ts)のテスト(計画Issue #414)。
 * 色・余白・角丸・文字サイズを tokens.css のトークンを通さず直接書いた「生値」と、
 * 旧トークン(index.css の紫系)・どこにも定義が無い変数の使用を検出し、新しい違反が増えるのを防ぐ。
 * 前半は検出関数の単体テスト(文字列だけで完結)、後半は実際の src 配下を走査し、
 * 既存の違反を記録した許容リスト(rawValueBaseline.json)と突き合わせる検査。
 * 許容リストは「増えたら失敗」「減っても失敗(記録を減らす更新を促す)」の両方向で固め、
 * 後続Issueで画面ごとに生値をトークンへ置き換えるたびに、許容リストを減らしていける形にする。
 * 外部依存: 後半のみファイルシステム(src 配下の *.css・*.ts(x) と許容リストの読み込み)。
 * 許容リストの再生成: UPDATE_RAW_VALUE_BASELINE=1 を付けて、このファイルだけを vitest で実行する。
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  INTENTIONAL_EXCEPTIONS,
  classifyReason,
  collectDefinedVariables,
  diffAgainstBaseline,
  findRawValues,
  findUnknownVariableUses,
  parseScale,
  summarize,
  type BaselineEntry,
} from './rawValues'

const srcDir = resolve(__dirname, '..')
const tokensCss = readFileSync(resolve(__dirname, 'tokens.css'), 'utf-8')
const baselinePath = resolve(__dirname, 'rawValueBaseline.json')

/** ディレクトリ配下のファイルを、条件に合うものだけ再帰的に列挙する。 */
function listFiles(dir: string, accept: (path: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = resolve(dir, name)
    if (statSync(path).isDirectory()) return listFiles(path, accept)
    return accept(path) ? [path] : []
  })
}

/** src からの相対パスを、OS に依らずスラッシュ区切りで返す。 */
function toKey(path: string): string {
  return relative(srcDir, path).split('\\').join('/')
}

describe('parseScale(tokens.css から種類ごとのスケールを読む)', () => {
  it('余白・角丸・文字サイズのスケールをpx値の集合として返す', () => {
    const scale = parseScale('--space-4: 4px; --space-8: 8px; --radius-md: 6px; --font-size-sm: 13px; --space-main-x: 28px;')
    expect(scale.space).toEqual(new Set(['4px', '8px']))
    expect(scale.radius).toEqual(new Set(['6px']))
    expect(scale.fontSize).toEqual(new Set(['13px']))
  })

  it('実際の tokens.css に余白のスケールと、使われている角丸・文字サイズが定義されている', () => {
    const scale = parseScale(tokensCss)
    for (const px of ['2px', '4px', '6px', '8px', '10px', '12px', '16px', '20px', '24px', '32px']) {
      expect(scale.space, `余白 ${px}`).toContain(px)
    }
    for (const px of ['10px', '999px']) expect(scale.radius, `角丸 ${px}`).toContain(px)
    for (const px of ['11px', '16px']) expect(scale.fontSize, `文字サイズ ${px}`).toContain(px)
  })
})

describe('findRawValues(生値の検出)', () => {
  it('padding・margin・gap の px 値を1つずつ余白の生値として拾う', () => {
    const css = '.a { padding: 8px 12px; margin: 0 4px; gap: 6px; }'
    expect(findRawValues(css).map((v) => `${v.kind}:${v.value}`)).toEqual([
      'space:8px',
      'space:12px',
      'space:4px',
      'space:6px',
    ])
  })

  it('0・auto・%・var() の値は生値に数えない', () => {
    const css = '.a { padding: 0 var(--space-8); margin: auto; width: 50%; gap: 0; }'
    expect(findRawValues(css)).toEqual([])
  })

  it('padding-left などの個別指定と row-gap も余白として拾う', () => {
    const css = '.a { padding-left: 3px; margin-top: -2px; row-gap: 5px; }'
    expect(findRawValues(css).map((v) => v.value)).toEqual(['3px', '-2px', '5px'])
  })

  it('border-radius の px 値を角丸の生値として拾い、50% は数えない', () => {
    const css = '.a { border-radius: 10px; } .b { border-radius: 50%; } .c { border-radius: var(--radius-md); }'
    expect(findRawValues(css).map((v) => `${v.kind}:${v.value}`)).toEqual(['radius:10px'])
  })

  it('font-size の px 値を文字サイズの生値として拾い、inherit は数えない', () => {
    const css = '.a { font-size: 11px; } .b { font-size: inherit; } .c { font-size: var(--font-size-sm); }'
    expect(findRawValues(css).map((v) => `${v.kind}:${v.value}`)).toEqual(['font-size:11px'])
  })

  it('色の直書き(#16進・rgb()・rgba()・hsl())を、プロパティを問わず小文字にそろえて拾う', () => {
    const css = '.a { color: #FFF; background: rgba(0, 0, 0, 0.4); border: 1px solid #b42318; fill: hsl(10 20% 30%); }'
    expect(findRawValues(css).map((v) => v.value)).toEqual(['#fff', 'rgba(0, 0, 0, 0.4)', '#b42318', 'hsl(10 20% 30%)'])
  })

  it('var() の代替値(フォールバック)に書いた色は生値として拾う', () => {
    const css = '.a { color: var(--color-text, #123456); }'
    expect(findRawValues(css).map((v) => v.value)).toEqual(['#123456'])
  })

  it('コメントの中の値は拾わない', () => {
    const css = '/* padding: 9px; color: #fff; */ .a { margin: 0; }'
    expect(findRawValues(css)).toEqual([])
  })

  it('カスタムプロパティの定義(--x: 8px)は、このファイルで定義した値として拾わない', () => {
    const css = ':root { --sticky-banner-h: 40px; } .a { top: var(--sticky-banner-h); }'
    expect(findRawValues(css)).toEqual([])
  })

  it('calc() の中の px も拾う', () => {
    const css = '.a { padding: calc(var(--space-8) + 3px); }'
    expect(findRawValues(css).map((v) => v.value)).toEqual(['3px'])
  })

  it('余白・角丸・文字サイズ以外のプロパティの px(width・top など)は拾わない', () => {
    const css = '.a { width: 120px; top: 3px; border: 1px solid var(--color-border); line-height: 20px; }'
    expect(findRawValues(css)).toEqual([])
  })
})

describe('classifyReason(許容リストの理由の分類)', () => {
  const scale = parseScale('--space-8: 8px; --radius-md: 6px; --font-size-sm: 13px;')

  it('トークンと同じ値の生値は、機械的に置き換えられる(migrate)', () => {
    expect(classifyReason({ file: 'a.css', kind: 'space', value: '8px' }, scale)).toBe('migrate')
    expect(classifyReason({ file: 'a.css', kind: 'radius', value: '6px' }, scale)).toBe('migrate')
  })

  it('トークンに無い値の生値は、値の判断が要る(review)', () => {
    expect(classifyReason({ file: 'a.css', kind: 'space', value: '9px' }, scale)).toBe('review')
    expect(classifyReason({ file: 'a.css', kind: 'color', value: '#b42318' }, scale)).toBe('review')
  })

  it('意図的な例外の一覧にある値は、トークンに無くても intentional になる', () => {
    const exceptions = { 'a.css|font-size|56px': '見出しの大きな数字。本文の文字サイズの段階には載せない' }
    expect(classifyReason({ file: 'a.css', kind: 'font-size', value: '56px' }, scale, exceptions)).toBe('intentional')
    expect(classifyReason({ file: 'b.css', kind: 'font-size', value: '56px' }, scale, exceptions)).toBe('review')
  })

  it('トークンと同じ色の直書きは migrate、3桁の16進も6桁にそろえて比べる', () => {
    const withColor = parseScale('--color-surface: #ffffff; --color-danger: #b3261e;')
    expect(classifyReason({ file: 'a.css', kind: 'color', value: '#fff' }, withColor)).toBe('migrate')
    expect(classifyReason({ file: 'a.css', kind: 'color', value: '#b42318' }, withColor)).toBe('review')
  })
})

describe('collectDefinedVariables / findUnknownVariableUses(旧トークン・未定義の変数の検出)', () => {
  it('CSS の --name: 定義と、ts(x) の文字列中の "--name" を定義済みとして集める', () => {
    const defined = collectDefinedVariables([
      { path: 'a.css', content: ':root { --a: 1; } .x { --b: 2; }' },
      { path: 'b.tsx', content: "style={{ '--c': 3 }}" },
    ])
    expect([...defined.keys()].sort()).toEqual(['--a', '--b', '--c'])
  })

  it('旧トークン(tokens.css 以外の :root で定義した変数)を使っていれば拾い、種類を legacy にする', () => {
    const defined = new Map([
      ['--bg', ['index.css']],
      ['--color-text', ['design/tokens.css']],
    ])
    const uses = findUnknownVariableUses('.a { background: var(--bg); color: var(--color-text); }', defined)
    expect(uses).toEqual([{ kind: 'legacy-var', value: '--bg' }])
  })

  it('どこにも定義が無い変数を使っていれば、種類を unknown-var にして拾う', () => {
    const uses = findUnknownVariableUses('.a { color: var(--nowhere, #fff); }', new Map())
    expect(uses).toEqual([{ kind: 'unknown-var', value: '--nowhere' }])
  })

  it('コンポーネント内で定義した変数(--sticky-banner-h など)は使っていても拾わない', () => {
    const defined = new Map([['--sticky-banner-h', ['components/layout/StickyBanners.css']]])
    expect(findUnknownVariableUses('.a { top: var(--sticky-banner-h); }', defined)).toEqual([])
  })
})

describe('summarize(違反の数え上げ)', () => {
  it('同じファイル・種類・値の違反を、件数にまとめる', () => {
    const rows = summarize([
      { file: 'a.css', kind: 'space', value: '8px' },
      { file: 'a.css', kind: 'space', value: '8px' },
      { file: 'b.css', kind: 'space', value: '8px' },
    ])
    expect(rows).toEqual([
      { file: 'a.css', kind: 'space', value: '8px', count: 2 },
      { file: 'b.css', kind: 'space', value: '8px', count: 1 },
    ])
  })
})

describe('diffAgainstBaseline(許容リストとの突き合わせ)', () => {
  const baseline = [{ file: 'a.css', kind: 'space' as const, value: '8px', count: 2 }]

  it('現状と許容リストが同じなら、増えも減りもしない', () => {
    expect(diffAgainstBaseline(baseline, baseline)).toEqual({ added: [], stale: [] })
  })

  it('許容リストに無い生値を足すと added に出る(新しい違反は失敗する)', () => {
    const current = [...baseline, { file: 'b.css', kind: 'color' as const, value: '#123456', count: 1 }]
    const { added, stale } = diffAgainstBaseline(current, baseline)
    expect(added).toEqual(['b.css|color|#123456 が 1 件(許容 0 件)'])
    expect(stale).toEqual([])
  })

  it('許容リストにある生値の件数が増えても added に出る', () => {
    const current = [{ ...baseline[0], count: 3 }]
    expect(diffAgainstBaseline(current, baseline).added).toEqual(['a.css|space|8px が 3 件(許容 2 件)'])
  })

  it('生値を解消したのに許容リストに残っていると stale に出る(許容リストを減らす更新を促す)', () => {
    const { added, stale } = diffAgainstBaseline([], baseline)
    expect(added).toEqual([])
    expect(stale).toEqual(['a.css|space|8px は許容 2 件に対し 0 件'])
  })
})

describe('src 配下の CSS の生値(許容リストとの突き合わせ)', () => {
  const cssFiles = listFiles(srcDir, (p) => p.endsWith('.css') && resolve(p) !== resolve(__dirname, 'tokens.css'))
  const sourceFiles = listFiles(srcDir, (p) => /\.(css|tsx?)$/.test(p)).map((p) => ({
    path: toKey(p),
    content: readFileSync(p, 'utf-8'),
  }))
  const defined = collectDefinedVariables(sourceFiles)
  const scale = parseScale(tokensCss)

  const found = cssFiles.flatMap((path) => {
    const content = readFileSync(path, 'utf-8')
    const file = toKey(path)
    return [
      ...findRawValues(content).map((v) => ({ file, kind: v.kind, value: v.value })),
      ...findUnknownVariableUses(content, defined).map((v) => ({ file, ...v })),
    ]
  })
  const current: BaselineEntry[] = summarize(found).map((row) => ({
    ...row,
    reason: classifyReason(row, scale),
  }))

  if (process.env.UPDATE_RAW_VALUE_BASELINE === '1') {
    writeFileSync(baselinePath, '[\n' + current.map((e) => JSON.stringify(e)).join(',\n') + '\n]\n', 'utf-8')
  }
  const baseline: BaselineEntry[] = JSON.parse(readFileSync(baselinePath, 'utf-8'))
  const key = (e: { file: string; kind: string; value: string }) => `${e.file}|${e.kind}|${e.value}`

  it('許容リストに無い生値・旧トークン・未定義の変数が増えていない', () => {
    expect(
      diffAgainstBaseline(current, baseline).added,
      '生値は tokens.css のトークンで書く。スケールに無い値は決定文書で追加を決める',
    ).toEqual([])
  })

  it('許容リストに残っている違反が、すでに解消されていない(減ったら許容リストも減らす)', () => {
    expect(
      diffAgainstBaseline(current, baseline).stale,
      'UPDATE_RAW_VALUE_BASELINE=1 で許容リストを再生成する',
    ).toEqual([])
  })

  it('許容リストの各項目の理由(migrate / review / intentional)が分類の規則と合っている', () => {
    const mismatched = baseline
      .filter((e) => e.reason !== classifyReason(e, scale))
      .map((e) => `${key(e)}: ${e.reason}`)
    expect(mismatched).toEqual([])
  })

  it('意図的な例外には、すべて理由の文が書かれている', () => {
    for (const [name, reason] of Object.entries(INTENTIONAL_EXCEPTIONS)) {
      expect(reason.trim(), name).not.toBe('')
    }
  })
})

describe('トークンへの置き換えが済んだ領域(計画Issue #427 以降)', () => {
  const appliedDirs = [
    'components/common/',
    'components/layout/',
    'index.css',
    'components/UpdateBanner.css',
    'components/journal-entry/',
    'components/journal-template/',
    'components/statement-import/',
    'components/evidence/',
    'components/settlement/',
    'components/master/',
    'components/settings/',
    'components/analysis/',
    'components/budget/',
    'components/history/',
    'components/onboarding/',
    'components/help/',
    'components/about/',
    'components/IosInstallPrompt.css',
  ]

  it.each(appliedDirs)('%s の許容リストに、機械的に置き換えられる生値(migrate)が残っていない', (dir) => {
    const baseline: BaselineEntry[] = JSON.parse(readFileSync(baselinePath, 'utf-8'))
    const rest = baseline
      .filter((e) => e.file.startsWith(dir) && e.reason === 'migrate')
      .map((e) => `${e.file}|${e.kind}|${e.value}`)
    expect(rest).toEqual([])
  })

  it.each(appliedDirs)('%s の許容リストに残るのは、理由つきの意図的な例外(intentional)だけで、値の判断待ち(review)は無い', (dir) => {
    const baseline: BaselineEntry[] = JSON.parse(readFileSync(baselinePath, 'utf-8'))
    const rest = baseline
      .filter((e) => e.file.startsWith(dir) && e.reason !== 'intentional')
      .map((e) => `${e.file}|${e.kind}|${e.value}`)
    expect(rest).toEqual([])
  })
})
