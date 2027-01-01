# 研究報告：把 Unity Particle System＋shader 材質搬到 web

查閱日期：2026-12-23。只讀文件與原始碼，**沒有實際執行或比對畫面**。

標示：**[官方]** 官方文件或該專案的原始碼／README；**[二手]** 搜尋摘要或第三方；**[推論]** 我的判斷或既有知識，動工前要驗證。

## 1. 結論

1. **做得到，但目標要訂成「看起來一致」，不是逐顆粒子相同。** Unity 粒子模擬的核心是引擎原生程式，公開的 C# 原始碼只有介面，亂數與噪聲的演算法看不到。[推論]
2. **已經有人做了一部分，但沒有找到開源又完整的。** 最接近的是 three.quarks：引擎開源，但官網把 Unity 匯入列在付費的 Pro 方案。
3. **真正的缺口是 shader 材質。** three.quarks 的 WebGL 版會用內建 shader 取代傳入的一般材質，自訂 shader 不會生效。這正好是本專案的重點。
4. **建議：Three.js 負責渲染，粒子模擬與材質系統自己寫**，three.quarks（MIT）當參考。

## 2. 現有方案

| 方案 | 是什麼 | 對本專案的價值 | 主要限制 |
|---|---|---|---|
| [three.quarks](https://github.com/Alchemist0823/three.quarks) 0.18.0（2026-11，MIT，約 1500 星） | three.js 粒子引擎，支援 WebGL 與 WebGPU | 最成熟的參考對象，模組切法接近 Unity | 自訂 shader 不生效；粒子亂數多處直接用 `Math.random`，無法固定種子重播 [官方] |
| [quarks.art](https://quarks.art/) | 上面引擎的線上編輯器 | 介面可參考 | 免費版不能匯出 JSON；Starter 每月 12 美元；Pro 每月 36 美元才列出 Unity 匯入 [官方] |
| [three-particles](https://github.com/NewKrok/three-particles) 3.0.0（2026-04，MIT） | three.js 粒子函式庫＋[編輯器](https://github.com/NewKrok/three-particles-editor) | 有 GPU 模擬，README 稱可到 5 萬～35 萬顆 | 未見 Unity 匯入；編輯器 repo 查不到授權資訊 [官方] |
| [vfx-threejs](https://github.com/vfxmake/vfx-threejs)（2026-12） | 播放「已轉換的 Unity 特效」ZIP，底層用 quarks | 證明轉換路線有人在走 | 只播放、不能編輯；0.1.1 起改 PolyForm Shield，禁止用於競爭產品 [官方] |
| [Needle Engine](https://engine.needle.tools/samples/particles/) | 從 Unity 匯出到 three.js | 可當畫面對照組 | 2023 年官方人員回覆：粒子不支援自訂 shader、噪聲不會完全一樣（[討論串](https://forum.needle.tools/t/some-particle-system-features-arent-supported-unclear-right-now/464)，可能已改善） |

three.quarks 的 Unity prefab 載入曾有人提出需求（[issue 64](https://github.com/Alchemist0823/three.quarks/issues/64)，已關閉），目前 repo 的原始碼清單裡沒有看到匯入程式。

另外查到 Effekseer、Babylon.js Node Particle Editor，但它們有自己的粒子模型，與 Unity 欄位不對應，不列入候選。[推論]

## 3. 各模組可以還原到什麼程度

模組清單依 [Unity 6 手冊](https://docs.unity3d.com/6000.0/Documentation/Manual/ParticleSystemModules.html)。難度與階段是 [推論]；「quarks」欄依檔名與 README 判斷有沒有類似功能，沒有驗證行為是否相同。

| 模組 | 難度 | quarks | 建議階段 |
|---|---|---|---|
| Main、Emission（含 Burst） | 低 | 有 | 1 |
| Shape：Sphere、Hemisphere、Cone、Box、Circle | 低～中 | 大多有 | 1 |
| Color／Size／Rotation over Lifetime | 低 | 有 | 1 |
| Texture Sheet Animation | 低 | 有 | 1 |
| Renderer：Billboard、Stretched、排序 | 中 | 部分（看過的批次程式沒有粒子排序） | 1 |
| Velocity、Force、Limit Velocity over Lifetime | 中 | 部分 | 2 |
| Color／Size／Rotation by Speed | 低 | 有 | 2 |
| Custom Data＋Custom Vertex Streams | 中 | 沒看到 | 2（shader 特效的關鍵） |
| Noise | 高 | 有，但算法不同 | 2，只求觀感接近 |
| Mesh 粒子、Trails、Sub Emitters | 中～高 | 有 | 3 |
| Collision、Triggers、External Forces | 高 | 只有碰撞介面 | 3，先只做平面碰撞 |
| Inherit Velocity、Lifetime by Emitter Speed、Lights | 中 | 沒看到 | 視需要 |

Noise 的差異：quarks 是每顆粒子各自隨時間抖動 [官方原始碼]；Unity 則像空間中的亂流場，相鄰粒子會一起流動 [推論]。直接沿用 quarks，煙霧類特效會不像。

## 4. Shader 材質

### 4.1 標準材質：可以重做
[URP Particles Unlit](https://docs.unity3d.com/6000.3/Documentation/Manual/urp/particles-unlit-shader.html) 的功能都有公開說明 [官方]，網頁上都有對應做法 [推論]：

| 功能 | 網頁做法 | 階段 |
|---|---|---|
| 混合：Alpha、Premultiply、Additive、Multiply | 混合模式設定 | 1 |
| Color Mode 六種 | shader 內計算 | 1（先做 Multiply） |
| Base Map、Emission（HDR）、Alpha Clipping | 一般貼圖運算 | 1 |
| Flip-Book Blending | 取相鄰兩格混合 | 1 |
| Soft Particles、Camera Fading | 需先取得場景深度 | 2 |
| Distortion | 需先取得背景畫面 | 2 |

### 4.2 自訂 shader：不要承諾自動轉換
- 工具上有一條路：HLSL →（glslang）→ SPIR-V →（SPIRV-Cross）→ GLSL [二手]。但 ShaderLab 外殼、Unity 的 include 與內建變數都得另外處理。
- Shader Graph 沒有查到可用的網頁轉換工具。
- **建議**：做一個「特效常用 shader」範本，用開關組合 UV 流動、溶解、遮罩、扭曲、Fresnel、漸層映射；另外提供 GLSL 編輯框給特殊需求。

### 4.3 最容易讓畫面「不像」的地方
1. **色彩空間**：Unity 專案若用 Linear，半透明是在線性空間混合；網頁若直接畫到畫布，疊加結果會不同。應先畫到半浮點緩衝，最後才轉成顯示色彩。three.quarks 的 README 也說明兩種做法的重疊亮度不同 [官方]。
2. **Bloom 與 Tonemapping**：Additive 特效的光暈常來自後處理，不是粒子本身。
3. **座標系**：Unity 是左手座標，three.js 是右手座標，旋轉與 Mesh 要轉換。
4. **曲線**：Unity 曲線帶有切線與權重，不能只用線性內插。

## 5. Unity 資料能不能讀

可以。`.prefab` 在使用文字序列化時是 YAML，粒子欄位直接可見（查過 [BoatAttack 範例](https://github.com/Unity-Technologies/BoatAttack/blob/master/Assets/Objects/boats/_BoatBase.prefab)）[官方]。

- 每個數值帶有 `minMaxState`、`scalar`、`minScalar`、`maxCurve`、`minCurve`。
- 模式編號依 [Unity 原始碼](https://github.com/Unity-Technologies/UnityCsReference/blob/master/Modules/ParticleSystem/Managed/ParticleSystemEnums.cs)：`0` 常數、`1` 曲線、`2` 兩曲線間隨機、`3` 兩常數間隨機。**2 和 3 很容易弄反。**
- YAML 欄位沒有找到正式規格，而且帶版本號，跨版本可能不同。

兩種匯入方式：

| | 網頁直接讀 `.prefab` | Unity 內的 C# 匯出工具 |
|---|---|---|
| 使用方便 | 拖進網頁即可 | 要先在 Unity 安裝 |
| 穩定性 | 受 YAML 版本影響 | 走公開 API，較穩定 |
| 貼圖、材質 | 要自己依 GUID 找檔案 | 可一起打包 |

建議先做 C# 匯出工具，貼圖和材質能一起帶出，也能順便輸出對照畫面。

## 6. 技術路線

| 路線 | 優點 | 缺點 |
|---|---|---|
| A. 直接用 three.quarks | 最快看到成果 | 自訂 shader、固定種子、噪聲都要改它的內部 |
| **B. Three.js＋自寫模擬與材質（建議）** | 行為與 shader 完全可控，欄位可完全對齊 Unity | 工作量較大 |
| C. Unity 直接輸出 WebGL | 畫面最準 | 執行時沒有 Unity 編輯器的 Inspector，編輯介面仍要自己做；較適合當對照組 |

路線 B 的具體選擇：

- **TypeScript＋Three.js 的 `WebGLRenderer`＋GLSL**。材質以 GLSL 為主，與 Unity 的 HLSL 接近，方便人工移植。
- **先用 CPU 模擬**：好除錯、好對照、能倒帶。多數手工特效是幾百到幾千顆，預期足夠，但要實測。
- **之後再考慮 WebGPU**：three.js 的 `WebGPURenderer` 在不支援 WebGPU 時會退回 WebGL 2，而且退回後的 compute 是用 transform feedback 實作 [官方原始碼]。代價是材質要改寫成 TSL [推論]。
- **固定亂數種子**：同一組設定每次播放相同，才能拉時間軸，也才能做截圖比對。

## 7. 授權注意

- Unity 的 [C# 參考原始碼](https://github.com/Unity-Technologies/UnityCsReference)只准參考，不准修改或散布 [官方]。
- [URP shader 原始碼](https://github.com/Unity-Technologies/Graphics/blob/master/LICENSE.md)採 Unity Companion License，限 Unity 相關專案 [官方]。
- 因此本專案應依公開文件與畫面行為**自行重寫**，不要複製 Unity 程式碼。
- three.quarks 是 MIT，可以引用，但要保留授權聲明。

## 8. 建議的階段

| 階段 | 內容 | 完成標準 |
|---|---|---|
| 1. 可操作原型 | 第 3、4 節標「1」的項目；仿 Inspector 面板、曲線與漸層編輯器、播放／暫停／重播；JSON 存讀 | 不看說明就能調出火焰、煙霧、爆炸三種特效 |
| 2. Shader 特效 | 特效 shader 範本、Custom Data、軟粒子、扭曲、Bloom、GLSL 編輯框 | 做出溶解與 UV 流動特效 |
| 3. Unity 匯入 | C# 匯出工具、Mesh 粒子、Trails、Sub Emitters | 你的實際特效匯入後，與 Unity 並排比較 |

階段 1 的資料格式一開始就沿用 Unity 的模組與欄位名稱，階段 3 才不用重做。

**最大風險**是「像不像」沒有客觀標準。建議階段 1 就準備 3～5 個 Unity 特效的錄影當基準。

## 9. 還沒確認

- three.quarks、three-particles 的實際畫面與效能（沒有執行）。
- quarks.art 的 Unity 匯入支援哪些模組、能否處理自訂 shader（需付費帳號）。
- Needle Engine 目前版本的粒子支援範圍（只查到 2023 年的回覆）。

## 10. 專案決定（2026-12-23）

- 環境：Unity 6、URP；shader 用 Amplify Shader Editor（ASE）或手寫。
- 目標：仿 Unity Inspector 的可操作原型，採路線 B。階段 1 已完成，現況見 README。
- 對階段 2 的影響 [推論]：ASE 產出的是文字格式的 `.shader`，與手寫 shader 可以走同一條路；不需要處理 Shader Graph（2027-01-01 起支援：匯出工具帶上 Unity 為它產生的 shader，走同一條路）。做法是先看你實際使用的幾個 shader，把其中的屬性與運算對應到特效 shader 範本，不足的再人工改寫成 GLSL。
