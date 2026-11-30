/**
 * 科目・取引先・プロジェクトの統合(merge)の共通オプション(計画Issue #315)。
 * deleteSources を true にすると、統合元を参照するデータをすべて統合先へ付け替えたうえで、
 * 統合元をマスタから削除する。省略または false なら、従来どおり統合元を残す。
 */
export interface MergeOptions {
  deleteSources?: boolean
}
