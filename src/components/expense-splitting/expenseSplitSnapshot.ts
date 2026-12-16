import type {
  ExpenseSplitSnapshot,
  ExpenseSplitSnapshotParticipant,
} from '../../domain/expense-splitting/ExpenseSplitDraft'
import {
  signedLineAmount,
  type ExpenseSplitSourceLink,
  type SplittableLineEntry,
} from '../../domain/expense-splitting/listSplittableLineEntries'
import type { JournalEntry } from '../../domain/journal/JournalEntry'
import type { ExpenseSplittingAllocationMode, ExpenseSplittingParticipantRow } from './expenseSplittingFormParticipant'
import type { SelectedSplitLine } from './planLineExpenseSplit'

export interface BuildExpenseSplitSnapshotParams {
  selectedLines: readonly SelectedSplitLine[]
  participants: readonly ExpenseSplittingParticipantRow[]
  allocationMode: ExpenseSplittingAllocationMode
  caseGroup: { id: number; name: string } | null
  /** 組ごとに選んだ精算バッチ('new'か既存のid) */
  batchPicks: Readonly<Record<string, string>>
  /** 摘要(入力したまま。前後の空白は落とす) */
  memo: string
  bookkeeperMemberId: number | null
  memberName: (id: number) => string
  counterpartyName: (id: number) => string
}

/** 分担の要約(一覧の「分担」の列)。割合は「名前 50%」、金額指定は「名前 400円」、均等は名前だけ */
function partnerLabelOf(params: BuildExpenseSplitSnapshotParams): string {
  return params.participants
    .map((p) => {
      const name =
        p.targetId === null ? '(未選択)' : p.kind === 'householdMember' ? params.memberName(p.targetId) : params.counterpartyName(p.targetId)
      if (params.allocationMode === 'ratio') return `${name} ${p.ratioInput}%`
      if (params.allocationMode === 'amount') return `${name} ${p.amountInput}円`
      return name
    })
    .join(' / ')
}

/**
 * 割勘タブの入力を、保存する形(スナップショット、計画Issue #410)にする。選んだ行はidだけを持ち、金額は持たない
 * (再開時に現在の値で再計算する)。一覧に出す要約(案件名・摘要・分担・合計)は、保存時の表示の控えとして添える。
 * 検証はしない(行を選んでいなくても、相手が未選択でも組み立てる)。割勘を記録するときと、一時保存で共用する。DBアクセスなしの純粋関数。
 */
export function buildExpenseSplitSnapshot(params: BuildExpenseSplitSnapshotParams): ExpenseSplitSnapshot {
  const memo = params.memo.trim()
  return {
    version: 1,
    sourceLineIds: params.selectedLines.map(({ line }) => line.id),
    allocationMode: params.allocationMode,
    participants: params.participants.map(({ kind, targetId, ratioInput, amountInput }) => ({ kind, targetId, ratioInput, amountInput })),
    caseGroupId: params.caseGroup?.id ?? null,
    batchPicks: { ...params.batchPicks },
    memo,
    bookkeeperMemberId: params.bookkeeperMemberId,
    summary: {
      caseName: params.caseGroup?.name ?? '',
      memo,
      partnerLabel: partnerLabelOf(params),
      totalAmount: params.selectedLines.reduce((sum, { line }) => sum + signedLineAmount(line), 0),
    },
  }
}

/** 再開時に、元の行を外した理由。deleted=仕訳か行が削除済み、alreadySplit=別の割勘で割られ済み、notTarget=編集で割勘の対象でなくなった */
export type DroppedLineReason = 'deleted' | 'alreadySplit' | 'notTarget'

export interface DroppedLine {
  lineId: number
  reason: DroppedLineReason
  /** 行を持つ仕訳のid。削除済みは引けないのでnull */
  entryId: number | null
}

export interface RestoreExpenseSplitContext {
  entries: readonly JournalEntry[]
  /** いまの割勘の候補(listSplittableLineEntries)。ここにある選べる行だけが戻せる */
  candidates: readonly SplittableLineEntry[]
  sourceLinks: readonly ExpenseSplitSourceLink[]
  caseGroupIds: ReadonlySet<number>
  members: readonly { id: number }[]
  counterparties: readonly { id: number }[]
  batches: readonly { id: number; isActive: boolean }[]
}

export interface RestoredExpenseSplit {
  /** 戻せた元の行のid(保存時の並び) */
  checkedLineIds: number[]
  droppedLines: DroppedLine[]
  participants: ExpenseSplitSnapshotParticipant[]
  allocationMode: ExpenseSplitSnapshot['allocationMode']
  caseGroupId: number | null
  batchPicks: Record<string, string>
  memo: string
  bookkeeperMemberId: number | null
  /** 行以外(案件・分担相手・精算バッチ・起票者)を外した通知の文面。無ければ空 */
  notices: string[]
}

/**
 * 保存した入力を、いまの帳簿に照らして復元する(計画Issue #410)。参照先に外部キーを張っていないので、
 * 元の行(削除済み・割勘済み・対象外)・案件・精算バッチ(無い・クローズ済み)・分担相手・起票者を検証し、
 * 戻せないものは外して理由・通知を返す。無事なものはそのまま戻す。金額は戻さない(画面が現在の値で再計算する)。DBアクセスなしの純粋関数。
 */
export function restoreExpenseSplitSnapshot(snapshot: ExpenseSplitSnapshot, context: RestoreExpenseSplitContext): RestoredExpenseSplit {
  const lineEntryId = new Map<number, number>()
  for (const entry of context.entries) for (const line of entry.lines) lineEntryId.set(line.id, entry.id)
  const splitLineIds = new Set(context.sourceLinks.map((l) => l.sourceLineId))
  const selectableLineIds = new Set(context.candidates.flatMap((c) => c.lines.filter((l) => l.selectable).map((l) => l.line.id)))

  const checkedLineIds: number[] = []
  const droppedLines: DroppedLine[] = []
  for (const lineId of snapshot.sourceLineIds) {
    const entryId = lineEntryId.get(lineId)
    if (entryId === undefined) droppedLines.push({ lineId, reason: 'deleted', entryId: null })
    else if (splitLineIds.has(lineId)) droppedLines.push({ lineId, reason: 'alreadySplit', entryId })
    else if (!selectableLineIds.has(lineId)) droppedLines.push({ lineId, reason: 'notTarget', entryId })
    else checkedLineIds.push(lineId)
  }

  const notices: string[] = []

  const caseMissing = snapshot.caseGroupId !== null && !context.caseGroupIds.has(snapshot.caseGroupId)
  const caseGroupId = caseMissing ? null : snapshot.caseGroupId
  if (caseMissing) notices.push(`案件「${snapshot.summary.caseName}」が見つからないため、未選択に戻しました`)

  const memberIds = new Set(context.members.map((m) => m.id))
  const counterpartyIds = new Set(context.counterparties.map((c) => c.id))
  let missingPartners = 0
  const participants = snapshot.participants.map((p) => {
    if (p.targetId === null) return { ...p }
    const exists = p.kind === 'householdMember' ? memberIds.has(p.targetId) : counterpartyIds.has(p.targetId)
    if (exists) return { ...p }
    missingPartners += 1
    return { ...p, targetId: null }
  })
  if (missingPartners > 0) notices.push(`分担相手${missingPartners}人が見つからないため、未選択に戻しました`)

  const usableBatchIds = new Set(context.batches.filter((b) => b.isActive).map((b) => b.id))
  const batchPicks: Record<string, string> = {}
  let unusableBatches = 0
  for (const [key, pick] of Object.entries(snapshot.batchPicks)) {
    if (pick === 'new' || usableBatchIds.has(Number(pick))) batchPicks[key] = pick
    else unusableBatches += 1
  }
  if (unusableBatches > 0) notices.push(`選んだ精算バッチ${unusableBatches}件が使えないため、選択を外しました`)

  const bookkeeperMissing = snapshot.bookkeeperMemberId !== null && !memberIds.has(snapshot.bookkeeperMemberId)
  const bookkeeperMemberId = bookkeeperMissing ? null : snapshot.bookkeeperMemberId
  if (bookkeeperMissing) notices.push('起票者が見つからないため、選択を外しました')

  return {
    checkedLineIds,
    droppedLines,
    participants,
    allocationMode: snapshot.allocationMode,
    caseGroupId,
    batchPicks,
    memo: snapshot.memo,
    bookkeeperMemberId,
    notices,
  }
}

const REASON_LABEL: Record<DroppedLineReason, string> = {
  alreadySplit: '割勘済み',
  notTarget: '対象外',
  deleted: '削除済み',
}

/** 外した行の内訳(「割勘済み2・対象外1・削除済み3」)。0件の理由は出さない */
export function describeDroppedLines(dropped: readonly DroppedLine[]): string {
  return (['alreadySplit', 'notTarget', 'deleted'] as const)
    .map((reason) => ({ reason, count: dropped.filter((d) => d.reason === reason).length }))
    .filter(({ count }) => count > 0)
    .map(({ reason, count }) => `${REASON_LABEL[reason]}${count}`)
    .join('・')
}
