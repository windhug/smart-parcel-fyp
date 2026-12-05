# Parcel Guardian 實體整合與示範

本文件只記錄系統操作和驗證。不修改 FYP 報告或老師審過的章節。

## 目前的驗證線

- **既有實機基線（使用者回報）**：箱子已裝好，「任意 QR → ESP32-CAM → 實體門鎖開啟」已通過。這是舊 Demo 的驗證，不是新投遞或取件流程的驗證。
- **A：QR 授權**：相機 USB 取 JPEG，送既有 Courier API。後端查已登記且可投遞的記錄、箱況、有效工作階段，才可請 DevKit 發一次脈衝。未知、已完成、已有有效工作階段、箱已佔用、冷卻中或箱況不明都不發新脈衝。已失敗或過期且仍屬 VERIFIED 的包裹只可依既有規則重新驗證；沒有自動重試開鎖。
- **B：投遞確認**：必須觀察該次開門、關門，以及關門後 3 筆連續且符合有件範圍的不同測距；同時確認繼電器已停止通電。通過才更新 READY_FOR_COLLECTION 並寫歷史及通知。沒有回波、量測落在不確定範圍、重開門或訊號中斷都不能充作成功；關門後 15 秒仍未確認會結束該次工作階段，包裹狀態不進階。
- **C：住戶取件**：登入且必須是包裹擁有人。開門後取走包裹，關門後需 3 筆連續空箱讀數及繼電器停止通電，然後由住戶按 Confirm collection 才變為 COLLECTED。
- **硬體沿用**：D18/D19 測距、D27 門磁、D26 蜂鳴、D23 繼電器。新版 PG1 沒有固定開機或脈衝後倒數。它使用 5 秒脈衝，繼電器停止後須讀到新回波，閉門且量測有效才就緒；開門 10 秒蜂鳴，關門停止。關門及繼電器停止通電是電子訊號，機械扣合仍須實際確認。實體重複通電依已裝鎖具的操作間隔。
- **實機驗證（2026-12-06 MYT）**：在隔離資料庫完成實體 PG1 和 ESP32-CAM 投遞及取件。未登記的實拍 QR 回 `PARCEL_NOT_FOUND`，有件時已登記卡回 `BOX_OCCUPIED`。空箱掃有效 QR 後開門、放件及關蓋，狀態為 `READY_FOR_COLLECTION`。原住戶取出包裹、關蓋並確認後成為 `COLLECTED`。實體蜂鳴及鎖舌扣合未在本輪獨立量測。

## 1. 刷 DevKit 並取空箱基準（不開鎖）

1. 拔掉 12 V 門鎖電源，DevKit 保持 USB 供電。不改線。不啟動舊任意 QR Demo、新相機程式或應用程式，關掉 Arduino Serial Monitor 等佔用 DevKit COM 的視窗。
2. Arduino IDE 開啟 hardware\Parcel_Guardian_DevKit\Parcel_Guardian_DevKit.ino，板子選 DOIT ESP32 DEVKIT V1。DevKit 是 CP210x，上次為 COM5；以這次 Windows 顯示為準。上傳到 DevKit，**不要刷 ESP32-CAM**。看到上傳完成後仍先保持 12 V 拔掉。
3. 保持空箱、關好蓋子，在 `Parcel Guardian.cmd` 按 **Check USB / distances**，讀取 24 筆關門距離。確認取樣時箱內為空，再按 **Save empty reference**。移動箱子或感測器後重新取空箱基準。
4. 正式模式用實測空箱的回波做比對。回波與已知空箱讀數相差在 1 公分內才可判定空箱；回波比最近的空箱讀值至少近 1.5 公分時可判定有件。均需三筆連續確認。其他讀數留為未知。若小包裹位於波束外或與空箱回波無法區別，單一感測器無法確認它；驗收時讓包裹落在感測器正下方。

## 2. 啟動整合模式（量測校正後）

日常用 `Parcel Guardian.cmd` 的 **Start Live Box**。若用 PowerShell 維護，從專案根目錄執行，COM5／COM7 以當次 USB 檢查為準，並載入已儲存的空箱基準。

    $env:GUARDIAN_DEVKIT_PORT = 'COM5'
    $setup = Get-Content -Raw .\.guardian-local\setup.json | ConvertFrom-Json
    $env:GUARDIAN_EMPTY_BASELINE_CM = ConvertTo-Json -InputObject @($setup.emptyBaselineCm) -Compress
    .\Start-SmartParcel.cmd -Hardware

瀏覽器開 http://127.0.0.1:8443/ 。住戶登入、建立示範包裹，以追蹤號碼作為 QR 內容。可先在不連接箱子的環境用既有 qrcode 工具產製兩個 QR（已登記／未登記）；不要把住戶密碼或任何存取工作階段 token 寫進 QR。

正常啟動後，確認空箱、門關好、板上啟動冷卻已滿。再開另一個 PowerShell／終端機：

    .\Start-Guardian-Camera.cmd -CameraPort COM7

相機 console 只持有相機 COM；API 持有 DevKit COM。硬體模式不提供手打追蹤號碼開鎖或 mock 事件。舊 Start-QR-Unlock-Demo.cmd 只用於舊 Demo，**不要與整合模式同時執行**。開始任何通電實機步驟前，保持原本做法：先確認接線和接頭牢固、沒有新改線且箱體可正常操作；不確定就不要通電。測試完關閉程式與供電。

以下命令可先做兩張測試 QR。若這兩個字串已用過就換成新的。住戶頁只登記 PG-DEMO-001，不登記 PG-DEMO-UNKNOWN。

    Push-Location .\backend
    .\node_modules\.bin\qrcode.cmd -o "$env:TEMP\guardian-registered.png" "PG-DEMO-001"
    .\node_modules\.bin\qrcode.cmd -o "$env:TEMP\guardian-unregistered.png" "PG-DEMO-UNKNOWN"
    Pop-Location


## 3. 示範順序與預期結果

1. **先掃未登記 QR**：應看到 PARCEL_NOT_FOUND，實際門鎖不動。沒有錯誤碼或不確定時，不要把它當成功的拒絕測試。
2. **再掃已登記 QR**：應看到 Accepted，實際只觸發一個約 5 秒脈衝。立即手動開門，不要強拉。把包裹放在感測器下方，關門後等待 console 的 READY_FOR_COLLECTION。重掃同一 QR 應被拒絕、無第二次開鎖。起初若已掃有效 QR 卻未開門，不要重新觸發；工作階段到期及冷卻完成後才可依正常流程再試。
3. **住戶取件**：在箱子回報就緒後，由包裹擁有人登入並請求取件。請按鎖具的操作間隔安排第二次實體通電。在 5 秒開鎖脈衝內開門，取件、關門。頁面顯示 Confirm collection 後按下確認，預期變成 COLLECTED。
4. **蜂鳴另作確認**：在已授權的一次開門中保持 10 秒以上，確認箱子的本地蜂鳴及 Web 安全提醒，再正常關門並確認蜂鳴停止。無需送額外開鎖指令或改線。

## 4. 重跑純軟體測試

從專案根目錄跑：

    powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\backend\scripts\test-guardian-software.ps1

用全新暫存 SQLite、模擬串列，不開 COM 或碰日常資料庫。涵蓋 JPEG 白名單／重掃與併發、缺／斷／舊測距、門未開、脈衝未結束、冷卻、放件、取件身分／最終確認與門開超時。新硬體程式編譯目標為 DOIT ESP32 DEVKIT V1（Espressif Arduino core 3.3.12）；編譯不等於刷板或實機通過。


## Presentation launcher

Use "Parcel Guardian.cmd" and the [Presentation Quick Start](PARCEL_GUARDIAN_PRESENTATION.txt) for the demo. The PowerShell commands above remain maintenance alternatives. The verified board setup reported PG1, a five-second pulse and zero fixed cooldown on COM5, with complete camera JPEGs on COM7. Check your current port assignments before use.
