import { useTranslation } from 'react-i18next'
import type { AnalysisLine } from '../../domain/analysis/listAnalysisLines'
import { EntryRowsTable, type EntryRow } from '../common/entry-rows-table/EntryRowsTable'
import { signedYen, yen } from './analysisFormat'

/** 内訳の1区画(例: 「費用」の仕訳行)。合計は、グラフの金額と一致する。 */
export interface AnalysisLineSection {
  key: string
  name: string
  lines: readonly AnalysisLine[]
  /** 符号つきで表示する(純資産の増減など) */
  signed?: boolean
  /** ホバーの日付に年も出す。省略時は、行が複数の年にまたがるときだけ年を出す(ダイアログの表は常に年つき) */
  withYear?: boolean
}

/** ホバーで出す行の数(金額の大きい順) */
export const TOOLTIP_LINE_COUNT = 5

const byAmountDesc = (a: AnalysisLine, b: AnalysisLine) => Math.abs(b.amount) - Math.abs(a.amount) || a.date.localeCompare(b.date)

const byNewest = (a: AnalysisLine, b: AnalysisLine) => b.date.localeCompare(a.date) || b.entryId - a.entryId || a.lineId - b.lineId

const spansYears = (lines: readonly AnalysisLine[]) => new Set(lines.map((l) => l.date.slice(0, 4))).size > 1

const total = (lines: readonly AnalysisLine[]) => lines.reduce((sum, l) => sum + l.amount, 0)

const dateText = (line: AnalysisLine, withYear: boolean) => (withYear ? line.date : line.date.slice(5)).replaceAll('-', '/')

export interface AnalysisLineSectionsProps {
  sections: readonly AnalysisLineSection[]
  /** 渡すと、金額の大きい順にこの行数だけを出し、残りは「ほかN行」にする(ホバー用。表にしない)。省略時は全行を表で出す(ダイアログ用) */
  limit?: number
  /** 渡すと、ダイアログの表の行を押せるようにする(押すと仕訳の詳細を出す) */
  onOpenLine?: (line: AnalysisLine) => void
  /** ダイアログの表の「起票者」の名前を引く(世帯メンバーidから)。ホバー用では使わない。省略時は空欄 */
  memberNameOf?: (householdMemberId: number) => string
  /**
   * ダイアログの区画の見出し(名前・合計・行数)を出さず、合計を表の下の合計行(金額の列の真下)に出す。ダイアログのタイトルが
   * 科目名と行数を持つとき、見出しと同じ内容が2つ並んで見分けにくくなるため(計画Issue #409)。区画が複数あるダイアログでは使わない。ホバー用には効かない
   */
  totalFooter?: boolean
  /**
   * 区画の見出し(名前・合計・行数)は残したまま、区画ごとの表の下に小計の行を出す(区画が1つだけなら「合計」)。
   * ダイアログのタイトルが科目名を持たない月ごとの点の内訳で使う(計画Issue #409)。totalFooter と同時には使わない。ホバー用には効かない
   */
  subtotalFooter?: boolean
}

/** 区画の見出し(名前・合計・行数)。ホバーとダイアログで共通 */
function SectionTitle({ section, lines }: { section: AnalysisLineSection; lines: readonly AnalysisLine[] }) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis-lines__title">
      {t('charts.lines.sectionTitle', {
        name: section.name,
        amount: section.signed ? signedYen(total(lines)) : yen(total(lines)),
        count: lines.length,
      })}
    </div>
  )
}

/** ホバー用: 金額の大きい順の上位の行を、日付・摘要・科目・金額の1行ずつで出す(表にしない) */
function HoverSections({ sections, limit }: { sections: readonly AnalysisLineSection[]; limit: number }) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis-lines">
      {sections.map((section) => {
        const sorted = [...section.lines].sort(byAmountDesc)
        const withYear = section.withYear ?? spansYears(sorted)
        const shown = sorted.slice(0, limit)
        const rest = sorted.length - shown.length
        return (
          <div key={section.key} className="analysis-lines__section">
            <SectionTitle section={section} lines={sorted} />
            {shown.map((line) => (
              <div key={line.lineId} className="analysis-lines__hover-row">
                <span className="analysis-lines__date">{dateText(line, withYear)}</span>
                <span className="analysis-lines__memo-cell">
                  <span data-testid="analysis-line-memo">{line.memo ?? ''}</span>
                  <span className="analysis-lines__account"> ・{line.accountName}</span>
                </span>
                <span className="analysis__num">{section.signed ? signedYen(line.amount) : yen(line.amount)}</span>
              </div>
            ))}
            {sorted.length === 0 && <div className="analysis-lines__none">{t('charts.lines.none')}</div>}
            {sorted.length > 0 && (
              <div className="analysis-lines__more">
                {rest > 0 ? `${t('charts.lines.more', { count: rest })} ・ ` : ''}
                {t('charts.lines.pinHint')}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** 列幅の保存先(計画Issue #351)。仕訳一覧の明細行単位の表とは別に持つ */
const COLUMN_WIDTHS_STORAGE_KEY = 'localbudget:analysis-lines-column-widths'

/**
 * ダイアログ用: 区画ごとに「日付／でどころ／起票者／摘要／コメント／金額」の表(共通の EntryRowsTable、計画Issue #364)を出す。
 * 日付は常に年つき。既定は日付の新しい順で、見出しを押すと昇順→降順→解除に切り替わる(並び替えは区画ごと)。
 * 1行の科目・取引先だけでは相手側が分からないため列にせず、科目は区画の見出しが示す。行(onOpenLine があるとき)を押すと
 * 仕訳の詳細を開く。列幅は見出しの右端のつまみで調整でき、全区画で共通、localStorageに保存して復元する(計画Issue #351)。
 */
function TableSections({
  sections,
  onOpenLine,
  memberNameOf,
  totalFooter,
  subtotalFooter,
}: {
  sections: readonly AnalysisLineSection[]
  onOpenLine?: (line: AnalysisLine) => void
  memberNameOf: (householdMemberId: number) => string
  totalFooter?: boolean
  subtotalFooter?: boolean
}) {
  const { t } = useTranslation('analysis')
  return (
    <div className="analysis-lines">
      {sections.map((section) => {
        const lineById = new Map(section.lines.map((line) => [line.lineId, line]))
        const rows: EntryRow[] = section.lines.map((line) => ({
          id: line.lineId,
          date: line.date,
          sourceType: line.sourceType,
          financialInstitutionName: line.financialInstitutionName,
          memberName: memberNameOf(line.householdMemberId),
          memo: line.memo,
          comment: line.comment,
          amount: line.amount,
          amountText: section.signed ? signedYen(line.amount) : yen(line.amount),
        }))
        const byNewestRow = (a: EntryRow, b: EntryRow) => {
          const x = lineById.get(a.id as number)
          const y = lineById.get(b.id as number)
          return x && y ? byNewest(x, y) : 0
        }
        return (
          <div key={section.key} className="analysis-lines__section">
            {!totalFooter && <SectionTitle section={section} lines={section.lines} />}
            <EntryRowsTable
              rows={rows}
              storageKey={COLUMN_WIDTHS_STORAGE_KEY}
              defaultCompare={byNewestRow}
              onOpenRow={onOpenLine && ((row) => onOpenLine(lineById.get(row.id as number) as AnalysisLine))}
              emptyText={t('charts.lines.none')}
              footer={
                totalFooter || subtotalFooter
                  ? {
                      label: t(subtotalFooter && sections.length > 1 ? 'charts.lines.subtotal' : 'charts.lines.total'),
                      amountText: section.signed ? signedYen(total(section.lines)) : yen(total(section.lines)),
                    }
                  : undefined
              }
            />
          </div>
        )
      })}
    </div>
  )
}

/**
 * グラフ・内訳の「対象の仕訳行」(計画Issue #155)。区画ごとに見出し(名前・合計・行数)と行を出す。
 * ホバー用はlimit行(金額順の上位)と「ほかN行・クリックで全行を表示」を行で出し、ダイアログ用は全行を表で出す
 * (日付の新しい順、列見出しで並び替え。行を押すと仕訳の詳細を出す。計画Issue #339・#351。仕訳一覧へは移動しない)。DB非依存。
 */
export function AnalysisLineSections({ sections, limit, onOpenLine, memberNameOf = () => '', totalFooter, subtotalFooter }: AnalysisLineSectionsProps) {
  return limit === undefined ? (
    <TableSections sections={sections} onOpenLine={onOpenLine} memberNameOf={memberNameOf} totalFooter={totalFooter} subtotalFooter={subtotalFooter} />
  ) : (
    <HoverSections sections={sections} limit={limit} />
  )
}
