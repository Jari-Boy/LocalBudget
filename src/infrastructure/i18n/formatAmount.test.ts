/**
 * 通貨記号を付けない金額・割合の表記(formatAmount・withTriangle、計画Issue #339)のユニットテスト。
 * 金額は桁区切りの数字だけにし、マイナスは「-」でなく「△」で表すこと(−0は「0」)を検証する。外部依存なし。
 */
import { describe, expect, test } from 'vitest'
import { formatAmount, withTriangle } from './formatAmount'

describe('formatAmount', () => {
  test('通貨記号を付けず、桁区切りの数字にする', () => {
    expect(formatAmount(1234567)).toBe('1,234,567')
    expect(formatAmount(600)).toBe('600')
    expect(formatAmount(0)).toBe('0')
  })

  test('マイナスは「△」を付け、「-」は使わない', () => {
    expect(formatAmount(-1200)).toBe('△1,200')
  })

  test('-0は「0」と表示する', () => {
    expect(formatAmount(-0)).toBe('0')
  })
})

describe('withTriangle', () => {
  test('マイナスの値には「△」を付け、整形には絶対値を渡す', () => {
    expect(withTriangle(-12, (abs) => `${abs}%`)).toBe('△12%')
    expect(withTriangle(12, (abs) => `${abs}%`)).toBe('12%')
  })
})
