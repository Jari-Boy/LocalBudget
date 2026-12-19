import { useId } from 'react'
import type { Account } from '../../domain/account/Account'
import type { HouseholdMember } from '../../domain/household-member/HouseholdMember'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import type { TreeSelectCategory } from '../common/tree-select/treeSelectModel'
import type { JournalEntryFormLine } from './journalEntryFormLine'
import { followBookkeeper } from './journalEditorMember'
import { JournalLinesEditor } from './JournalLinesEditor'
import { JournalMemberSelect } from './JournalMemberSelect'
import './JournalEntryEditor.css'

export interface JournalEditorLine {
  key: number
  line: JournalEntryFormLine
}

/** 詳細パネルで編集中の仕訳(確定済み・下書き・新規・提案で共通) */
export interface JournalEditorValue {
  entryDate: string
  memo: string
  comment: string
  /** 起票者。変えると、手で変えていない明細行の世帯メンバーが追従する(計画Issue #169) */
  householdMemberId: number | null
  lines: JournalEditorLine[]
}

export interface JournalEditorMaster {
  accounts: readonly Account[]
  accountCategories: readonly TreeSelectCategory[]
  counterpartyCategories: readonly TreeSelectCategory[]
  projectCategories: readonly TreeSelectCategory[]
  members: readonly HouseholdMember[]
  batches: readonly SettlementBatch[]
}

export interface JournalEntryEditorProps {
  value: JournalEditorValue
  onChange: (value: JournalEditorValue) => void
  master: JournalEditorMaster
  /** true のとき、科目・取引先・プロジェクト・世帯メンバーと行の追加・削除を編集できない(金額・摘要・コメントは編集できる) */
  readOnlyLines?: boolean
  /**
   * true のとき、入力欄を出さず、取引日・摘要・起票者・借方・貸方の表を文字だけで出す(計画Issue #383。自動調整仕訳の詳細)。
   * 見た目の骨格は通常の詳細と同じ部品のまま。コメントは入っているときだけ出す
   */
  displayOnly?: boolean
  /** 固定する行のkey。JournalLinesEditorへそのまま渡す(精算の仕訳の起票の、精算バッチの行。計画Issue #341) */
  lockedLineKeys?: readonly number[]
  /**
   * true のとき、取引日と起票者を編集できない(定期仕訳の確認パネル。取引日はルールの期日で決まり、起票者は
   * ルールか確認パネルの専用欄で決める)。科目・金額・行の追加・削除は、承認待ちの定期仕訳でも編集できる(計画Issue #180)
   */
  lockEntryDate?: boolean
  /**
   * 仕訳テンプレートの編集として使うための指定(計画Issue #201)。仕訳の入力欄と同じ部品を使い、
   * テンプレートが持たない項目を隠し、テンプレートに必要な動きを足す。
   * hideEntryDate: 取引日を出さない(テンプレートは日付を持たない。展開時に今日になる)。
   */
  hideEntryDate?: boolean
  /** コメント欄を出さない(テンプレートはコメントを持たない) */
  hideComment?: boolean
  /** 金額が空欄の行を許す(空欄の行は起票時に入力する)。JournalLinesEditorへそのまま渡す */
  allowBlankAmounts?: boolean
  /** 渡すと、起票者の選択肢にこの名前の「決めない」項目を常に出す(テンプレート。起票時に選ぶ) */
  bookkeeperNoneLabel?: string
  /** 渡すと、行の世帯メンバーの選択肢にこの名前の「決めない」項目を常に出す(テンプレート。JournalLinesEditorへそのまま渡す) */
  memberNoneLabel?: string
  /** 渡すと、精算バッチの選択肢に「+ 新しいバッチ」を出す。名前を受けて作成したバッチを返す */
  onCreateBatch?: (input: NewSettlementBatchInput) => Promise<SettlementBatch>
  /** 渡すと、取引先の選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へ取引先のIDを渡す */
  onRequestCreateCounterparty?: (apply: (id: number) => void) => void
  /** 渡すと、プロジェクトの選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へプロジェクトのIDを渡す */
  onRequestCreateProject?: (apply: (id: number) => void) => void
  /** 渡すと、科目の選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へ科目のIDを渡す(計画Issue #180) */
  onRequestCreateAccount?: (apply: (id: number, created?: Account) => void) => void
}

/**
 * 仕訳の詳細パネルの編集部分(計画Issue #152)。取引日・摘要・起票者・コメントと、借方・貸方の2列の
 * 明細を編集する。1行目に科目・金額・削除、2行目に取引先(費用・収益のみ)・精算バッチ(システム管理の
 * 立替金・未払金のみ)・プロジェクト・世帯メンバーを置く。明細行の世帯メンバーは常に1人を選び、既定値は
 * 起票者、科目に既定メンバーがある行はその既定値で固定する(計画Issue #169)。精算バッチのタグは行に保持され、編集しても落ちない
 * (計画Issue #144)。貸借の合計と差額は入力支援で、正式な検証はRepositoryが行う
 * (docs/architecture.md 12章)。保存などの操作ボタンと関連仕訳は、呼び出し側(JournalScreen)が置く。
 */
export function JournalEntryEditor({
  value,
  onChange,
  master,
  readOnlyLines = false,
  displayOnly = false,
  lockedLineKeys,
  lockEntryDate = false,
  hideEntryDate = false,
  hideComment = false,
  allowBlankAmounts = false,
  bookkeeperNoneLabel,
  memberNoneLabel,
  onCreateBatch,
  onRequestCreateCounterparty,
  onRequestCreateProject,
  onRequestCreateAccount,
}: JournalEntryEditorProps) {
  /** 入力欄のid。仕訳画面の右パネルと編集ダイアログなど、入力欄が同じ画面に2つ出ても、ラベルが別の欄を指さないようにする(計画Issue #382) */
  const fieldId = useId()
  const accountById = new Map(master.accounts.map((a) => [a.id, a]))

  const update = (patch: Partial<JournalEditorValue>) => onChange({ ...value, ...patch })

  const defaultMemberOf = (accountId: number | null): number | null =>
    accountId === null ? null : (accountById.get(accountId)?.householdMemberId ?? null)

  /** 起票者を変えたとき、手で変えていない行の世帯メンバーを追従させる */
  const changeBookkeeper = (next: number | null) =>
    update({
      householdMemberId: next,
      lines: [...followBookkeeper(value.lines, defaultMemberOf, value.householdMemberId, next)],
    })

  if (displayOnly) {
    const bookkeeperName = master.members.find((m) => m.id === value.householdMemberId)?.name ?? '—'
    const field = (modifier: string, label: string, text: string) => (
      <div className={`journal-editor__field journal-editor__field--${modifier}`}>
        <dt className="journal-editor__label">{label}</dt>
        <dd className="journal-editor__static-value">{text}</dd>
      </div>
    )
    return (
      <div className="journal-editor">
        <dl className="journal-editor__head journal-editor__head--display">
          {!hideEntryDate && field('date', '取引日', value.entryDate.replaceAll('-', '/'))}
          {field('memo', '摘要', value.memo)}
          {field('bookkeeper', '起票者', bookkeeperName)}
          {!hideComment && value.comment !== '' && field('comment', 'コメント', value.comment)}
        </dl>
        <JournalLinesEditor lines={value.lines} onChange={() => {}} master={master} bookkeeperId={value.householdMemberId} displayOnly />
      </div>
    )
  }

  return (
    <div className="journal-editor">
      <div className="journal-editor__head">
        {!hideEntryDate && (
          <div className="journal-editor__field journal-editor__field--date">
            <label className="journal-editor__label" htmlFor={`${fieldId}-date`}>
              取引日
            </label>
            <input
              id={`${fieldId}-date`}
              type="date"
              className="journal-editor__control"
              value={value.entryDate}
              disabled={lockEntryDate}
              onChange={(e) => update({ entryDate: e.target.value })}
            />
          </div>
        )}
        <div className="journal-editor__field journal-editor__field--memo">
          <label className="journal-editor__label" htmlFor={`${fieldId}-memo`}>
            摘要(任意)
          </label>
          <input
            id={`${fieldId}-memo`}
            className="journal-editor__control"
            value={value.memo}
            onChange={(e) => update({ memo: e.target.value })}
          />
        </div>
        <div className="journal-editor__field journal-editor__field--bookkeeper">
          <span className="journal-editor__label">起票者</span>
          <JournalMemberSelect
            label="起票者"
            members={master.members}
            memberId={value.householdMemberId}
            noneLabel={bookkeeperNoneLabel}
            disabled={lockEntryDate}
            onChange={changeBookkeeper}
          />
        </div>
        {!hideComment && (
          <div className="journal-editor__field journal-editor__field--comment">
            <label className="journal-editor__label" htmlFor={`${fieldId}-comment`}>
              コメント(任意)
            </label>
            <textarea
              id={`${fieldId}-comment`}
              className="journal-editor__control journal-editor__textarea"
              rows={2}
              value={value.comment}
              onChange={(e) => update({ comment: e.target.value })}
            />
          </div>
        )}
      </div>

      <JournalLinesEditor
        lines={value.lines}
        onChange={(lines) => update({ lines })}
        master={master}
        bookkeeperId={value.householdMemberId}
        readOnlyLines={readOnlyLines}
        lockedLineKeys={lockedLineKeys}
        allowBlankAmounts={allowBlankAmounts}
        memberNoneLabel={memberNoneLabel}
        onCreateBatch={onCreateBatch}
        onRequestCreateCounterparty={onRequestCreateCounterparty}
        onRequestCreateProject={onRequestCreateProject}
        onRequestCreateAccount={onRequestCreateAccount}
      />
    </div>
  )
}
