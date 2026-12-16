/**
 * sha256Hex の単体テスト。
 * 取込んだCSVの生バイトから SHA-256(16進小文字64桁)を求める純関数を、公開されているテストベクタで検証する。
 * 外部依存なし(Web Crypto を使わないのは、同期で呼べることと、テスト環境による有無の差を避けるため。計画Issue #417)。
 */
import { describe, expect, it } from 'vitest'
import { sha256Hex } from './sha256Hex'

const utf8 = (text: string) => new TextEncoder().encode(text)

describe('sha256Hex', () => {
  it('空のバイト列は既知のハッシュ(e3b0c442…)になる', () => {
    expect(sha256Hex(new Uint8Array())).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('"abc" は FIPS 180-2 のテストベクタと一致する', () => {
    expect(sha256Hex(utf8('abc'))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('ブロック境界をまたぐ448bitの文字列も一致する', () => {
    expect(sha256Hex(utf8('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    )
  })

  it('100万個の "a" も一致する(複数ブロックの繰り返し)', () => {
    expect(sha256Hex(new Uint8Array(1_000_000).fill(0x61))).toBe(
      'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
    )
  })

  it('日本語(UTF-8のマルチバイト)も、Node標準のハッシュと一致する', async () => {
    const { createHash } = await import('node:crypto')
    const bytes = utf8('利用日,利用店名\n2026/11/28,セブン-イレブン')
    expect(sha256Hex(bytes)).toBe(createHash('sha256').update(bytes).digest('hex'))
  })
})
