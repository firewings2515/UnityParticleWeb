---
name: tune-effect
description: 在網頁上製作、修改或檢查 Unity 粒子特效。使用者要做特效、調特效、描述想要的效果、給特效 JSON 或參考圖，或想知道特效看起來如何時使用。
---

# 做特效與調特效

特效是一個 JSON 檔，放在 `local/effects/`（不進版控）。直接改檔案，用看圖頁確認，不必操作編輯器。

## 流程

1. **起頭**（擇一）
   - 從範例：`node scripts/effect.mjs new local/effects/名稱.json 火焰`；`list` 列出範例。
   - 從 Unity 匯出的檔案：放進 `local/effects/`。太長時用 `node scripts/effect.mjs slim <檔案>` 只留下和預設不同的欄位，效果不變；有讀不懂的欄位時不會改檔案，會列出來。
2. **改檔案。** 查欄位：`node scripts/effect.mjs fields` 列出模組與曲線、顏色的寫法；`fields shape main renderer.material` 列出欄位、預設值和可用的值。
3. **檢查**：`node scripts/effect.mjs check <檔案>`。寫錯的欄位會被忽略，所以改完先跑這個。
4. **看圖**：`npm run dev` 後開
   `/look.html?file=local/effects/名稱.json&at=0.1,0.3,0.6,1,2`
   一次看各個時刻。`window.look` 有每個時刻的粒子數、佔畫面比例、範圍和亮度。連接埠以伺服器印出的為準。
5. 回到 2，直到符合需求。一輪改多項沒有關係，重畫不到一秒。

## 看圖頁的參數

| 參數 | 作用 |
|---|---|
| `file` | 專案內的路徑或內建範例名稱；可寫多次，上下並排，適合比較修改前後 |
| `at` | 秒，逗號分隔 |
| `only` | 只畫這些名稱的系統，其他照樣模擬 |
| `fit` | 粒子碰到畫面邊緣時自動退後相機，最多約 5 倍 |
| `from`、`to`、`ortho` | 相機位置、看的點（Unity 座標 `x,y,z`）；正交相機的 Size，也就是畫面高度的一半。預設是透視、從 `0,2.4,-6.2` 看 `0,1.4,0` |
| `seed` | 所有系統改用這個 Seed，換幾個看看結果是否穩定 |
| `bg` | 背景色，例如 `808080`。Additive 特效請也用亮背景看一次 |
| `move` | 發射器的速度 `x,y,z`，看拖尾和 Rate over Distance |
| `wide` | 每張圖的寬度（像素） |

## 容易弄錯的地方

- 新系統的 Transform 預設旋轉 X −90，所以 Cone 朝上。改成 0 會朝前（+Z）。
- 沒寫 `mode` 的曲線是常數，讀 `constantMax`；沒寫的顏色讀 `colorMax`。
- `color`、`size` 等 over Lifetime 模組要 `"enabled": true` 才有作用。
- 貼圖是 `builtin:Default-Particle`、`builtin:Smoke 4x4`（4×4 翻頁，要開 Texture Sheet Animation），或 `data:image/png;base64,…`。
- 畫面比預期大但粒子沒變大：檢查 `renderer.maxParticleSize`，預設 0.5（畫面的一半）。
- 拉伸（Stretch）時，貼圖的橫向（U）沿著運動方向。內建貼圖都是柔邊；要銳利的碎片，自己畫一張小 PNG。
- 要可重現的結果，設 `useAutoRandomSeed: false` 與 `randomSeed`。沒設時編輯器每次不同，看圖頁則固定用同一個。

## 交給 Unity

編輯器「開啟」這個 JSON，再按「匯出 Unity」，用 [unity-package](../../../unity-package/README.md) 匯入。Unity 與網頁仍有的差異見 [docs/DIFFERENCES.md](../../../docs/DIFFERENCES.md)。
