# Unity 的規則：Renderer、排序與材質

> Unity 6000.3.31f1 的實測結果。括號裡的 `名稱-*` 是驗證它的測試案例，執行方式見 [BENCH.md](../BENCH.md)。

## Billboard、縮放與排序

| 項目 | Unity 的行為 |
|---|---|
| Stretched Billboard | 貼圖的 +U 方向與運動方向相反 |
| Horizontal／Vertical Billboard | 邊長是粒子大小的 √½ 倍 |
| Vertical Billboard | 水平軸不是相機右方向，而是 `(f.z, 0, −f.x / √(f.x²+f.z²))`，`f` 是相機前方向；俯仰越大偏越多。公式由 6 組畫面反推 |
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
| Size 的 z | 對任何 Billboard 都沒有作用，Pivot 的 z 也是乘 x 大小 |
| Render Alignment | Velocity 以模擬空間的 z 軸為「上」；速度剛好沿著該軸時改用世界 x 軸，粒子會被壓扁。Velocity 與 Facing 沿粒子自己的軸縮放，其他沿世界軸 |
| Allow Roll 關閉 | 改用不側傾的相機「上」方向 |
| Pivot | 不受 Max Particle Size 限制。Stretch 的 y 是沿運動方向移動 2 倍高度；Horizontal／Vertical 的 x、y 分別乘 cos、sin(旋轉＋45°)，兩者看來都是 Unity 的特殊行為 |
| Horizontal／Vertical 的 3D 大小 | 先旋轉再乘大小，旋轉後會變形 |
| 靜止的 Stretched Billboard | 完全不顯示 |
| 背面剔除 | 負的縮放會讓粒子翻面，Render Face 為 Front 時就看不到；從下方看 Horizontal Billboard 也是 |
| 包圍盒中心 | Local 空間、重力是單一常數、Arc 與 Radius 的 Mode 是 Random 時，用粒子「可能到達的範圍」，與當下的粒子無關；其他情況用現有粒子的範圍，拉伸粒子的尾巴也算。在 113 組形狀、速度、重力與縮放設定下對過數值 |
| Texture Sheet 的 Cycles | 每個 Cycle 重新播放整條曲線 |

## Pivot、不等比縮放與正交相機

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

## 拖尾：粒子死亡之後

Trails 的 Die with Particles 關閉時：

- 粒子死後留在清單裡，算進粒子數，也佔用 Max Particles 的名額，但不畫出來。
- 位置停住，速度是 0，只剩旋轉繼續。
- 拖尾消失的那一步離開清單，空出的名額要到下一步才能用。

## Texture Sheet Animation 的 Sprites 模式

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

## Sprite Mask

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

## 顏色與貼圖

| 項目 | Unity 的行為 |
|---|---|
| Premultiply | shader 不會把顏色再乘 alpha |
| Color Mode 的 Color | 色相與飽和度取自粒子，明度取自貼圖 |
| Apply Active Color Space | 開啟（預設）時，粒子顏色先從 sRGB 轉成 Linear 再交給 shader；關閉時原樣交給 shader，所以較亮。粒子、Mesh 與拖尾都受影響，Custom Data 的 Color 不受影響 |
| 貼圖 | 匯入預設值是 Repeat、Bilinear（mipmap 之間不內插）。Wrap U／V、Filter、Mipmap、Aniso Level 可以改，寫在貼圖的 `data:` 網址裡，例如 `data:image/png;wrapu=clamp;filter=point;mips=0;base64,…` |
| 各向異性過濾 | 專案畫質（Quality > Anisotropic Textures）設為 Forced On 時，每張貼圖至少是 9，更高的保留；Point 不受影響（`shader-aniso-*`）。這是新專案最高畫質等級的預設，匯出工具寫出實際生效的等級，例如 `;aniso=9` |
| 縮小版（Mipmap） | 沒有壓縮的顏色貼圖由瀏覽器縮小。數值貼圖（法線、遮罩）照 Unity 的規則縮小：取四點平均、剛好 .5 進位、下一級從進位前的值算起；反射會放大誤差，縮小版差 1/255 就能讓小網格上的反射有 31% 像素不同（`shader-cube-tiny-*`）。匯入設定特殊、由程式產生或邊長不是 2 的次方時，匯出工具把每一級放在 PNG 檔頭後的 `miPs` 區塊，其他程式會略過（`shader-levels-*`） |
| 壓縮貼圖 | DXT1、DXT5、BC4、BC5、BC6H、BC7 的壓縮區塊原樣放在 `bcTx` 區塊，由顯示卡解開。不能先解開：解 DXT5 的精度依硬體不同，AMD 是 8 位元，WARP 更細，先轉成 8 位元的 PNG 時，小網格上經過法線貼圖的反射在 WARP 有 20% 像素不同（`shader-packing-bumps-*-dxt`）。瀏覽器不支援時改用 PNG，所以其他程式也能開 |

## URP 材質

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
