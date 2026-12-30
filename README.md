# UnityParticleWeb

在瀏覽器裡用接近 Unity Inspector 的方式編輯粒子系統，並讓粒子搭配 shader 材質的畫面盡量接近 Unity 6 URP。

- 目前階段：內建模組與 URP 粒子材質已完成，自訂 shader 支援 ASE 產生的與手寫的 HLSL；進度見 [docs/ROADMAP.md](docs/ROADMAP.md)
- 研究報告：[docs/RESEARCH.md](docs/RESEARCH.md)

## 同步比對

啟動開發伺服器後開啟 [compare.html](./compare.html)。選擇內建範例或開啟編輯器的 `.particle.json`。左側預設顯示同一個 Web 模擬的完整畫面，右側可以只看一層。切換圖層只改變顯示，子發射器仍繼續運作。自動種子按系統順序固定，方便逐幀重播。

按「載入參考影格」可把左側換成本機預錄序列。左右鍵逐幀，拖曳時間軸暫停定位，兩側共用縮放、平移和轉向。Web 以 60 Hz 模擬，取最接近參考時間的步進。請自行對齊錄製時的相機與起始狀態。只有載入 Unity 錄製的序列時，左側才是 Unity 畫面。

UFR1 檔案副檔名為 `.bin`。開頭為 ASCII `UFR1`，接著依序寫入每秒幀數、總幀數、寬、高，再為每幀寫入 JPEG 位元組數與完整 JPEG。所有數字皆為小端序無號 32 位元整數，第一幀為時間零。

執行階段可用 `registerMesh(mesh)` 取得暫時的 `ref`，使用結束後呼叫 `dispose()`。也可將符合 `syncLayout` 的單通道材質傳給 `ParticleView` 的第三個參數，由該檢視負責釋放。這兩個介面都不會把資源寫進特效檔。請將專案專用材質、程式碼與測試資料留在版本庫外，只提交通用 Web 功能。

## 執行

```powershell
npm run dev
```

其他指令：`npm test`（測試）、`npm run build`（型別檢查與打包到 `dist/`）。

## 匯出到 Unity

工具列「匯出 Unity」下載一個含貼圖的設定檔，再用 `unity-package/` 的 Unity 工具轉成 prefab、材質和貼圖。安裝與用法見 [unity-package/README.md](unity-package/README.md)。

## PixelFX 比對頁

開發伺服器啟動後，開 `/pixelfx.html`。左邊是原版 pixelfx，右邊是模擬 Unity 移植版的結果。說明與比對結果見 [docs/PIXELFX.md](docs/PIXELFX.md)。

編輯器工具列的「PixelFX」按鈕可以把這些特效加進粒子效果，或套用到目前的粒子系統；只在開發伺服器上提供。

## Unity 一致性測試

`npm run bench:unity` 讓真正的 Unity 渲染同一批案例，再到 `/bench.html` 看並排比對。Unity 6000.3 有 1401/1405 個案例一致，見 [docs/BENCH.md](docs/BENCH.md)。

## 目前支援

- 發射與形狀：Main（含 Ring Buffer）、Emission（Rate over Time／Distance、Bursts）、Shape（Sphere、Hemisphere、Cone、Donut、Box、Circle、Edge、Rectangle、Mesh、Mesh Renderer、Skinned Mesh Renderer、Sprite、Sprite Renderer，以及用貼圖決定顏色）
- 發射來源：空物件可以顯示網格、Sprite（Full Rect 或 Tight）或會動的角色，粒子從它的表面發射
- 角色動畫：單一動畫，或 Animator 的狀態、過渡與 1D Blend Tree；Blend Shape 可手動調整，也會跟著動畫變
- 運動：Velocity／Limit Velocity／Force over Lifetime、Inherit Velocity、Lifetime by Emitter Speed、Noise、External Forces、Collision（Planes）、Triggers（Kill）
- 外觀：Color／Size／Rotation 的 over Lifetime 與 by Speed、Texture Sheet Animation（Grid 與 Sprites）、Trails、Sub Emitters
- Renderer：四種 Billboard、Mesh（內建網格或上傳 OBJ）、Render Alignment、Pivot、Flip、Allow Roll、Normal Direction、排序、Masking（Sprite Mask）
- 材質：URP Particles 的 Unlit、Simple Lit、Lit；混合模式、Color Mode、Alpha Clipping、Emission（HDR）、Normal／Metallic／Specular Map、Flip-Book Blending、Soft Particles、Camera Fading、Distortion
- 自訂 shader：上傳 `.shader`（含它引用的 `.hlsl`），欄位依 Properties 產生；多個 Pass、Shader Keywords、GPU Instancing、Custom Data、Custom Vertex Streams 與 Custom Trail Vertex Streams
- 預覽：透視或正交相機（Size、Field of View、位置、旋轉，數值與 Unity 相同）、移動發射器、地面、方向光與環境光（只用來預覽，不會存進檔案）
- 節點層級：父子關係、空物件、Scale 與三種 Scaling Mode。在 Hierarchy 拖曳，或用 Alt＋方向鍵調整
- 渲染順序：Sorting Layer、Order in Layer、Sorting Priority、Sorting Fudge、離相機的距離
- 編輯：曲線與漸層編輯器、拖曳標籤改數值、復原／重做、自動暫存、JSON 存讀檔、上傳貼圖
- 播放：暫停、重播、時間軸拖曳、播放速度；同一個亂數種子會得到相同結果

快捷鍵：空白鍵播放／暫停、R 重播、Ctrl+Z／Ctrl+Y、Ctrl+S 下載。

### 從角色身上發射

1. 粒子系統的 Shape 選 **Skinned Mesh Renderer**，Source 選「新增物件…」。
2. 在 Hierarchy 選新增的 Character，Model 選「上傳 FBX 或 GLB…」，再選要播放的 Clip。檔案上限 64 MB、20 萬個頂點。
3. 回到粒子系統，在 Skinned Mesh 選擇從哪個部分發射。

模型只存在這個瀏覽器裡；按「儲存」下載的檔案會包含模型，換電腦也能開。FBX 通常沒有內嵌貼圖，要另外在 Base Map 指定。

要讓角色換動作，把 Playback 改成 **Animator**，新增狀態並設定 Next State 與 Exit Time。Motion 選 Blend Tree 可以依參數混合多段動畫。模型有 Blend Shape 時，下方會出現權重滑桿。換模型會清空這些設定。

### 使用自己的 shader

1. 材質的 Shader 選「上傳 .shader…」。shader 有引用自己的 `.hlsl` 或 `.cginc` 時，一起選取。
2. 需要 Custom Data 時，開啟 Custom Data 模組，再到 Renderer 開啟 **Custom Vertex Streams**，依 shader 的 TEXCOORD 順序加入資料。右側會標出每項資料落在哪裡。
3. 遮罩、扭曲這類存數值的貼圖，關閉該貼圖的 sRGB，和 Unity 的匯入設定相同。

shader 有不支援的內容時，粒子顯示洋紅色，原因寫在材質欄位。shader 會存進特效檔，也會隨「匯出 Unity」交出去；分享檔案前請確認你有權散布它。

## 程式結構

| 位置 | 內容 |
|---|---|
| `src/core/` | 資料格式、曲線、模擬。不依賴 three.js，使用 Unity 的左手座標 |
| `src/render/` | three.js 繪圖、材質 shader、內建貼圖；在這裡轉成右手座標 |
| `src/shader/` | 讀取 `.shader`，把 HLSL 轉成 GLSL |
| `src/ui/` | Inspector 與編輯器 |
| `src/pixelfx/` | PixelFX 比對頁：讀取 Unity 資產、Player 與 shader 的移植 |
| `src/unity/`、`unity-package/` | 匯出設定檔，以及讀取它的 Unity 工具 |
| `src/bench/`、`unity-bench/` | Unity 一致性測試的網頁端與 Unity 專案 |
| `external/` | 下載的第三方專案，不進版控 |
| `tests/` | 核心測試與效能測試 |

存檔欄位沿用 Unity C# API 的模組與欄位名稱；角度用「度」，顏色是 sRGB 0～1。

## 與 Unity 的已知差異

- 亂數演算法不同：分布相近，但不會逐顆相同。
- 已與 Unity 6000.3 並排比對，剩餘差異見 [docs/BENCH.md](docs/BENCH.md)。
- Noise 只有強度、頻率與捲動的統計相近，粒子路徑不會相同。
- Lit 材質只有一盞方向光與單色環境光，沒有環境反射與陰影。
- 還沒有：Shader Graph、Lights、World Collision。原因見 [docs/ROADMAP.md](docs/ROADMAP.md)。
- 內建貼圖是程式產生的替代品，不是 Unity 的素材。
