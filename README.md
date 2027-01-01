# UnityParticleWeb

在瀏覽器裡用接近 Unity Inspector 的方式編輯粒子系統，畫面盡量和 Unity 6 URP 相同。目的是讓 AI 調特效比在 Unity 裡快，而且結果可信。

```powershell
npm install
npm run dev
```

| 頁面 | 用途 |
|---|---|
| `/` | 編輯器：做特效、開啟 Unity 匯出的特效、匯出回 Unity。[說明](docs/EDITOR.md) |
| `/look.html` | 把特效檔在各個時刻的畫面排在一起，給 AI 或人快速檢查 |
| `/compare.html` | 和 Unity 錄下的畫面逐格比對。[說明](docs/COMPARE.md) |
| `/bench.html` | 一致性測試的結果。[說明](docs/BENCH.md) |
| `/pixelfx.html` | PixelFX 比對。[說明](docs/PIXELFX.md) |

Unity 端的匯入、匯出與錄製工具在 [unity-package/](unity-package/README.md)。

## 和 Unity 有多接近

2,543 個測試案例和真正的 Unity 6000.3 並排比對，2,531 個一致。同一個 Seed 會產生逐顆相同的粒子，少數設定例外。仍有的差異見 [docs/DIFFERENCES.md](docs/DIFFERENCES.md)，還沒做的見 [docs/ROADMAP.md](docs/ROADMAP.md)。

## 資料放在哪裡

| 位置 | 內容 | 版控 |
|---|---|---|
| `local/effects/`、`local/recordings/`、`local/reports/` | 你的特效、錄製檔、報告 | 不進 |
| `external/` | 下載的第三方素材，只有測試用得到 | 不進 |
| `unity-bench/Bench/` | 測試的輸出，可以刪除後重跑 | 不進 |
| `tests/fixtures/` | 單元測試用的 Unity 數值 | 進 |

給 AI 的入口是 [AGENTS.md](AGENTS.md)，全部文件的索引在 [docs/README.md](docs/README.md)。
