import type { Database } from 'sql.js'
import { InvalidBackupFileError } from './InvalidBackupFileError'

interface SchemaObject {
  type: string
  name: string
  tblName: string
  sql: string
}

/**
 * SQLiteが自動で作る内部オブジェクトだけを、比較から除く限定列挙。
 * `sqlite_`で始まる名前を一律に除くと、PRAGMA writable_schemaでsqlite_masterへ直接書かれた
 * `sqlite_evil`などのトリガー・ビューが検証をすり抜ける(SQLiteは読み込み時に名前を検査しない)。
 * そのため、内部の表(sqlite_sequence・sqlite_stat1〜4)と、SQL定義を持たない自動索引だけを除く。
 */
function isSqliteInternalObject(type: string, name: string, sql: string): boolean {
  if (type === 'table') return name === 'sqlite_sequence' || /^sqlite_stat[1-4]$/.test(name)
  if (type === 'index') return sql === '' && name.startsWith('sqlite_autoindex_')
  return false
}

function readSchemaObjects(db: Database): SchemaObject[] {
  const rows = db.exec(`SELECT type, name, tbl_name, COALESCE(sql, '') FROM main.sqlite_master`)[0]?.values ?? []
  return rows
    .map((row) => ({
      type: row[0] as string,
      name: row[1] as string,
      tblName: row[2] as string,
      sql: row[3] as string,
    }))
    .filter((o) => !isSqliteInternalObject(o.type, o.name, o.sql))
}

const objectKey = (o: SchemaObject): string => `${o.type}\u0001${o.name}\u0001${o.tblName}`

/**
 * 取り込むDBに、アプリが作らないオブジェクトが無いことを、最新スキーマで作った基準DBとの
 * 許可リスト比較で確かめる(計画Issue #334)。runMigrationsを適用した後のDBで呼ぶ。
 *
 * 取り込んだバイト列は、そのまま保存先へ保存される。細工したトリガー・ビューが入っていると、
 * 以後の書き込みで実行されて、集計値のすり替えやデータの削除ができてしまう。
 * - 種別・名前・所属表の組が基準DBに無いオブジェクト(余計な表・インデックス・トリガー・ビュー)は拒否する
 * - トリガーとビューは実行されるコードなので、SQL全文が基準DBと一致しなければ拒否する
 * - 表とインデックスは、名前だけを比べる(旧バックアップはALTER TABLEで表のSQLが最新と一致しないため、
 *   全文比較では正規の旧バックアップを誤って拒否する)
 * - 基準DBにあって取り込むDBに無いオブジェクトは許す(足りない分はマイグレーションが補う)
 */
export function assertOnlyKnownSchemaObjects(db: Database, reference: Database): void {
  const known = new Map(readSchemaObjects(reference).map((o) => [objectKey(o), o]))
  const unexpected: string[] = []

  for (const object of readSchemaObjects(db)) {
    const expected = known.get(objectKey(object))
    if (expected === undefined) {
      unexpected.push(`${object.type} ${object.name}`)
      continue
    }
    const isCode = object.type === 'trigger' || object.type === 'view'
    if (isCode && expected.sql !== object.sql) {
      unexpected.push(`${object.type} ${object.name} (definition differs)`)
    }
  }

  if (unexpected.length > 0) {
    throw new InvalidBackupFileError(`invalid backup file: unexpected database objects (${unexpected.join(', ')})`)
  }
}
