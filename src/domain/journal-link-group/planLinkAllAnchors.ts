export interface LinkAllAnchorsPlan {
  /** newEntryIdsを参加させる既存グループ(元仕訳が所属するグループ。グループ同士は統合しない) */
  joinGroupIds: number[]
  /** 新規に作るグループのメンバー。作らないときはnull */
  createGroupEntryIds: number[] | null
}

/**
 * 割勘で、選んだ全ての元仕訳と割勘仕訳を関連仕訳グループで結ぶ判定(計画Issue #363)。
 * planJoinOrCreateGroupsは、元仕訳の1件でも既存グループに所属すると既存グループへの参加だけを計画し、
 * 未所属の元仕訳を結ばずに落とす(精算の橋渡しでは意図した仕様)。割勘では全ての元仕訳から割勘仕訳が辿れる必要があるため、
 * - どの元仕訳も未所属: 全てを含む新規グループ1つ(従来と同じ)
 * - それ以外: 割勘仕訳を元仕訳の既存グループへ参加させ(既存グループは統合しない)、未所属の元仕訳が
 *   あれば、それらと割勘仕訳で新規グループを作る
 * DBアクセスなしの純粋関数。
 */
export function planLinkAllAnchors(
  anchorEntryIds: readonly number[],
  newEntryIds: readonly number[],
  existingGroupIdsByEntryId: ReadonlyMap<number, readonly number[]>,
): LinkAllAnchorsPlan {
  const anchors = [...new Set(anchorEntryIds)]
  const newIds = [...new Set(newEntryIds)]
  const joinGroupIds = [...new Set(anchors.flatMap((id) => existingGroupIdsByEntryId.get(id) ?? []))]
  const ungrouped = anchors.filter((id) => (existingGroupIdsByEntryId.get(id) ?? []).length === 0)

  if (ungrouped.length === 0) return { joinGroupIds, createGroupEntryIds: null }
  return { joinGroupIds, createGroupEntryIds: [...ungrouped, ...newIds] }
}
