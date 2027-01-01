# 完整模擬的規劃

目標：Unity 6 URP 粒子系統的所有參數都能在網頁編輯、模擬，並匯出到 Unity。

每個階段的做法相同：先在 Unity 實測規則，再實作模擬、Inspector 和匯出工具，最後加進一致性測試。測試通過才算完成。

## 階段 1：渲染順序與節點層級（完成）

- 節點層級：父子關係、空物件、拖曳調整、關閉父物件、Transform 的 Scale
- Scaling Mode：Hierarchy、Local、Shape
- Sorting Layer、Order in Layer、Sorting Priority（Render Queue）、Sorting Fudge
- Render Face 的背面剔除

## 階段 2：補齊現有模組的參數（完成）

- Main：3D Start Size、3D Start Rotation
- Shape：Donut、Edge、Rectangle；Arc 與 Radius 的 Mode、Spread、Speed；Align To Direction
- Size／Rotation over Lifetime 的 Separate Axes
- Renderer：Render Alignment、Pivot、Flip、Allow Roll

移到後面的階段：

| 參數 | 原因 | 階段 |
|---|---|---|
| Rate over Distance、Camera Scale | 需要會移動的發射器或相機 | 3 |
| Ring Buffer Mode、Texture Sheet 的 Speed 時間模式 | 與速度或另一套生命週期有關 | 3 |
| Normal Direction | 只影響受光材質 | 5 |
| Shape 的 Mesh、Texture | 需要匯入素材 | 4 |
| Stop Action、Delta Time | 只影響遊戲執行，網頁看不出差別，只做匯出 | 3 |

## 階段 3：影響運動與外觀的模組（完成）

- Velocity／Limit Velocity／Force over Lifetime、Inherit Velocity、Lifetime by Emitter Speed、Color／Size／Rotation by Speed、Noise
- Rate over Distance、Ring Buffer Mode、Texture Sheet 的 Speed 時間模式、移動發射器的預覽
- Camera Scale、Stop Action、Delta Time 只影響遊戲執行，網頁只做匯出

## 階段 4：會產生其他東西的模組（完成）

- Trails（Particles、Ribbon）、Sub Emitters（Birth、Collision、Death）
- Mesh 渲染模式與自訂 OBJ、Shape 的 Mesh 與 Texture
- Collision（Planes）、Triggers（球、方塊、膠囊；只有 Kill）、External Forces（粒子力場）

## 階段 5：URP 材質（完成）

- Particles Lit、Simple Lit、Normal Direction
- Soft Particles、Camera Fading、Distortion

## 階段 6：從模型、角色和圖片的表面發射（完成）

- Hierarchy 的空物件可以顯示網格、Sprite 或角色，當作發射來源
- Shape 的 Mesh Renderer、Skinned Mesh Renderer、Sprite、Sprite Renderer；Single Material、Use Mesh Colors
- 讀取 FBX、GLB 的骨架、動畫與貼圖；匯出時可選擇是否包含角色

- 角色的 Animator 狀態、過渡、1D Blend Tree 與 Blend Shape；Sprite 的 Full Rect 與 Tight

目標與結果見 [GOAL-SHAPE-SOURCES.md](GOAL-SHAPE-SOURCES.md)、[GOAL-ANIMATION.md](GOAL-ANIMATION.md)。

## 階段 7：自訂 shader（完成）

- 讀取 `.shader` 並轉成網頁能執行的 shader；ASE 產生的與手寫的 HLSL 都已驗證，包含多個 Pass、Shader Keywords 與 GPU Instancing
- 材質欄位依 shader 的 Properties 產生；匯出時連同 shader 一起交給 Unity
- Custom Data 模組與 Custom Vertex Streams
- Texture Sheet Animation 的 Sprites 模式：一張圖切成大小不同的 Sprite，或用多張圖片合成
- Sprite Mask 與 Masking，包含 Custom Range

目標與結果見 [GOAL-SHADERS.md](GOAL-SHADERS.md)。

## 階段 8：實際專案的回饋

- Mesh 的 Pivot、不等比縮放下的 Alignment、正交相機與相機設定（完成）
- 全部的 Custom Vertex Streams，包含拖尾用的（完成）
- 死亡後拖尾還在的粒子（完成）
- 比對工具：Unity 錄製、相機與燈光同步、差異熱圖、粒子數、排除圖層、Mesh Bounds、固定 Seed（完成，用法見 README）
- 沒有亂數時粒子數逐步相同，有亂數時平均數量與分布相同（完成，標準與限制見 [BENCH.md](BENCH.md)）
- 回放 Unity 錄下的粒子資料，用來分辨是模擬還是渲染的問題（完成）
- 從 Unity 匯出既有的特效，並列出網頁做不到的設定（完成）；貼圖的 Wrap、Filter、Mipmap（完成）；Renderer 的 Apply Active Color Space（完成）
- 比對頁顯示差異占可見範圍的比例，並指出空白的一邊（完成）
- 比對頁分辨粒子數不同是隨機壽命造成的，還是真的有錯；依階層位置配對圖層（完成）

## 還沒做

| 項目 | 原因 |
|---|---|
| 自訂 shader 的 Stencil、GrabPass、UsePass、3D 貼圖、附加光源與環境反射 | 遇到時會寫出來，不會默默畫錯 |
| 在網頁上編輯 Shader Graph 的節點 | 網頁執行的是 Unity 為它產生的程式碼，改節點要回 Unity |
| Shader Graph 的 2D Sprite、UI、Decal、Terrain、Fullscreen 範本，以及 3D 貼圖與貼圖陣列的節點 | 不是給粒子用的，或網頁沒有這種貼圖 |
| Lights | 每顆粒子帶一盞燈，要有場景物件才看得出效果 |
| Collision 的 World 模式 | 需要 Unity 場景裡的物件 |
| Animator 的參數條件、Layer、Avatar Mask、2D Blend Tree | 目前每個狀態只有一個由 Exit Time 觸發的轉換 |
| Sub Emitters 的 Trigger 與 Manual | Manual 由遊戲程式觸發；Trigger 尚未測量 |
| 重現 Unity 的亂數序列 | 已完成，例外見 [BENCH.md](BENCH.md) 的「仍有的差異」 |
| 力場的 Rotation Randomness 與 Vector Field | 前者尚未測量，後者需要 3D 貼圖 |
