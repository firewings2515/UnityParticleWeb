# Unity 一致性測試

同一份特效設定、同一個相機、同一個時間點，分別由真正的 Unity 和網頁渲染，再比對畫面與每顆粒子的數值。

目前結果（2027-01-01，Unity **6000.3.31f1**、URP 17.3、Linear、HDR、4x MSAA、D3D12）：**2531 個案例中 2519 個一致**，其餘 12 個見「仍有的差異」。最初 94 個案例也在 Unity 2022.3.62f1（D3D11）跑過，粒子數值與 Unity 6 完全相同；之後新增的只在 Unity 6 比對過（網格頂點資料與邊緣光的八百多個案例另用 `UNITY_ARGS=-force-d3d11` 比對過 D3D11），2022.3 只確認匯入工具能正常建立 prefab。Unity 端的特效由 `unity-package/` 的匯入工具產生 prefab，所以比對的就是實際匯出的結果。

## 執行

```powershell
npm run bench:unity
```

需要關閉已開啟的 `unity-bench` 專案。第一次執行要匯入專案，會花幾分鐘。`vite.config.ts` 讓開發伺服器不監看 `unity-bench`，否則 Windows 會鎖住資料夾，Unity 裝套件時會出現 `EPERM`。預設用 Unity Hub 裡最新的 Unity 6；用其他版本時設定 `UNITY_EXE`。完成後執行 `npm run dev`，開 `/bench.html`，網址加 `?only=stretch` 可只看部分案例。

| 位置 | 內容 |
|---|---|
| `src/bench/cases.ts` | 案例定義，兩邊共用 |
| `scripts/export-bench.mjs` | 匯出案例與貼圖給 Unity |
| `unity-bench/Assets/Editor/Bench.cs` | 在 Unity 建立粒子系統、截圖、匯出粒子數值 |
| `src/bench/` | 網頁端的渲染與比對 |

有 Prewarm 或 Simulation Speed 不是 1 的案例在 Unity 的 Play 模式裡執行，其他案例用 `ParticleSystem.Simulate()`。兩者的粒子數值比對過，只有 Prewarm 和高速（10 倍）時不同，以 Play 模式為準。

`npm run check:package` 不啟動 Unity，用電腦上每個版本的編譯器編譯 `unity-package`，避免用到舊版沒有的 API。

`npm run bench:unity -- --record <案例>` 改為測試 `unity-package` 的錄製工具，結果在 `unity-bench/Bench/record/`，用 `compare.html` 載入。實測時，沒有亂數的案例在 Play 模式無失真錄製下，熱圖是 0.0%，每層粒子數也相同。

### 從 Unity 匯出再讀回來

```powershell
npm run bench:unity -- --trip .
npm run bench:trip
```

第一行把每個案例在 Unity 建成 prefab，再用 `unity-package` 的匯出工具存回 JSON（`unity-bench/Bench/trip/`）；第二行逐欄比對設定。接著開 `/bench.html?trip`，用匯出的檔案畫圖，和同一份 Unity 結果比，標準不變。角色（Skinned Mesh、動畫）不匯出，其餘 2436 個案例有 2424 個一致；另外 12 個裡，11 個直接用原設定畫也不一致，1 個是 `shader-packing-near-forced-dxt`。

### 逐步比對粒子數

```powershell
$env:BENCH_TAPE = 3; npm run bench:unity -- --record '^(fix|odds|seed)-'
npm run bench:tapes
```

第一行在 Unity 的 Edit 與 Play 模式各錄 3 秒（181 步）的粒子資料，第二行不看畫面，只比數值。案例在 `src/bench/tapeCases.ts`，不含任何專案內容。`npm run bench:tapes -- odds-burst` 只比部分案例。

| 案例 | 標準 | 結果 |
|---|---|---|
| `fix-*`：沒有亂數，948 層（Rate、Burst、Start Delay、Prewarm、Simulation Speed、Max Particles、Ring Buffer、Trigger、拖尾、運動） | 181 步的粒子數**全部相同**；位置差 ≤ 0.002、年齡差 ≤ 0.001 | 929 層通過。其餘 19 層見「仍有的差異」 |
| `odds-*`：有亂數，每組 150 個樣本以上 | 平均粒子數差 ≤ 5%，而且在統計誤差（3 個標準誤，最少 0.5%）以內；第 20、65、110、179 步的粒子數、位置、速度、大小、旋轉、顏色、年齡與壽命分布相同（Kolmogorov–Smirnov，千分之一） | 全部通過，平均差最大 1.6% |
| `odds-life*`、`odds-few-*`、`odds-start-curves`：只有壽命的亂數會影響粒子數 | 讓網頁的粒子改用 Unity 錄到的壽命後，181 步的粒子數**全部相同** | 除了 Prewarm 加拖尾那一組（150 層裡 79 層），全部通過 |
| `seed-*`：同一個 Seed，每個有亂數的設定各一個系統，形狀、起始值、模組、發射、貼圖動畫、拖尾、碰撞、Sub Emitter、Prewarm 的位置（80 層）、Mesh 的選擇與旋轉軸（48 層），共 370 層 | 181 步的粒子數與**每一顆粒子的位置、速度、大小、旋轉、顏色、壽命、Mesh 編號與旋轉軸全部相同**（位置 ≤ 0.002） | 364 層通過。其餘 6 層見「仍有的差異」 |
| `odds-*` 改用 Unity 的 Seed（`node scripts/check-seeds.mjs`） | 同上，44 組共 14,700 個隨機系統 | 14,628 個通過。其餘是 Prewarm 加拖尾的 71 個（拖尾消失的那一步）與 Noise 的 1 個（最後一位的進位） |

同一個系統裡的粒子在 Noise 中互相影響，不能當成獨立樣本，所以判斷分布時會依系統內的相關程度折算樣本數。全部案例的設定放進同一個檔案會太大，所以錄製時請分批，例如 `^fix-`、`^odds-life-prewarm`、`^odds-life(?!-prewarm)`、`^odds-burst`、`^odds-(?!life|burst)`；`bench:tapes` 可以一次全部比。

沒有亂數的粒子數也存在 `tests/fixtures/unityCounts.json`，單元測試每次都會比，不需要 Unity。`seed-*` 的 Seed、粒子數與部分粒子在 `tests/fixtures/unitySeeds.json`。

「改用 Unity 的壽命」依出生時刻配對，誤差在 1/240 秒內才算同一顆，作法見 `src/compare/births.ts`。這證明發射時機、Prewarm 與死亡時機都和 Unity 相同，剩下的差別只有亂數。比對頁使用同一套方法，每層列出：60 Hz 模擬步中原本不同幾步、套用 Unity 的壽命後還不同幾步、最早不同的步、最大差、哪一邊有幾次出生配不到對、幾個壽命超出設定範圍。畫面影格是另一欄：影格只是抽樣，兩格之間的差異不會顯示在那裡。

比對頁的「粒子數值」另外判斷位置、速度、大小、旋轉、顏色：網頁換 16 個 Seed 重跑，換了也不變、卻和 Unity 不同的，就是模擬的誤差；會變的，看 Unity 的值是否落在範圍內。Mesh 的旋轉軸算在「旋轉」裡。Seed 和錄製檔相同卻仍有差異時，會寫明是抽亂數的順序不同，不當成正常。`node scripts/check-numbers.mjs <案例>` 用答案已知的錄製檔檢查這個判斷，而且故意不用 Unity 的 Seed：約 79,000 項裡，把亂數誤報成「超出範圍」的有 29 項，多半是 Noise，因為整個系統只有一個隨機起點。使用錄製檔的 Seed 時（比對頁的做法），抽驗約 7,700 項沒有誤報。

### 比較速度

```powershell
npm run bench:speed -- d5207f9
```

在同一台電腦上交替執行兩個版本的一萬顆粒子，比較中位時間。`tests/perf.test.ts` 的 16 ms 會隨電腦快慢而變，判斷有沒有變慢請用這個指令。

## 判定標準

- **固定案例**：粒子數相同；位置、速度、大小差 ≤ 0.002，旋轉 ≤ 0.05°，顏色 ≤ 0.006；畫面上差超過 8/255 的像素 ≤ 2%。
- **亂數案例**（發射形狀、範例）：只用各數值的分布判定（Kolmogorov–Smirnov），不比畫面。Noise 屬於這一類。兩邊的 Seed 相同，163 個案例裡有 140 個其實逐顆相同，其餘 23 個見「仍有的差異」；是否逐顆相同由 `seed-*` 驗證。要看 Noise 與亂數的 Vertex Streams 時，改比畫面上各顏色通道的分布。
- **放寬的案例**：包圍盒中心一般差 ≤ 0.01，有拖尾時 ≤ 0.05，有 Sub Emitters 時 ≤ 0.1；使用內建球體或 Capsule 斜放的案例，像素標準放寬為 6%（`src-see-mesh` 為 3%），因為頂點與 Unity 不完全相同。煙火範例由少數幾顆火箭決定所有火花的位置，統計沒有意義，所以不列入，改由 `sub-*` 案例驗證。
- 「一致」是指通過以上標準，不是每個像素都相同。

## 依 Unity 實測修正的地方

| 項目 | Unity 的行為 |
|---|---|
| Stretched Billboard | 貼圖的 +U 方向與運動方向相反 |
| Horizontal／Vertical Billboard | 邊長是粒子大小的 √½ 倍 |
| Vertical Billboard | 水平軸不是相機右方向，而是 `(f.z, 0, −f.x / √(f.x²+f.z²))`，`f` 是相機前方向；俯仰越大偏越多。公式由 6 組畫面反推 |
| 發射時間 | 32 位元浮點時鐘，每個循環歸零；落在步邊界的 Burst 算在該步內 |
| 粒子的年齡 | 以「壽命的百分比」用 32 位元浮點累加，超過 100 才死；剛好 100 還活著 |
| Rate over Time | 每步累加 `rate × 時間`，整數部分是這步的數量。第 j 新的粒子在該步結束前 `(餘數 + j) ÷ 數量 × 步長` 秒出生。跨循環時，兩段各用自己結尾時的 Rate。不循環時，最後一步不再依 Rate 發射 |
| 跨循環的那一步 | 第一次 Burst 的出生時間會被拉長：循環剩下的時間攤到整步。重複的 Burst 若落在這一步，會消失 |
| 間隔比一步短的 Burst | 每步最多發射一次，其餘消失 |
| Burst 的數量 | 一律捨去小數：2.67 是 2，0.9 是 0；曲線與兩條曲線也是算完再捨去。Random Between Two Constants 先把兩端各自捨去，再平均抽一個整數，兩端都包含。Sub Emitters 的 Birth、Death、Collision 相同 |
| Burst | 第一次 Burst 從精確時間開始；重複的 Burst 和新循環第 0 秒的 Burst 從該步開頭開始。剛好落在步邊界時，第一次算在下一步，重複的算在前一步 |
| 隨時間變化的 Start 屬性 | Start Speed 用粒子的出生時刻取值；Lifetime、Size、Rotation、Color 與 Rate 用該步結束的時刻 |
| Rotation over Lifetime | 曲線用該步開始時的年齡取值 |
| Simulation Speed | 每步超過 0.03 秒時平均切成小步 |
| Prewarm | 只往回模擬「最長的 Start Lifetime」，不是一個週期。Local 空間每步 0.02 秒並用精確軌跡，不足一步的時間在第一格之後才補上（小於百萬分之一秒則捨去），已經過期的粒子會以看不見的狀態留在第 0 格，預熱期間也照樣占用 Max Particles 的名額；World 空間或重力是曲線時每步最多 0.03 秒。離結束超過 5 秒的部分改走長步：總長 10 秒以內每步 0.2 秒，超過則 1 秒，都不超過一個週期，最後一步可能跨進那 5 秒（用重力下的位移量出來的）。沒有循環時不作用 |
| 壽命與 CPU | Unity 用 CPU 的近似倒數指令算「1 ÷ 壽命」再修正兩次，Intel 與 AMD 的近似值不同，約五分之一的壽命會差一個最小單位。粒子剛好活整數步時（例如 0.15 秒、60 Hz 的第 9 步），同一個特效在兩種電腦上會差一步。作法見 `src/core/reciprocal.ts`；編輯器用 Intel，比對時依錄製檔，舊檔由壽命推算。Intel 的表依公開的規則，並以 0.15 秒的實際錄製核對；AMD 的表在 Ryzen 5 5500GT 上量得，6000 個壽命全部相同 |
| Max Particles | 名額不足時，留下該步中最晚出生的粒子；沒發射的不會補發 |
| Sort Mode None 的順序 | 每 4 顆一組：出生時由後往前填，死亡時由最後一顆補位 |
| Oldest／Youngest in Front | 比較剩餘壽命，不是出生先後 |
| By Distance／By Depth | 前者比較到相機的直線距離，後者比較沿相機前方向的深度 |
| 系統之間的先後 | 先畫 Opaque；其餘依序比較 Sorting Layer、Order in Layer、材質 Render Queue，最後比較「相機到包圍盒中心的直線距離＋Sorting Fudge」，遠的先畫 |
| 排序值完全相同 | 先畫所有粒子，再畫所有拖尾（拖尾用自己材質的 Render Queue）；兩組各自先依 shader、再依材質，同一個材質才依清單順序。與建立、啟用的先後及 Renderer 種類無關 |
| 材質之間的先後 | 由 Unity 內部的編號決定，腳本讀不到，和 Instance ID、GUID、使用先後都不完全相符，重新匯入或重開後也可能改變。`TieOrder.cs` 讓 Unity 自己排一次再讀出結果，錄製檔會記下它 |
| 一次畫完的 | 排好後相鄰、材質相同的系統會合成一次畫，這時**拖尾先畫、粒子後畫**，單一系統共用材質時也是。Billboard 與 Mesh 不合併，自訂的頂點資料不同也不合併；拖尾依它的系統的種類計算；用 GPU Instancing 畫的粒子不合併 |
| Mesh 的拖尾 | Mesh 開啟 GPU Instancing，而且粒子與拖尾的 shader 都支援時，Unity 不畫拖尾 |
| 縮放（Scaling Mode） | Hierarchy 用完整的父子矩陣；Local 只用自己的 Scale，但位置仍受父物件影響；Shape 只縮放出生位置。Local 空間的重力會除以縮放，所以落下的實際速度不變 |
| 不等比縮放的 Billboard | 粒子先旋轉，再沿**世界座標軸**縮放，與相機方向無關。Min／Max Particle Size 只看 X 縮放。Stretch 的長度乘 X 縮放，速度部分不乘 |
| 拉伸粒子的寬度方向 | 永遠與畫面平行 |
| Transform 的旋轉 | Unity 存的是 Quaternion，換成角度會失準：接近 90° 時差 0.02°，速度 200 的粒子因此偏 0.07。匯出工具兩個都寫（`transform.exact`），角度沒有改過就用 Quaternion；舊檔案只有角度，照原來的方式讀 |
| 3D 旋轉 | 三個角度都反向，先繞 z，再繞 x，最後繞 y。Flip Rotation 同時反轉三軸 |
| 分軸的亂數 | Start Size／Rotation 三軸各抽一次；over Lifetime 三軸共用一次 |
| Size 的 z | 對任何 Billboard 都沒有作用，Pivot 的 z 也是乘 x 大小 |
| Render Alignment | Velocity 以模擬空間的 z 軸為「上」；速度剛好沿著該軸時改用世界 x 軸，粒子會被壓扁。Velocity 與 Facing 沿粒子自己的軸縮放，其他沿世界軸 |
| Allow Roll 關閉 | 改用不側傾的相機「上」方向 |
| Pivot | 不受 Max Particle Size 限制。Stretch 的 y 是沿運動方向移動 2 倍高度；Horizontal／Vertical 的 x、y 分別乘 cos、sin(旋轉＋45°)，兩者看來都是 Unity 的特殊行為 |
| Horizontal／Vertical 的 3D 大小 | 先旋轉再乘大小，旋轉後會變形 |
| 靜止的 Stretched Billboard | 完全不顯示 |
| Align To Direction | 出生時加上朝向飛行方向的角度，並把 Render Alignment 換成 Local；原本是 World 時維持 World |
| Arc／Edge 的 Loop、Ping-Pong | 位置由播放時間決定，跨週期與 Start Delay 都不歸零，不用亂數。Speed 是每秒幾圈，與 Arc 大小無關，隨機值固定用上限。Spread 對累計圈數取整 |
| Arc 與 Burst | 同一步出生的 Rate 與 Burst 粒子算同一批；Burst Spread 平均分配整批。Loop 模式的 Burst 落在該步開頭的位置，只有一顆在結尾 |
| Donut | 管內半徑均勻分布，不是體積均勻 |
| 背面剔除 | 負的縮放會讓粒子翻面，Render Face 為 Front 時就看不到；從下方看 Horizontal Billboard 也是 |
| 包圍盒中心 | Local 空間、重力是單一常數、Arc 與 Radius 的 Mode 是 Random 時，用粒子「可能到達的範圍」，與當下的粒子無關；其他情況用現有粒子的範圍，拉伸粒子的尾巴也算。在 113 組形狀、速度、重力與縮放設定下對過數值 |
| Texture Sheet 的 Cycles | 每個 Cycle 重新播放整條曲線 |
| Premultiply | shader 不會把顏色再乘 alpha |
| Color Mode 的 Color | 色相與飽和度取自粒子，明度取自貼圖 |
| Randomize Direction | 從 Cone 的 Base 發射時在自己的角度內隨機，其他形狀（包括 Cone 的 Volume）在整個球面 |
| Spherize Direction | 在 Randomize Direction 之後混合，依據還沒被 Randomize Position 移動的位置 |
| Randomize Position | 往任意方向移動，距離剛好等於設定值，所以是球殼，不是方塊也不是實心球 |
| Cone Volume | 長度沿發射方向計算 |
| Apply Active Color Space | 開啟（預設）時，粒子顏色先從 sRGB 轉成 Linear 再交給 shader；關閉時原樣交給 shader，所以較亮。粒子、Mesh 與拖尾都受影響，Custom Data 的 Color 不受影響 |
| 貼圖 | 匯入預設值是 Repeat、Bilinear（mipmap 之間不內插）。Wrap U／V、Filter、Mipmap、Aniso Level 可以改，寫在貼圖的 `data:` 網址裡，例如 `data:image/png;wrapu=clamp;filter=point;mips=0;base64,…` |
| 各向異性過濾 | 專案畫質（Quality > Anisotropic Textures）設為 Forced On 時，每張貼圖至少是 9，更高的保留；Point 不受影響（`shader-aniso-*`）。這是新專案最高畫質等級的預設，匯出工具寫出實際生效的等級，例如 `;aniso=9` |
| 縮小版（Mipmap） | 壓縮貼圖的每一層各自壓縮，和拿最大的一層再縮小不同。匯出工具把每一層都帶過來，放在 PNG 檔頭後的 `miPs` 區塊，其他程式會略過。沒有壓縮、而且用預設方式產生的貼圖不帶（`shader-packing-*`） |

### 亂數

以下都是從錄製檔的數值推得，再用上面的案例驗證，沒有讀 Unity 的程式。實作在 `src/core/rng.ts` 與 `simulation.ts` 的 `draw`。

| 項目 | Unity 的行為 |
|---|---|
| 演算法 | George Marsaglia 的 xorshift128。四個狀態由 Seed 依序乘 1812433253 加 1 得到；0～1 的值取低 23 位元除以 8388607 |
| 新粒子 | 四顆一組，四顆各用一個序列，Seed 相差 367；不滿四顆也抽滿一組。順序是粒子自己的 Seed、壽命、大小（分軸時 x、y、z）、旋轉（z、x、y）、顏色 |
| 形狀 | 另外四個從同樣 Seed 開始的序列，順序是形狀本身、Randomize Direction、Randomize Position |
| Prewarm | 先抽壽命，四顆都活不到結尾就省略整組，其他的數不抽；省下的名額會補滿後面不足四顆的那組。預熱期間形狀的四個序列不會在每批之後對齊：每顆用的是「已有的粒子數加上這一批的第幾顆」除以 4 的餘數那一個，預熱結束才對齊。同一時刻的 Burst 自成一批，比那一步的 Rate 先抽 |
| 同一步的多個 Burst | 所有粒子的出生時刻都算最後那個 Burst 的 |
| 多個 Mesh | 粒子的 Seed 加 0xbc524e5f 另起一個序列，取第一個數。Uniform Random 是 32 位元的數除以 Mesh 個數的餘數；Non-uniform Random 是 0～1 的值乘以比重總和，看落在哪一段（比重 0 的不會抽到） |
| 發射 | 又一個從系統 Seed 開始的序列：Rate over Time 每一步抽一次，Burst 機率小於 1 時抽一次，數量是兩個常數時抽一次、取餘數。Start Delay 是這個 Seed 的第一個數 |
| 各模組 | 由粒子自己的 Seed 加上每個模組固定的數字，另起一個序列，所以整段壽命都不變。數字見 `OFFSETS` |
| 碰撞 | 每一步碰到東西的粒子依序四顆一組，各抽 Bounce、Lifetime Loss、Dampen |

### 運動模組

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

### 形狀、網格與會產生其他東西的模組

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

### 從其他物件的表面發射（Mesh Renderer、Skinned Mesh Renderer、Sprite Renderer）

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

### Animator、動畫混合、Blend Shape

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

### Sprite 的緊密外框

Unity 的 Tight 外框由內部演算法產生，沒有公開規則。網頁用自己的演算法：外框一定蓋住所有不透明的像素，大小接近 Unity（重疊比例 0.84–1.0，2×2 像素的小點只有 0.67）。匯出時會把這個外框一起交給 Unity，所以**由匯入工具建立的 Sprite 兩邊完全相同**；專案裡原有、由 Unity 自己產生外框的 Sprite 會略有不同。

### 測試角色

不放進版控，下載後放在 `external/models/kaykit/`；沒有這些檔案時，`src-fbx-*` 與 `src-glb-*` 案例會自動略過。

- `Skeleton_Minion.fbx`、`Skeleton_Minion.glb`：Kay Lousberg 的 [KayKit Character Pack: Skeletons](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0)，CC0。
- 另外用 Khronos 的 [glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) 測過讀取：RiggedSimple（CC BY 4.0）、Fox（CC0 與 CC BY 4.0）；作者見該專案 `Models/` 下各模型的 README。

### 材質

| 項目 | Unity 的行為 |
|---|---|
| Soft Particles | `(場景深度 − 粒子深度 − near) ÷ (far − near)`，乘在 Alpha 上 |
| Camera Fading | `(粒子深度 − near) ÷ (far − near)`，乘在 Alpha 上 |
| Multiply | 顏色先依 Alpha 往白色混合，再打光或扭曲；開啟 Soft Particles 時會多混一次 |
| Distortion | 用 Normal Map 的 xy × Strength × 0.1 × Alpha 偏移後方的不透明畫面，再依 `Alpha − Blend` 混回原色 |
| Simple Lit | Normal Map 沒有強度設定。使用 Specular Map 時，平滑度只看貼圖的 Alpha |
| Specular Highlights | URP 材質的 `_SpecularHighlights` 數值是反的（0 才是開啟），新材質預設關閉 |
| Lit 的 Metallic 滑桿 | 會先做 sRGB 轉 Linear |
| Normal Direction | 正面與角落方向的混合比例是 `cos(值 × 90°)`，Billboard 再乘 √½；數值 1 是平面。法線會受粒子大小與縮放影響，但不正規化 |
| 視線方向與副切線 | 在頂點計算後內插 |

### 自訂 shader 與 Vertex Streams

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
| 多個 Mesh | 每顆粒子固定用一個，選法見「亂數」；繪製先後不受影響。清單裡的空格不算。Pivot 以包住所有 Mesh 的範圍為單位，每顆粒子相同（`mesh-several-*`） |
| MeshAxisOfRotation | Mesh 模式是那顆粒子的旋轉軸，其他模式是 (0,0,1)；腳本用 `GetParticles` 讀過粒子之後，其他模式變成 (0,1,0) |
| 拖尾讀到的粒子資料 | 是粒子**現在**的數值，不是該點當時的；速度即使在 World 空間也會再乘一次系統的矩陣 |
| 拖尾的 Center、NextTrailCenter、PreviousTrailCenter | 線上的點、下一點、上一點，到端點就停住 |
| PercentageAlongTrail、TrailWidth、VertexID | 依長度算的比例、寬度、所有拖尾連續編號；第二組 UV 是 0 |
| 粒子要求只有拖尾才有的資料 | 讀到沒有初始化的記憶體，每次執行都可能不同，所以不測；網頁給 0 |

### Pivot、不等比縮放與正交相機

| 項目 | Unity 的行為 |
|---|---|
| Mesh 的 Pivot | 偏移量 ＝ Pivot × 網格 Local Bounds 的**完整大小** × 粒子大小；Billboard 則是 Pivot × 粒子大小 |
| Alignment Local、World 與不等比縮放 | 先旋轉粒子，再用系統的完整矩陣變形，所以父子都有旋轉與縮放時會歪斜 |
| Alignment Velocity（Local 模擬） | 前方是世界速度的方向，右方是「矩陣 ×（模擬空間的 Z × 模擬空間的速度）」，兩者決定上方；大小沿自己的軸縮放 |
| Lit 的法線 | URP 在頂點先正規化再內插，自訂 shader 收到的是還沒正規化的 |
| 正交相機的 Min／Max Particle Size | 佔畫面高度的比例，與距離無關 |
| 正交相機的排序 | 看沿視線方向的深度，不是到相機的距離 |
| 正交相機的視線方向 | 整個畫面都是同一個方向；但 Stretch 的寬度方向仍照透視的算法，用相機到粒子的連線 |
| 正交相機的 Camera Fading | URP 仍用透視的公式換算深度 |
| Stretch 的包圍盒 | 長度用 X 方向的大小計算，而且不含縮放 |

### 死亡後拖尾還在的粒子

Trails 的 Die with Particles 關閉時：

- 粒子死後留在清單裡，算進粒子數，也佔用 Max Particles 的名額，但不畫出來。
- 位置停住，速度是 0，只剩旋轉繼續。
- 拖尾消失的那一步離開清單，空出的名額要到下一步才能用。

### Texture Sheet Animation 的 Sprites 模式

| 項目 | Unity 的行為 |
|---|---|
| 大小 | 粒子大小對應**第一個** Sprite 的寬度，其他 Sprite 依像素比例放大或縮小；Pixels Per Unit 沒有作用 |
| 緊密外框（Mesh Type 是 Tight） | 只畫包住外框的矩形（`Sprite.textureRect`，邊界可以不在整數像素上），大小也以它計算；Sprite 的 Pivot 維持原本的比例，套在這個矩形上。Full Rect 是整個 Sprite。匯出工具寫出的就是這個矩形 |
| Pivot | Sprite 的 Pivot 落在粒子的位置，再加上 Renderer 的 Pivot（以粒子大小為單位，不隨 Sprite 長寬改變）。Stretch 不看 Sprite 的 Pivot，而 Renderer 的 Pivot 會乘上 Sprite 的長寬比例 |
| Horizontal／Vertical Billboard | 先旋轉再乘 Sprite 的長寬，所以不是正方形的 Sprite 旋轉後會變形 |
| Min／Max Particle Size | 比較 Sprite 實際的長邊 |
| 貼圖 | Sprite 的貼圖會取代材質的主貼圖：shader 裡標了 `[MainTexture]` 的那張，沒有標就是 `_MainTex`；其他貼圖不變。`_TexelSize` 也跟著換，Tiling 與 Offset 照樣作用 |
| Mesh 模式 | 整張貼圖貼在網格上，不會切成 Sprite |
| Flip-Book Blending | 最後一個 Sprite 會混回第一個；Grid 模式則停在最後一格 |
| Single Row、Tiles | 沒有作用 |
| 沒有 Sprite | 四個角都讀貼圖的同一點，整顆粒子是單一顏色 |

### Sprite Mask

| 項目 | Unity 的行為 |
|---|---|
| Visible Inside Mask | 在任何一個遮罩內就畫；沒有遮罩時完全不畫 |
| Visible Outside Mask | 在所有遮罩外才畫；沒有遮罩時照常畫 |
| 遮罩的前後與清單順序 | 沒有 Custom Range 時沒有影響，只看畫面上的位置 |
| Alpha Cutoff | 透明度低於這個值的地方不算遮罩內 |
| 不透明材質 | 比遮罩更早畫，所以 Inside 整個消失，Outside 不受影響 |
| 自訂 shader | 不需要寫 Stencil 就會被遮罩，每個 Pass 與拖尾都是 |
| Custom Range | 遮罩在 Back 與 Front 各有一個「開始」與「結束」，和一般物件一起排序：Sorting Layer、Order、Render Queue（3000）、到遮罩包圍盒中心的距離。所以 Order 剛好等於 Back 時，遮罩比粒子遠才有作用；等於 Front 時則是遮罩比較近才有作用 |
| 距離也相同時 | 先 Sprite Renderer，再粒子，最後遮罩，與清單順序無關 |

### 手寫的 shader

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
| Cubemap | 六個面依 +X、-X、+Y、-Y、+Z、-Z 橫排成一張圖，方向、接縫、Mipmap、sRGB 與反射向量都和 Unity 相同（`shader-cube-*`）；沒有指定時一律是灰色，不管 shader 寫的預設是什麼。HDR 會截到 1 |
| `#include` 的路徑 | Unity 從目前檔案的資料夾找起，再往外找每一層引用者的資料夾，最後是專案根目錄；反斜線與開頭的 `/` 也接受 |

測試用的 shader：

- `src/bench/shaders/` 是自己寫的，在版控裡。
- `shader-lty-*` 與 `shader-sinc-*` 使用兩個實際的 ASE 特效 shader，找不到作者的授權說明，所以只在本機使用，放在 `external/shaders/`（`LTY.shader`、`SinC.shader`），不進版控。沒有檔案時這些案例會自動略過。
- `shader-ess-*`、`shader-nova-*`、`shader-inno-*`、`sample-*` 使用公開專案的 shader，只在本機使用：把各專案放進同一個資料夾，執行 `node scripts/pack-samples.mjs <資料夾>`，會打包成不進版控的 `external/samples.json`。設定環境變數 `BENCH_SAMPLES=1` 再執行 `npm run bench:unity` 才會加入。來源是 NOVA Shader、VFX Essential、InnoGames（都是 MIT）與 Soung 的收集（授權不一）。`sample-*` 是每個檔案都用預設值畫一次，不算在上面的 961 個裡；沒有這些檔案時，案例數會少 51 個。
- 218 個樣本有 210 個一致，其中有些用預設值時兩邊都看不到，或兩邊都是洋紅色。其餘 8 個：4 個使用 GrabPass（Unity 會把背景變黑）、`soung-91` 也是同樣的現象，1 個是 NOVA 的扭曲後製（網頁都明確拒絕），2 個在 Unity 編譯失敗、網頁仍能畫。
- 時間相關的案例，Unity 端把 `_Time` 換成測試指定的時間，才能在同一刻截圖。

### Shader Graph

網頁不解析節點。匯出工具取出 Unity 為 graph 產生的 ShaderLab（View Generated Shader 的內容），之後和手寫的 shader 走同一條路；產生的程式碼會引用的 Unity 檔案，由 `src/shader/graph.ts` 提供自己寫的對應版本。

| 項目 | Unity 的行為 |
|---|---|
| 材質可以選 Surface、Blend、Alpha Clipping 的 graph | 混合係數、ZWrite 與 `_SURFACE_TYPE_TRANSPARENT` 等關鍵字，是 URP 在材質改變時依選項算出來的。匯出檔帶著算好的值；網頁上新建的材質才自己算 |
| 自訂的材質介面 | 例如 Unity 的 Lit Full 範本，會依有沒有貼圖自動開關關鍵字。網頁不做，從 Unity 匯出的材質不受影響 |
| 節點上選的貼圖 | 存在 graph 裡，不在材質上；材質沒有自己的值時使用它 |
| 節點的 Sampler State | 由名稱決定。Clamp、Mirror、Mirror Once 和 Unity 相同；Point 仍用貼圖自己的 Filter |
| 不透明的 graph 讀場景深度或顏色 | 它比擷取更早畫，所以 Unity 裡讀不到；網頁讀得到 |

比對結果：自己寫的 `shader-graph-*` 全部一致。另外把 Unity 附的範例與每種節點接到輸出，各畫一次（只在本機，不進版控）：182 個範例有 180 個一致，302 個節點有 298 個一致。範例沒過的 2 個：一個是上面的 Lit Full，走匯出再讀回時一致；一個把粒子顏色當編號，測試值剛好在進位邊界。節點沒過的 4 個：Mirror 已修正並重測通過；兩個是不透明材質讀場景（其中一個還用到沒有初始值的變數）；一個是對接近 0 的法線取正負號，只有數值誤差。

## 仍有的差異

- **長 Prewarm 的步界**：最長壽命超過 10 秒、而且週期不到 1 秒左右時，出生剛好落在步界的粒子可能早或晚一步，有 9 層（其中 3 層只有同一步裡的先後不同）。另有 1 層是 Simulation Speed 3，只差 1 步；1 層是壽命 1.7 秒，也只差 1 步。
- **極長壽命的 Prewarm**：超過 5000 個長步（通常是 5000 秒）時，網頁跳過最前面的整數個週期，免得停住；只有發射很慢、粒子數到不了上限時看得出來。
- **其他廠牌的 CPU**：只有 Intel 與 AMD 的表。Apple 或 ARM 電腦錄的檔案以 Intel 計算，剛好活整數步的粒子可能差一步。
- **拖尾消失的那一步**：Trails 關閉 Die with Particles 時，最後一個點剛好在步的邊界到期，會早一步或晚一步離開名單，下一步恢復。`fix-*` 有 8 層，181 步裡差 1～7 步；`odds-life-prewarm-trails` 的 150 層裡有 65 層差 1 步，另外 6 層差 12 步，是下面「拖尾的點距」那一項造成的。試過的浮點算法都不能全部對上，現在用最接近的一種。單元測試逐層寫明差幾步，多一步或少一步都會失敗。
- **不在 Play 模式錄的 Prewarm**：Unity 的 `Simulate()` 預熱時切步和 `Play()` 不同，整體時間差最多 0.02 秒，所以粒子數偶爾差一顆，之後也不會追上。沒有 Prewarm 時兩種模式逐步相同。要逐格比對有 Prewarm 的特效，請在 Play 模式錄；網頁以 Play 模式為準。
- **Mirror Once**：WebGL 沒有這種 Wrap，用 Clamp 代替，UV 介於 -1 與 0 時不同（`shader-look-once`、`shader-look-once-small` 未通過）。匯出工具會提醒。
- **Prewarm 第 0 格的過期粒子**：它們看不見，但會計入粒子數。Unity 每四顆一組，整組都過期才省略，網頁也一樣，Seed 相同時數量相同。
- **自訂 shader 不能用的**（材質顯示洋紅色，寫出原因，並分成「Unity 的 URP 也不能用」「缺少檔案」「網頁還不支援」）：Tessellation、Geometry、Built-in 管線的 Pass 與 Surface Shader、3D 貼圖與貼圖陣列、用陣列當頂點或像素函式的輸入輸出，以及不認得的函式。
- **自訂 shader 沒有作用的**：Stencil、UsePass、GrabPass、SV_Depth（會在材質欄位提示）；霧、陰影、附加光源與 Clear Coat 當成沒有。
- **網頁比 Unity 寬鬆**：少引用檔案的 shader，Unity 可能編譯失敗，網頁仍然能畫。
- **內建 Sphere、Capsule、Cylinder 的第二組 UV**：網頁用第一組代替，只影響讀取 UV2 的 shader。
- **厚度是 0 的網格**：任一軸的大小是 0 或負數（Unity 都當成 0）時，外形相同，但法線與切線只剩數值誤差，明暗不同。`shader-inside-*` 有 7 個因此未通過，都是 X 為負，或 Z 是 0 且關閉 GPU Instancing。
- **還不知道亂數序列的設定**，只保證分布相同：Force over Lifetime 的 Randomize、Inherit Velocity 的兩個常數或曲線、Color over Trail 的兩個顏色或漸層、Renderer 的 Flip Z，以及 shader 讀到的 VaryingRandom（每一步都換）。
- **Seed 相同仍不同的進位情況**（`seed-*` 有 5 層，另 1 層是上面的 Force Randomize）：Arc 的 Ping-Pong 剛好到達端點的那一步，Unity 給另一端（3 層）；Ring Buffer 滿了之後同一批的先後（1 層）；Birth 子發射器的 Rate 剛好在步界（1 層，181 步裡差 8 步）。
- **Noise 的捨入**：Unity 用單精度計算，位置乘上頻率後差約 0.0003，頻率很高（例如 28）或強度很大時會逐步放大，最後軌跡不同，分布仍相同。一般設定的 `seed-noise` 逐顆相同；刻意用極端值的 15 個畫面案例不是。試過四種單精度算法，都不能完全對上。
- **從內建 Cylinder 或 Sphere 發射**：三角形的排列順序和 Unity 不同，所以分布相同，但不是同一顆（Cylinder 4 個、Sphere 3 個案例；內建 Cube 與自訂網格逐顆相同，其他內建網格沒有量過）。`shape-mesh-cylinder-edge` 因此未通過：分布距離 0.049，上限 0.044。改用其他 60 個 Seed 都在上限內，標準沒有放寬。
- **Unity 版本**：亂數序列在 6000.3.31f1 上量得，其他版本沒有量過。
- **Animator 的範圍**：每個狀態只有一個轉換，由 Exit Time 觸發。沒有參數條件、多個 Layer、Avatar Mask、2D Blend Tree 與中斷過渡。
- **比一格還短的狀態或過渡**：Unity 每格最多轉換一次，結果隨幀率改變，網頁不模擬。
- **FBX 的 Blend Shape**：不讀檔案裡的初始權重（Unity 會讀，要在 Inspector 手動設定），也不支援一個 Blend Shape 有多個中間形狀。
- **`weather/storm`（未通過）**：原特效 300 格，單張 4096 貼圖放不下，做成粒子系統時只保留 144 格。用同一張貼圖時，Unity 與網頁一致。
- **Alpha Clipping 的邊緣**：最大差 83/255，約 1.6% 像素。推測是 Unity 在 MSAA 下使用 alpha-to-coverage，網頁沒有做，未證實。
- **爆炸類 prefab**：平均差 < 0.2/255，但約 0.2% 像素差異較大，和貼圖重排、抽格有關。
- **各向異性過濾加上壓縮貼圖**：顯示卡對 BC 格式的層與層之間有自己的捷徑，網頁用的是解開後的貼圖，所以可能用到不同的混合。刻意畫滿細紋的測試圖，正面看時有 26% 像素超過 8/255（`shader-packing-near-forced-dxt`，只在 `?trip` 比對），斜看與縮小時不到 2%；沒有壓縮時最多差 10/255。結果可能隨顯示卡不同，只在一張 AMD 上測過。
- **貼圖的 mipMapBias、Mipmap Streaming 與畫質的 Global Mipmap Limit**：匯出工具沒有處理。
- **Prewarm 加 Start Delay**：用腳本同時設定時，Unity 6 在實測的 300 格內完全不發射。網頁忽略 Start Delay 並正常預熱，匯入工具也把它設成 0，所以結果一致。
- **錄製「粒子資料」會改變 Unity 的一個值**：錄製要用 `GetParticles`，Unity 之後會把非 Mesh 粒子的 MeshAxisOfRotation 從 (0,0,1) 改成 (0,1,0)。只影響讀取這個值的 shader；回放使用錄下的值，畫面仍然一致，但模擬模式會不同（`stream-axis` 差 13%）。要比對這種 shader 的模擬模式，錄製時請取消「粒子資料」。
- **拖尾的點距剛好等於 Min Vertex Distance**：受浮點捨入影響，偶爾會早一步或晚一步加點（`sub-trails`）。粒子死亡時若剛好少加或多加最後一點，拖尾會早或晚一個點距的時間消失；例如速度 1、點距 0.2 時是 12 步，這段時間粒子數差 1。
- **排序值完全相同、材質不同的系統**：錄製檔有記下材質的先後，比對時會採用；只有特效檔時無從得知，網頁依清單順序畫。比對頁的「圖層」會列出這些圖層，可以手動試排。要固定先後請設 Order in Layer。Sprite Renderer、遮罩與粒子之間仍依種類排，沒有依材質。
- **沒有測的排序**：排序值完全相同的粒子。
- **Lit 的光源**：網頁只有一盞方向光。環境光與反射在比對頁依錄製檔的數值計算，編輯器裡則是單一顏色、沒有反射。場景的 Reflection Probe、Light Probe、陰影、霧和其他光源，網頁沒有；錄製時用到的話，比對頁會提示。
- **內建網格**：Cube、Quad、Plane、Cylinder 的形狀與 Unity 相同，Sphere 和 Capsule 只是很接近。Cylinder 端面在 Unity 的切線不規則，貼 Normal Map 時會不同。
- **粒子剛好在 Orbital／Radial 的中心出生（`src-mr-center` 未通過）**：這時沒有方向可言。Unity 在 World 模擬時把座標換算的捨入誤差當成方向，這顆粒子會往任意方向偏一點（實測速度差 0.03），無法重現；Local 模擬時一致。
- **Sub Emitters 的包圍盒**：網頁算出的中心會差一步，只在距離幾乎相同時影響排序。
- **`Simulate(withChildren)`**：Unity 用它預覽 Sub Emitters 時，子系統會多走步數；網頁以 Play 模式的結果為準。
- 案例沒有涵蓋的功能不在保證範圍。
