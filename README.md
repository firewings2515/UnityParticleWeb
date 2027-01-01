# UnityParticleWeb

在瀏覽器裡用接近 Unity Inspector 的方式編輯粒子系統，並讓粒子搭配 shader 材質的畫面盡量接近 Unity 6 URP。

- 目前階段：內建模組與 URP 粒子材質已完成，自訂 shader 支援 ASE 產生的與手寫的 HLSL；進度見 [docs/ROADMAP.md](docs/ROADMAP.md)
- 研究報告：[docs/RESEARCH.md](docs/RESEARCH.md)

## 同步比對

啟動開發伺服器後開啟 [compare.html](./compare.html)。選擇內建範例或開啟編輯器的 `.particle.json`。左側預設顯示同一個 Web 模擬的完整畫面，右側可以只看一層。切換圖層只改變顯示，子發射器仍繼續運作。自動種子按系統順序固定，方便逐幀重播。

按「載入參考影格」可把左側換成 Unity 錄製的畫面。左右鍵逐幀，拖曳時間軸暫停定位，兩側共用縮放、平移和轉向。Web 以 60 Hz 模擬，取最接近參考時間的步進。

**在 Unity 錄製**：安裝 [unity-package](unity-package/README.md) 後，選單 **Tools > Particle Web > 錄製比對影格…**，選特效與相機，存成 `.bin`。

載入後網頁會自動套用錄製時的相機（逐幀）、背景、燈光、Seed、shader 時間，以及有畫哪些圖層。

| 按鈕 | 作用 |
|---|---|
| 圖層 | 每層的 Web 與 Unity 粒子數、Seed、網格大小；取消勾選就不畫，但照樣模擬 |
| 熱圖 | 左側改成差異：黑色相同，藍色在 8/255 以內，綠到紅越來越大。分數有兩種：占整張畫面的比例，以及占可見範圍（任一邊有畫面的像素）的比例。特效很小或很細時請看後者；只有一邊是空白時會寫出來 |
| Mesh Bounds | 畫出每顆 Mesh 粒子的網格範圍，Pivot 以它的大小為單位 |
| 相機 | 改投影、位置與旋轉；改了就停止同步，可再勾選「同步相機」 |
| Seed | 所有圖層改用固定的 Seed；留空時依特效設定，或依錄製檔 |

- 隱藏的圖層仍提供深度，所以單層檢視時 soft edge 不會消失。

**兩種比對模式**：錄製檔含有「粒子資料」時，會出現「Unity 粒子回放」。勾選後，網頁不模擬，直接畫 Unity 每一步的粒子；取消勾選就回到網頁自己的模擬。在同一格切換，兩個分數會並列。

| 回放 | 模擬 | 差異在哪裡 |
|---|---|---|
| 相同 | 相同 | 沒有差異 |
| 相同 | 不同 | 模擬、亂數或發射時機。先看圖層表的「原因」與下方的「粒子數值」 |
| 不同 | 不同 | 材質、shader、網格或渲染 |

錄製檔有粒子資料時，圖層表的「原因」會說明粒子數為什麼不同。作法是讓網頁的粒子改用 Unity 錄到的壽命，再從頭模擬一次：

| 原因 | 意思 |
|---|---|
| 相同 | 每一步的粒子數都相同 |
| 只差在隨機壽命 | 套用 Unity 的壽命後，每一步都相同。兩邊的 Seed 不同，或遇到下面說的少數設定，不是模擬錯誤 |
| 有其他亂數，看平均差 | Rate、Burst、Start Delay 是隨機的，或粒子數受碰撞、Trigger、其他粒子影響，無法逐步判定 |
| 不該不同 | 不是亂數造成的，設定或模擬有錯 |

同一張表還有逐步的數字：60 Hz 步數不同、套用 Unity 壽命後、最早不同的步、最大差、未配對的出生、壽命超出範圍。「畫面影格不同」只看有截圖的那幾格，兩格之間的差異要看 60 Hz 那一欄。

有圖層的 shader 不能用時，表格下方會列出原因；那些圖層的顏色差異不是模擬誤差。

圖層用它在 Unity 階層裡的位置配對，同名的物件不會弄混。有圖層對不上時，表格下方會列出，分數也會標示「不完整」。舊的檔案沒有這項資料，仍以名稱配對，請重新匯出和錄製。

圖層表下方的「粒子數值」說明網頁自己的模擬和 Unity 差在哪一項，以及是亂數不同還是模擬的誤差。

圖層表的「首次不同」是整段錄製中粒子數第一次不同的那一格，「平均差」是整段的平均粒子數相差多少。使用錄製檔裡的 Seed 時，有沒有亂數都應該是「全部相同」；自己填了別的 Seed 時，單獨一格差一兩顆很正常，要看平均。

- 錄製檔會記下 Unity 電腦的 CPU 是 Intel 還是 AMD（不含型號），網頁依此計算壽命；兩者算出的壽命可能差一個最小單位，剛好活整數步的粒子會差一步。
- 有些圖層的排序值完全相同時，先後由 Unity 內部依材質決定。新版錄製工具會記下這個順序，網頁照著畫；舊的錄製檔沒有，可以在「圖層」最下方手動試排，或重新錄製。
- 特效會讀場景深度或顏色（Soft Particles、Distortion、接觸邊緣）時，錄製檔會記下 Unity 的透明粒子當時讀不讀得到；讀不到時網頁也照著畫，並顯示提醒。舊的錄製檔沒有記，先當成讀得到，可以在「圖層」裡改成「讀不到」比較看看。
- 會受光的圖層需要錄製檔裡的環境光與反射，腳本用 `Shader.SetGlobal…` 設定的變數也由錄製檔提供。舊的錄製檔沒有這些，「圖層」會列出受影響的圖層；更新套件後重新錄製即可。
- 要看熱圖時，錄製請勾選「無失真」。JPEG 壓縮本身就會讓顏色邊緣有約 1～4% 的像素超過 8/255。
- 網頁使用和 Unity 相同的亂數序列。「Seed」留空時採用錄製檔裡的 Seed，有亂數的特效也會逐顆重疊，可以直接看熱圖。少數設定例外，見「與 Unity 的已知差異」。
- 錄製檔含有特效畫面、圖層名稱與每顆粒子的資料，請勿放進版控。

檔案格式 `UFR2`：開頭為 ASCII `UFR2`，接著是每秒幀數、總幀數、寬、高，再為每幀寫入位元組數與完整的 JPEG 或 PNG，最後是位元組數與一段 JSON（相機、燈光、圖層、粒子數，欄位見 `src/compare/playback.ts` 的 `Notes`）。有粒子資料時，後面再加位元組數與資料本身，排列方式寫在 `unity-package/Editor/ParticleTape.cs`。數字皆為小端序無號 32 位元整數，第一幀為時間零。舊的 `UFR1`（只有 JPEG，沒有 JSON）仍可讀取，但要自行對齊相機。

執行階段可用 `registerMesh(mesh)` 取得暫時的 `ref`，使用結束後呼叫 `dispose()`。也可將符合 `syncLayout` 的單通道材質傳給 `ParticleView` 的第三個參數，由該檢視負責釋放。這兩個介面都不會把資源寫進特效檔。請將專案專用材質、程式碼與測試資料留在版本庫外，只提交通用 Web 功能。

## 執行

```powershell
npm run dev
```

其他指令：`npm test`（測試）、`npm run build`（型別檢查與打包到 `dist/`）。

## 匯出到 Unity

工具列「匯出 Unity」下載一個含貼圖的設定檔，再用 `unity-package/` 的 Unity 工具轉成 prefab、材質和貼圖。安裝與用法見 [unity-package/README.md](unity-package/README.md)。

## 從 Unity 匯入

既有的特效用 `unity-package/` 的 **Tools > Particle Web > 匯出到網頁…** 存成 JSON，再用工具列「開啟」載入。貼圖以 Unity 實際匯入後的樣子帶過來（Alpha 來源、sRGB、Normal Map、Wrap、Filter、Mipmap），網頁做不到的設定會在開啟時列出。

自己寫轉檔程式時，欄位名稱與可用的值見 `src/core/types.ts`；不認得的值、超出範圍的數字和讀不到的貼圖，開啟時也會列出，不會默默換掉。

## PixelFX 比對頁

開發伺服器啟動後，開 `/pixelfx.html`。左邊是原版 pixelfx，右邊是模擬 Unity 移植版的結果。說明與比對結果見 [docs/PIXELFX.md](docs/PIXELFX.md)。

編輯器工具列的「PixelFX」按鈕可以把這些特效加進粒子效果，或套用到目前的粒子系統；只在開發伺服器上提供。

## Unity 一致性測試

`npm run bench:unity` 讓真正的 Unity 渲染同一批案例，再到 `/bench.html` 看並排比對。Unity 6000.3 有 1604/1608 個案例一致，見 [docs/BENCH.md](docs/BENCH.md)。

## 目前支援

- 發射與形狀：Main（含 Ring Buffer）、Emission（Rate over Time／Distance、Bursts）、Shape（Sphere、Hemisphere、Cone、Donut、Box、Circle、Edge、Rectangle、Mesh、Mesh Renderer、Skinned Mesh Renderer、Sprite、Sprite Renderer，以及用貼圖決定顏色）
- 發射來源：空物件可以顯示網格、Sprite（Full Rect 或 Tight）或會動的角色，粒子從它的表面發射
- 角色動畫：單一動畫，或 Animator 的狀態、過渡與 1D Blend Tree；Blend Shape 可手動調整，也會跟著動畫變
- 運動：Velocity／Limit Velocity／Force over Lifetime、Inherit Velocity、Lifetime by Emitter Speed、Noise、External Forces、Collision（Planes）、Triggers（Kill）
- 外觀：Color／Size／Rotation 的 over Lifetime 與 by Speed、Texture Sheet Animation（Grid 與 Sprites）、Trails、Sub Emitters
- Renderer：四種 Billboard、Mesh（內建網格或上傳 OBJ，最多 4 個，可設比重）、Render Alignment、Pivot、Flip、Allow Roll、Normal Direction、排序、Masking（Sprite Mask）
- 材質：URP Particles 的 Unlit、Simple Lit、Lit；混合模式、Color Mode、Alpha Clipping、Emission（HDR）、Normal／Metallic／Specular Map、Flip-Book Blending、Soft Particles、Camera Fading、Distortion
- 自訂 shader：上傳 `.shader`（含它引用的 `.hlsl`），或從 Unity 匯出 Shader Graph，欄位依 Properties 產生；多個 Pass、Shader Keywords、GPU Instancing、Custom Data、Custom Vertex Streams 與 Custom Trail Vertex Streams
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

Cubemap 用一張橫排六個面的圖，順序是 +X、-X、+Y、-Y、+Z、-Z；從 Unity 匯出時會自動轉好。

shader 不能用時，粒子顯示洋紅色，原因寫在材質欄位，並標出是哪一種：

| 標示 | 意思 |
|---|---|
| Unity 的 URP 也不能用 | Built-in 管線的 Pass 或 Surface Shader，Unity 裡也是洋紅色 |
| 缺少檔案 | 少了引用的檔案。會寫出第幾層、從哪個檔案引用，以及是 Unity 專案裡就沒有、匯出時漏掉，還是特效檔裡沒有 |
| 網頁還不支援 | 3D 貼圖、貼圖陣列，或 Unity 自己檔案裡的函式 |

shader 會存進特效檔，也會隨「匯出 Unity」交出去；分享檔案前請確認你有權散布它。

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

- 亂數：Seed 相同時，粒子和 Unity 逐顆相同（在 6000.3 上量得）。例外是 Force over Lifetime 的 Randomize、Inherit Velocity、Color over Trail 與 Flip Z 的隨機值，以及 shader 的 VaryingRandom，只有分布相同；從內建 Cylinder、Sphere 表面發射，或頻率與強度很極端的 Noise 也是。Unity 開著 Auto Random Seed 時每次播放都換 Seed，要和錄製檔比才會相同。
- 已與 Unity 6000.3 並排比對，剩餘差異見 [docs/BENCH.md](docs/BENCH.md)。
- Lit 材質只有一盞方向光，沒有陰影。編輯器裡的環境光是單一顏色、沒有反射；比對頁會用錄製檔記下的環境光（天空盒、漸層等）與反射。
- Shader Graph 要從 Unity 匯出：匯出工具會帶上 Unity 產生的程式碼。直接上傳 `.shadergraph` 檔不行，網頁也不能編輯節點。
- 還沒有：Lights、World Collision。原因見 [docs/ROADMAP.md](docs/ROADMAP.md)。
- 內建貼圖是程式產生的替代品，不是 Unity 的素材。
