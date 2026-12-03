import { useTranslation } from 'react-i18next'
import { AboutContent } from './AboutContent'
import '../settings/SettingsScreen.css'

export interface AboutScreenProps {
  /** 設定画面へ移る(「設定へ戻る」と、バックアップのカードの「設定を開く」) */
  onOpenSettings: () => void
}

/**
 * アプリ内の「このアプリについて」画面(/about、計画Issue #334 項目4、承認済みモックアップB)。サイドナビの「設定」が
 * 強調されたまま開く(設定の一部として扱う)。入口は設定画面の末尾のカードで、サイドナビには足さない。
 * 本文はAboutContent(初回のウェルカムから開く画面と同じ)。
 */
export function AboutScreen({ onOpenSettings }: AboutScreenProps) {
  const { t } = useTranslation('about')

  return (
    <div className="settings">
      <h1 className="settings__title">{t('title')}</h1>
      <div>
        <button type="button" className="settings__button settings__button--small" onClick={onOpenSettings}>
          {t('backToSettings')}
        </button>
      </div>
      <AboutContent onOpenSettings={onOpenSettings} />
    </div>
  )
}
