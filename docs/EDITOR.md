# 編輯器：支援的功能與用法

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

## 從角色身上發射

1. 粒子系統的 Shape 選 **Skinned Mesh Renderer**，Source 選「新增物件…」。
2. 在 Hierarchy 選新增的 Character，Model 選「上傳 FBX 或 GLB…」，再選要播放的 Clip。檔案上限 64 MB、20 萬個頂點。
3. 回到粒子系統，在 Skinned Mesh 選擇從哪個部分發射。

模型只存在這個瀏覽器裡；按「儲存」下載的檔案會包含模型，換電腦也能開。FBX 通常沒有內嵌貼圖，要另外在 Base Map 指定。

要讓角色換動作，把 Playback 改成 **Animator**，新增狀態並設定 Next State 與 Exit Time。Motion 選 Blend Tree 可以依參數混合多段動畫。模型有 Blend Shape 時，下方會出現權重滑桿。換模型會清空這些設定。

## 使用自己的 shader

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

## 從 Unity 匯入

既有的特效用 `unity-package/` 的 **Tools > Particle Web > 匯出到網頁…** 存成 JSON，再用工具列「開啟」載入。貼圖以 Unity 實際匯入後的樣子帶過來（Alpha 來源、sRGB、Normal Map、Wrap、Filter、Mipmap），網頁做不到的設定會在開啟時列出。

自己寫轉檔程式時，欄位名稱與可用的值見 `src/core/types.ts`；不認得的值、超出範圍的數字和讀不到的貼圖，開啟時也會列出，不會默默換掉。

## 匯出到 Unity

工具列「匯出 Unity」下載一個含貼圖的設定檔，再用 `unity-package/` 的 Unity 工具轉成 prefab、材質和貼圖。安裝與用法見 [unity-package/README.md](../unity-package/README.md)。

## 給程式使用

執行階段可用 `registerMesh(mesh)` 取得暫時的 `ref`，使用結束後呼叫 `dispose()`。也可將符合 `syncLayout` 的單通道材質傳給 `ParticleView` 的第三個參數，由該檢視負責釋放。這兩個介面都不會把資源寫進特效檔。請將專案專用材質、程式碼與測試資料留在版本庫外，只提交通用 Web 功能。

存檔欄位沿用 Unity C# API 的模組與欄位名稱；角度用「度」，顏色是 sRGB 0～1。沒寫的欄位用預設值。`npm run effect` 可以檢查、精簡特效檔並列出欄位。

Shader Graph 要從 Unity 匯出，匯出工具會帶上 Unity 產生的程式碼；直接上傳 `.shadergraph` 檔不行。
