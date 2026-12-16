/**
 * 未定義クラス検出(src/design/undefinedClasses.ts)のテスト(計画Issue #421)。
 * 「tsx の className で使っているクラスが、どのCSSにも定義されていない」ことを検出し、
 * CSS が当たっていない要素(読み込み中の文字・値の表示など)が気づかれないまま増えるのを防ぐ。
 * 前半は検出関数の単体テスト(文字列だけで完結)、後半は実際の src 配下を走査する検査。
 * 外部依存: 後半のみファイルシステム(src 配下の *.tsx と *.css の読み込み)。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  UNDEFINED_CLASS_ALLOWLIST,
  collectDefinedClasses,
  collectUsedClasses,
  findUndefinedClasses,
} from './undefinedClasses'

const srcDir = resolve(__dirname, '..')

/** ディレクトリ配下のファイルを、拡張子の条件で再帰的に列挙する。 */
function listFiles(dir: string, accept: (path: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = resolve(dir, name)
    if (statSync(path).isDirectory()) return listFiles(path, accept)
    return accept(path) ? [path] : []
  })
}

describe('collectUsedClasses(tsx で使っているクラスの抽出)', () => {
  it('className の文字列リテラルを空白で分けて集める', () => {
    expect(collectUsedClasses('<div className="a b  c">x</div>')).toEqual(new Set(['a', 'b', 'c']))
  })

  it('テンプレートリテラルは、補間の外にある静的なクラスだけを集める', () => {
    const source = 'const x = <div className={`item ${active ? "on" : ""} item--wide`} />'
    expect(collectUsedClasses(source)).toEqual(new Set(['item', 'item--wide']))
  })

  it('className 以外の属性(scope など)は拾わない', () => {
    expect(collectUsedClasses('<th scope="row" id="x">a</th>')).toEqual(new Set())
  })

  it('三項演算子の中の文字列リテラルも集める', () => {
    const source = "<div className={open ? 'panel panel--open' : 'panel'} />"
    expect(collectUsedClasses(source)).toEqual(new Set(['panel', 'panel--open']))
  })
})

describe('collectDefinedClasses(CSS で定義しているクラスの抽出)', () => {
  it('セレクタ中の .クラス名を、複合・子孫・擬似クラスの付いたものも含めて集める', () => {
    const css = '.a { } .b.c:hover > .d::after { } @media (min-width: 1px) { .e { } }'
    expect(collectDefinedClasses(css)).toEqual(new Set(['a', 'b', 'c', 'd', 'e']))
  })

  it('コメントの中のクラス名は定義とみなさない', () => {
    expect(collectDefinedClasses('/* .ghost { } */ .real { }')).toEqual(new Set(['real']))
  })

  it('小数(0.5px など)をクラス名と取り違えない', () => {
    expect(collectDefinedClasses('.a { margin: 0.5px; }')).toEqual(new Set(['a']))
  })
})

describe('findUndefinedClasses(未定義クラスの判定)', () => {
  it('使われていて定義が無いクラスを返す', () => {
    expect(findUndefinedClasses(new Set(['a', 'b']), new Set(['a']), {})).toEqual(['b'])
  })

  it('許容リストにあるクラスは返さない', () => {
    expect(findUndefinedClasses(new Set(['a', 'b']), new Set(['a']), { b: '理由' })).toEqual([])
  })

  it('許容リストに新たな違反を足さないと、検出して失敗側(空でない結果)になる', () => {
    const result = findUndefinedClasses(new Set(['new-class']), new Set(), { 'old-class': '理由' })
    expect(result).toEqual(['new-class'])
  })
})

describe('src 配下の実コード', () => {
  const used = new Set<string>()
  for (const file of listFiles(srcDir, (p) => p.endsWith('.tsx') && !/\.test\.tsx$/.test(p))) {
    for (const name of collectUsedClasses(readFileSync(file, 'utf-8'))) used.add(name)
  }
  const defined = new Set<string>()
  for (const file of listFiles(srcDir, (p) => p.endsWith('.css'))) {
    for (const name of collectDefinedClasses(readFileSync(file, 'utf-8'))) defined.add(name)
  }

  it('tsx で使っているクラスは、許容リストを除いてすべてどこかのCSSに定義がある', () => {
    expect(findUndefinedClasses(used, defined, UNDEFINED_CLASS_ALLOWLIST)).toEqual([])
  })

  it('許容リストの項目は、実際に未定義のままのクラスだけ(解消したら削除する)', () => {
    const stale = Object.keys(UNDEFINED_CLASS_ALLOWLIST).filter((name) => !used.has(name) || defined.has(name))
    expect(stale).toEqual([])
  })

  it('許容リストの各項目に、理由が書いてある', () => {
    const blank = Object.entries(UNDEFINED_CLASS_ALLOWLIST).filter(([, reason]) => reason.trim() === '')
    expect(blank).toEqual([])
  })
})
