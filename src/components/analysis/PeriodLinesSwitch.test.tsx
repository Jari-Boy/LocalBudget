// @vitest-environment jsdom
/**
 * PeriodLinesSwitch(分析の仕訳行ダイアログの「当期｜比較期」の切替、計画Issue #409)のコンポーネントテスト。
 * 承認済みモックアップどおり、「当期」「比較期」の語は出さず、期間名だけのボタン2つ(左が当期、右が比較期)を並べる。
 * 検証すること: (1)2つの期間名をボタンで出し、選択中の側だけ aria-pressed が真、(2)押した側を通知する。
 * 外部依存: i18next(日本語の文言)のみ。DBには依存しない。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import i18n from '../../infrastructure/i18n/i18n'
import { PeriodLinesSwitch } from './PeriodLinesSwitch'

afterEach(cleanup)

function renderSwitch(value: 'current' | 'compare', onChange = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <PeriodLinesSwitch currentLabel="2026年7月" compareLabel="2026年6月" value={value} onChange={onChange} />
    </I18nextProvider>,
  )
  return onChange
}

describe('PeriodLinesSwitch', () => {
  it('当期と比較期の期間名をボタンで並べ、選択中の側だけ押された状態にする', () => {
    renderSwitch('current')
    const group = screen.getByRole('group', { name: '表示する期間' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['2026年7月', '2026年6月'])
    expect(within(group).getByRole('button', { name: '2026年7月' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: '2026年6月' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('押した側(current / compare)をコールバックで通知する', () => {
    const onChange = renderSwitch('current')
    fireEvent.click(screen.getByRole('button', { name: '2026年6月' }))
    expect(onChange).toHaveBeenCalledWith('compare')
    fireEvent.click(screen.getByRole('button', { name: '2026年7月' }))
    expect(onChange).toHaveBeenCalledWith('current')
  })
})
