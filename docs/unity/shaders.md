# Unity 的規則：自訂 shader

> Unity 6000.3.31f1 的實測結果。括號裡的 `名稱-*` 是驗證它的測試案例，執行方式見 [BENCH.md](../BENCH.md)。

## ASE 與 Vertex Streams

| 項目 | Unity 的行為 |
|---|---|
| 預設資料 | Position、Normal、Color、UV；拖尾也一樣 |
| TEXCOORD 沒填滿 | 缺的 z 是 0、w 是 1。整組都沒有時，讀到的是前一組的內容 |
| 沒有加入的資料 | Normal 是 (0,0,1)、Tangent 是 (1,0,0,1)、Color 是白色。一個 TEXCOORD 都沒加時，所有 UV 都是 0，而且 Billboard 不會畫出來。Mesh 粒子只有在 Custom Vertex Streams 關閉時才帶網格自己的切線；開啟而沒加 Tangent 時，一律是 (1,0,0,1) |
| Custom Vertex Streams 關閉 | Unity 仍留著之前的清單，`GetActiveVertexStreams()` 也會回傳，但完全不使用：照樣送法線與網格自己的切線。真正的開關只在序列化資料的 `m_UseCustomVertexStreams` |
| 網格沒有法線 | shader 讀到世界空間的 (0,0,1)，不隨粒子旋轉，Unity 不會補算平滑法線 |
| 網格沒有切線 | Custom Vertex Streams 關閉時是 (1,0,0,1)；開啟並加了 Tangent 時是 (0,0,0,0) |
| 網格的頂點色 | 乘上粒子顏色。沒有使用 GPU Instancing 時，相乘後變成 8 位元：Linear 顏色無條件捨去，關閉 Apply Active Color Space 時四捨五入。浮點數格式的頂點色會被 Unity 當成位元組誤讀，網頁不模擬 |
| 整體鏡像 | 系統縮放的 X、Y、Z 相乘是負數時，`unity_WorldTransformParams.w` 與 `GetOddNegativeScale()` 是 −1。Renderer 的 Flip 不影響 |
| 位置 | 頂點已經在世界座標，物件轉世界的矩陣是單位矩陣，Mesh 也一樣。例外是下一列 |
| GPU Instancing | Pass 寫了 `#pragma instancing_options procedural:…`、用 Mesh 模式、Renderer 的 Enable Mesh GPU Instancing 開啟（預設）時，頂點、法線、切線是網格自己的，物件空間是每顆粒子的，含大小、旋轉與 Pivot |
| Center、Size | Center 是世界座標；Size 是粒子自己的大小，不含物件縮放 |
| AnimFrame | 影格編號加上混合比例，例如 1.9998 |
| Mesh 的第二到第四組 UV | 沒有時用第一組。Texture Sheet 的格子也會套用。Custom Vertex Streams 關閉而網格有第二組 UV 時，UV2 的第 3 個數是兩格之間的混合比例，第 4 個數是目前的格數（含小數）。Billboard 的第三、四組 Unity 沒有填值，網頁給 0，不比對。內建 Cube、Sphere、Capsule、Cylinder 有光照貼圖用的第二組 |
| Frame over Time、Start Frame | 數值最多是 0.9999，所以剛好在交界時還是前一格 |
| 粒子顏色 | 漸層與 sRGB 轉 Linear 都只有 8 位元精度，捨入方式也照著做；腳本讀到的 `GetCurrentColor` 會差 1～2 |
| 材質的 Color | 轉成 Linear；大於 1 的部分用 2.2 次方。標記 `[HDR]` 的顏色與 Vector 不轉換 |
| 沒指定貼圖 | 用 shader 寫的預設；寫 `""` 時是灰色 |
| Custom Data | 比粒子年齡慢一個模擬步；每個分量有各自的亂數；Color 不轉 Linear，也不限制在 1 以內；沒用到的分量是 0 |
| 四邊形 | 沿左上到右下的對角線切開 |
| Billboard 的 Tangent | 每個頂點各自計算，沿著貼圖的 U 方向；Flip X 時反向。w 平常是 −1，只翻 X 或只翻 Y 時是 +1，兩個都翻時是 −1 |
| RotationSpeed | 弧度／秒，取該步開始時的年齡，包含 Flip Rotation 與 Rotation by Speed，不含 Noise |
| NoiseSum、NoiseImpulse | 模擬空間裡的原始數值，Sum 是 Impulse × 時間的總和。Unity 第一次畫出粒子之前不累計，之後出生的粒子從出生起算；網頁當成每一步都有畫。拖尾也讀得到，與粒子自己有沒有要求無關 |
| VaryingRandom | 每一步都換一組新的亂數 |
| ParticleIndex、MeshIndex | 排序前在清單裡的編號；MeshIndex 是用第幾個網格，從 0 起，拖尾一律是 0 |
| ColorPackedAsTwoFloats | 兩個數各裝兩個通道：整數部分是 R（B），小數部分是 G（A）× 0.999，都用 Linear 的 0～255 |
| Mesh 的旋轉軸 | 出生時決定。方向（乘上 Shape 的 Scale、還沒正規化）的 XY 長度到 0.1 時，是方向在 XY 平面上轉 90°；不到時改看離發射器的位置（World 空間用世界座標軸），XY 長度到 0.1 就把它轉 90°；兩個都不到是 (0,1,0)。沒有 Shape 與 Rectangle 一律 (0,0,1)。每個軸各有角度時（3D Start Rotation、Separate Axes、Align To Direction）用不到 |
| 多個 Mesh | 每顆粒子固定用一個，選法見 [emission.md](emission.md) 的「亂數」；繪製先後不受影響。清單裡的空格不算。Pivot 以包住所有 Mesh 的範圍為單位，每顆粒子相同（`mesh-several-*`） |
| MeshAxisOfRotation | Mesh 模式是那顆粒子的旋轉軸，其他模式是 (0,0,1)；腳本用 `GetParticles` 讀過粒子之後，其他模式變成 (0,1,0) |
| 拖尾讀到的粒子資料 | 是粒子**現在**的數值，不是該點當時的；速度即使在 World 空間也會再乘一次系統的矩陣 |
| 拖尾的 Center、NextTrailCenter、PreviousTrailCenter | 線上的點、下一點、上一點，到端點就停住 |
| PercentageAlongTrail、TrailWidth、VertexID | 依長度算的比例、寬度、所有拖尾連續編號；第二組 UV 是 0 |
| 粒子要求只有拖尾才有的資料 | 讀到沒有初始化的記憶體，每次執行都可能不同，所以不測；網頁給 0 |

## 手寫的 shader

| 項目 | Unity（URP）的行為 |
|---|---|
| 展開後的光照 shader | 沒有 `#pragma surface`，只是用到 `SurfaceOutput`、`UnityGI`、`LightingStandard`、`UNITY_EXTRACT_TBN`、`DECLARE_LIGHT_COORDS` 等的 vertex／fragment shader 可以用。URP 不給它們燈光；寫了 `multi_compile_fwdbase` 或 `multi_compile_fwdbasealpha` 時會有環境光，`multi_compile_fwdadd` 則當成位在原點、沒有亮度的點光源；反射讀場景的天空盒（或自訂的反射貼圖），`unity_SpecCube1` 也是同一張。低於 target 3.0 的 Standard 高光用到一張沒收錄的貼圖，只在 shader 自己帶光時有差別。Pass 標了 `LightMode=ForwardBase` 的在 URP 是洋紅色 |
| 改寫內建變數 | shader 可以改寫 `_Time` 等 Unity 設定的變數，只影響同一個階段；矩陣 `unity_ObjectToWorld`、`unity_WorldToObject` 不支援 |
| 讀不到的場景深度與顏色 | URP 沒被要求產生深度，或複製時機是 After Transparents 時，透明粒子讀到的是一張純色貼圖；Opaque Texture 沒開時，`_CameraOpaqueTexture` 也一樣。灰色取樣得到約 0.2158（128/255 轉 Linear），`_TexelSize` 是 4 × 4，用像素座標 `Load` 時超出 16 × 16 的部分是 0。**顏色與先前的使用有關**：Unity 這次執行時曾經產生過 Opaque Texture，之後再關掉，讀到的就變成黑色。所以錄製工具會實際量，不用設定推測。深度在正交、透視、MSAA 1 或 4 倍時都一樣；讀得到時，沒有東西的地方是 0（反向 Z 的遠端） |
| 畫哪些 Pass | 每個物件最多畫三個，順序固定，與檔案裡的先後無關：沒有 LightMode 或 `SRPDefaultUnlit`、`UniversalForward`、`UniversalForwardOnly`，各取檔案裡的第一個 |
| 不畫的 Pass | `LightweightForward`、`ForwardAdd`、`Universal2D`、`UniversalGBuffer` 與自訂名稱 |
| 變成洋紅色 | 有 `Always`、`ForwardBase`、`Vertex`、`PrepassBase`、`VertexLMRGBM`、`VertexLM` 的 Pass 時，即使另有正常的 Pass 也一樣（前三個實測，後三個依原始碼）；Surface Shader 也是 |
| SubShader 的取捨 | 第一個沒有 RenderPipeline 標籤或標籤是 `UniversalPipeline` 的；都沒有就用第一個。不看 LOD 與 `#pragma target` |
| SubShader 的 LightMode | 套用到沒有自己寫的 Pass |
| GrabPass | 佔掉沒有 LightMode 的位置，所以後面沒有 LightMode 的 Pass 不會畫；實際的 shader 還會讓已經畫好的背景變黑 |
| 頂點資料 | TEXCOORD0～7 共 8 組 |
| 裁切空間 | D3D 畫到貼圖時上下顛倒：`UNITY_MATRIX_P` 的 y 是負的，`_ProjectionParams.x` 是 −1，所以在裁切空間往上移會變成往下。`unity_CameraProjection` 不受影響 |
| 不在 Properties 的貼圖 | 灰色，`_ST` 與 `_TexelSize` 是 0 |
| `_GlossyEnvironmentColor` | SH 的常數項 × Lighting 視窗的 Intensity Multiplier（反射）。shader 開啟 `_ENVIRONMENTREFLECTIONS_OFF` 時，PBR 用它代替反射貼圖 |
| 環境光 | 一律是線性的 SH（`unity_SHAr`～`unity_SHC`），依法線方向計算；URP 的函式不把負值截成 0，Built-in 的會。`RenderSettings.ambientLight` 只有在環境光來源是單一顏色時才有作用，用天空盒時它仍留著新場景的預設值 `#363A42`，不能拿來算。`unity_AmbientSky`、`Equator`、`Ground` 是 Lighting 視窗的三個顏色，不管來源是哪一種 |
| 環境反射 | 依粗糙度取反射貼圖的 mip：`r × (1.7 − 0.7r) × 6`。Lit、`UniversalFragmentPBR` 與展開後的 Standard 都和 Unity 相同（`around-*`）|
| 腳本設定的全域變數 | `Shader.SetGlobalFloat`、`Vector`、`Color`、`Matrix` 的數值由錄製工具記下，網頁照著用；貼圖只提示名稱。沒有人設定的是 0 |
| Built-in 的內建檔 | 常用的數學、編碼與 Sprite 函式已收錄並和 Unity 比對（`shader-builtins-*`）。`UnityStandardInput.cginc`、`UnityStandardParticles.cginc` 等檔案只收錄共用的部分，用到沒收錄的函式時，會寫出函式與檔案名稱 |
| `SHADER_TARGET` | 依 `#pragma target`，沒寫是 25 |
| 主光源的顏色 | 錄製檔記下 shader 實際拿到的 `_MainLightColor` 與 `_MainLightPosition`，已含強度與色溫（`around-warm-*`）|
| 函式在範圍邊緣的結果 | `shader-edges` 用 64 格測 0、負數、無限大與 NaN 代入各函式，網頁都相同。沒有列入的：Unity 編譯器會把 `x / x` 直接當成 1（x 是 0 也一樣），`atan2(x, x)` 同理；NaN 經過 `saturate` 有時是 1、有時仍是 NaN |
| Built-in 的光源變數 | `_LightColor0`、`_WorldSpaceLightPos0`、`UNITY_LIGHTMODEL_AMBIENT` 都是 0；`UNITY_LIGHTMODEL_AMBIENT` 在漸層、天空盒時也是 0；`ShadeSH9` 是環境光 |
| 正反面 | `VFACE`、`SV_IsFrontFace`、`FRONT_FACE_SEMANTIC` 都以網格的繞序為準，Cull Front 時看到的是背面。負縮放、鏡像父物件、Flip 與 Billboard 都和 Unity 比對過（`shader-face-*`） |
| Cubemap | 六個面依 +X、-X、+Y、-Y、+Z、-Z 橫排成一張圖，方向、接縫、Mipmap、sRGB 與反射向量都和 Unity 相同（`shader-cube-*`）；沒有指定時一律是灰色，不管 shader 寫的預設是什麼。每一級 Mipmap 都從 Unity 帶過來，因為反射用的 Cubemap 常常越小越模糊，自己縮小做不出來；Aniso Level 也要帶，只在有 Mipmap 時有作用（`shader-levels-cube-*`、`shader-cube-aniso-*`）。HDR 壓縮成 BC6H 時保留超過 1 的亮度，其他 HDR 格式會截到 1 |
| `#include` 的路徑 | Unity 從目前檔案的資料夾找起，再往外找每一層引用者的資料夾，最後是專案根目錄；反斜線與開頭的 `/` 也接受 |

## Shader Graph

網頁不解析節點。匯出工具取出 Unity 為 graph 產生的 ShaderLab（View Generated Shader 的內容），之後和手寫的 shader 走同一條路；產生的程式碼會引用的 Unity 檔案，由 `src/shader/graph.ts` 提供自己寫的對應版本。

| 項目 | Unity 的行為 |
|---|---|
| 材質可以選 Surface、Blend、Alpha Clipping 的 graph | 混合係數、ZWrite 與 `_SURFACE_TYPE_TRANSPARENT` 等關鍵字，是 URP 在材質改變時依選項算出來的。匯出檔帶著算好的值；網頁上新建的材質才自己算 |
| 自訂的材質介面 | 例如 Unity 的 Lit Full 範本，會依有沒有貼圖自動開關關鍵字。網頁不做，從 Unity 匯出的材質不受影響 |
| 節點上選的貼圖 | 存在 graph 裡，不在材質上；材質沒有自己的值時使用它 |
| 節點的 Sampler State | 由名稱決定，和貼圖自己的 Wrap Mode 無關。Repeat、Clamp、Mirror、Mirror Once 和 Unity 相同；Point 仍用貼圖自己的 Filter |
| 不透明的 graph 讀場景深度或顏色 | 它比擷取更早畫，所以 Unity 裡讀不到；網頁讀得到 |

比對結果：自己寫的 `shader-graph-*` 全部一致。另外把 Unity 附的範例與每種節點接到輸出，各畫一次（只在本機，不進版控）：182 個範例有 180 個一致，302 個節點有 299 個一致。範例沒過的 2 個：一個是上面的 Lit Full，走匯出再讀回時一致；一個把粒子顏色當編號，測試值剛好在進位邊界。節點沒過的 3 個：兩個是不透明材質讀場景（其中一個還用到沒有初始值的變數）；一個是對接近 0 的法線取正負號，只有數值誤差。
