import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EquityStatementTab, type EquityStatementTabProps } from './EquityStatementTab'
import { StatementsTab } from './StatementsTab'
import './FinancialStatementsTab.css'

export type FinancialStatementKind = 'profitLossBalance' | 'equity'

const SUB_TABS: FinancialStatementKind[] = ['profitLossBalance', 'equity']

/**
 * 分析画面の「財務諸表」タブの中身(計画Issue #435)。サブタブ「損益・貸借」(PLとBSを並べた従来の表)と
 * 「純資産変動」(純資産変動計算書)を切り替える。初期表示は従来どおり「損益・貸借」。
 * 期間・比較・絞り込みの条件は、親(AnalysisScreen)の条件バーで両方のサブタブに共通。
 * サブタブは上のタブ(role="tab")とは別物なので、押している状態(aria-pressed)を持つボタンの組にする。
 */
export function FinancialStatementsTab(props: EquityStatementTabProps) {
  const { t } = useTranslation('analysis')
  const [kind, setKind] = useState<FinancialStatementKind>('profitLossBalance')

  return (
    <div className="financial-statements">
      <div className="financial-statements__switch" role="group" aria-label={t('statements.sub.label')}>
        {SUB_TABS.map((key) => (
          <button
            key={key}
            type="button"
            className="financial-statements__button"
            aria-pressed={kind === key}
            onClick={() => setKind(key)}
          >
            {t(`statements.sub.${key}`)}
          </button>
        ))}
      </div>
      {kind === 'profitLossBalance' ? <StatementsTab {...props} /> : <EquityStatementTab {...props} />}
    </div>
  )
}
