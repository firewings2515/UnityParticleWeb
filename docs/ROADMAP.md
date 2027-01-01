# 還沒做的

已完成的階段見 [history/STAGES.md](history/STAGES.md)，做了但和 Unity 還有差距的見 [DIFFERENCES.md](DIFFERENCES.md)。

| 項目 | 原因 |
|---|---|
| 自訂 shader 的 Stencil、GrabPass、UsePass、3D 貼圖與附加光源 | 遇到時會寫出來，不會默默畫錯 |
| 在網頁上編輯 Shader Graph 的節點 | 網頁執行的是 Unity 為它產生的程式碼，改節點要回 Unity |
| Shader Graph 的 Clear Coat，以及 Object 節點的 Bounds | 前者畫出來但沒有那一層（會寫出來），後者會顯示洋紅色 |
| Shader Graph 的 2D Sprite、UI、Decal、Terrain、Fullscreen 範本，以及 3D 貼圖與貼圖陣列的節點 | 不是給粒子用的，或網頁沒有這種貼圖 |
| Lights | 每顆粒子帶一盞燈，要有場景物件才看得出效果 |
| Collision 的 World 模式 | 需要 Unity 場景裡的物件 |
| Animator 的參數條件、Layer、Avatar Mask、2D Blend Tree | 目前每個狀態只有一個由 Exit Time 觸發的轉換 |
| Sub Emitters 的 Trigger 與 Manual | Manual 由遊戲程式觸發；Trigger 尚未測量 |
| 力場的 Rotation Randomness 與 Vector Field | 前者尚未測量，後者需要 3D 貼圖 |
