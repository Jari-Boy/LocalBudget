/**
 * 圧縮なし(store)のZIPを組み立てる(計画Issue #417、証憑の一括ダウンロード)。
 * 原本CSVは加工せずそのまま格納するのが目的で、圧縮は要らない。外部ライブラリを増やさないため手書きにした
 * (docs/architecture.md 11章のサプライチェーン方針、docs/decisions/2026-12-16-07)。
 * ファイル名はUTF-8(言語エンコーディングフラグ bit11)。ZIP64は扱わない(合計4GiB未満の前提)。
 */
export interface ZipEntry {
  name: string
  content: Uint8Array
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** ZIP内の名前を重ならないようにする。同名は拡張子の前に「 (2)」「 (3)」を付け、パス区切りは「_」にする */
export function uniqueZipEntryNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((raw) => {
    const name = raw.replace(/[\\/]/g, '_')
    let candidate = name
    let n = 2
    while (used.has(candidate)) {
      const dot = name.lastIndexOf('.')
      candidate = dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
      n += 1
    }
    used.add(candidate)
    return candidate
  })
}

// 固定の更新日時(1980-01-01 00:00)。再現性のため、現在時刻は入れない
const DOS_TIME = 0
const DOS_DATE = (0 << 9) | (1 << 5) | 1

export function buildStoreZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const prepared = entries.map((e) => ({ nameBytes: encoder.encode(e.name), content: e.content, crc: crc32(e.content) }))
  const localSize = prepared.reduce((s, e) => s + 30 + e.nameBytes.length + e.content.length, 0)
  const centralSize = prepared.reduce((s, e) => s + 46 + e.nameBytes.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let p = 0
  const offsets: number[] = []
  for (const e of prepared) {
    offsets.push(p)
    view.setUint32(p, 0x04034b50, true)
    view.setUint16(p + 4, 20, true)
    view.setUint16(p + 6, 0x0800, true)
    view.setUint16(p + 8, 0, true)
    view.setUint16(p + 10, DOS_TIME, true)
    view.setUint16(p + 12, DOS_DATE, true)
    view.setUint32(p + 14, e.crc, true)
    view.setUint32(p + 18, e.content.length, true)
    view.setUint32(p + 22, e.content.length, true)
    view.setUint16(p + 26, e.nameBytes.length, true)
    view.setUint16(p + 28, 0, true)
    out.set(e.nameBytes, p + 30)
    out.set(e.content, p + 30 + e.nameBytes.length)
    p += 30 + e.nameBytes.length + e.content.length
  }
  const centralStart = p
  prepared.forEach((e, i) => {
    view.setUint32(p, 0x02014b50, true)
    view.setUint16(p + 4, 20, true)
    view.setUint16(p + 6, 20, true)
    view.setUint16(p + 8, 0x0800, true)
    view.setUint16(p + 10, 0, true)
    view.setUint16(p + 12, DOS_TIME, true)
    view.setUint16(p + 14, DOS_DATE, true)
    view.setUint32(p + 16, e.crc, true)
    view.setUint32(p + 20, e.content.length, true)
    view.setUint32(p + 24, e.content.length, true)
    view.setUint16(p + 28, e.nameBytes.length, true)
    view.setUint32(p + 42, offsets[i], true)
    out.set(e.nameBytes, p + 46)
    p += 46 + e.nameBytes.length
  })
  view.setUint32(p, 0x06054b50, true)
  view.setUint16(p + 8, prepared.length, true)
  view.setUint16(p + 10, prepared.length, true)
  view.setUint32(p + 12, centralSize, true)
  view.setUint32(p + 16, centralStart, true)
  return out
}
