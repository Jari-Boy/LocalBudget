---
type: Guide
title: Cloudflare Pagesへのデプロイ手順
description: ビルド設定(npm run build・dist・Node 22)、_headersの自動出力、デプロイ後のcheck:headersでの検査、初回デプロイ前のHSTSの確認とスキーマ凍結の手順。
resource:
  - ../../scripts/security-headers
  - ../../scripts/check-headers.mjs
tags: [guide, deploy, security]
---

# Cloudflare Pagesへのデプロイ手順

ホスティングはCloudflare Pagesに確定している(計画Issue #334、[決定](../decisions/2026-11-30-09.md))。プロジェクトの作成とデプロイはリポジトリの外で行う。GitHub Actionsの自動デプロイ(APIトークンのシークレット登録が要る)は用意していない。

## 1. 初回の本番デプロイの前に

1. **スキーマの凍結を済ませる**。初回の本番デプロイの直前に、[スキーマ変更ガイド](./schema-migration.md)の3の手順を行う。忘れると、以後の差分の書き忘れをCIが検出できない。
2. **HSTSの値を確認する**。`Strict-Transport-Security`は、一度配信するとブラウザが期限まで覚えるので戻しにくい。現在は`max-age=31536000`(1年)だけで、`includeSubDomains`・`preload`は付けていない(`scripts/security-headers/securityHeaders.mjs`)。値を変えるならデプロイの前に直す。
3. **「このアプリについて」の記述が配信元と合っているか確認する**。アプリ内の「このアプリについて」画面(`src/locales/ja/about.json`)には、配信元がCloudflare Pagesで通常のアクセス記録が残りうること、解析・広告・Cookieを使わないことを書いている。配信元や計測の設定を変えたら、この記述も直す(決定は[2026-12-01-01](../decisions/2026-12-01-01.md))。

## 2. プロジェクトの作成とビルド設定

Cloudflareのダッシュボードで、Pagesのプロジェクトを作る(Gitリポジトリとの連携、または`dist`の直接アップロード)。

| 設定 | 値 |
|---|---|
| ビルドコマンド | `npm run build` |
| ビルド出力ディレクトリ | `dist` |
| Nodeのバージョン | 22(CIと同じ。環境変数`NODE_VERSION=22`で指定する) |

- `_headers`(セキュリティヘッダー・キャッシュ方針)は、ビルドで`dist`に自動で出る。手で置かない。内容は`scripts/security-headers/securityHeaders.mjs`だけを直せば、`index.html`のmetaと同時に変わる。
- `public/`に`_headers`を別に置かない(二重管理でずれる)。

## 3. デプロイ後の検査

公開URLに対して、応答ヘッダーが定義どおりか検査する。

```bash
npm run check:headers -- https://<ドメイン>
```

- `/`・`/index.html`・`/sw.js`・`/manifest.webmanifest`・`/assets/`配下1件を調べ、**すべてOK**と出ることを確認する。
- ネットワークに接続するので、CI(PR)には含めない。デプロイのたびに手で実行する。
- localhostはHTTPでもよい(`wrangler pages dev`などで手元の確認に使える)。

## 4. 独自ドメインの確定後

独自ドメインが決まったら、HSTSの`includeSubDomains`・`preload`を検討する。`preload`はブラウザのリストに載ると取り消しにくいので、サブドメインを含めて常にHTTPSで配信できると確かめてから付ける。変えるときは新しい決定を足す。

## 関連

- [アーキテクチャ方針](../architecture.md)の11章(CSP・セキュリティ)と7章(PWA)。
- [技術知見](./knowledge.md)の、本番ビルドのdata:インライン化とCSPの項。
