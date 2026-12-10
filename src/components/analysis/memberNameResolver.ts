/**
 * 世帯メンバーのidから名前を引く関数を作る(分析画面のダイアログの表の「起票者」。計画Issue #364)。
 * 見つからないidは空文字にする。DB非依存。
 */
export function memberNameResolver(members: readonly { id: number; name: string }[]): (householdMemberId: number) => string {
  const nameById = new Map(members.map((member) => [member.id, member.name]))
  return (householdMemberId) => nameById.get(householdMemberId) ?? ''
}
