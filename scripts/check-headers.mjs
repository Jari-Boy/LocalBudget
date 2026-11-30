/**
 * デプロイ後の応答ヘッダーの検査(計画Issue #334 項目2)。`npm run check:headers -- <URL>` で実行する。
 * 公開URLの /・/sw.js・/index.html・/manifest.webmanifest・/assets/配下の1ファイルを取得し、
 * scripts/security-headers/securityHeaders.mjs の定義(CSP・HSTS・キャッシュなど)どおりかを調べる。
 * 問題があれば一覧を出して終了コード1で終わる。ネットワークに接続するので、CI(PR)には含めない。
 */
import { SECURITY_HEADERS, checkResponseHeaders } from './security-headers/securityHeaders.mjs'

const baseUrl = process.argv[2]
if (!baseUrl) {
  console.error('使い方: npm run check:headers -- https://example.pages.dev')
  process.exit(2)
}

const origin = new URL(baseUrl).origin

/** 取得したHTMLから、/assets/配下のスクリプトを1つ探す(無ければnull) */
async function findAssetPath() {
  const html = await (await fetch(`${origin}/`)).text()
  return /\/assets\/[^"']+\.js/.exec(html)?.[0] ?? null
}

const paths = ['/', '/index.html', '/sw.js', '/manifest.webmanifest']
const asset = await findAssetPath()
if (asset) paths.push(asset)

let failed = false
for (const path of paths) {
  const response = await fetch(`${origin}${path}`)
  const problems = response.ok
    ? checkResponseHeaders(path, (name) => response.headers.get(name))
    : [`HTTP ${response.status} で取得できません`]
  if (problems.length === 0) {
    console.log(`OK   ${path}`)
  } else {
    failed = true
    console.log(`NG   ${path}`)
    for (const problem of problems) console.log(`       - ${problem}`)
  }
}

// ローカル(wrangler pages dev など)の確認では、HTTPでもよい
const isLocal = ['localhost', '127.0.0.1'].includes(new URL(origin).hostname)
if (!origin.startsWith('https://') && !isLocal) {
  failed = true
  console.log('NG   HTTPSではありません(HSTSはHTTPSの応答でだけ有効です)')
}

console.log(failed ? '\n問題があります' : `\n全て期待どおりです(${Object.keys(SECURITY_HEADERS).length}種類のヘッダー)`)
process.exit(failed ? 1 : 0)
