# Unity 的規則：形狀與發射來源

> Unity 6000.3.31f1 的實測結果。括號裡的 `名稱-*` 是驗證它的測試案例，執行方式見 [BENCH.md](../BENCH.md)。

## Shape 模組

| 項目 | Unity 的行為 |
|---|---|
| Align To Direction | 出生時加上朝向飛行方向的角度，並把 Render Alignment 換成 Local；原本是 World 時維持 World |
| Arc／Edge 的 Loop、Ping-Pong | 位置由播放時間決定，跨週期與 Start Delay 都不歸零，不用亂數。Speed 是每秒幾圈，與 Arc 大小無關，隨機值固定用上限。Spread 對累計圈數取整 |
| Arc 與 Burst | 同一步出生的 Rate 與 Burst 粒子算同一批；Burst Spread 平均分配整批。Loop 模式的 Burst 落在該步開頭的位置，只有一顆在結尾 |
| Donut | 管內半徑均勻分布，不是體積均勻 |
| Randomize Direction | 從 Cone 的 Base 發射時在自己的角度內隨機，其他形狀（包括 Cone 的 Volume）在整個球面 |
| Spherize Direction | 在 Randomize Direction 之後混合，依據還沒被 Randomize Position 移動的位置 |
| Randomize Position | 往任意方向移動，距離剛好等於設定值，所以是球殼，不是方塊也不是實心球 |
| Cone Volume | 長度沿發射方向計算 |

## 網格與會產生其他東西的模組

| 項目 | Unity 的行為 |
|---|---|
| Shape 的 Scale | 連發射方向一起縮放，速度大小不變 |
| Shape 的 Mesh | Vertex 平均抽三角形的角；Edge 與 Triangle 依面積抽三角形。Loop／Ping-Pong 每出生一顆前進一個頂點，同一步裡依出生先後分配，與粒子在陣列中的位置無關。Ping-Pong 在同一步出生超過 4 顆時會跳號：每 4 顆一組，從前一組的編號各加 4，超過結尾就折返一次 |
| Shape 的 Texture | 以各形狀自己的 UV 取色並乘上 Start Color；低於 Clip Threshold 就不出生 |
| Mesh 渲染 | Min／Max Particle Size 沒有作用。沒有 3D 旋轉時，繞著發射方向決定的軸旋轉 |
| Trails | 第一個點是出生那一步結束時的發射器位置；移動超過 Minimum Vertex Distance 才加點，寬度受縮放的立方根影響 |
| Collision | 退回碰到的時刻再彈開，`v' = (v − v⊥(1 + bounce)) × (1 − dampen)`；Min Kill Speed 比較碰撞前的速度 |
| Triggers | 粒子的球在該步路徑上任何一處碰到碰撞體就算進入。飛行中被 Kill 的粒子下一步才離開名單；出生那一步就被 Kill 的，同一步就消失 |
| External Forces | 依序為方向力、重力、旋轉、阻力。多個力場的先後順序在 Unity 每次執行都可能不同 |
| Sub Emitters | 子系統只由父粒子觸發。Birth 的每顆父粒子有自己的時鐘；Death 與 Collision 只發射時間為 0 的 Burst。繼承的 Lifetime 是父粒子剩下的秒數 |

## 從其他物件的表面發射

「來源」是被發射的那個物件，k 是它的 lossyScale。

| 項目 | Unity 的行為 |
|---|---|
| 座標 | 整個粒子系統改用來源的座標：位置、軌道中心、Local 空間的重力與速度、拖尾、Local 對齊都是。粒子系統自己的 Transform 沒有作用；例外是 Local 縮放時，粒子大小仍乘上系統自己的 Scale |
| Hierarchy 縮放 | 用來源的完整矩陣，粒子大小乘 k |
| Local、Shape 縮放 | 只用來源的位置與旋轉。Mesh Renderer 另外把 k 乘在出生位置，並改變發射方向；Skinned Mesh Renderer 不乘；Sprite Renderer 只有 Shape 縮放才乘 |
| Rate over Distance、Inherit Velocity、Lifetime by Emitter Speed | 看來源的移動，不看粒子系統 |
| 來源關閉或隱藏 | 照樣發射 |
| 沒有指定來源 | 從系統中心往 +Z 發射，白色，不受縮放影響 |
| Skinned Mesh 的座標 | 以 Root Bone 為準，沒有才用物件自己。頂點是當時真正的位置；法線只用骨骼矩陣轉換，不正規化，所以骨骼放大時 Normal Offset 也會變長 |
| 依面積抽三角形 | 用變形前的面積 |
| Use Mesh Colors | 頂點顏色乘上 Start Color；三角形內插時每個角各自無條件捨去到 1/255。模型沒有頂點顏色時用材質的 `_Color`，只有 Shape 選 Mesh 時是白色；用 Loop／Ping-Pong 從頂點發射時也沒有材質顏色 |
| Single Material | 只影響隨機的 Vertex、Edge、Triangle；編號超出範圍時用最後一個材質；Loop 不受影響 |
| 排序用的包圍盒 | Shape 選 Mesh 時只看 Mesh Index 那一個材質的部分；Sprite 是一個點；有骨骼的 Skinned Mesh 在 Hierarchy 縮放時會重複乘 k |
| 匯入模型的 Local Bounds | 每根骨頭先包住受它影響的頂點，再跟著骨頭旋轉，最後合併成一個 |
| 畫面上的 Skinned Mesh | 不等比縮放時，法線的方向是歪的（與一般網格不同），網頁照做 |

讀取 FBX 時，用 KayKit 的骷髏角色和 Unity 匯入的結果比對：51 根骨頭、9 個部分的所有頂點、Local Bounds、位置誤差都小於 0.00001，95 段動畫也都讀得到。抽查 6 段動畫，播放中的骨頭最多差 6 公釐（角色高約 2 公尺）；關掉 Unity 匯入設定的動畫壓縮後剩 3 公釐以內，其餘來自 Unity 匯入時重新取樣。GLB 與 FBX 讀出來的角色相同。

## Animator、動畫混合、Blend Shape

| 項目 | Unity 的行為 |
|---|---|
| 狀態的時間 | 每秒走 `|Speed| ÷ 動畫長度` 圈。Speed 是負數時圈數照樣增加，只是從動畫結尾往回播 |
| Exit Time | 1 以下每一圈都檢查，嚴格超過才離開（0 是在第一圈結束時）；大於 1 只檢查一次。超過的時間會帶進過渡 |
| 過渡 | 權重隨時間線性變化。沒有勾選 Fixed Duration 時，長度以目前狀態的一圈為 1 |
| 混合 | 位置、縮放、權重直接加權平均；旋轉先轉到同一側再加權，最後正規化。動畫沒有動到的骨頭回到原本姿勢（Write Defaults 開啟） |
| 沒有動畫的狀態 | 長度當作 1 秒，不參與混合，另一個狀態完全生效 |
| 1D Blend Tree | 相鄰兩段動畫依門檻線性混合，圈數同步；一圈的長度是各動畫長度的加權平均 |
| Blend Shape | 先加上「權重 ÷ 100 × 位移」再套骨架，法線也是。權重不限制在 0–100。動畫沒有動到的權重維持物件上設定的值 |
| 有 Blend Shape 的 Local Bounds | 包含每個 Blend Shape 單獨為 100 時的範圍 |
| 有 Blend Shape 但沒有骨架 | Local 與 Shape 縮放時忽略物件的縮放；排序用的包圍盒仍會套用完整的變形矩陣，只去掉旋轉 |
| 匯入 FBX 時的 Blend Shape 法線 | 預設由 Unity 重算：對每個變形後的網格，把夾角 60° 以內的多邊形依面積加權 |

用自製的 FBX（`tests/fixtures/morph.fbx`，一個有骨架、一個沒有）比對 Unity 匯入的結果：頂點、重算的法線、Local Bounds 與動畫權重的誤差都小於 0.00001。GLB 用 Khronos 的 AnimatedMorphCube（CC0）確認讀得到，但沒有和 Unity 比對，因為 Unity 本身不讀 GLB。

## Sprite 的緊密外框

Unity 的 Tight 外框由內部演算法產生，沒有公開規則。網頁用自己的演算法：外框一定蓋住所有不透明的像素，大小接近 Unity（重疊比例 0.84–1.0，2×2 像素的小點只有 0.67）。匯出時會把這個外框一起交給 Unity，所以**由匯入工具建立的 Sprite 兩邊完全相同**；專案裡原有、由 Unity 自己產生外框的 Sprite 會略有不同。
