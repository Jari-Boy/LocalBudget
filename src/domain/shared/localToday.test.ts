/**
 * localToday(端末の現地時刻の「今日」を YYYY-MM-DD で返す共通関数、計画Issue #347)のユニットテスト。
 * 日付の境目(0時台・23時台・月初・元日)を検証する。DB・画面に依存しない。
 * 日時は現地時刻の成分(年・月・日・時)で組み立てるので、実行環境のタイムゾーンに依存しない。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localToday } from './localToday'

describe('localToday', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('現地時刻の0時台でも、その日の日付を返す(UTCだと前日になる時間帯)', () => {
    expect(localToday(new Date(2026, 5, 15, 0, 30))).toBe('2026-06-15')
    expect(localToday(new Date(2026, 5, 15, 8, 59))).toBe('2026-06-15')
  })

  it('現地時刻の23時台でも、その日の日付を返す(UTCだと翌日になる時間帯)', () => {
    expect(localToday(new Date(2026, 5, 15, 23, 59))).toBe('2026-06-15')
  })

  it('月初の朝は、前の月ではなくその月の1日を返す', () => {
    expect(localToday(new Date(2026, 6, 1, 0, 5))).toBe('2026-07-01')
  })

  it('元日の朝は、前の年ではなくその年の1月1日を返す', () => {
    expect(localToday(new Date(2027, 0, 1, 3, 0))).toBe('2027-01-01')
  })

  it('月・日が1桁のときは0埋めする', () => {
    expect(localToday(new Date(2026, 2, 4, 12, 0))).toBe('2026-03-04')
  })

  it('引数を省略すると現在の時刻を使う', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 31, 9, 0))
    expect(localToday()).toBe('2026-12-31')
  })
})
