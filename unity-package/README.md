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

## 要知道的事

- 特效名稱相同就會更新同一組資產：GUID 不變，場景裡的 prefab 不會斷連，但在 Unity 改過的 prefab 和材質設定會被覆蓋。貼圖的匯入設定只在第一次建立時設定，之後保留你的修改。
- 改名或刪除粒子系統後重新匯入，舊的材質和貼圖會留在資料夾，不會自動刪除。
- prefab 最上層是一個不發射的粒子系統，讓整個特效可以一起預覽、播放和停止。
- 特效用到的 Sorting Layer 要先在 Project Settings > Tags and Layers 建立，名稱相同即可；缺少時會改用 Default 並在 Console 提示。
- 專案 Color Space 要用 Linear，顏色才會和網頁一致。
- **Soft Particles** 需要在 URP Asset 勾選 Depth Texture，並把 Universal Renderer 的 Depth Texture Mode 改成 After Opaques。維持 After Transparents 時，這些粒子會完全看不到。
- **Distortion** 需要在 URP Asset 勾選 Opaque Texture。以上設定不對時，匯入會在 Console 提示，但不會替你修改專案設定。
- 碰撞平面、力場與 Triggers 的碰撞體會建立成 prefab 裡的子物件。
- 網頁的燈光與地面只供預覽，不會匯出。Lit、Simple Lit 的粒子會使用 Unity 場景裡的燈光。
- 使用 PixelFX 貼圖的特效需要先安裝 `com.baroncyrus.pixelfx`。
- Prewarm 與 Start Delay 同時設定時，Start Delay 會匯入成 0，和網頁及 Unity Inspector 的行為相同。
