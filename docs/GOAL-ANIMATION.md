# 目標：Animator、動畫混合、Blend Shape、Sprite 緊密外框

狀態：完成（2026-12-28），在分支 `animation`，尚未併入 `main`。

## 結果

| 達成條件 | 結果 |
|---|---|
| 1、2 Animator 與動畫混合 | 32 個案例全部一致，含 KayKit 角色走路→跑步→跳躍 |
| 3 Blend Shape | 19 個案例全部一致；FBX 的讀取與 Unity 匯入結果相同，GLB 只確認讀得到 |
| 4 Sprite 緊密外框 | 12 個案例全部一致；外框是我們自己算的，匯出時交給 Unity 使用 |
| 5 編輯、存檔、匯出 | 已在編輯器實際操作；Unity 6000.3 與 2022.3 都能匯入，重新匯入會更新同一批檔案。整套 748 個案例有 744 個一致，沒過的 4 個與之前相同 |

限制列在 [BENCH.md](BENCH.md) 的「仍有的差異」。

## 目標

補上「從角色與圖片表面發射」還缺的四項，讓粒子跟著真正遊戲裡的角色動作與圖片外形發射，並與 Unity 6 URP 比對。

## 怎樣算達成

1. **Animator**：來源物件可以排出數個狀態與轉換（Exit Time、Transition Duration、Offset），網頁與 Unity 的 Animator Controller 播出同樣的動作。
2. **動畫混合**：狀態之間的過渡，以及 1D Blend Tree，骨頭的位置、旋轉與縮放和 Unity 一致。
3. **Blend Shape**：FBX 與 GLB 的 Blend Shape 都讀得到，可以手動給權重，也會跟著動畫變；粒子從變形後的表面發射。
4. **Sprite 緊密外框**：可以選 Full Rect 或 Tight；Tight 沿著不透明的部分發射。
5. 四項都能編輯、存檔、復原、匯出到 Unity；舊檔案能開，685 個舊案例不變差。

## 不能妥協

與 [前一個目標](GOAL-SHAPE-SOURCES.md) 相同：以 Unity 實測為準、不放寬判定標準、沒做到的如實寫出、只用授權清楚的素材。
