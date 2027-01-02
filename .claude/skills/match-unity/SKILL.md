---
name: match-unity
description: 讓網頁的粒子模擬、渲染或 shader 和真正的 Unity 一致，並用 Unity 驗證。修改 src/core、src/render、src/shader、unity-package，新增粒子功能，或懷疑結果和 Unity 不同時使用。
---

# 和 Unity 對齊

Unity 的規則常和直覺或文件不同，所以先量再寫。已經量過的在 [docs/unity/](../../../docs/README.md)，先查，不用重量。

## 流程

1. **做最小案例。** 畫面類加在 `src/bench/`（`cases.ts` 是總表；`motion`、`shaderCases`、`sources`、`sprites`、`views`、`animation` 依主題分）。粒子數與亂數類加在 `tapeCases.ts`。
2. **讓 Unity 跑**：`npm run bench:unity -- '^案例開頭'`。只跑相關案例約 1 分鐘，全部約 8 分鐘，請放背景。
3. **看差異**：`npm run dev` 後開 `/bench.html`（`?only=正規式`）。`document.body.dataset.done` 出現後，`window.bench` 是每個案例的結果。
4. **改網頁**，重新整理 `/bench.html`；不必重跑 Unity。
5. **記錄**：規則寫進 `docs/unity/` 對應的檔案，還有差距的寫進 [docs/DIFFERENCES.md](../../../docs/DIFFERENCES.md)。

## 指令

| 要確認 | 指令 |
|---|---|
| 沒弄壞其他東西 | `npm test`、`npm run typecheck` |
| Unity 工具在各版本都能編譯（不啟動 Unity） | `npm run check:package` |
| 不開視窗跑 `/bench.html`；分辨是不是顯示卡造成的 | `npm run bench:web -- 正規式`；兩邊都用 WARP，見 [docs/BENCH.md](../../../docs/BENCH.md) |
| 匯出到 Unity 再讀回來 | `npm run bench:unity -- --trip 正規式`，再 `npm run bench:trip` 與 `/bench.html?trip` |
| 每一步的粒子數與逐顆數值 | [docs/BENCH.md](../../../docs/BENCH.md) 的「逐步比對粒子數」 |
| 速度 | `npm run bench:speed -- <比較的版本>` |

改到核心模擬或共用的渲染時，合併前跑一次全部案例；只動介面或文件不需要。

## 要知道的事

- 一次只能有一個 Unity 開著 `unity-bench`。每次執行會覆蓋 `results.json`，只剩這次的案例。
- 已知沒過的案例列在 DIFFERENCES.md。新的失敗先查原因；是測試值剛好落在進位邊界時換值，不要放寬標準。
- 同樣的 Seed 要逐顆相同。多抽或少抽一次亂數，後面全部會錯。
- 編譯後的 Unity 程式不要反組譯；以輸出結果推規則。
