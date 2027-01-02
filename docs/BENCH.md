# Unity 一致性測試

同一份特效設定、同一個相機、同一個時間點，分別由真正的 Unity 和網頁渲染，再比對畫面與每顆粒子的數值。

目前結果（2027-01-01，Unity **6000.3.31f1**、URP 17.3、Linear、HDR、4x MSAA、D3D12）：**2583 個案例中 2566 個一致**，其餘 17 個見 [DIFFERENCES.md](DIFFERENCES.md)，其中 5 個是 AMD 顯示卡上的各向異性過濾，兩邊都用 WARP 時一致。最初 94 個案例也在 Unity 2022.3.62f1（D3D11）跑過，粒子數值與 Unity 6 完全相同；之後新增的只在 Unity 6 比對過（網格頂點資料與邊緣光的八百多個案例另用 `UNITY_ARGS=-force-d3d11` 比對過 D3D11），2022.3 只確認匯入工具能正常建立 prefab。Unity 端的特效由 `unity-package/` 的匯入工具產生 prefab，所以比對的就是實際匯出的結果。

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

`npm run bench:web -- <案例>` 不開視窗就跑完網頁端的比對，印出不一致的案例；加 `--trip` 用匯出的檔案。需要先啟動開發伺服器，網址不是 5173 時設定 `WEB_URL`。

差異可能來自顯示卡時，讓兩邊都用微軟的軟體繪圖器 WARP 再比一次。這樣就一致的話，不是程式的問題：

```powershell
$env:UNITY_ARGS='-force-driver-type-warp'; npm run bench:unity -- '^shader-cube'; $env:UNITY_ARGS=''
npm run bench:web -- --warp '^shader-cube'
```

`npm run check:package` 不啟動 Unity，用電腦上每個版本的編譯器編譯 `unity-package`，避免用到舊版沒有的 API。

`npm run bench:unity -- --record <案例>` 改為測試 `unity-package` 的錄製工具，結果在 `unity-bench/Bench/record/`，用 `compare.html` 載入。實測時，沒有亂數的案例在 Play 模式無失真錄製下，熱圖是 0.0%，每層粒子數也相同。

## 從 Unity 匯出再讀回來

```powershell
npm run bench:unity -- --trip .
npm run bench:trip
```

第一行把每個案例在 Unity 建成 prefab，再用 `unity-package` 的匯出工具存回 JSON（`unity-bench/Bench/trip/`）；第二行逐欄比對設定。接著開 `/bench.html?trip`，用匯出的檔案畫圖，和同一份 Unity 結果比，標準不變。角色（Skinned Mesh、動畫）不匯出，其餘 2518 個案例有 2496 個一致；另外 22 個裡，11 個是直接用原設定畫也不一致的舊案例，11 個是強制各向異性過濾的貼圖案例，兩邊都用 WARP 時一致。

## 逐步比對粒子數

```powershell
$env:BENCH_TAPE = 3; npm run bench:unity -- --record '^(fix|odds|seed)-'
npm run bench:tapes
```

第一行在 Unity 的 Edit 與 Play 模式各錄 3 秒（181 步）的粒子資料，第二行不看畫面，只比數值。案例在 `src/bench/tapeCases.ts`，不含任何專案內容。`npm run bench:tapes -- odds-burst` 只比部分案例。

| 案例 | 標準 | 結果 |
|---|---|---|
| `fix-*`：沒有亂數，948 層（Rate、Burst、Start Delay、Prewarm、Simulation Speed、Max Particles、Ring Buffer、Trigger、拖尾、運動） | 181 步的粒子數**全部相同**；位置差 ≤ 0.002、年齡差 ≤ 0.001 | 929 層通過。其餘 19 層見 [DIFFERENCES.md](DIFFERENCES.md) |
| `odds-*`：有亂數，每組 150 個樣本以上 | 平均粒子數差 ≤ 5%，而且在統計誤差（3 個標準誤，最少 0.5%）以內；第 20、65、110、179 步的粒子數、位置、速度、大小、旋轉、顏色、年齡與壽命分布相同（Kolmogorov–Smirnov，千分之一） | 全部通過，平均差最大 1.6% |
| `odds-life*`、`odds-few-*`、`odds-start-curves`：只有壽命的亂數會影響粒子數 | 讓網頁的粒子改用 Unity 錄到的壽命後，181 步的粒子數**全部相同** | 除了 Prewarm 加拖尾那一組（150 層裡 79 層），全部通過 |
| `seed-*`：同一個 Seed，每個有亂數的設定各一個系統，形狀、起始值、模組、發射、貼圖動畫、拖尾、碰撞、Sub Emitter、Prewarm 的位置（80 層）、Mesh 的選擇與旋轉軸（48 層），共 370 層 | 181 步的粒子數與**每一顆粒子的位置、速度、大小、旋轉、顏色、壽命、Mesh 編號與旋轉軸全部相同**（位置 ≤ 0.002） | 364 層通過。其餘 6 層見 [DIFFERENCES.md](DIFFERENCES.md) |
| `odds-*` 改用 Unity 的 Seed（`node scripts/check-seeds.mjs`） | 同上，44 組共 14,700 個隨機系統 | 14,628 個通過。其餘是 Prewarm 加拖尾的 71 個（拖尾消失的那一步）與 Noise 的 1 個（最後一位的進位） |

同一個系統裡的粒子在 Noise 中互相影響，不能當成獨立樣本，所以判斷分布時會依系統內的相關程度折算樣本數。全部案例的設定放進同一個檔案會太大，所以錄製時請分批，例如 `^fix-`、`^odds-life-prewarm`、`^odds-life(?!-prewarm)`、`^odds-burst`、`^odds-(?!life|burst)`；`bench:tapes` 可以一次全部比。

沒有亂數的粒子數也存在 `tests/fixtures/unityCounts.json`，單元測試每次都會比，不需要 Unity。`seed-*` 的 Seed、粒子數與部分粒子在 `tests/fixtures/unitySeeds.json`。

「改用 Unity 的壽命」依出生時刻配對，誤差在 1/240 秒內才算同一顆，作法見 `src/compare/births.ts`。這證明發射時機、Prewarm 與死亡時機都和 Unity 相同，剩下的差別只有亂數。比對頁使用同一套方法，每層列出：60 Hz 模擬步中原本不同幾步、套用 Unity 的壽命後還不同幾步、最早不同的步、最大差、哪一邊有幾次出生配不到對、幾個壽命超出設定範圍。畫面影格是另一欄：影格只是抽樣，兩格之間的差異不會顯示在那裡。

比對頁的「粒子數值」另外判斷位置、速度、大小、旋轉、顏色：網頁換 16 個 Seed 重跑，換了也不變、卻和 Unity 不同的，就是模擬的誤差；會變的，看 Unity 的值是否落在範圍內。Mesh 的旋轉軸算在「旋轉」裡。Seed 和錄製檔相同卻仍有差異時，會寫明是抽亂數的順序不同，不當成正常。`node scripts/check-numbers.mjs <案例>` 用答案已知的錄製檔檢查這個判斷，而且故意不用 Unity 的 Seed：約 79,000 項裡，把亂數誤報成「超出範圍」的有 29 項，多半是 Noise，因為整個系統只有一個隨機起點。使用錄製檔的 Seed 時（比對頁的做法），抽驗約 7,700 項沒有誤報。

## 比較速度

```powershell
npm run bench:speed -- d5207f9
```

在同一台電腦上交替執行兩個版本的一萬顆粒子，比較中位時間。`tests/perf.test.ts` 的 16 ms 會隨電腦快慢而變，判斷有沒有變慢請用這個指令。

## 判定標準

- **固定案例**：粒子數相同；位置、速度、大小差 ≤ 0.002，旋轉 ≤ 0.05°，顏色 ≤ 0.006；畫面上差超過 8/255 的像素 ≤ 2%。
- **亂數案例**（發射形狀、範例）：只用各數值的分布判定（Kolmogorov–Smirnov），不比畫面。Noise 屬於這一類。兩邊的 Seed 相同，163 個案例裡有 140 個其實逐顆相同，其餘 23 個見 [DIFFERENCES.md](DIFFERENCES.md)；是否逐顆相同由 `seed-*` 驗證。要看 Noise 與亂數的 Vertex Streams 時，改比畫面上各顏色通道的分布。
- **放寬的案例**：包圍盒中心一般差 ≤ 0.01，有拖尾時 ≤ 0.05，有 Sub Emitters 時 ≤ 0.1；使用內建球體或 Capsule 斜放的案例，像素標準放寬為 6%（`src-see-mesh` 為 3%），因為頂點與 Unity 不完全相同。煙火範例由少數幾顆火箭決定所有火花的位置，統計沒有意義，所以不列入，改由 `sub-*` 案例驗證。
- 「一致」是指通過以上標準，不是每個像素都相同。

## 測試角色

不放進版控，下載後放在 `external/models/kaykit/`；沒有這些檔案時，`src-fbx-*` 與 `src-glb-*` 案例會自動略過。

- `Skeleton_Minion.fbx`、`Skeleton_Minion.glb`：Kay Lousberg 的 [KayKit Character Pack: Skeletons](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Skeletons-1.0)，CC0。
- 另外用 Khronos 的 [glTF-Sample-Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) 測過讀取：RiggedSimple（CC BY 4.0）、Fox（CC0 與 CC BY 4.0）；作者見該專案 `Models/` 下各模型的 README。

## 測試用的 shader

- `src/bench/shaders/` 是自己寫的，在版控裡。
- `shader-lty-*` 與 `shader-sinc-*` 使用兩個實際的 ASE 特效 shader，找不到作者的授權說明，所以只在本機使用，放在 `external/shaders/`（`LTY.shader`、`SinC.shader`），不進版控。沒有檔案時這些案例會自動略過。
- `shader-ess-*`、`shader-nova-*`、`shader-inno-*`、`sample-*` 使用公開專案的 shader，只在本機使用：把各專案放進同一個資料夾，執行 `node scripts/pack-samples.mjs <資料夾>`，會打包成不進版控的 `external/samples.json`。設定環境變數 `BENCH_SAMPLES=1` 再執行 `npm run bench:unity` 才會加入。來源是 NOVA Shader、VFX Essential、InnoGames（都是 MIT）與 Soung 的收集（授權不一）。`sample-*` 是每個檔案都用預設值畫一次，不算在上面的 961 個裡；沒有這些檔案時，案例數會少 51 個。
- 218 個樣本有 210 個一致，其中有些用預設值時兩邊都看不到，或兩邊都是洋紅色。其餘 8 個：4 個使用 GrabPass（Unity 會把背景變黑）、`soung-91` 也是同樣的現象，1 個是 NOVA 的扭曲後製（網頁都明確拒絕），2 個在 Unity 編譯失敗、網頁仍能畫。
- 時間相關的案例，Unity 端把 `_Time` 換成測試指定的時間，才能在同一刻截圖。
