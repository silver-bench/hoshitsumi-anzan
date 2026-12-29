# ホシツミ暗算（HOSHITSUMI）開発ルール

仕様は `CONTEXT.md`。Three.js + Tone.js、PC/iPad/iPhone Safari で約60fps。

## 層の分離（厳守）
- `src/core/`: 状態・出題・セーブ。DOM/Three.js/Tone.js に依存しない
- `src/render/`: Three.js 描画。状態は読むだけで書き換えない
- `src/ui/`: DOM/入力。core と render の内部に触れず公開API経由

## 実装
- 1 unit = 1m（ゲーム内の高度表記mは別計算。`CONTEXT.md` 6章）
- rAF の delta は `Math.min(delta, 0.05)` でクランプ
- 不要な geometry/material/texture は必ず `.dispose()`
- 最初の起動実装から `F1` / `?debug=1` のHUD（FPS・ドローコール・三角形数）と、読込完了時 `window.__gameReady = true`
- 繰り返し要素は `InstancedMesh` + テクスチャ共有
- 禁止: 細い草花、アルファ抜き多用、数字が読みにくくなるBloom

## iPhone / iPad Safari（必須）
- `100dvh` + `env(safe-area-inset-*)`（viewport は `viewport-fit=cover`）
- `touch-action: manipulation` + `user-select: none`（連打ズーム防止）
- 初回タップで `Tone.js` 音声アンロック

## Blender
- `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe --background --factory-startup --python x.py`
- 常に1プロセスのみ。AOベイクは1モデルを隔離して実行
- GLB書き出し後は必ず再インポート検査スクリプトを通す（法線反転・非多様体・重複三角形・三角形数・ファイルサイズ）
- スクリプトは `blender/chars/`、出力は `assets_web/chars/`
- 確認レンダー: Cycles CPU、800x600、約24サンプル

## キャラ造形チェック
- `assets_raw/refs/` の参照画像と比較
- 正面・斜め45度・横の3アングルで必ず目視
- 修正ループは1体最大2周

## トークン節約
- ファイル丸読み禁止（grep + 行指定）
- テストは変更箇所を1回
- 視覚確認は `__gameReady` 後に最小枚数（必要箇所の1:1拡大クロップ含む）
- 未確認は推測せず「未確認」と報告
