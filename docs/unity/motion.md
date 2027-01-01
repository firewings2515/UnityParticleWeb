# Unity 的規則：運動

> Unity 6000.3.31f1 的實測結果。括號裡的 `名稱-*` 是驗證它的測試案例，執行方式見 [BENCH.md](../BENCH.md)。

## 旋轉

| 項目 | Unity 的行為 |
|---|---|
| Rotation over Lifetime | 曲線用該步開始時的年齡取值 |
| Transform 的旋轉 | Unity 存的是 Quaternion，換成角度會失準：接近 90° 時差 0.02°，速度 200 的粒子因此偏 0.07。匯出工具兩個都寫（`transform.exact`），角度沒有改過就用 Quaternion；舊檔案只有角度，照原來的方式讀 |
| 3D 旋轉 | 三個角度都反向，先繞 z，再繞 x，最後繞 y。Flip Rotation 同時反轉三軸 |
| 分軸的亂數 | Start Size／Rotation 三軸各抽一次；over Lifetime 三軸共用一次 |

## 運動模組

| 項目 | Unity 的行為 |
|---|---|
| 一步內的順序 | 重力 → External Forces → Force over Lifetime → 曲線速度（Velocity 的直線與軌道、Inherit、Noise）→ Limit → Drag → 移動（乘 Speed Modifier）→ Collision → Triggers → 旋轉 |
| Force over Lifetime | 曲線用該步開始時的年齡取值 |
| X／Y／Z 曲線模式 | 三軸必須相同，匯出時會自動統一 |
| Orbital／Radial | 在系統的 Local 空間繞 Offset 計算，依 z、x、y 的順序 |
| Limit Velocity 的 Dampen | `速度 = 上限 + (速度 − 上限) × (1 − dampen)^(30·dt)` |
| Drag | 開啟 Multiply by Size 時乘 `π(大小/2)²`，開啟 Multiply by Velocity 時乘速度平方 |
| By Speed 模組 | 用總速度（含曲線速度）取值，不含 Speed Modifier |
| Rate over Distance | 與 Rate over Time 共用同一個累計器；同一步的出生順序是時間、距離、Burst |
| Inherit Velocity | 只在 World 空間有作用 |
| Noise | 三個 Perlin 場的旋度。起點是系統 Seed 的前三個亂數 × 100，X 再加 100（High 品質裡沿 X 捲動的那個場不加），連同位置一起乘頻率。沒有粒子時不捲動 |
| Speed Modifier 的隨機值 | 名單上每四顆共用第一顆的值，所以前面的粒子死亡時，速度會跟著變 |
| 粒子死亡後的補位 | 名單每四顆一組，由後往前各補一次，補進來的也已經死亡就再來一輪。不排序時這就是繪製順序 |
| Ring Buffer | Pause Until Replaced 停在壽命終點，依序取代；Loop Until Replaced 會循環播放，被取代的粒子移到名單後面，播完剩下的壽命才離開，所以總數最多到 Max Particles 的 2 倍；到了就不再出生。一批新粒子放不下時，整批都輪流換位，不只放不下的那幾顆 |
| Texture Sheet 的 Speed 模式 | 只看速度落在範圍的比例，忽略 Frame over Time |
