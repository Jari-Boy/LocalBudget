// @vitest-environment jsdom
/**
 * 全体の枠(AppShell)とサイドナビ・領域タブのテスト(計画Issue #150)。
 * 常設の左サイドナビ(仕訳・マスタ・割勘・精算・分析、一番下に区切って設定)から1クリックで各領域へ
 * 移動でき、現在の領域が強調され、承認待ちの定期仕訳提案の件数が「仕訳」に表示されること、
 * 旧ハブ画面の入口が領域内のタブとして残ることを検証する。
 * 後半の describe は、サイドナビの折り畳み(アイコンレール、計画Issue #416)を検証する。
 * 外部依存: react-routerのMemoryRouter(DB・Repositoryには依存しない)。
 */
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { I18nextProvider } from 'react-i18next'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import i18n from '../../infrastructure/i18n/i18n'
import { useUnsavedChangesGuard } from '../common/unsaved-changes/unsavedChangesGuard'
import { AppShell } from './AppShell'

afterEach(cleanup)

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderShell(path: string, pendingProposalCount = 0) {
  render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AppShell pendingProposalCount={pendingProposalCount} />}>
            <Route path="*" element={<Where />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </I18nextProvider>,
  )
}

const nav = () => screen.getByRole('navigation', { name: 'メインメニュー' })

describe('AppShell', () => {
  it('「このアプリについて」(/about)を開いている間も、サイドナビの「設定」が強調される(計画Issue #334 項目4)', () => {
    renderShell('/about')
    expect(within(nav()).getByRole('link', { name: '設定' })).toHaveAttribute('aria-current', 'page')
  })

  it('サイドナビに仕訳・マスタ・割勘・精算・予算・分析・操作履歴・証憑・用語集・設定の順で並び、明細取込は並ばない(計画Issue #214、#339)', () => {
    renderShell('/journal/entries')
    const labels = within(nav())
      .getAllByRole('link')
      .map((a) => a.textContent)
    expect(labels).toEqual(['仕訳', 'マスタ', '割勘・精算', '予算', '分析', '操作履歴', '証憑', '用語集', '設定'])
  })

  it('「予算」はクリックすると予算画面(/budget)へ移動して強調される(計画Issue #339)', () => {
    renderShell('/journal/entries')
    fireEvent.click(within(nav()).getByRole('link', { name: '予算' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/budget')
    expect(within(nav()).getByRole('link', { name: '予算' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav()).getByRole('link', { name: '分析' })).not.toHaveAttribute('aria-current')
  })

  it('予算領域には、領域のタブ帯もタイトルも出さない(期間バーの下のタブも含めて、予算画面が自分で持つ)', () => {
    renderShell('/budget')
    expect(screen.queryByRole('navigation', { name: '領域内のタブ' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  it('「用語集」はクリックすると用語集の画面へ移動して強調される(計画Issue #177)', () => {
    renderShell('/journal/entries')
    fireEvent.click(within(nav()).getByRole('link', { name: '用語集' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/glossary')
    expect(within(nav()).getByRole('link', { name: '用語集' })).toHaveAttribute('aria-current', 'page')
  })

  it('「操作履歴」は区切り線の後ろに置き、クリックすると操作履歴画面へ移動して強調される(計画Issue #202)', () => {
    renderShell('/journal/entries')
    const history = within(nav()).getByRole('link', { name: '操作履歴' })
    expect(history.previousElementSibling).toHaveClass('app-shell__nav-separator')
    fireEvent.click(history)
    expect(screen.getByTestId('where')).toHaveTextContent('/history')
    expect(within(nav()).getByRole('link', { name: '操作履歴' })).toHaveAttribute('aria-current', 'page')
  })

  it('「設定」は一番下に置き、クリックすると設定画面へ移動して強調される(計画Issue #173)', () => {
    renderShell('/journal/entries')
    const settings = within(nav()).getByRole('link', { name: '設定' })
    fireEvent.click(settings)
    expect(screen.getByTestId('where')).toHaveTextContent('/settings')
    expect(within(nav()).getByRole('link', { name: '設定' })).toHaveAttribute('aria-current', 'page')
  })

  it('マスタ領域では左上にタイトル「マスタ」を見出しとして出し、他の領域では出さない', () => {
    renderShell('/master/accounts')
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1, name: 'マスタ' })).toBeInTheDocument()
    cleanup()
    renderShell('/journal/entries')
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument()
  })

  it('サイドナビのリンクを1回クリックすると各領域の入口画面へ移動する', () => {
    renderShell('/journal/entries')
    fireEvent.click(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/reports/analysis')
    fireEvent.click(within(nav()).getByRole('link', { name: 'マスタ' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/master/accounts')
    fireEvent.click(within(nav()).getByRole('link', { name: '割勘・精算' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/journal/splitting')
  })

  it('明細取込の画面(/journal/create/import)を開いている間は、サイドナビの「仕訳」が強調される(計画Issue #214)', () => {
    renderShell('/journal/create/import')
    expect(within(nav()).getByRole('link', { name: '仕訳' })).toHaveAttribute('aria-current', 'page')
  })

  it('現在の領域のリンクだけがaria-current="page"になる(配下の画面でも維持される)', () => {
    renderShell('/journal/splitting')
    expect(within(nav()).getByRole('link', { name: '割勘・精算' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav()).getByRole('link', { name: '仕訳' })).not.toHaveAttribute('aria-current')
  })

  it('確認待ちの提案が1件以上あるときだけ「仕訳」に件数バッジを表示する', () => {
    renderShell('/journal/entries', 3)
    expect(within(nav()).getByRole('link', { name: /仕訳/ })).toHaveTextContent('3')
    cleanup()
    renderShell('/journal/entries', 0)
    expect(within(nav()).getByRole('link', { name: '仕訳' })).toHaveTextContent(/^仕訳$/)
  })

  it('割勘・精算の領域には領域のタブ帯を出さない(割勘と精算は画面内のタブ、計画Issue #153)', () => {
    renderShell('/journal/splitting')
    expect(screen.queryByRole('navigation', { name: '領域内のタブ' })).not.toBeInTheDocument()
  })

  it('マスタ領域のタブ帯に、勘定科目・取引先・世帯メンバー・プロジェクト・精算バッチ・キーワード・明細マッピングの7つが並ぶ(定期仕訳は仕訳画面のタブへ移した、計画Issue #180)', () => {
    renderShell('/master/accounts')
    const tabs = screen.getByRole('navigation', { name: '領域内のタブ' })
    expect(within(tabs).getAllByRole('link').map((a) => a.textContent)).toEqual([
      '勘定科目',
      '取引先',
      '世帯メンバー',
      'プロジェクト',
      '精算バッチ',
      'キーワード',
      '明細マッピング',
    ])
    expect(within(tabs).getByRole('link', { name: '勘定科目' })).toHaveAttribute('aria-current', 'page')
  })

  it('仕訳領域には領域タブ帯が無い(仕訳・下書き・承認待ち・定期仕訳は画面内のタブにした)', () => {
    renderShell('/journal/entries')
    expect(screen.queryByRole('navigation', { name: '領域内のタブ' })).not.toBeInTheDocument()
  })

  it('子の画面が未保存の変更のガードを登録していると、サイドナビ・領域タブのクリックを止めて確認に回し、続行で移動する', () => {
    let proceed: (() => void) | undefined
    function Guarding() {
      const guard = useUnsavedChangesGuard()
      useEffect(() => {
        guard.register((p) => {
          proceed = p
          return true
        })
        return () => guard.register(null)
      }, [guard])
      return <Where />
    }
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/master/accounts']}>
          <Routes>
            <Route element={<AppShell pendingProposalCount={0} />}>
              <Route path="*" element={<Guarding />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    )
    fireEvent.click(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/master/accounts')
    act(() => proceed?.())
    expect(screen.getByTestId('where')).toHaveTextContent('/reports/analysis')
    // 領域内のタブ(マスタ)も同じガードを通る
    cleanup()
    proceed = undefined
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/master/accounts']}>
          <Routes>
            <Route element={<AppShell pendingProposalCount={0} />}>
              <Route path="*" element={<Guarding />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    )
    fireEvent.click(within(screen.getByRole('navigation', { name: '領域内のタブ' })).getByRole('link', { name: '取引先' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/master/accounts')
    expect(proceed).toBeDefined()
  })

  it('子ルートの画面をmain内に表示する', () => {
    renderShell('/master/projects')
    expect(within(screen.getByRole('main')).getByTestId('where')).toHaveTextContent('/master/projects')
  })
})

/**
 * サイドナビの折り畳み(アイコンレール、計画Issue #416)。折り畳んだままでも各領域へ移動でき、
 * 現在の領域・件数バッジ・未保存の確認が保たれ、開閉状態が localStorage に保存・復元されることを検証する。
 * 幅(768px未満で開閉ボタンを隠す・レール幅)はCSSなので、e2e/side-nav.spec.ts で検証する。
 */
describe('AppShell のサイドナビ折り畳み(計画Issue #416)', () => {
  beforeEach(() => localStorage.clear())

  const toggle = () => within(nav()).getByRole('button', { name: /サイドナビを(折り畳む|開く)/ })

  it('はじめは開いた状態で、開閉ボタンは「折り畳む」名で aria-expanded="true"', () => {
    renderShell('/journal/entries')
    expect(toggle()).toHaveAccessibleName('サイドナビを折り畳む')
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
    expect(nav()).not.toHaveClass('app-shell__nav--collapsed')
  })

  it('開閉ボタンを押すと折り畳み状態になり、名前は「開く」・aria-expanded="false"で、もう一度押すと戻る', () => {
    renderShell('/journal/entries')
    fireEvent.click(toggle())
    expect(nav()).toHaveClass('app-shell__nav--collapsed')
    expect(toggle()).toHaveAccessibleName('サイドナビを開く')
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(toggle())
    expect(nav()).not.toHaveClass('app-shell__nav--collapsed')
    expect(toggle()).toHaveAttribute('aria-expanded', 'true')
  })

  it('折り畳み状態は localStorage に保存され、再び描画すると折り畳みのまま復元される', () => {
    renderShell('/journal/entries')
    fireEvent.click(toggle())
    expect(localStorage.getItem('localbudget:nav-collapsed')).toBe('yes')
    cleanup()
    renderShell('/journal/entries')
    expect(nav()).toHaveClass('app-shell__nav--collapsed')
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
  })

  it('折り畳み状態でもアプリ名はDOMに残る(幅による出し分けはCSSに任せ、768px未満で保存値が折り畳みでも消えない)', () => {
    localStorage.setItem('localbudget:nav-collapsed', 'yes')
    renderShell('/journal/entries')
    expect(nav()).toHaveClass('app-shell__nav--collapsed')
    expect(within(nav()).getByText('LocalBudget')).toBeInTheDocument()
  })

  it('保存された値が不正でも開いた状態で表示される', () => {
    localStorage.setItem('localbudget:nav-collapsed', 'maybe')
    renderShell('/journal/entries')
    expect(nav()).not.toHaveClass('app-shell__nav--collapsed')
  })

  it('開いた状態でも折り畳んだ状態でも、9領域すべてのリンクにアイコン(読み上げ対象外)がある', () => {
    renderShell('/journal/entries')
    const check = () => {
      const links = within(nav()).getAllByRole('link')
      expect(links).toHaveLength(9)
      for (const link of links) {
        const icon = link.querySelector('svg')
        expect(icon).not.toBeNull()
        expect(icon).toHaveAttribute('aria-hidden', 'true')
      }
    }
    check()
    fireEvent.click(toggle())
    check()
  })

  it('折り畳み中も、リンクの名前は領域名のままで、クリックで移動でき、現在の領域が aria-current で分かる', () => {
    renderShell('/journal/entries')
    fireEvent.click(toggle())
    expect(within(nav()).getByRole('link', { name: '仕訳' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/reports/analysis')
    expect(within(nav()).getByRole('link', { name: '分析' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav()).getByRole('link', { name: '仕訳' })).not.toHaveAttribute('aria-current')
  })

  it('折り畳み中も「仕訳」の確認待ち件数バッジが残る', () => {
    renderShell('/journal/entries', 3)
    fireEvent.click(toggle())
    expect(within(nav()).getByRole('link', { name: /仕訳/ })).toHaveTextContent('3')
  })

  it('折り畳み中は、リンクにフォーカスを当てると領域名の吹き出しが出て、外すと消える', () => {
    renderShell('/journal/entries')
    fireEvent.click(toggle())
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    fireEvent.focus(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('分析')
    fireEvent.blur(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('折り畳み中は、ホバーでも領域名の吹き出しが出て、離れると消える', () => {
    renderShell('/journal/entries')
    fireEvent.click(toggle())
    fireEvent.mouseEnter(within(nav()).getByRole('link', { name: '用語集' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('用語集')
    fireEvent.mouseLeave(within(nav()).getByRole('link', { name: '用語集' }))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('開いた状態では吹き出しを出さない(領域名がすでに見えているため)', () => {
    renderShell('/journal/entries')
    fireEvent.focus(within(nav()).getByRole('link', { name: '分析' }))
    fireEvent.mouseEnter(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('折り畳み中のアイコンをクリックしても、未保存の変更のガードが働いて確認に回る', () => {
    let proceed: (() => void) | undefined
    function Guarding() {
      const guard = useUnsavedChangesGuard()
      useEffect(() => {
        guard.register((p) => {
          proceed = p
          return true
        })
        return () => guard.register(null)
      }, [guard])
      return <Where />
    }
    render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={['/master/accounts']}>
          <Routes>
            <Route element={<AppShell pendingProposalCount={0} />}>
              <Route path="*" element={<Guarding />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </I18nextProvider>,
    )
    fireEvent.click(toggle())
    fireEvent.click(within(nav()).getByRole('link', { name: '分析' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/master/accounts')
    act(() => proceed?.())
    expect(screen.getByTestId('where')).toHaveTextContent('/reports/analysis')
  })
})
