// @vitest-environment jsdom
/**
 * PeriodSelector(仕訳の絞り込み・明細取込の絞り込みの期間欄、計画Issue #403)のコンポーネントテスト。
 * 条件の値は開始日・終了日(dateFrom/dateTo、空文字は指定なし)のままで、画面は分析画面と同じ「単位 月|年・◀ 選択欄 ▶・今月/今年・
 * 期間を指定」で操作する。今日は 2026-12-14 に固定する(Dateだけ偽装)。
 * 検証すること: (1)指定なしの初期表示と、そこから単位・今月・選択欄で指定を始められる、(2)月・年の単位で◀▶・単位の切り替えが
 * 開始日・終了日を通知し、◀▶に上限が無い、(3)選択欄の「指定なし」で全期間に戻る、(4)「期間を指定」で開始〜終了を入力でき、
 * 閉じると開始の月の1か月に戻る、(5)任意の範囲で開いたときの表示(1か月→月、1年→年、複数月→月で指定、月の途中→日付で指定)、
 * (6)外部から条件がクリアされたら指定なしに戻る。外部依存: i18next(日本語の文言)のみ。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../../infrastructure/i18n/i18n'
import { PeriodSelector } from './PeriodSelector'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 14, 12, 0, 0))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const DATES = ['2026-10-05', '2026-12-01']

function renderSelector(from = '', to = '') {
  const onChange = vi.fn()
  const view = render(
    <I18nextProvider i18n={i18n}>
      <PeriodSelector from={from} to={to} dates={DATES} onChange={onChange} />
    </I18nextProvider>,
  )
  return { onChange, ...view }
}

/** 値を持ち、onChangeで更新する(条件の状態を呼び出し側が持つ形) */
function Harness({ initialFrom = '', initialTo = '', onChange }: { initialFrom?: string; initialTo?: string; onChange?: (from: string, to: string) => void }) {
  const [range, setRange] = useState({ from: initialFrom, to: initialTo })
  return (
    <I18nextProvider i18n={i18n}>
      <PeriodSelector
        from={range.from}
        to={range.to}
        dates={DATES}
        onChange={(from, to) => {
          setRange({ from, to })
          onChange?.(from, to)
        }}
      />
      <button type="button" onClick={() => setRange({ from: '', to: '' })}>
        外からクリア
      </button>
    </I18nextProvider>
  )
}

const picker = () => screen.getByRole('button', { name: /^期間:/ })
const unit = (name: '月' | '年') => screen.getByRole('button', { name })
const toggle = () => screen.getByRole('button', { name: /期間を指定/ })

describe('PeriodSelector: 指定なし(初期)', () => {
  it('単位はどちらも押された状態にならず、選択欄は「指定なし」、◀▶は押せず、「今月」は押せる', () => {
    renderSelector()
    expect(unit('月')).toHaveAttribute('aria-pressed', 'false')
    expect(unit('年')).toHaveAttribute('aria-pressed', 'false')
    expect(picker()).toHaveTextContent('指定なし')
    expect(screen.getByRole('button', { name: '前へ' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '次へ' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '今月' })).toBeEnabled()
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  })

  it('「今月」を押すと、今月の月初〜月末を通知する', () => {
    const { onChange } = renderSelector()
    fireEvent.click(screen.getByRole('button', { name: '今月' }))
    expect(onChange).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
  })

  it('単位の「月」を押すと今月、「年」を押すと今年の範囲を通知する', () => {
    const { onChange } = renderSelector()
    fireEvent.click(unit('月'))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-01', '2026-12-31')
    fireEvent.click(unit('年'))
    expect(onChange).toHaveBeenLastCalledWith('2026-01-01', '2026-12-31')
  })

  it('選択欄から月を選ぶと、その月の月初〜月末を通知する', () => {
    const { onChange } = renderSelector()
    fireEvent.click(picker())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^2026年$/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年10月' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '2026-10-31')
  })
})

describe('PeriodSelector: 月・年の単位', () => {
  it('1か月の範囲は月単位で押された状態になり、選択欄にその年月を出す', () => {
    renderSelector('2026-12-01', '2026-12-31')
    expect(unit('月')).toHaveAttribute('aria-pressed', 'true')
    expect(picker()).toHaveTextContent('2026年12月')
  })

  it('◀▶で1か月ずつ動かし、▶に上限は無い(今日より先の月へも進める)', () => {
    const { onChange } = renderSelector('2026-12-01', '2026-12-31')
    expect(screen.getByRole('button', { name: '次へ' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '前へ' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-11-01', '2026-11-30')
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(onChange).toHaveBeenLastCalledWith('2027-01-01', '2027-01-31')
  })

  it('今月を見ているときは「今月」が押せない', () => {
    renderSelector('2026-12-01', '2026-12-31')
    expect(screen.getByRole('button', { name: '今月' })).toBeDisabled()
  })

  it('1月1日〜12月31日は年単位で押された状態になり、「今年」と年の選択欄を出す。◀▶は1年ずつ', () => {
    const { onChange } = renderSelector('2025-01-01', '2025-12-31')
    expect(unit('年')).toHaveAttribute('aria-pressed', 'true')
    expect(picker()).toHaveTextContent('2025年')
    expect(screen.getByRole('button', { name: '今年' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '次へ' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-01-01', '2026-12-31')
  })

  it('月から年へ切り替えると、その年の1年分を通知する', () => {
    const { onChange } = renderSelector('2026-10-01', '2026-10-31')
    fireEvent.click(unit('年'))
    expect(onChange).toHaveBeenCalledWith('2026-01-01', '2026-12-31')
  })

  it('年から月へ切り替えると、今年なら今月、それ以外の年なら1月を通知する', () => {
    const current = renderSelector('2026-01-01', '2026-12-31')
    fireEvent.click(unit('月'))
    expect(current.onChange).toHaveBeenCalledWith('2026-12-01', '2026-12-31')
    cleanup()
    const past = renderSelector('2025-01-01', '2025-12-31')
    fireEvent.click(unit('月'))
    expect(past.onChange).toHaveBeenCalledWith('2025-01-01', '2025-01-31')
  })

  it('選択欄の先頭の「指定なし」を選ぶと、開始日・終了日を空にして通知する', () => {
    const { onChange } = renderSelector('2026-12-01', '2026-12-31')
    fireEvent.click(picker())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '指定なし' }))
    expect(onChange).toHaveBeenCalledWith('', '')
  })
})

describe('PeriodSelector: 期間を指定', () => {
  it('開くと、◀▶の代わりに開始〜終了の入力を出し、単位は押せなくなる(範囲はそのまま)', () => {
    const { onChange } = renderSelector('2026-12-01', '2026-12-31')
    fireEvent.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^開始:/ })).toHaveTextContent('2026年12月')
    expect(screen.getByRole('button', { name: /^終了:/ })).toHaveTextContent('2026年12月')
    expect(screen.queryByRole('button', { name: '前へ' })).not.toBeInTheDocument()
    expect(unit('月')).toBeDisabled()
    expect(unit('年')).toBeDisabled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('終了のラベルは「終了」(分析画面の「BSの基準月」は付けない)', () => {
    renderSelector('2026-10-01', '2026-12-31')
    expect(screen.getByRole('button', { name: /^終了:/ })).toBeInTheDocument()
    expect(screen.queryByText(/BSの基準/)).not.toBeInTheDocument()
  })

  it('指定なしから開くと、開始・終了は「指定なし」で、片側だけでも指定できる', () => {
    const { onChange } = renderSelector()
    fireEvent.click(toggle())
    expect(screen.getByRole('button', { name: /^開始:/ })).toHaveTextContent('指定なし')
    fireEvent.click(screen.getByRole('button', { name: /^開始:/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^2026年$/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年10月' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '')
  })

  it('月で選んだ終了は、その月の末日になる', () => {
    const { onChange } = renderSelector('2026-10-01', '2026-10-31')
    fireEvent.click(toggle())
    fireEvent.click(screen.getByRole('button', { name: /^終了:/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2026年12月' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '2026-12-31')
  })

  it('「日付で指定」にすると日付入力になり、日付を入れるとその日付を通知する', () => {
    const { onChange } = renderSelector('2026-10-01', '2026-10-31')
    fireEvent.click(toggle())
    fireEvent.click(screen.getByRole('checkbox', { name: '日付で指定' }))
    expect(screen.getByLabelText('開始')).toHaveAttribute('type', 'date')
    fireEvent.change(screen.getByLabelText('終了'), { target: { value: '2026-10-20' } })
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '2026-10-20')
  })

  it('日付で指定から月へ戻すと、含まれる月の月初〜月末に広げて通知する', () => {
    const { onChange } = renderSelector('2026-10-05', '2026-10-20')
    expect(screen.getByRole('checkbox', { name: '日付で指定' })).toBeChecked()
    fireEvent.click(screen.getByRole('checkbox', { name: '日付で指定' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '2026-10-31')
  })

  it('閉じると、開始の月の1か月に戻して通知する(◀▶の表示に戻る)', () => {
    const { onChange } = renderSelector('2026-10-01', '2026-12-31')
    fireEvent.click(toggle())
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(toggle())
    expect(onChange).toHaveBeenCalledWith('2026-10-01', '2026-10-31')
  })

  it('指定なしのまま開いて閉じても、何も通知しない', () => {
    const { onChange } = renderSelector()
    fireEvent.click(toggle())
    fireEvent.click(toggle())
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('PeriodSelector: 任意の範囲で開いたときの表示(分析画面からの引き継ぎなど)', () => {
  it('複数月にまたがる月初〜月末の範囲は、「期間を指定」を開き、月で指定にする', () => {
    renderSelector('2026-10-01', '2026-12-31')
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('checkbox', { name: '日付で指定' })).not.toBeChecked()
  })

  it('月の途中の日付が入った範囲は、「期間を指定」を開き、日付で指定にして日付を見せる', () => {
    renderSelector('2026-12-05', '2026-12-20')
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('checkbox', { name: '日付で指定' })).toBeChecked()
    expect(screen.getByLabelText('開始')).toHaveValue('2026-12-05')
    expect(screen.getByLabelText('終了')).toHaveValue('2026-12-20')
  })
})

describe('PeriodSelector: 外から条件が変わったとき', () => {
  it('開いている「期間を指定」の範囲が外からクリアされたら、指定なしに戻り、◀▶の表示になる', () => {
    render(<Harness initialFrom="2026-10-01" initialTo="2026-12-31" />)
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(screen.getByRole('button', { name: '外からクリア' }))
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(picker()).toHaveTextContent('指定なし')
  })

  it('開始・終了を自分で空にしても(指定なしを選んでも)、「期間を指定」は開いたまま', () => {
    render(<Harness initialFrom="2026-10-01" initialTo="" />)
    fireEvent.click(screen.getByRole('button', { name: /^開始:/ }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '指定なし' }))
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
  })
})
