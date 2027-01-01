# UnityParticleWeb：給 AI 的入口

在網頁上重現 Unity 6 URP 的粒子系統，讓 AI 調特效比在 Unity 裡快，而且結果可信。使用者看繁體中文。

## 依任務選一份讀

| 任務 | 先讀 |
|---|---|
| 做特效、調特效、看特效長什麼樣 | [.claude/skills/tune-effect/SKILL.md](.claude/skills/tune-effect/SKILL.md) |
| 改模擬、渲染或 shader，或懷疑和 Unity 不同 | [.claude/skills/match-unity/SKILL.md](.claude/skills/match-unity/SKILL.md) |
| 處理別的專案送來的測試回饋 | [.claude/skills/feedback-report/SKILL.md](.claude/skills/feedback-report/SKILL.md) |
| 改介面 | 直接看 `src/ui/`；功能清單在 [docs/EDITOR.md](docs/EDITOR.md) |

## 常用指令

```powershell
npm run dev            # 網址看它印出的那一行；/look.html 看圖、/compare.html 比對錄影、/bench.html 看 Unity 測試
npm test               # 單元測試，約 10 秒
npm run typecheck
npm run effect         # 特效檔：fields、new、check、slim
```

## 程式在哪裡

| 位置 | 內容 |
|---|---|
| `src/core/` | 資料格式（`types.ts`、`defaults.ts`）與模擬。不依賴 three.js，用 Unity 的左手座標 |
| `src/render/` | three.js 繪圖；在這裡才轉成右手座標 |
| `src/shader/` | 把 Unity 的 HLSL 轉成 GLSL |
| `src/ui/`、`src/look/`、`src/compare/`、`src/pixelfx/` | 編輯器、看圖頁、比對頁、PixelFX 頁 |
| `src/bench/`、`unity-bench/` | 一致性測試的網頁端與 Unity 端 |
| `src/unity/`、`unity-package/` | 匯出設定檔，與 Unity 端的匯入、匯出、錄製工具 |
| `local/`、`external/` | 本機資料，不進版控：自己的特效、錄影、報告；下載的第三方素材 |

## 真正的限制

只有這三條，其餘自行判斷：

1. **Git 只放通用的東西。** 其他專案的 shader、材質、貼圖、模型、特效參數、錄影、報告與名稱都留在 `local/`；測試用自己寫的最小案例。授權不明的素材也一樣。
2. **和 Unity 一致的說法要有實測。** 不放寬判定標準來湊通過；沒測、沒過的照實寫。
3. **合併到 `main` 由使用者決定。** 分支上可以自由工作。

更多文件見 [docs/README.md](docs/README.md)。
