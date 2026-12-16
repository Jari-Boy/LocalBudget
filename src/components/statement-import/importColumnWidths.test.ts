/**
 * importColumnWidths(明細取込の一覧の列幅の読み書き、計画Issue #417)のユニットテスト。
 * 保存値の読み込み(壊れた値・範囲外の値の扱い)、幅の丸め、保存を検証する。
 * 外部依存: なし。保存先のlocalStorageは偽物(Map)を渡す。
 */
import { describe, expect, it } from 'vitest'
import { clampImportColumnWidth, loadImportColumnWidths, saveImportColumnWidths } from './importColumnWidths'

const store = (initial?: string) => {
  const map = new Map<string, string>(initial === undefined ? [] : [['k', initial]])
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map }
}

describe('clampImportColumnWidth', () => {
  it('幅を整数に丸め、下限と上限の間に収める', () => {
    expect(clampImportColumnWidth(120.4)).toBe(120)
    expect(clampImportColumnWidth(1)).toBe(48)
    expect(clampImportColumnWidth(9999)).toBe(600)
  })
})

describe('loadImportColumnWidths', () => {
  it('保存が無ければ空', () => {
    expect(loadImportColumnWidths(store(), 'k')).toEqual({})
  })

  it('壊れたJSONや配列は空として扱う', () => {
    expect(loadImportColumnWidths(store('{x'), 'k')).toEqual({})
    expect(loadImportColumnWidths(store('[1]'), 'k')).toEqual({})
  })

  it('数でない値は捨て、範囲外の値は範囲内に収める', () => {
    expect(loadImportColumnWidths(store('{"date":120,"amount":"x","comment":5000}'), 'k')).toEqual({ date: 120, comment: 600 })
  })
})

describe('saveImportColumnWidths', () => {
  it('JSONで保存し、読み直すと同じ値になる', () => {
    const s = store()
    saveImportColumnWidths(s, 'k', { date: 130 })
    expect(loadImportColumnWidths(s, 'k')).toEqual({ date: 130 })
  })
})
