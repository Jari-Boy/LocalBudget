/**
 * buildStoreZip の単体テスト。
 * 証憑の一括ダウンロードに使う、圧縮なし(store)のZIPを組み立てる純関数を検証する。
 * 外部依存なし。書き出したZIPはNode標準の zlib(CRC32)と、ZIP仕様のヘッダ構造を直接読んで確かめる(計画Issue #417)。
 */
import { describe, expect, it } from 'vitest'
import { crc32, buildStoreZip, uniqueZipEntryNames } from './buildStoreZip'

const utf8 = (text: string) => new TextEncoder().encode(text)

describe('crc32', () => {
  it('"123456789" は標準のチェック値 CBF43926 になる', () => {
    expect(crc32(utf8('123456789'))).toBe(0xcbf43926)
  })

  it('空のバイト列は 0', () => {
    expect(crc32(new Uint8Array())).toBe(0)
  })
})

describe('buildStoreZip', () => {
  it('ファイル1つのZIPは、ローカルヘッダ・中央ディレクトリ・終端レコードの順で、署名が正しい', () => {
    const zip = buildStoreZip([{ name: 'a.csv', content: utf8('hello') }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    // 終端レコードは末尾22バイト
    const eocd = zip.byteLength - 22
    expect(view.getUint32(eocd, true)).toBe(0x06054b50)
    expect(view.getUint16(eocd + 10, true)).toBe(1) // 全エントリ数
    const cdOffset = view.getUint32(eocd + 16, true)
    expect(view.getUint32(cdOffset, true)).toBe(0x02014b50)
  })

  it('原本のバイト列を加工せずそのまま格納する(圧縮方式は0=store)', () => {
    const content = new Uint8Array([0x82, 0xa0, 0x82, 0xa2, 0x0d, 0x0a])
    const zip = buildStoreZip([{ name: 'a.csv', content }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint16(8, true)).toBe(0)
    expect(view.getUint32(14, true)).toBe(crc32(content))
    expect(view.getUint32(18, true)).toBe(content.length)
    const nameLen = view.getUint16(26, true)
    const start = 30 + nameLen
    expect(Array.from(zip.slice(start, start + content.length))).toEqual(Array.from(content))
  })

  it('日本語のファイル名はUTF-8で、言語エンコーディングフラグ(bit11)を立てる', () => {
    const zip = buildStoreZip([{ name: '明細.csv', content: utf8('x') }])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800)
    const nameLen = view.getUint16(26, true)
    expect(new TextDecoder().decode(zip.slice(30, 30 + nameLen))).toBe('明細.csv')
  })

  it('複数ファイルでは、中央ディレクトリの各オフセットが対応するローカルヘッダを指す', () => {
    const zip = buildStoreZip([
      { name: 'a.csv', content: utf8('1') },
      { name: 'b.csv', content: utf8('22') },
    ])
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    const eocd = zip.byteLength - 22
    expect(view.getUint16(eocd + 10, true)).toBe(2)
    let p = view.getUint32(eocd + 16, true)
    for (let i = 0; i < 2; i += 1) {
      const localOffset = view.getUint32(p + 42, true)
      expect(view.getUint32(localOffset, true)).toBe(0x04034b50)
      p += 46 + view.getUint16(p + 28, true)
    }
  })

  it('空の一覧でも、終端レコードだけの正しいZIPになる', () => {
    expect(buildStoreZip([]).byteLength).toBe(22)
  })
})

describe('uniqueZipEntryNames', () => {
  it('同じ名前が重なったら、拡張子の前に連番を付けて区別する', () => {
    expect(uniqueZipEntryNames(['a.csv', 'a.csv', 'b.csv', 'a.csv'])).toEqual(['a.csv', 'a (2).csv', 'b.csv', 'a (3).csv'])
  })

  it('パス区切りは取り除く(ZIP内でフォルダにならない)', () => {
    expect(uniqueZipEntryNames(['x/y\\z.csv'])).toEqual(['x_y_z.csv'])
  })
})
