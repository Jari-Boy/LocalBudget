// @vitest-environment jsdom
/**
 * PeriodNavigator・PeriodUnitSwitch(月・年の期間を◀▶と選択欄で動かす共用部品、計画Issue #339 フェーズC)の
 * コンポーネントテスト。分析画面の条件バーと、予算の領域(予算設定・予実比較)で共用する。
 * 検証すること: (1)◀▶・選択欄・今月/今年が対応するコールバックを呼ぶ、(2)上限(maxAnchor)があると上限で▶が
 * 押せなくなり、上限が無い(null)と先の月へも進める、(3)今月・今年の月・年にいるときは「今月」「今年」が押せない、
 * (4)年単位は年の一覧と「今年」、(5)単位の切り替えが押された単位を通知する。
 * 外部依存: i18next(日本語の文言)のみ。DBには依存しない。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../../infrastructure/i18n/i18n'
import { PeriodNavigator, PeriodUnitSwitch, type PeriodNavigatorProps } from './PeriodNavigator'

afterEach(cleanup)

const MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09']

function renderNavigator(props: Partial<PeriodNavigatorProps> = {}) {
  const handlers = { onShift: vi.fn(), onAnchorPick: vi.fn(), onToday: vi.fn() }
  render(
    <I18nextProvider i18n={i18n}>
      <PeriodNavigator
        unit="month"
        anchor={{ year: 2026, month: 7 }}
        monthOptions={MONTHS}
        todayAnchor={{ year: 2026, month: 6 }}
        maxAnchor={{ year: 2026, month: 7 }}
        {...handlers}
        {...props}
      />
    </I18nextProvider>,
  )
  return handlers
}

describe('PeriodNavigator', () => {
  it('現在の月を選択欄に出し、◀で前へ、今月で今日の月へ戻すコールバックを呼ぶ', () => {
    const handlers = renderNavigator()
    expect(screen.getByRole('button', { name: /期間/ })).toHaveTextContent('2026年7月')
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(handlers.onShift).toHaveBeenCalledWith(-1)
    fireEvent.click(screen.getByRole('button', { name: '今月' }))
    expect(handlers.onToday).toHaveBeenCalled()
  })

  it('上限の月にいるときは▶が押せない', () => {
    renderNavigator()
    expect(screen.getByRole('button', { name: '次へ' })).toBeDisabled()
  })

  it('上限が無い(maxAnchorがnull)ときは、▶で先の月へも進める', () => {
    const handlers = renderNavigator({ maxAnchor: null })
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(handlers.onShift).toHaveBeenCalledWith(1)
  })

  it('選択欄から月を選ぶと、その年月を通知する', () => {
    const handlers = renderNavigator({ maxAnchor: null })
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年9月' }))
    expect(handlers.onAnchorPick).toHaveBeenCalledWith({ year: 2026, month: 9 })
  })

  it('上限があるときは、上限より先の月を選択欄に出さない', () => {
    renderNavigator()
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: '2026年8月' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '2026年7月' })).toBeInTheDocument()
  })

  it('今日の月にいるときは「今月」が押せない', () => {
    renderNavigator({ anchor: { year: 2026, month: 6 } })
    expect(screen.getByRole('button', { name: '今月' })).toBeDisabled()
  })

  it('年単位は年の一覧と「今年」を出し、年を選ぶとその年を通知する', () => {
    const handlers = renderNavigator({
      unit: 'year',
      monthOptions: ['2025-12', '2026-01', '2026-12'],
      todayAnchor: { year: 2026, month: 6 },
      maxAnchor: { year: 2026, month: 7 },
      anchor: { year: 2026, month: 7 },
    })
    expect(screen.getByRole('button', { name: '今年' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2025年' }))
    expect(handlers.onAnchorPick).toHaveBeenCalledWith({ year: 2025, month: 7 })
  })
})

describe('PeriodNavigator: 指定なし(計画Issue #403。仕訳の絞り込みの期間は、初期は全期間)', () => {
  it('単位が無い(null)ときは選択欄に「指定なし」を出し、◀▶は押せず、「今月」は押せる', () => {
    const handlers = renderNavigator({ unit: null, maxAnchor: null })
    expect(screen.getByRole('button', { name: /期間/ })).toHaveTextContent('指定なし')
    expect(screen.getByRole('button', { name: '前へ' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '次へ' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '今月' }))
    expect(handlers.onToday).toHaveBeenCalled()
  })

  it('単位が無いときの選択欄は月の一覧で、月を選ぶとその年月を通知する', () => {
    const handlers = renderNavigator({ unit: null, maxAnchor: null })
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    // 選んでいる月が無いので、年のグループは閉じている。年を開いてから月を選ぶ
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^2026年$/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年9月' }))
    expect(handlers.onAnchorPick).toHaveBeenCalledWith({ year: 2026, month: 9 })
  })

  it('onClearを渡すと、選択欄の先頭に「指定なし」を出し、選ぶとonClearを呼ぶ', () => {
    const onClear = vi.fn()
    renderNavigator({ maxAnchor: null, onClear })
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '指定なし' }))
    expect(onClear).toHaveBeenCalled()
  })

  it('onClearを渡さないとき(分析・予算)は、「指定なし」の項目を出さない', () => {
    renderNavigator({ maxAnchor: null })
    fireEvent.click(screen.getByRole('button', { name: /期間/ }))
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: '指定なし' })).not.toBeInTheDocument()
  })
})

describe('PeriodUnitSwitch', () => {
  it('単位が無い(null)ときは、どちらの単位も押された状態にならず、押すとその単位を通知する', () => {
    const onChange = vi.fn()
    render(
      <I18nextProvider i18n={i18n}>
        <PeriodUnitSwitch unit={null} onChange={onChange} />
      </I18nextProvider>,
    )
    expect(screen.getByRole('button', { name: '月' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByRole('button', { name: '年' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: '月' }))
    expect(onChange).toHaveBeenCalledWith('month')
  })

  it('現在の単位を押された状態で示し、別の単位を押すとその単位を通知する', () => {
    const onChange = vi.fn()
    render(
      <I18nextProvider i18n={i18n}>
        <PeriodUnitSwitch unit="month" onChange={onChange} />
      </I18nextProvider>,
    )
    expect(screen.getByRole('button', { name: '月' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '年' })).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(screen.getByRole('button', { name: '年' }))
    expect(onChange).toHaveBeenCalledWith('year')
  })

  it('disabledのときは単位を切り替えられない', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <PeriodUnitSwitch unit="month" disabled onChange={() => {}} />
      </I18nextProvider>,
    )
    expect(screen.getByRole('button', { name: '年' })).toBeDisabled()
  })
})
