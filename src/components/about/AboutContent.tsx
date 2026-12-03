import { useTranslation } from 'react-i18next'
import '../settings/SettingsScreen.css'
import './AboutContent.css'

/** 連絡先(GitHubのリポジトリのIssues)。個人のメールアドレスなどは載せない */
const ISSUES_URL = 'https://github.com/Jari-Boy/LocalBudget/issues'

export interface AboutContentProps {
  /** 設定画面を開く。渡したときだけ、バックアップのカードに「設定を開く」を出す(初回の画面には設定が無いため渡さない) */
  onOpenSettings?: () => void
}

/**
 * 「このアプリについて」の本文(計画Issue #334 項目4、承認済みモックアップB)。プライバシー・免責・バックアップの取り方・
 * ライセンスと連絡先の4つのカードを並べる。アプリ内の画面(AboutScreen)と、初回のウェルカムから開く画面の両方で同じ本文を使う。
 * 文言はabout.json。「外部送信なし」だけでは不正確なので、配信元のアクセス記録と、Google検索で摘要が送られる条件も書く。
 * 見た目は設定画面のカード(settings__card)と同じ。
 */
export function AboutContent({ onOpenSettings }: AboutContentProps) {
  const { t } = useTranslation('about')

  return (
    <div className="about">
      <section className="settings__card" aria-labelledby="about-privacy-heading">
        <h2 id="about-privacy-heading" className="settings__card-title">
          {t('privacy.heading')}
        </h2>
        {(['local', 'hosting', 'webSearch'] as const).map((key) => (
          <div key={key} className="about__item">
            <div className="settings__strong">{t(`privacy.${key}.title`)}</div>
            <div className="settings__hint">{t(`privacy.${key}.body`)}</div>
          </div>
        ))}
      </section>

      <section className="settings__card" aria-labelledby="about-disclaimer-heading">
        <h2 id="about-disclaimer-heading" className="settings__card-title">
          {t('disclaimer.heading')}
        </h2>
        {(['loss', 'liability'] as const).map((key) => (
          <div key={key} className="about__item">
            <div className="settings__strong">{t(`disclaimer.${key}.title`)}</div>
            <div className="settings__hint">{t(`disclaimer.${key}.body`)}</div>
          </div>
        ))}
      </section>

      <section className="settings__card" aria-labelledby="about-backup-heading">
        <h2 id="about-backup-heading" className="settings__card-title">
          {t('backup.heading')}
        </h2>
        <div className="about__item">
          <div className="settings__hint">
            <b className="settings__warning">{t('backup.warning')}</b>
            {'\n'}
            {t('backup.body')}
          </div>
        </div>
        {onOpenSettings && (
          <div className="settings__row">
            <div className="settings__row-text">
              <div className="settings__hint">{t('backup.settingsHint')}</div>
            </div>
            <button type="button" className="settings__button" onClick={onOpenSettings}>
              {t('backup.openSettings')}
            </button>
          </div>
        )}
      </section>

      <section className="settings__card" aria-labelledby="about-license-heading">
        <h2 id="about-license-heading" className="settings__card-title">
          {t('license.heading')}
        </h2>
        <div className="about__item">
          <div className="settings__strong">{t('license.name')}</div>
          <div className="settings__hint">{t('license.copyright')}</div>
          <div className="settings__strong about__sub">{t('license.fontTitle')}</div>
          <div className="settings__hint">{t('license.font')}</div>
          <div className="settings__strong about__sub">{t('license.contactTitle')}</div>
          <div className="settings__hint">
            {t('license.contactBody')}
            <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
              {t('license.contactLink')}
            </a>
            {t('license.contactTail')}
          </div>
        </div>
      </section>
    </div>
  )
}
