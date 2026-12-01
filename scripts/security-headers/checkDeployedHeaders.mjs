/**
 * デプロイ後の公開URLの応答ヘッダーの検査(計画Issue #334 項目2)。scripts/check-headers.mjs(CLI)の本体。
 * ネットワークには fetchImpl 経由でだけ触れるので、偽の fetch でテストできる。
 *
 * 検査するパス: / ・ /index.html ・ /sw.js ・ /manifest.webmanifest ・ /assets/配下のスクリプト1件・
 * 存在しないパス(SPAのフォールバック。index.htmlが200で返り、全ページのヘッダーが付くこと)。
 * /sw.js などは、ファイルが無いときSPAのフォールバック(text/html)が200で返るので、中身の種類
 * (Content-Type)も確かめて、取り違えを見逃さない。
 */
import { checkResponseHeaders } from './securityHeaders.mjs'

/** SPAのフォールバック(存在しないパスにindex.htmlが返る)を確かめるための、存在しないパス */
const FALLBACK_PATH = '/__no-such-page__'

/** ファイルが無いときのSPAフォールバック(text/html)を見分けるための、期待するContent-Type */
const JAVASCRIPT = /javascript/
const JSON_TYPE = /json/

/** 1つのパスを取得して、問題の一覧を返す(取得の失敗も問題として返し、例外にしない) */
async function inspect(fetchImpl, origin, path, { headerPath = path, contentType = null } = {}) {
  let response
  try {
    response = await fetchImpl(`${origin}${path}`)
  } catch (error) {
    return [`取得に失敗しました: ${error instanceof Error ? error.message : String(error)}`]
  }
  if (!response.ok) return [`HTTP ${response.status} で取得できません`]

  const problems = checkResponseHeaders(headerPath, (name) => response.headers.get(name))
  if (contentType) {
    const actual = response.headers.get('Content-Type') ?? ''
    if (!contentType.test(actual)) {
      problems.push(`Content-Type が想定と違います(実際: ${actual || 'なし'})。ファイルが無く、SPAのフォールバックが返っている可能性があります`)
    }
  }
  return problems
}

/**
 * baseUrl の公開サイトを検査する。{ ok, lines } を返す(lines は表示用の行)。
 * baseUrl がURLとして解釈できなければ例外を投げる(呼び出し側が使い方を出す)。
 */
export async function checkDeployedHeaders(baseUrl, { fetchImpl = fetch } = {}) {
  let origin
  let hostname
  try {
    const url = new URL(baseUrl)
    origin = url.origin
    hostname = url.hostname
  } catch {
    throw new Error(`URLとして解釈できません: ${baseUrl}`)
  }

  const lines = []
  let ok = true
  const report = (path, problems) => {
    if (problems.length === 0) {
      lines.push(`OK   ${path}`)
    } else {
      ok = false
      lines.push(`NG   ${path}`, ...problems.map((problem) => `       - ${problem}`))
    }
  }

  // HSTSはHTTPSの応答でだけ有効。ローカル(wrangler pages dev など)の確認では、HTTPでもよい
  const isLocal = ['localhost', '127.0.0.1'].includes(hostname)
  if (!origin.startsWith('https://') && !isLocal) {
    ok = false
    lines.push('NG   公開URLがHTTPSではありません(HSTSはHTTPSの応答でだけ有効です)')
  }

  report('/', await inspect(fetchImpl, origin, '/'))
  report('/index.html', await inspect(fetchImpl, origin, '/index.html'))
  report('/sw.js', await inspect(fetchImpl, origin, '/sw.js', { contentType: JAVASCRIPT }))
  report('/manifest.webmanifest', await inspect(fetchImpl, origin, '/manifest.webmanifest', { contentType: JSON_TYPE }))

  // /assets/配下は、HTMLから参照されているスクリプトを1件探して検査する。見つからなければ、検査の漏れなのでNGにする
  let assetPath = null
  try {
    const html = await (await fetchImpl(`${origin}/`)).text()
    assetPath = /\/assets\/[^"'\s]+\.js/.exec(html)?.[0] ?? null
  } catch {
    // 取得の失敗は、上の / の検査ですでにNGとして出ている
  }
  if (assetPath) {
    report(assetPath, await inspect(fetchImpl, origin, assetPath, { contentType: JAVASCRIPT }))
  } else {
    report('/assets/*', ['HTMLから /assets/ 配下のスクリプトを見つけられず、immutable のキャッシュを検査できません'])
  }

  // SPAのフォールバック。存在しないパスにも、全ページ向けのヘッダーが付くこと(ページと同じ扱いで検査する)
  report(FALLBACK_PATH, await inspect(fetchImpl, origin, FALLBACK_PATH, { headerPath: '/' }))

  return { ok, lines }
}
