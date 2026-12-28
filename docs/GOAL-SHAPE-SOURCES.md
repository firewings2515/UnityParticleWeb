# 目標：從模型、角色和圖片的表面發射粒子

狀態：完成（2026-12-28），已併入 `main`。

## 結果

| 達成條件 | 結果 |
|---|---|
| 1. 會動的角色 | FBX 與 GLB 都能載入；KayKit 骷髏角色的骨架、頂點與 Unity 匯入的結果一致 |
| 2. 編輯、存檔、復原 | 完成；存檔會包含模型，重新整理後模型還在 |
| 3. 與 Unity 比對 | 新增 129 個案例，128 個一致；沒通過的 `src-mr-center` 是 Unity 的捨入誤差，見 [BENCH.md](BENCH.md) 的「仍有的差異」 |
| 4. 匯出 | 包含與不包含角色都在 Unity 6000.3 與 2022.3 測過；重新匯入會保留使用者放的角色 |
| 5. 沒有退步 | 556 個舊案例仍是 553 個一致，沒通過的是原本那 3 個；舊檔案能開 |

順便修正：Mesh 頂點的 Loop 與 Ping-Pong 在同一步出生多顆粒子時的順序，現在與 Unity 相同。

## 目標

在網頁上讓粒子從 Mesh Renderer、Skinned Mesh Renderer、Sprite（含 Sprite Renderer）的表面發射，畫面與數值盡可能和 Unity 6 URP 一致，並能匯出到 Unity 直接使用。

最終目的不變：讓 AI 在網頁上調特效，比在 Unity 裡更快，而且結果可信。

## 怎樣算達成

1. 載入一個會動的角色（FBX 或 GLB），粒子會跟著動作中的身體表面發射。
2. 三種來源的參數都能在 Inspector 編輯、存檔、復原。
3. 同一份設定在 Unity 和網頁並排比對，沿用現有判定標準；沒通過的逐一列出原因。
4. 匯出到 Unity 後能用：可選擇包含角色模型，或匯入後指定專案裡的角色。
5. 原有功能沒有退步：舊檔案能開，556 個舊案例的結果不變差。

## 不能妥協

- 規則以 Unity 實測為準，不憑印象猜。
- 不放寬判定標準來湊「一致」。
- 沒做到或沒驗證的，如實寫出來。
- 只用授權清楚的免費素材（CC0、CC BY），附上來源；不註冊帳號、不付費、不安裝新軟體。
- 不改動 `E:\sideproj\UnityParticleWeb` 以外的專案。

## 可以自行調整

- 任務順序、程式架構、介面配置、測試案例的內容與數量。
- 換用其他符合授權條件的素材。
- 發現更好的做法時直接改用，並在報告說明原因。
- 某項卡住時先做其他項目，之後換方法再試；確定做不到才列為限制。
- 為了達成目標而需要的相關修正，可以一起做。

## 取捨的優先順序

與 Unity 一致 > 匯出能用 > 功能完整 > 介面美觀。

## 目前的路線（可調整）

1. 來源物件：Hierarchy 新節點、存檔、匯出成 prefab 子物件
2. Mesh Renderer：內建網格、OBJ、Single Material、Mesh Colors
3. Sprite、Sprite Renderer：Pixels Per Unit、Pivot、Flip；外框先用 Full Rect
4. 讀取角色：FBX、GLB、選擇動畫；大檔案改存 IndexedDB
5. Skinned Mesh 發射：先用自製的兩節骨架逐顆比對，再用真實角色
6. 匯出：不含模型（重新匯入時保留指定的角色）、含模型（網格、骨架、單一動畫、基本貼圖）
7. 收尾：整套比對、Unity 2022.3 匯入、文件

不做：Animator 狀態機與動畫混合（之後在 [GOAL-ANIMATION.md](GOAL-ANIMATION.md) 完成）。

## 預定素材

放在 `external/`，不進版控。

| 檔案 | 大小 | 授權 |
|---|---|---|
| KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0：`Skeleton_Minion.fbx`、`.glb`、`skeleton_texture.png` | 21.9 MB、4.8 MB、17 KB | CC0 |
| KhronosGroup/glTF-Sample-Assets：`RiggedSimple.glb` | 15 KB | CC BY 4.0 |
| KhronosGroup/glTF-Sample-Assets：`Fox.glb` | 163 KB | 模型 CC0，骨架與動畫 CC BY 4.0 |
