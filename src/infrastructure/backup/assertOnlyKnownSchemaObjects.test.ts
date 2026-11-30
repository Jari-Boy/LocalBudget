/**
 * assertOnlyKnownSchemaObjects(取り込むDBのスキーマの許可リスト検証)のテスト(計画Issue #334)。
 * 最新スキーマで作った基準DBと比べ、取り込むDBに「アプリが作らないオブジェクト」
 * (余計なトリガー・ビュー・表・インデックス)や、定義を書き換えたトリガー・ビューがあれば
 * InvalidBackupFileErrorで拒否することを確かめる。トリガーとビューは実行されるコードなので
 * SQL全文を比べ、表とインデックスは名前だけを比べる(旧バックアップはALTER TABLEで表のSQLが
 * 最新と一致しないため)。基準DBに無い(古いバージョンで足りない)オブジェクトは許す。
 * 外部依存: sql.js(ネットワークアクセスなし)。
 */
import type { Database } from 'sql.js'
import { describe, expect, it } from 'vitest'
import { createTestDatabase } from '../db/createTestDatabase'
import { runMigrations } from '../db/migrations'
import { assertOnlyKnownSchemaObjects } from './assertOnlyKnownSchemaObjects'
import { InvalidBackupFileError } from './InvalidBackupFileError'

async function latestDb(): Promise<Database> {
  const db = await createTestDatabase()
  runMigrations(db)
  return db
}

describe('assertOnlyKnownSchemaObjects', () => {
  it('最新スキーマと同じDBは何も投げない(履歴の2表を含む)', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).not.toThrow()
  })

  it('アプリが作らないトリガーがあれば拒否する', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    db.run(`CREATE TRIGGER evil AFTER INSERT ON journal_lines BEGIN UPDATE journal_lines SET amount = 1; END`)
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).toThrow(InvalidBackupFileError)
  })

  it('アプリが作らないビューがあれば拒否する', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    db.run('CREATE VIEW evil_view AS SELECT * FROM accounts')
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).toThrow(InvalidBackupFileError)
  })

  it('アプリが作らない表・インデックスがあれば拒否する', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    db.run('CREATE TABLE evil_table (id INTEGER)')
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).toThrow(InvalidBackupFileError)

    const db2 = await latestDb()
    db2.run('CREATE INDEX evil_index ON accounts(name)')
    expect(() => assertOnlyKnownSchemaObjects(db2, reference)).toThrow(InvalidBackupFileError)
  })

  it('アプリのトリガーの定義を書き換えたものは、名前が同じでも拒否する', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    const name = db.exec(`SELECT name FROM sqlite_master WHERE type = 'trigger' LIMIT 1`)[0].values[0][0] as string
    const table = db.exec(`SELECT tbl_name FROM sqlite_master WHERE name = '${name}'`)[0].values[0][0] as string
    db.run(`DROP TRIGGER "${name}"`)
    db.run(`CREATE TRIGGER "${name}" AFTER INSERT ON "${table}" BEGIN DELETE FROM accounts; END`)
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).toThrow(InvalidBackupFileError)
  })

  it('sqlite_で始まる名前のトリガー・ビューも拒否する(writable_schemaで作れるため、名前による除外をしない、evaluator指摘)', async () => {
    const reference = await latestDb()

    const withTrigger = await latestDb()
    withTrigger.run('PRAGMA writable_schema = 1')
    withTrigger.run(
      `INSERT INTO sqlite_master (type, name, tbl_name, rootpage, sql) VALUES ('trigger', 'sqlite_evil', 'journal_lines', 0,
       'CREATE TRIGGER sqlite_evil AFTER INSERT ON journal_lines BEGIN DELETE FROM accounts; END')`,
    )
    expect(() => assertOnlyKnownSchemaObjects(withTrigger, reference)).toThrow(/sqlite_evil/)

    const withView = await latestDb()
    withView.run('PRAGMA writable_schema = 1')
    withView.run(
      `INSERT INTO sqlite_master (type, name, tbl_name, rootpage, sql) VALUES ('view', 'sqlite_evil_view', 'sqlite_evil_view', 0,
       'CREATE VIEW sqlite_evil_view AS SELECT * FROM accounts')`,
    )
    expect(() => assertOnlyKnownSchemaObjects(withView, reference)).toThrow(/sqlite_evil_view/)
  })

  it('SQLiteが作る内部オブジェクト(sqlite_stat1・sqlite_sequence・自動索引)は拒否しない', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    db.run('ANALYZE')
    expect(db.exec(`SELECT name FROM sqlite_master WHERE name = 'sqlite_stat1'`)).not.toEqual([])
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).not.toThrow()
  })

  it('基準DBにあって取り込むDBに無いオブジェクトは許す(旧バージョンの不足はマイグレーションが補う)', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    reference.run('CREATE TABLE only_in_reference (id INTEGER)')
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).not.toThrow()
  })

  it('拒否の理由に、見つかった余計なオブジェクトの名前を含める', async () => {
    const db = await latestDb()
    const reference = await latestDb()
    db.run('CREATE VIEW evil_view AS SELECT * FROM accounts')
    expect(() => assertOnlyKnownSchemaObjects(db, reference)).toThrow(/evil_view/)
  })
})
