# 目標：自訂 shader

狀態：三個步驟都完成（2026-12-28）。

## 目標

把 Unity 專案裡的 `.shader` 檔直接放進網頁，粒子畫出來和 Unity 6 URP 一致；調好後連同 shader、材質設定與 Custom Data 一起匯出回 Unity。

## 順序與進度

| 步驟 | 狀態 |
|---|---|
| 1. 常用函式、Custom Data、Custom Vertex Streams | 完成 |
| 2. Amplify Shader Editor（ASE）產生的 shader | 完成，用兩個實際的特效 shader 驗證 |
| 3. 手寫 HLSL：先 InnoGames 的小檔，再 Soung、VFX Essential，最後以 NOVA 驗收 | 完成 |

## 做法

讀 `.shader` 裡的 HLSL，轉成 GLSL 執行。ASE 檔案也是讀它產生的 HLSL，不解析節點，所以不受節點種類限制。URP 的函式庫不包含在內，常用函式在 `src/shader/library.ts` 重寫。遇到不認得的函式、變數或引用檔就停下來寫出名稱，材質以洋紅色顯示，不會猜。

## 結果

- 213 個 shader 案例全部與 Unity 一致，標準與其他案例相同。其中 23 個使用兩個實際的 ASE 特效 shader，51 個使用手寫的公開 shader：NOVA Unlit／Lit 32 個、VFX Essential 14 個、InnoGames 5 個。
- 另外拿 218 個公開的 shader 檔各畫一次，208 個一致；其中真的有畫面的是 136 個，細節見 [BENCH.md](BENCH.md)。
- 全部 961 個案例有 957 個一致，沒過的 4 個與之前相同。
- Unity 6000.3 與 2022.3 都能匯入含 shader 的特效，shader 編譯沒有錯誤；2022.3 沒有比對畫面。

限制列在 [BENCH.md](BENCH.md) 的「仍有的差異」。

## 不能妥協

與 [前一個目標](GOAL-SHAPE-SOURCES.md) 相同：以 Unity 實測為準、不放寬判定標準、沒做到的如實寫出、只有授權清楚的檔案才進版控。
