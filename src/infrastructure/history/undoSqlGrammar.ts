import type { Database } from 'sql.js'

/** 表名 → その表の列名の集合。取消用SQLが指してよい表・列の許可リスト */
export type KnownTableColumns = ReadonlyMap<string, ReadonlySet<string>>

/**
 * 操作履歴の取消用SQL1件。取消のときにそのままdb.runへ渡されるため、バックアップ(.sqlite)の
 * 履歴表に細工されたSQLを実行しないよう、記録トリガー(OperationHistory)が生成する形だけを許す
 * (計画Issue #334)。
 *
 * 許す形(quote()で値を埋め込んだ、rowid指定の1行):
 * - insertの取消: `DELETE FROM "t" WHERE rowid=N`
 * - updateの取消: `UPDATE "t" SET "c1"=V,"c2"=V WHERE rowid=N`
 * - deleteの取消: `INSERT INTO "t"(rowid,"c1","c2") VALUES(N,V,V)`
 * Vはquote()が作るリテラル(NULL・数値・'文字列'・X'BLOB')だけ。複数文・式・サブクエリ・コメントは
 * 文法に含まれないので拒否される。表と列は許可リスト(いまのDBにある表・列)に含まれる必要がある。
 */
export interface UndoRecordCandidate {
  table: unknown
  op: unknown
  sql: unknown
}

const NULL_LITERAL = /NULL/y
const NUMBER_LITERAL = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const TEXT_LITERAL = /'(?:[^']|'')*'/y
const BLOB_LITERAL = /X'(?:[0-9A-Fa-f]{2})*'/y
const ROWID = /-?\d+/y

/** 先頭からの位置を持つ字句の読み取り。読めなければnull/falseを返し、位置は進めない */
class Scanner {
  private position = 0
  private readonly source: string

  constructor(source: string) {
    this.source = source
  }

  /** 決まった文字列がそのまま続いていれば読み進める */
  literal(text: string): boolean {
    if (!this.source.startsWith(text, this.position)) return false
    this.position += text.length
    return true
  }

  private matchSticky(pattern: RegExp): string | null {
    pattern.lastIndex = this.position
    const match = pattern.exec(this.source)
    if (match === null) return null
    this.position += match[0].length
    return match[0]
  }

  /** `"名前"`(中の"は""でエスケープ)を読み、名前を返す */
  identifier(): string | null {
    if (this.source[this.position] !== '"') return null
    let i = this.position + 1
    let name = ''
    while (i < this.source.length) {
      const ch = this.source[i]
      if (ch === '"') {
        if (this.source[i + 1] === '"') {
          name += '"'
          i += 2
          continue
        }
        this.position = i + 1
        return name
      }
      name += ch
      i += 1
    }
    return null
  }

  /** quote()が作る値(NULL・数値・文字列・BLOB)を1つ読む */
  value(): boolean {
    return (
      this.matchSticky(NULL_LITERAL) !== null ||
      this.matchSticky(BLOB_LITERAL) !== null ||
      this.matchSticky(TEXT_LITERAL) !== null ||
      this.matchSticky(NUMBER_LITERAL) !== null
    )
  }

  rowid(): boolean {
    return this.matchSticky(ROWID) !== null
  }

  atEnd(): boolean {
    return this.position === this.source.length
  }
}

/** `"c1"=V,"c2"=V` の並びを読み、列名を返す。形が違えばnull */
function readAssignments(scanner: Scanner): string[] | null {
  const columns: string[] = []
  for (;;) {
    const column = scanner.identifier()
    if (column === null || !scanner.literal('=') || !scanner.value()) return null
    columns.push(column)
    if (!scanner.literal(',')) return columns
  }
}

/** `"c1","c2"` の並びを読み、列名を返す(先頭のrowid,は呼び出し側が読み済み) */
function readColumnList(scanner: Scanner): string[] | null {
  const columns: string[] = []
  for (;;) {
    const column = scanner.identifier()
    if (column === null) return null
    columns.push(column)
    if (!scanner.literal(',')) return columns
  }
}

function allKnown(columns: readonly string[], known: ReadonlySet<string>): boolean {
  return columns.every((column) => known.has(column))
}

/** 取消用SQLが、記録トリガーの生成する形で、いまのDBにある表・列だけを指すか */
export function isValidUndoRecord(record: UndoRecordCandidate, tables: KnownTableColumns): boolean {
  const { table, op, sql } = record
  if (typeof table !== 'string' || typeof sql !== 'string') return false
  const known = tables.get(table)
  if (known === undefined) return false

  const scanner = new Scanner(sql)
  if (op === 'insert') {
    if (!scanner.literal('DELETE FROM ')) return false
    if (scanner.identifier() !== table) return false
    return scanner.literal(' WHERE rowid=') && scanner.rowid() && scanner.atEnd()
  }
  if (op === 'update') {
    if (!scanner.literal('UPDATE ') || scanner.identifier() !== table || !scanner.literal(' SET ')) return false
    const columns = readAssignments(scanner)
    return (
      columns !== null &&
      allKnown(columns, known) &&
      scanner.literal(' WHERE rowid=') &&
      scanner.rowid() &&
      scanner.atEnd()
    )
  }
  if (op === 'delete') {
    if (!scanner.literal('INSERT INTO ') || scanner.identifier() !== table || !scanner.literal('(rowid,')) return false
    const columns = readColumnList(scanner)
    if (columns === null || !allKnown(columns, known)) return false
    if (!scanner.literal(') VALUES(') || !scanner.rowid()) return false
    for (let i = 0; i < columns.length; i += 1) {
      if (!scanner.literal(',') || !scanner.value()) return false
    }
    return scanner.literal(')') && scanner.atEnd()
  }
  return false
}

/**
 * いまのDBの、履歴表と内部表を除く全表の列を集める(取消用SQLの許可リスト)。
 * 記録トリガーが列を数える方法(PRAGMA main.table_info)と同じにする。
 */
export function readKnownTableColumns(db: Database, excludedTables: readonly string[]): KnownTableColumns {
  const names =
    db.exec(
      `SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'`,
    )[0]?.values.map((row) => row[0] as string) ?? []
  const result = new Map<string, ReadonlySet<string>>()
  for (const name of names) {
    if (excludedTables.includes(name)) continue
    const quoted = `"${name.replace(/"/g, '""')}"`
    const columns = (db.exec(`PRAGMA main.table_info(${quoted})`)[0]?.values ?? []).map((row) => row[1] as string)
    result.set(name, new Set(columns))
  }
  return result
}
