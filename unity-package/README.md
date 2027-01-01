# Unity Particle Web Importer

把 UnityParticleWeb 匯出的設定檔（`.unity.json`）轉成 prefab、材質、貼圖和網格。需要 URP；已在 Unity 6000.3 與 2022.3 測過。

## 安裝

Unity 選單 **Window > Package Manager > ＋ > Install package from disk…**（2022.3 是 Add package from disk…），選這個資料夾的 `package.json`。

## 使用

1. 網頁編輯器按「匯出 Unity」，下載設定檔。
2. Unity 選單 **Tools > Particle Web > 匯入設定檔…** 選檔。設定檔已放進專案時，也可以在 Project 視窗按右鍵選 **Particle Web > 建立 Prefab**。
3. 結果在 `Assets/ParticleWeb/<特效名稱>/`，把 prefab 拖進場景即可。

從腳本呼叫（不會詢問，直接更新）：

```csharp
ParticleWeb.Importer.Import("C:/fire.unity.json");
```

## 把專案的特效匯出到網頁

選取場景裡的物件或 prefab，選單 **Tools > Particle Web > 匯出到網頁…**（Hierarchy 與 Project 的右鍵選單也有）。選多個時會問資料夾，一個特效存一個檔。從腳本呼叫：

```csharp
List<string> notes = ParticleWeb.Exporter.Export(gameObject, "C:/fire.json");
```

- 傳回值和 Console 會列出網頁做不到的設定，檔案裡也有一份，網頁開啟時會顯示。
- 貼圖讀的是 Unity 匯入後的結果，不是原始檔案，所以 Alpha From Gray Scale、壓縮、Max Size、sRGB、Normal Map 都和 Unity 畫面用的相同；Wrap、Filter、Mipmap 與 Aniso Level 一起帶過去，壓縮貼圖也帶每一層 Mipmap。Aniso Level 會算進匯出當下的畫質等級，所以匯出與錄製請用同一個畫質等級。
- 自訂 shader 會連同它引用的檔案寫進 JSON（不含 Unity 自己的套件）。**檔案含有專案的 shader、貼圖和網格，請留在自己的電腦，不要放進版控。**
- 不匯出：角色模型與動畫、腳本、Lights、World 碰撞、Material Property Block、3D 貼圖與貼圖陣列、第五組以後的網格 UV。
- **Shader Graph** 會匯出 Unity 為它產生的程式碼（和 Inspector 的 View Generated Shader 相同），包含節點上選的貼圖。改過 graph 之後要重新匯出。匯回 Unity 時，專案裡有同名的 graph 就直接使用；沒有時，會寫成一個 `.shader`，不能再用節點編輯。
- 網格的法線、切線、頂點色與第二到第四組 UV 存在特效檔裡。用舊版匯出的檔案沒有這些資料，要重新匯出，只重新錄製不夠。
- 緊密外框的 Sprite 寫出它實際畫的矩形，Renderer 的每個 Mesh 與比重都會寫出，Transform 另外寫出 Quaternion。較舊的匯出工具沒有這三項，用到的特效要重新匯出。
- 「粒子資料」記下每顆粒子用哪一個 Mesh。舊的錄製檔沒有記，網頁依粒子的 Seed 推算。
- 檔案版本 9 以前的匯出工具只看串流清單，會把關閉的 Custom Vertex Streams 寫成開啟。網頁載入這種檔案時會提示重新匯出，不會自行更改。
- 特效在場景裡時，位置用場景的世界座標，和錄製工具的相機對得上。
- 專案要用 Linear Color Space 與 URP，否則會提醒，顏色不保證相同。

## 錄製影格，和網頁比對

選單 **Tools > Particle Web > 錄製比對影格…**，選特效（場景裡的物件或 prefab）與相機，錄成 `.bin`，再到網頁的 `compare.html` 載入。

- **先進入 Play 模式再錄**，結果才和遊戲相同；會把特效從頭播放，並以固定每秒 60 步推進。不在 Play 模式也能錄，但 Prewarm、Simulation Speed、Sub Emitters 與自訂 shader 的時間會不同，視窗會提醒。
- 要看差異熱圖時勾選「無失真」。
- 「粒子資料」會一併存下每一步（每秒 60 步）每顆粒子的位置、旋轉、大小、顏色、速度、剩餘壽命、Random Seed、Custom Data、翻頁格數與拖尾，網頁可以直接回放。每顆粒子每步 80 位元組；有翻頁、Custom Data、Flip 或額外的 Vertex Streams 時是 204 位元組，例如 200 顆粒子錄 3 秒約 3～7 MB。
- 錄製檔含有專案內容，請留在自己的電腦，不要放進版控。
- 圖層可以取消勾選：不畫，但照樣模擬與計數。
- 非 Play 模式錄的是複本，錄完會還原場景。特效上的腳本不會執行。
- 相機的後製會一起錄進去；網頁沒有後製，要比對時請先關閉。

從腳本呼叫：

```csharp
var options = new ParticleWeb.Recorder.Options { effect = go, camera = cam, file = "C:/fire.bin", seconds = 3, lossless = true };
ParticleWeb.Recorder.Record(options);                                             // 非 Play 模式
ParticleWeb.Recorder.RecordPlaying(options, (file, error) => Debug.Log(file));    // Play 模式
```

## 從角色身上發射的特效

網頁匯出時可以勾選「包含角色模型」：

- **包含**：prefab 裡會有整個角色，含骨架、Blend Shape、貼圖和動畫，可以直接使用。單一動畫用 Animation 元件播放；網頁選 Animator 時，會建立 Animator Controller（狀態、過渡、Blend Tree）。重新匯入會重建 Controller 的內容，請不要直接在裡面修改。
- **不包含**（預設）：匯入時依序使用
  1. prefab 裡原本就放在該物件下的角色。你換過的角色、調整過的位置和縮放、加上的元件都會保留。
  2. 專案裡同名的模型或 prefab。

  兩者都沒有時，Console 會提示。把角色拖到 prefab 裡的那個物件下面，再匯入一次就會接上。角色的動畫與 Blend Shape 權重由你的專案決定，網頁的設定不會套用。

粒子優先從同名的 Skinned Mesh Renderer 發射，找不到就用第一個。使用專案裡的模型時，請在模型的匯入設定勾選 Read/Write，否則遊戲建置後可能無法發射粒子。Use Mesh Colors 開啟而模型沒有頂點顏色時，粒子會乘上該模型材質的 `_Color`，換材質可能改變粒子顏色。

## 要知道的事

- 特效名稱相同就會更新同一組資產：GUID 不變，場景裡的 prefab 不會斷連，但在 Unity 改過的 prefab 和材質設定會被覆蓋。貼圖的匯入設定只在第一次建立時設定，之後保留你的修改。
- 改名或刪除粒子系統後重新匯入，舊的材質和貼圖會留在資料夾，不會自動刪除。
- prefab 最上層是一個不發射的粒子系統，讓整個特效可以一起預覽、播放和停止。
- 特效用到的 Sorting Layer 要先在 Project Settings > Tags and Layers 建立，名稱相同即可；缺少時會改用 Default 並在 Console 提示。
- 專案 Color Space 要用 Linear，顏色才會和網頁一致。
- **Soft Particles** 需要在 URP Asset 勾選 Depth Texture，並把 Universal Renderer 的 Depth Texture Mode 改成 After Opaques。維持 After Transparents 時，這些粒子會完全看不到。
- **Distortion** 需要在 URP Asset 勾選 Opaque Texture。以上設定不對時，匯入會在 Console 提示，但不會替你修改專案設定。
- 碰撞平面、力場與 Triggers 的碰撞體會建立成 prefab 裡的子物件。
- Sprite 的 Tight 外框由網頁算好後寫進 Sprite 資產，不是由 Unity 產生。
- Sprites 模式的每個 Sprite 會存成一個 Sprite 資產，共用同一張貼圖。超出圖片範圍的部分會裁掉，整個在圖片外的會略過，並列在匯入結果裡。
- Sprite Mask 的 Custom Range 用到專案沒有的 Sorting Layer 時，會改用 Default 並提醒。
- 網頁的燈光與地面只供預覽，不會匯出。Lit、Simple Lit 的粒子會使用 Unity 場景裡的燈光。
- **自訂 shader** 會寫進同一個資料夾，重新匯入時覆蓋。它引用的 `.hlsl`、`.cginc`、`.cg` 也放在同一層，`#include` 的路徑會改成只剩檔名。網頁材質裡勾選的 Shader Keywords 會一併開啟。專案其他地方已經有同名的 shader 時，直接使用專案裡的那份，並在 Console 提示。
- 舊版 ASE 產生的 shader 會重複宣告 `_CameraDepthTexture_TexelSize`，在 Unity 6 無法編譯；匯入時會拿掉那一行。
- shader 會讀場景深度時，同樣需要 Depth Texture 與 After Opaques。否則粒子讀到的是一張純灰或純黑的貼圖，接觸邊緣會出現在錯的地方。錄製工具會實際量出相機當時讀不讀得到，寫進錄製檔；它不會更改專案的設定。
- 錄製檔也會記下當時的環境光、環境反射，以及 shader 用到而由腳本以 `Shader.SetGlobal…` 設定的變數（含名稱與數值）。Light Probe、Reflection Probe 與霧只會提示，不會重現。
- 錄製檔會列出 Renderer 開啟的 Renderer Feature，以及主光源的陰影是否會影響粒子。網頁沒有這兩樣，比對頁會在「圖層」提醒。
- 正式擷取第一格之前會先畫一次（時間不前進），避免第一格還沒準備好。
- 專案要先啟用 URP 再匯入，否則 Render Queue 會不對。
- 使用 PixelFX 貼圖的特效需要先安裝 `com.baroncyrus.pixelfx`。
- Prewarm 與 Start Delay 同時設定時，Start Delay 會匯入成 0，和網頁及 Unity Inspector 的行為相同。
