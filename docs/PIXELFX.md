# PixelFX 比對

在網頁上重現 Unity 移植版的播放結果，並與原版逐像素比對。比對日期：2026-12-26。

| 專案 | 內容 | 版本 | 授權 |
|---|---|---|---|
| [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) | 244 個用 JS 逐格繪製的特效 | `044e12a`（Unity 版的烘焙來源；`src` 與 2026-11-12 的 `5294518` 相同） | MIT |
| [BaronCyrus/PixelEffects](https://github.com/BaronCyrus/PixelEffects) | 同一批特效烘焙成 sprite sheet，附 Player、shader、prefab | `6fff781` | MIT |

## 使用

`npm run dev` 後開 `/pixelfx.html`；網址加 `#fire/campfire` 可直接開某個特效。只供開發時使用，`npm run build` 不會包含這一頁。

逐像素比對全部特效（在這台電腦約 25 秒）：

```powershell
npm run compare:pixelfx
```

加上 `-- fire` 只比一個分類。只要有任何像素不同，結束碼就是 1。

編輯器工具列的「PixelFX」按鈕可以把這些特效加進粒子效果，或套用到目前的粒子系統；同樣只在開發伺服器上提供。

## 模擬了什麼

- **資產**：直接讀 `.asset`、`.png.meta`、`.prefab`，不是讀轉檔後的資料。
- **播放**：`PixelFxPlayer.cs` 的 Loop Mode、Speed、Repeat Delay、When Finished、Hit Stop。沒有移植 FadeOut 和物件池。
- **shader**：`PixelFX/Sprite` 的預乘混合、Hue Shift、Intensity、顏色與翻轉。
- **色彩空間**：Linear（該 Unity 專案的設定）與 Gamma 可以切換。

## 結果

貼圖資料，244 個特效、22,045 格、約 7.7 億像素：

- 195 個完全相同，49 個有差異，合計 4,314 個像素。
- 其中 48 個的差異最多 1/255，肉眼看不出來。
- `spawn/poof` 有 9 個像素明顯不同，分布在 2 格。
- [推論] 差異來自烘焙時的執行環境不同（作者用 macOS）造成的浮點數捨入，還沒有證實。

色彩空間：Gamma 模式與原版的差距在 1/255 內（抽查 3 個特效）。Linear 模式的光暈在亮背景上較暗；`ice/frost-nova` 第 26 格配 `#8899aa` 背景時最大差 76/255。Unity 版的 README 也有說明這個現象，建議調高 Intensity。

## 限制

- 沒有用真正的 Unity 執行過；以上是依照原始碼重現的結果。
- 畫面以「1 個特效像素 = 1 個畫布像素」計算，沒有模擬攝影機縮放、Bloom 與 tonemapping。
- 原版畫面套用了它匯出時的 8 像素邊緣光暈淡出，與 Unity 版的烘焙方式一致；直接在遊戲裡即時繪製時沒有這個淡出。

## 重新取得 external/

`external/` 約 189 MB，不進版控。需要 `external/pixelfx`（原版 `044e12a` 的 `src` 與授權檔），以及 `external/pixelfx-unity`（Unity 版 `Packages/com.baroncyrus.pixelfx` 的內容）。
