// @vitest-environment jsdom
/**
 * PeriodCustomRange・PeriodCustomToggle(「期間を指定」の開始〜終了の入力とその開閉ボタン、計画Issue #403)の
 * コンポーネントテスト。分析画面の条件バーと、仕訳・明細取込の絞り込みで共用する。
 * 検証すること: (1)月モードは月の選択欄2つ、日付モードは日付入力2つを出す、(2)入力を変えると変更した値だけを通知する、
 * (3)「日付で指定」のチェックでモードの切替を通知する、(4)終了のラベルは呼び出し側が決める(分析は「BSの基準月」つき)、
 * (5)開閉ボタンは開いている状態を aria-expanded で示し、押すと通知する。
 * 外部依存: i18next(日本語の文言)のみ。DBには依存しない。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildMonthCategories } from '../period-range/periodRangeModel'
import { PeriodCustomRange, PeriodCustomToggle, type PeriodCustomRangeProps } from './PeriodCustomRange'

afterEach(cleanup)

function renderRange(props: Partial<PeriodCustomRangeProps> = {}) {
  const handlers = { onChange: vi.fn(), onModeChange: vi.fn() }
  render(
    <PeriodCustomRange
      mode="month"
      fromMonth="2026-10"
      toMonth="2026-12"
      fromDate="2026-10-01"
      toDate="2026-12-31"
      monthCategories={buildMonthCategories(['2026-12', '2026-11', '2026-10', '2026-09'])}
      startLabel="開始"
      endMonthLabel="終了"
      endDateLabel="終了日"
      byDateLabel="日付で指定"
      idPrefix="test-period"
      {...handlers}
      {...props}
    />,
  )
  return handlers
}

describe('PeriodCustomRange', () => {
  it('月モードは開始・終了の月の選択欄を出し、日付入力は出さない', () => {
    renderRange()
    expect(screen.getByRole('button', { name: /^開始:/ })).toHaveTextContent('2026年10月')
    expect(screen.getByRole('button', { name: /^終了:/ })).toHaveTextContent('2026年12月')
    expect(screen.queryByLabelText('開始', { selector: 'input' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '日付で指定' })).not.toBeChecked()
  })

  it('月の選択欄で開始の月を選ぶと、開始の月だけを通知する', () => {
    const handlers = renderRange()
    fireEvent.click(screen.getByRole('button', { name: /^開始:/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年9月' }))
    expect(handlers.onChange).toHaveBeenCalledWith({ fromMonth: '2026-09' })
  })

  it('日付モードは日付入力を出し、入力した側の日付だけを通知する。終了のラベルは終了日になる', () => {
    const handlers = renderRange({ mode: 'date' })
    expect(screen.getByLabelText('開始')).toHaveAttribute('type', 'date')
    fireEvent.change(screen.getByLabelText('終了日'), { target: { value: '2026-12-20' } })
    expect(handlers.onChange).toHaveBeenCalledWith({ toDate: '2026-12-20' })
    expect(screen.getByRole('checkbox', { name: '日付で指定' })).toBeChecked()
  })

  it('「日付で指定」のチェックを切り替えると、切り替え先のモードを通知する', () => {
    const handlers = renderRange()
    fireEvent.click(screen.getByRole('checkbox', { name: '日付で指定' }))
    expect(handlers.onModeChange).toHaveBeenCalledWith('date')
  })

  it('emptyLabelを渡すと、月の選択欄の先頭に「指定なし」を出し、選ぶと空の月を通知する(片側だけの指定)', () => {
    const handlers = renderRange({ emptyLabel: '指定なし' })
    fireEvent.click(screen.getByRole('button', { name: /^終了:/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '指定なし' }))
    expect(handlers.onChange).toHaveBeenCalledWith({ toMonth: '' })
  })
})

describe('PeriodCustomToggle', () => {
  it('閉じているときは ▸、開いているときは ▾ を付け、aria-expanded で状態を示す', () => {
    const { rerender } = render(<PeriodCustomToggle open={false} label="期間を指定" onToggle={() => {}} />)
    expect(screen.getByRole('button', { name: /期間を指定/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: /期間を指定/ })).toHaveTextContent('▸')
    rerender(<PeriodCustomToggle open label="期間を指定" onToggle={() => {}} />)
    expect(screen.getByRole('button', { name: /期間を指定/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /期間を指定/ })).toHaveTextContent('▾')
  })

  it('押すと開閉を通知する', () => {
    const onToggle = vi.fn()
    render(<PeriodCustomToggle open={false} label="期間を指定" onToggle={onToggle} />)
    fireEvent.click(screen.getByRole('button', { name: /期間を指定/ }))
    expect(onToggle).toHaveBeenCalled()
  })
})
