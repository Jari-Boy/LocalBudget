import type { Account } from '../../domain/account/Account'
import type { JournalLineSide } from '../../domain/journal/JournalEntry'
import { isSettlementBatchTaggableAccount } from '../../domain/settlement-batch/isSettlementBatchTaggableAccount'
import type { NewSettlementBatchInput, SettlementBatch } from '../../domain/settlement-batch/SettlementBatch'
import { formatCurrency } from '../../infrastructure/i18n/formatCurrency'
import { AmountInput } from '../common/amount-input/AmountInput'
import { PlusIcon } from '../icons/ActionIcons'
import { TreeSelect } from '../common/tree-select/TreeSelect'
import { findTreeSelectItemName } from '../common/tree-select/findTreeSelectItemName'
import { BatchSelect } from '../master/BatchSelect'
import { JournalMemberSelect } from './JournalMemberSelect'
import { createEmptyJournalEntryFormLine, isCounterpartyEligibleCategory, type JournalEntryFormLine } from './journalEntryFormLine'
import { applyAccountChange } from './journalLineAccountChange'
import { summarizeBalance } from './journalScreenModel'
import type { JournalEditorLine, JournalEditorMaster } from './JournalEntryEditor'
import { useJournalRowOps } from './useJournalRowOps'
import './JournalEntryEditor.css'

export interface JournalLinesEditorProps {
  lines: JournalEditorLine[]
  onChange: (lines: JournalEditorLine[]) => void
  master: JournalEditorMaster
  /**
   * 起票者。行の世帯メンバーの既定値になる。null(未決定)のこともある(定期仕訳のルールで起票者を
   * 決めないとき)
   */
  bookkeeperId: number | null
  /** true のとき、科目・取引先・プロジェクト・世帯メンバーと行の追加・削除は編集できない(金額だけ編集できる) */
  readOnlyLines?: boolean
  /**
   * true のとき、入力欄も行の追加・削除も出さず、借方・貸方の表を文字だけで出す(計画Issue #383。自動調整仕訳の詳細)。
   * 行は「科目・金額」と、入っている項目(取引先・プロジェクト・精算バッチ・世帯メンバー)の名前だけを出す。列の合計と貸借一致は出す
   */
  displayOnly?: boolean
  /**
   * 固定する行のkey(精算の仕訳の起票、計画Issue #341。精算バッチの行)。その行は科目・精算バッチ・世帯メンバーを変えられず、
   * 削除もできない。金額・プロジェクトは編集でき、列への行の追加も通常どおりできる
   */
  lockedLineKeys?: readonly number[]
  /**
   * 渡すと、世帯メンバーの選択肢に「未指定」の項目をこの名前で常に出す(定期仕訳のルール。行で決めない
   * ときは、確定時に 科目の既定メンバー > 起票者 の順で決まる)。省略時は、未指定の行にだけ「選択してください」を出す
   */
  memberNoneLabel?: string
  /**
   * true のとき、金額が空欄の行を許す(仕訳テンプレート、計画Issue #201。空欄の行は起票時に入力する)。
   * 列の合計の代わりに、その列の全行が空欄なら「空欄(起票時に入力)」を出し、空欄の行があるときは
   * 貸借の不一致を警告せず、空欄の案内を出す。全行の金額があるときは通常どおり貸借一致/差額を出す
   */
  allowBlankAmounts?: boolean
  /** 渡すと、精算バッチの選択肢に「+ 新しいバッチ」を出す。名前を受けて作成したバッチを返す */
  onCreateBatch?: (input: NewSettlementBatchInput) => Promise<SettlementBatch>
  /** 渡すと、取引先の選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へ取引先のIDを渡す */
  onRequestCreateCounterparty?: (apply: (id: number) => void) => void
  /** 渡すと、プロジェクトの選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へプロジェクトのIDを渡す(計画Issue #180) */
  onRequestCreateProject?: (apply: (id: number) => void) => void
  /** 渡すと、科目の選択ツリーに「+ 〜を追加」を出す。作成後に呼ぶ apply へ科目のIDを渡す(計画Issue #180) */
  onRequestCreateAccount?: (apply: (id: number, created?: Account) => void) => void
}

const SIDES: { side: JournalLineSide; label: string }[] = [
  { side: 'debit', label: '借方' },
  { side: 'credit', label: '貸方' },
]

/**
 * 借方・貸方の2列の行編集と貸借一致の表示(計画Issue #180で、仕訳エディタから共通部品として切り出した)。
 * 仕訳の起票・編集(JournalEntryEditor)、定期仕訳ルールの作成・編集、承認待ちの定期仕訳の確認パネルが
 * 同じ部品を使う。1行目に科目・金額・削除、2行目に取引先(費用・収益のみ)・精算バッチ(システム管理の
 * 立替金・未払金のみ)・プロジェクト・世帯メンバーを置く。世帯メンバーは常に1人を選び、既定値は起票者、
 * 科目に既定メンバーがある行はその既定値で固定する(計画Issue #169)。精算バッチのタグは行に保持され、
 * 編集しても落ちない(計画Issue #144)。貸借の合計と差額は入力支援で、正式な検証は保存側が行う。
 */
export function JournalLinesEditor({
  lines,
  onChange,
  master,
  bookkeeperId,
  readOnlyLines = false,
  displayOnly = false,
  lockedLineKeys = [],
  memberNoneLabel,
  allowBlankAmounts = false,
  onCreateBatch,
  onRequestCreateCounterparty,
  onRequestCreateProject,
  onRequestCreateAccount,
}: JournalLinesEditorProps) {
  const accountById = new Map(master.accounts.map((a) => [a.id, a]))
  const memberById = new Map(master.members.map((m) => [m.id, m]))
  const balance = summarizeBalance(lines.map((l) => l.line))
  const isBlank = (l: JournalEditorLine) => l.line.amountInput.trim() === ''
  const hasBlankAmount = allowBlankAmounts && lines.some(isBlank)

  // 行の選択・コピー・貼り付け・削除・元に戻す(計画Issue #397)。行を変えるときは、onChange の代わりに ops.commit を使い、履歴に残す
  const ops = useJournalRowOps({
    lines,
    onChange,
    accountById,
    lockedKeys: lockedLineKeys,
    selectable: !readOnlyLines && !displayOnly,
  })

  /** kind を渡すと、同じ kind の連続した変更は、元に戻す1操作にまとまる(金額の連続入力) */
  const updateLine = (key: number, change: (line: JournalEntryFormLine) => JournalEntryFormLine, kind: string | null = null) =>
    ops.commit(lines.map((l) => (l.key === key ? { key, line: change(l.line) } : l)), kind)

  const addLine = (side: JournalLineSide) => {
    const key = lines.reduce((max, l) => Math.max(max, l.key), 0) + 1
    ops.commit([...lines, { key, line: { ...createEmptyJournalEntryFormLine(), side, householdMemberId: bookkeeperId } }])
  }

  /** 科目を変えたとき、その科目では持てない取引先・精算バッチ・メンバーの指定を外す */
  const changeAccount = (key: number, accountId: number | null, createdAccount?: Account) =>
    updateLine(key, (line) => applyAccountChange({ line, accountId, accountById, bookkeeperId, createdAccount }))

  return (
    <div className="journal-editor__lines" onKeyDown={ops.onKeyDown}>
      {/* 操作の帯: 左に選択中の行の操作、右に元に戻す・やり直すと貸借の一致(計画Issue #397)。表示専用では貸借だけ出す */}
      <div className="journal-editor__bar" data-row-ops="">
        {!displayOnly && (
          <div className="journal-editor__selbar">
            {ops.selected.size > 0 && (
              <>
                <b className="journal-editor__selcount">{`${ops.selected.size}行を選択中`}</b>
                <button type="button" className="journal-editor__small-button" onClick={ops.copy}>
                  コピー <kbd>Ctrl+C</kbd>
                </button>
                <button type="button" className="journal-editor__small-button" disabled={!ops.canPaste} onClick={ops.pasteOverwrite}>
                  上書き貼り付け <kbd>Ctrl+V</kbd>
                </button>
                <button type="button" className="journal-editor__small-button" disabled={!ops.canPaste} onClick={ops.pasteInsert}>
                  下に挿入 <kbd>Ctrl+Shift+V</kbd>
                </button>
                <button type="button" className="journal-editor__small-button journal-editor__small-button--danger" onClick={ops.remove}>
                  削除 <kbd>Delete</kbd>
                </button>
                <button type="button" className="journal-editor__small-button" onClick={ops.clearSelection}>
                  選択解除 <kbd>Esc</kbd>
                </button>
              </>
            )}
            {ops.notice !== null && (
              <span role="alert" className="journal-editor__notice">
                {ops.notice}
              </span>
            )}
          </div>
        )}
        {!displayOnly && (
          <>
            <button
              type="button"
              className="journal-editor__small-button"
              aria-label="元に戻す"
              title="元に戻す(Ctrl+Z)。この入力画面の行の編集を戻します"
              disabled={!ops.canUndo}
              onClick={ops.undo}
            >
              ↶ 元に戻す
            </button>
            <button
              type="button"
              className="journal-editor__small-button"
              aria-label="やり直す"
              title="やり直す(Ctrl+Y)。この入力画面の行の編集をやり直します"
              disabled={!ops.canRedo}
              onClick={ops.redo}
            >
              ↷ やり直す
            </button>
          </>
        )}
        <div
          role="status"
          className={`journal-editor__balance${balance.isBalanced || hasBlankAmount ? '' : ' journal-editor__balance--off'}`}
        >
          {hasBlankAmount
            ? '金額が空欄の行は、起票時に入力します'
            : balance.isBalanced
              ? '貸借一致'
              : `差額 ${formatCurrency(balance.difference, 'JPY')}`}
        </div>
      </div>

      <div className="journal-editor__columns">
        {SIDES.map(({ side, label }) => {
          const rows = lines.filter((l) => l.line.side === side)
          const total = side === 'debit' ? balance.debitTotal : balance.creditTotal
          return (
            <section key={side} role="group" aria-label={label} className="journal-editor__column">
              <header className="journal-editor__column-head">
                <span>{label}</span>
                <span className="journal-editor__amount-text">
                  {allowBlankAmounts && rows.every(isBlank) ? '空欄(起票時に入力)' : formatCurrency(total, 'JPY')}
                </span>
              </header>
              {rows.map(({ key, line }) => {
                const locked = lockedLineKeys.includes(key)
                const account = line.accountId === null ? undefined : accountById.get(line.accountId)
                const accountName = account?.name
                const defaultMember = account?.householdMemberId == null ? undefined : memberById.get(account.householdMemberId)
                if (displayOnly) {
                  // 表示専用(計画Issue #383・#397): 通常の行と同じ部品・同じ2段の格子・同じ区切りで、入力欄の代わりに文字を出す。
                  // 空の欄は、通常の行と同じ文言を薄い文字で出す
                  const amount = Number(line.amountInput)
                  const amountText = Number.isFinite(amount) && line.amountInput.trim() !== '' ? amount.toLocaleString('ja-JP') : line.amountInput
                  const counterpartyEligible = account !== undefined && isCounterpartyEligibleCategory(account.category)
                  const batchTaggable = account !== undefined && isSettlementBatchTaggableAccount(account)
                  const counterpartyName = findTreeSelectItemName(master.counterpartyCategories, line.counterpartyId === null ? null : String(line.counterpartyId))
                  const projectName = findTreeSelectItemName(master.projectCategories, line.projectId === null ? null : String(line.projectId))
                  const batchName = master.batches.find((b) => b.id === line.settlementBatchId)?.name ?? null
                  const memberName = line.householdMemberId === null ? null : (memberById.get(line.householdMemberId)?.name ?? null)
                  const cell = (label: string, text: string | null, emptyText: string, disabled = false) => (
                    <div className="journal-editor__sub-field journal-editor__sub-field--static">
                      <span
                        title={label}
                        className={`journal-editor__static-cell${text === null ? ' journal-editor__static-cell--empty' : ''}${disabled ? ' journal-editor__static-cell--disabled' : ''}`}
                      >
                        {text ?? emptyText}
                      </span>
                    </div>
                  )
                  return (
                    <div key={key} className="journal-editor__line">
                      <div className="journal-editor__line-body">
                        <div className="journal-editor__line-main">
                          <div className="journal-editor__grow">
                            <span title="科目" className={`journal-editor__static-cell${accountName === undefined ? ' journal-editor__static-cell--empty' : ''}`}>
                              {accountName ?? '未選択'}
                            </span>
                          </div>
                          <span title="金額" className="journal-editor__static-cell journal-editor__static-cell--amount">
                            {amountText}
                          </span>
                        </div>
                        <div className="journal-editor__line-sub">
                          {batchTaggable
                            ? cell('精算バッチ', batchName, '精算バッチなし')
                            : counterpartyEligible
                              ? cell('取引先', counterpartyName, '取引先なし')
                              : cell('取引先', null, '対象外の科目', true)}
                          {cell('プロジェクト', projectName, 'プロジェクトなし')}
                          {cell('世帯メンバー', memberName, '未決定')}
                        </div>
                      </div>
                    </div>
                  )
                }
                const isSelected = ops.selected.has(key)
                return (
                  <div key={key} className={`journal-editor__line${isSelected ? ' journal-editor__line--selected' : ''}`}>
                    {!readOnlyLines && (
                      <button
                        type="button"
                        data-row-ops=""
                        className="journal-editor__handle"
                        aria-label={`${accountName ?? '未選択'}の行を選択`}
                        aria-pressed={isSelected}
                        title="クリックで行を選択"
                        onClick={(event) => ops.onHandleClick(key, event)}
                      >
                        ⋮⋮
                      </button>
                    )}
                    <div className="journal-editor__line-body">
                      <div className="journal-editor__line-main">
                        <div className="journal-editor__grow">
                          {readOnlyLines ? (
                            <span className="journal-editor__static">{accountName ?? '未選択'}</span>
                          ) : (
                            <TreeSelect
                              label="科目"
                              categories={master.accountCategories}
                              favoriteKind="account"
                              value={line.accountId === null ? '' : String(line.accountId)}
                              placeholder="未選択"
                              disabled={locked}
                              onChange={(v) => changeAccount(key, v === '' ? null : Number(v))}
                              createLabel="科目を追加"
                              onCreate={
                                onRequestCreateAccount === undefined
                                  ? undefined
                                  : () => onRequestCreateAccount((id, created) => changeAccount(key, id, created))
                              }
                            />
                          )}
                        </div>
                        <AmountInput
                          className="journal-editor__control journal-editor__amount"
                          inputMode="numeric"
                          aria-label={accountName ? `${accountName}の金額` : '金額'}
                          value={line.amountInput}
                          onChange={(amountInput) => updateLine(key, (l) => ({ ...l, amountInput }), `amount:${key}`)}
                          onBlur={ops.endCoalescing}
                        />
                      </div>
                      {/* 2段目は、取引先(または精算バッチ)・プロジェクト・世帯メンバーの3欄を常に同じ位置に出す。使えない欄は消さず、無効表示にする(計画Issue #321 B) */}
                      <div className="journal-editor__line-sub">
                        <div className="journal-editor__sub-field">
                          {account !== undefined && isSettlementBatchTaggableAccount(account) ? (
                            <BatchSelect
                              label="精算バッチ"
                              batches={master.batches}
                              value={line.settlementBatchId == null ? '' : String(line.settlementBatchId)}
                              emptyLabel="精算バッチなし"
                              disabled={readOnlyLines || locked}
                              onCreateBatch={onCreateBatch}
                              onChange={(value) =>
                                updateLine(key, (l) => ({ ...l, settlementBatchId: value === '' ? null : Number(value) }))
                              }
                            />
                          ) : (
                            <TreeSelect
                              label="取引先"
                              categories={account !== undefined && isCounterpartyEligibleCategory(account.category) ? master.counterpartyCategories : []}
                              favoriteKind="counterparty"
                              value={line.counterpartyId === null ? '' : String(line.counterpartyId)}
                              emptyLabel={account !== undefined && isCounterpartyEligibleCategory(account.category) ? '取引先なし' : undefined}
                              placeholder={account !== undefined && isCounterpartyEligibleCategory(account.category) ? '取引先なし' : '対象外の科目'}
                              disabled={readOnlyLines || account === undefined || !isCounterpartyEligibleCategory(account.category)}
                              onChange={(v) => updateLine(key, (l) => ({ ...l, counterpartyId: v === '' ? null : Number(v) }))}
                              createLabel="取引先を追加"
                              onCreate={
                                onRequestCreateCounterparty === undefined
                                  ? undefined
                                  : () =>
                                      onRequestCreateCounterparty((id) =>
                                        updateLine(key, (l) => ({ ...l, counterpartyId: id })),
                                      )
                              }
                            />
                          )}
                        </div>
                        <div className="journal-editor__sub-field">
                          <TreeSelect
                            label="プロジェクト"
                            categories={master.projectCategories}
                            favoriteKind="project"
                            value={line.projectId === null ? '' : String(line.projectId)}
                            emptyLabel="プロジェクトなし"
                            placeholder="プロジェクトなし"
                            disabled={readOnlyLines}
                            onChange={(v) => updateLine(key, (l) => ({ ...l, projectId: v === '' ? null : Number(v) }))}
                            createLabel="プロジェクトを追加"
                            onCreate={
                              onRequestCreateProject === undefined
                                ? undefined
                                : () => onRequestCreateProject((id) => updateLine(key, (l) => ({ ...l, projectId: id })))
                            }
                          />
                        </div>
                        {defaultMember !== undefined && line.householdMemberId === defaultMember.id ? (
                          // 科目に名義の既定メンバーがある行は、欄は消さず、取引先の「対象外」と同じ無効表示で名義に固定する(注記は付けない。計画Issue #321 B)
                          <div className="journal-editor__sub-field">
                            <JournalMemberSelect
                              label="世帯メンバー"
                              members={master.members}
                              memberId={defaultMember.id}
                              disabled
                              onChange={() => {}}
                            />
                          </div>
                        ) : (
                          // defaultMemberがあるのは、科目の既定メンバーを後から変えて、旧メンバーのまま残した行。旧メンバーのまま保存するか、既定値にだけ変えられる
                          <JournalMemberSelect
                            label="世帯メンバー"
                            members={master.members}
                            memberId={line.householdMemberId}
                            noneLabel={memberNoneLabel}
                            defaultMember={defaultMember}
                            disabled={readOnlyLines || locked}
                            onChange={(householdMemberId) => updateLine(key, (l) => ({ ...l, householdMemberId }))}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
              {!displayOnly && (
                <button
                  type="button"
                  className="journal-editor__add"
                  aria-label={`+ ${label}の行を追加`}
                  disabled={readOnlyLines}
                  onClick={() => addLine(side)}
                >
                  <PlusIcon />
                  <span>{`${label}の行を追加`}</span>
                </button>
              )}
            </section>
          )
        })}
      </div>

    </div>
  )
}
