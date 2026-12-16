import { Fragment, useState, type CSSProperties, type SyntheticEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet, useLocation } from 'react-router'
import { useElementHeight } from '../common/sticky/useElementHeight'
import { GuardedLink, UnsavedChangesGuardProvider } from '../common/unsaved-changes/unsavedChangesGuard'
import { AREAS, findActiveTab, findArea } from './areas'
import { AreaIcon, ToggleIcon } from './AreaIcon'
import { loadNavCollapsed, saveNavCollapsed } from './navCollapsedSetting'
import './AppShell.css'
import './sticky-side-panel.css'

export interface AppShellProps {
  /** 承認待ちの定期仕訳提案の件数。1件以上のとき「仕訳」に表示する。 */
  pendingProposalCount: number
}

/**
 * 全体の枠(計画Issue #150)。常設の左サイドナビと、領域内のタブ帯、子ルートの表示領域を持つ。
 * ホーム画面と中継(ハブ)画面をなくし、各領域へ1クリックで移動できるようにする。設定(計画Issue #173)は
 * 区切り線の後ろ、サイドナビの一番下に置く。
 * 現在の領域は配下の画面(詳細・フォーム等)でも強調したままにするため、Linkの
 * 既定の一致判定ではなくareas.tsのprefixesで判定する。
 * 768px以上ではサイドナビを幅の狭いアイコンレールに折り畳める(計画Issue #416)。開閉状態はlocalStorageに保存する。
 * 画面が未保存の変更を持つときの確認は、移動のリンク(GuardedLink)が通す(HashRouterはuseBlockerを使えない)。
 */
export function AppShell({ pendingProposalCount }: AppShellProps) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const currentArea = findArea(pathname)
  const activeTab = currentArea ? findActiveTab(currentArea, pathname) : undefined
  /** 上部に固定する領域内のタブと、その高さ。右の詳細パネルの追従位置に使う(固定したタブに覆われて見切れないように、計画Issue #266) */
  const [tabsElement, setTabsElement] = useState<HTMLElement | null>(null)
  const tabsHeight = useElementHeight(tabsElement)
  /** 折り畳んでアイコンレールにしているか(768px以上のときだけ効く。保存値は再訪時に復元する、計画Issue #416) */
  const [collapsed, setCollapsed] = useState(loadNavCollapsed)
  /** 折り畳み中に、ホバー・フォーカスしている領域の名前の吹き出し(画面座標。navのスクロール領域に切られないよう fixed で出す) */
  const [tip, setTip] = useState<{ label: string; top: number; left: number } | null>(null)

  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    saveNavCollapsed(next)
    setTip(null)
  }
  const showTip = (label: string) => (event: SyntheticEvent<HTMLElement>) => {
    if (!collapsed) return
    const rect = event.currentTarget.getBoundingClientRect()
    setTip({ label, top: rect.top + rect.height / 2, left: rect.right + 10 })
  }
  const hideTip = () => setTip(null)

  return (
    <UnsavedChangesGuardProvider>
      <div className="app-shell">
        <nav
          className={`app-shell__nav${collapsed ? ' app-shell__nav--collapsed' : ''}`}
          aria-label={t('nav.mainMenu')}
        >
          <div className="app-shell__nav-head">
            {/* 折り畳み中の非表示は768px以上のときだけ(CSS)。ここで外すと、狭い画面でアプリ名が消え、開閉ボタンも無く戻せない */}
            <div className="app-shell__brand">{t('appName')}</div>
            <button
              type="button"
              className="app-shell__nav-toggle"
              aria-expanded={!collapsed}
              aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
              onClick={toggleCollapsed}
            >
              <ToggleIcon collapsed={collapsed} />
            </button>
          </div>
          {AREAS.map((area) => {
            const isCurrent = currentArea?.key === area.key
            const badge = area.key === 'journal' && pendingProposalCount > 0 ? pendingProposalCount : null
            const label = t(`nav.${area.key}`)
            return (
              <Fragment key={area.key}>
                {area.separated && <div className="app-shell__nav-separator" aria-hidden="true" />}
                <GuardedLink
                  to={area.to}
                  className={`app-shell__nav-item${isCurrent ? ' app-shell__nav-item--current' : ''}`}
                  aria-current={isCurrent ? 'page' : undefined}
                  onMouseEnter={showTip(label)}
                  onMouseLeave={hideTip}
                  onFocus={showTip(label)}
                  onBlur={hideTip}
                >
                  <AreaIcon area={area.key} />
                  <span className="app-shell__nav-label">{label}</span>
                  {badge !== null && (
                    <span className="app-shell__badge" title={t('nav.pendingProposals', { count: badge })}>
                      {badge}
                    </span>
                  )}
                </GuardedLink>
              </Fragment>
            )
          })}
        </nav>
        {collapsed && tip && (
          <div role="tooltip" className="app-shell__tip" style={{ top: tip.top, left: tip.left }}>
            {tip.label}
          </div>
        )}
        <main className="app-shell__main" style={{ '--sticky-head-h': `calc(${tabsHeight}px + var(--sticky-banner-h, 0px))` } as CSSProperties}>
          {/* 他の領域は各画面が見出しを持つ。マスタ・予算はタブごとの画面なので、枠がタイトルを出す */}
          {currentArea?.showTitle && <h1 className="app-shell__title">{t(`nav.${currentArea.key}`)}</h1>}
          {currentArea && currentArea.tabs.length > 0 && (
            <nav className="app-shell__tabs" aria-label={t('nav.areaTabs')} ref={setTabsElement}>
              {currentArea.tabs.map((tab) => (
                <GuardedLink
                  key={tab.to}
                  to={tab.to}
                  className={`app-shell__tab${tab === activeTab ? ' app-shell__tab--current' : ''}`}
                  aria-current={tab === activeTab ? 'page' : undefined}
                >
                  {t(`nav.tab.${tab.labelKey}`)}
                </GuardedLink>
              ))}
            </nav>
          )}
          <Outlet />
        </main>
      </div>
    </UnsavedChangesGuardProvider>
  )
}
