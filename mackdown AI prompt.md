# mackdown AI prompt — Smart Parcel FYP 持續交接紀錄

> **更新日期：2026-10-24**
> **文件性質：** 供新 Codex Chat 讀取、延續分析與持續更新的 *living handoff*。
> **正式專案路徑：** `C:\Users\victo\Project\fyp2\mackdown AI prompt.md`
> **歷史來源：** 專案原有的未追蹤檔案 `mackdown20prompt.md`。為符合正式檔名，已保留原檔並複製其完整歷史至本檔；後續只維護本檔為永久 working context。
> **注意：** 歷史紀錄不等於目前狀態。開始工作前先核對實際 Git 工作樹與程式碼。

## 0. 給 Codex 的強制工作約定

1. 每次新 Chat 開始先讀此文件、`PROJECT_HANDOFF.md`、`PROJECT_PROGRESS.md`、`README.md`；需要做設計決策時再讀已批准的 PRD / Architecture / Design。**先了解既有成果，禁止從零規劃或重新實作已完成階段。**
2. 在每次**有實質內容的討論、問題分析、需求決定、測試、修改或進度變更**後，**於回覆結束前更新本檔案**：
   - 更新「Current Immediate State / Next Actions」；
   - 需要時更新「Open Issues / Decisions / Hardware」；
   - 在「Chronological Progress Log」追加一條有日期、結果、證據、未解決事項的紀錄；
   - 即使此次只討論設計、沒有改程式碼，也要記下結論及其狀態（決定 / 提案 / 待驗證）。
3. **不要因為使用者討論一個想法，就自動把它實作。** 先確認它是否屬於已批准 MVP，或只是 future enhancement。大幅更改 Scope / 安全規則 / 硬體架構前需要使用者明確批准。
4. **禁止捏造驗證結果、硬體型號、GPIO 腳位、電壓、電源和實體整合成果。** 清楚區分 *software mock PASS*、*firmware upload PASS*、*real hardware validation pending*。
5. 優先採取少量、針對性的檔案檢查、測試和修改，避免耗用大量 Codex Credits/Token；不需要每次重新跑整站瀏覽器視覺審查。
6. `PROJECT_HANDOFF.md` 與 `PROJECT_PROGRESS.md` 在**重大開發階段**仍要同步更新；本檔案則在**每次實質討論結束**都維護。三份文件的事實不能互相矛盾。
7. **不要自動 commit / push、清空資料庫、Discard/Undo 未提交修改、購買硬體、上線部署**。除非使用者特別要求，先告知風險並請求批准。
8. 報告已完成工作時，說明「修改了哪些檔案、測了什麼、結果、未完成什麼、Git 狀態」；若未能實際檢查，明確標註為「先前回報／待核對」。
9. 使用者正在把**開發推理與實際修改交給 Codex**。另一個 ChatGPT 對話用中文，專門生成貼給 Codex 的 prompts 與交接內容；**不要求 Codex 也只能使用中文**。
10. 優先依據：已批准 PRD → 已批准 Architecture → 已批准 Design → 實際程式碼和測試（判斷目前實作）→ `PROJECT_HANDOFF.md` → `PROJECT_PROGRESS.md` → 原始 FYP 報告。舊圖／舊 Prototype 為設計參考，不可凌駕較新的已批准邏輯。文件與實作有矛盾時，**報告差異並核對**，不要暗自改需求。

## 1. Project Identity 與核心需求

- 專案名稱：**IoT-Based Smart Delivery and Secure Storage System**，網站品牌 **Parcel Guardian / Smart Parcel Management System**。
- Git 工作目錄：`C:\Users\victo\Project\fyp2`，分支 `main`。
- Resident 使用 responsive web application，有帳號及登入；可登記預期包裹、看狀態與歷史、網站通知、申請遠端解鎖並確認取件。
- Courier **不需要帳號／登入**；使用受控 QR / tracking identifier 驗證並取得臨時配送 Session。QR 不代表 Courier 真實身分已被驗證。
- 四個且只有四個 Parcel Status：`PENDING → VERIFIED → READY_FOR_COLLECTION → COLLECTED`。不得加 `APPROVED` / `CONFIRMED` 作為 Parcel Status。
- 單一隔間箱（single compartment）：佔用中／狀態未知／門鎖狀態不可信時，**禁止新配送存取**。
- `COLLECTED` 不等於實體箱已空；實際 occupancy 與資料庫包裹狀態是兩個不同資訊來源。
- 實體門**人手開關**；開鎖／關門後重新上鎖由系統與電子鎖處理，沒有馬達自動關門。
- Door-open-too-long：觸發 buzzer，後端／網路可用時發通知。Parcel Sensor 只需要 `present / absent / unknown`，不是重量或類型判斷。
- Telegram 是重要通知渠道，但**真實 Telegram 尚未配置與驗證**。實體 QR 掃描、電子鎖和 ESP32 後端通訊仍待完成。
- Unexpected Parcel 不在已批准 MVP 範圍，先作為未來擴充（詳見第 8 節）。

## 2. 已完成 Software 與 Git（以 2026-10-21 對話為準）

### 核心階段

- Phase 1 Backend Foundation：Node.js、Express、TypeScript、SQLite、Prisma、資料模型、狀態歷史、Access Sessions、Notifications、Audit Logs、Mockable DeviceAdapter、Health / Readiness。
- Phase 2 Resident：Registration / Login / Logout / Profile、Session Cookie、Parcel Registry / List / Detail / History、Notifications、Ownership Enforcement。
- Phase 3 Courier / Collection：Accountless `/courier`、Tracking Verification、臨時 DELIVERY / COLLECTION Sessions、Mock Sensor / Door / Relock、狀態轉移、Telegram Sender Mock、過期重試和 Fail-Safe。
- Phase 4 Hardware Readiness：current/stale/unknown device boundary、重啟恢復、未確認狀態不得授權、NotConfiguredDeviceAdapter 等；最後曾通過 **31 backend tests**。
- Frontend Redesign + UX Refinement：專業、簡潔、淺色、克制藍色；去除裝飾性 Emoji/AI SaaS 風格；Resident 和 Courier 改版完成。修正行距、Tablet Parcel 日期、搜尋／篩選保留、鍵盤焦點、Mobile Navigation、Courier 過期 Session 提示及 Recovery 等。
- 後續 Usability + Developer Experience：改善前端 API 錯誤分類（`.../src/phase2/apiRequest.ts`），建立 `Start-SmartParcel.cmd` 和根目錄 `README.md`。

### Git 現況（**歷史回報；新對話先重新確認**）

- 最後明確已 Commit/Push 的基準：`4044603`（Phase 4）。
- 其後 Frontend Redesign、UX Refinement、README、啟動腳本、文件等改動尚未取得使用者 Commit/Push 批准；之前 Codex 回報有多個 **unstaged/uncommitted** 改動。
- 不能假設到新對話時仍然同一狀態；先執行 `git status --short --branch` 及必要的 `git diff`，不要撤銷他人工作。
- 軟體測試過程曾多次通過 Frontend TypeScript / Vite build / Backend build-typecheck / 31 tests / `git diff --check`；現階段「新修改後」需有針對性再驗證。
- `backend/dev.db` 是 ignored 的本機 SQLite 資料庫，**不能清除或覆蓋**，也不可隨意提交。

## 3. 2026-10-20 親自完成的本機啟動及 Mock Demo

### Windows 開發環境

- 使用者在 Windows PowerShell 安裝 **Node.js 24.22.0** 和 **pnpm 12.14.0**，可執行 `node -v` / `pnpm.cmd -v`。
- PowerShell 執行政策會阻擋 `npm.ps1`；使用 `npm.cmd`、`pnpm.cmd`，不需要放寬系統執行政策。
- 專案文件 `.mise.toml` 記錄 Node.js 22 與 pnpm 10.34.3 的版本 pin；**目前使用者的較新版本實際成功啟動**。相容性問題先實測，不要無故重新安裝。
- Repository 根目錄**沒有** `package.json`：直接從 `fyp2` 執行 `pnpm run dev` 會報 `ERR_PNPM_NO_IMPORTER_MANIFEST_FOUND`。前後端各自有獨立 package.json。
- 雙擊根目錄 `Start-SmartParcel.cmd` 成功開啟兩個終端：
  - Frontend：Vite `http://127.0.0.1:8443/`（Resident）、`/courier`。
  - Backend：API `127.0.0.1:3000`；`/health` 實際顯示 `{"status":"ok"}`；`/ready` 應檢查 SQLite readiness。
- 啟動腳本於 Backend development process 啟用 Mock opt-in；Mock Controls **只有** `NODE_ENV` 等於 `development` 或 `test` 且 `ENABLE_MOCK_DEVICE_EVENTS=true` 才可用。
- 兩個終端關閉方法：各自 `Ctrl+C`。使用者已確認**不需要 Codex** 便能自行啟動本機服務。
- README 詳細包含安裝、環境、Prisma migrations、資料庫查看、Demo、備份、Troubleshooting、部署準備；新助手應引用現存 README，不要重寫重複說明。

### 資料庫

- 開發資料庫：`backend/dev.db`，SQLite + Prisma（資料庫位置及設定以 `backend/.env` / Prisma 設定為準）。
- 從 `backend/` 執行 `pnpm.cmd exec prisma studio --config .\prisma7.config.ts` 可用 Prisma Studio 查看 Resident、Parcel、Notification、ParcelStatusHistory、AccessSession、DeviceState 等；可能允許編輯，查看時避免誤動資料。
- 新電腦初始化詳情依根目錄 `README.md`；不要為排障而重新初始化已有資料庫。

### 親自目視/操作驗證的 Resident ↔ Courier 流程

- Resident 可登入，Dashboard、Profile 正常載入；註冊 Tracking Identifier 後 `PENDING` 顯示於 Dashboard，且產生網站通知。
- Mock Backend 剛啟動時設備狀態 `Unknown / Unavailable`，Courier 新配送被拒絕；這是正確的 Fail-Safe。
- Resident Dashboard 右側 Guardian Box 的 **Development tools → Initialize empty mock box** 可產生新的模擬設備回報：Connected / Parcel Absent / Door Closed / Lock Locked，顯示 `Current · mock` 與 `Available for delivery`。
- 使用者用 Parcel `123` 測試：Courier Identifier → Verified/Access granted → Simulate manual door opening → Simulate parcel presence → Simulate manual door closing → Delivery complete `READY_FOR_COLLECTION`。之後使用者確認 Resident Collection **也成功**，整體流暢。
- 重要：這些都是軟體模擬控制，**不是實體感測器、QR Scanner 或電子鎖的驗證**。
- Courier 最終不應要求使用者按 `Simulate door opening / presence / closing`：那是開發工具，未來換成 ESP32 真實狀態事件；實體門仍由人手開關。

## 4. UI-03：2026-10-21 觀察與 2026-10-24 解決情況

**觀察案例：** Parcel `111` 在 2026-10-20 完成 Mock Delivery，資料庫狀態 `READY_FOR_COLLECTION`。2026-10-21 重新啟動 Backend 後，Mock Device 的即時狀態 Unknown；使用者點擊 **Initialize empty mock box**，導致 `Parcel presence = Absent`，但 Parcel `111` 仍等待領取，`Unlock box for collection` 因安全條件未滿足而 Disabled。

- **歷史觀察：** 2026-10-21 的操作紀錄顯示重啟使 in-memory mock telemetry 失效；「初始化空箱」回報空箱狀態，卻不會變更 Parcel DB 狀態。Parcel `111` 是當時唯讀查詢結果，不代表今日資料庫內容。
- **程式碼根因已確認，恢復工作已完成：** adapter 重啟後 state 為 unknown；空箱 initializer 原先無條件回報 absent 且不檢查 waiting parcel；collection 正確要求新鮮且 present 的設備回報。新增明確的 development/test-only occupied mock scenario 恢復與衝突防護，詳見第 10、11 節及 PROJECT_HANDOFF.md。
- **真正需要解決的問題：** 開發用 Mock 如何安全且可重現地測試「重啟後實際有包裹待領取」；避免介面顯示資料庫有待領取包裹但設備又報空箱、甚至說 `Available for delivery`。
- **不要採取危險捷徑：** 不可把 `READY_FOR_COLLECTION` 當作真實硬體存在證據，也不可繞過 physical occupancy / door / relock safety checks；不要直接竄改 Parcel 狀態或清理資料庫來掩蓋問題。
- **已完成的處理：** 空箱初始化遇到任何 READY_FOR_COLLECTION parcel 即拒絕並提供指引；Resident Development tools 提供清楚標記為 simulation 的 occupied recovery，需登入且只允許唯一、本人擁有並有完整成功 delivery evidence 的 waiting parcel。恢復只改變 in-memory mock report 並留下 audit event，不改 parcel/session status 或製造 door/collection evidence。
- **目前狀態：Resolved in development mock workflow.** 真實硬體 occupancy 不會從 parcel status 推論；physical hardware 驗證仍 pending。

## 5. UI/UX Issue Log

| ID | 觀察 | 狀態 / 後續 |
| --- | --- | --- |
| UI-01 | Resident Create Account 曾只顯示 `The request could not be completed.`，無法辨別原因。 | Codex 已更新 `apiRequest.ts` 等錯誤處理，區分連線、重複 Email、Validation、Unexpected error；**原始失敗當時後端不在線且無法重現，改善後需要實測**。 |
| UI-02 | Resident Profile 有 Full name、Email、Telegram Chat ID，但**無 Change Password 入口**。 | 尚未確認原 PRD 或 Backend 是否支援；**先分析需求與 API，再經批准決定是否實作**。若做，需 current password、new password confirmation、正確 hashing / session safety。 |
| UI-03 | Mock Restart + `Initialize empty mock box` 可能導致 Parcel `READY_FOR_COLLECTION` 與 `Parcel Absent` 矛盾，使 Collection Blocked。 | **Resolved for explicitly enabled development/test mock mode**；恢復及空箱衝突保護、隔離測試和 browser workflow 已完成。實體設備流程仍未驗證。 |
| UI-04 | 曾出現 `Please log in to continue.` 的紅色提示，但 Sidebar 與已載入資料仍看似登入；刷新／重新登入後恢復 Development Tools。 | 可能與 session / authentication 或混用 `localhost`、`127.0.0.1` cookies 有關；**確切原因未知**。重現才追查，不要憑截圖宣稱已查明。 |
| UI-05 | 錯誤及 blocked-action 提示含糊，無法辨別設備狀態與操作結果。 | 2026-10-21 已完成針對性前端修正：取件阻擋原因、mock empty mismatch、登入/授權/配送指引、連線失敗結果未知、空箱狀態避免宣稱可配送。8 項 isolated checks、TypeScript、build 通過；未做 live browser audit。UI-03 recovery 與 UI-04 auth lifecycle 原因未因此解決。 |

**使用者視覺意見：** Resident UI 已滿意；Courier Mock Delivery 操作流暢。不要再次大修外觀或加入華而不實的 UI。已批准風格：淺色、白灰背景、單一克制藍色、專業管理系統、無裝飾 Emoji、實用而不花俏、響應式。

## 6. Hardware：購買、實物與測試進度

### 第一批硬體（使用者已明確確認全部到貨）

| 元件 | 數量 | 狀態與備註 |
| --- | --- | --- |
| ESP32 CP2102 Development Board（照片背面標示 `ESP 32 DEVKIT V1` / `CP2102`） | 1 | 已到貨、外觀已檢查、已通電上傳/Serial 測試成功。 |
| 830-hole Breadboard | 1 | 已到貨；尚未記錄正式接線測試。 |
| USB-A → Micro-USB 資料線（約 0.5m） | 1 | 已到貨，ESP32 USB 通訊可用。 |
| Male-to-Female Dupont 20cm | 40 條 | 已到貨。 |
| Male-to-Male Dupont 20cm | 40 條 | 已到貨。 |
| MC-38 Magnetic Door Sensor，購買選項 NC | 2 | 已到貨，**尚未實際驗證 NC 接點行為**、尚未連 ESP32。 |
| Active Buzzer Module，選項 `Module + ACTIVE (DC)` | 2 | 已到貨，**未實際測試聲音／驅動**。 |

- 硬體照片曾提供 ESP32 正反面、配件全家福、MC-38 包裝。ESP32 排針照片未見明顯斷裂；不要隨意用力扳正。
- **2026-10-19 的硬體實測：** ESP32 USB 通電亮燈、能成功上傳測試程式與 Serial 傳送訊息；使用者自行以 Arduino IDE 儲存：
  `C:\Users\victo\Project\fyp2\hardware\ESP32_Initial_Test\ESP32_Initial_Test.ino`。
- 下次測試 MC-38：先確認感測器線頭、可用 GPIO（不能臆測）、接線方法、感測器開合與 pull-up 邏輯；使用者親自操作磁鐵，Codex 可編寫／編譯 firmware，但實體 COM / Upload 能否由 Codex 操控取決於工作環境權限。
- 再測 Active Buzzer，然後整合門開啟過久警報，最後規劃 ESP32–Backend transport；**不要一次把所有硬體接上**。
- ESP32 開發板 USB 拔掉即斷電，不需按 EN / BOOT；未通電放原本防靜電袋與盒子；通電時避免把板放在可能導電的銀色防靜電袋上。

### 尚未購買/未最終確認的硬體與介面（TBD）

- Parcel presence sensor 的實際型號與放置方式。
- QR Scanner / Camera 的實際方案、型號；未做實體掃描。CP2102 是 USB-to-UART，**不決定 ESP32 是否支援 Camera**。可日後評估獨立 QR 掃描器或 ESP32-CAM/ESP32-S3-CAM；不能直接假定相容。
- Electronic Lock、Relay/MOSFET 驅動、Lock feedback、Power arrangement、電壓電流、GPIO pin map、ESP32 與 Backend 通訊協定、最終 timeout、正式箱體材料與防雨方式。
- 不要「先幫使用者決定」或創造不存在的硬體型號；等實物規格、測試及預算確認。
- 紙箱樣機之前提案：約 **25 × 20 × 15 cm**，封頂、正面切門、左側保留鉸鏈並以膠帶加固，電路先外掛測試；僅用於功能／走線測試，**不具真正防盜或防雨能力**。
- 本階段不需要馬達自動關門；目標是：解鎖 → 人工開門 → Door Sensor 感測 → Parcel Sensor 感測 → 人工關門 → 電子確認重新上鎖。

## 7. W3/W4 時限與優先順序

- **2026-10-19 是 W3 星期一**；2026-10-21 是 W3 星期三。
- 老師曾要求 **W5 前完成**，W5 預計 2026-11-02 開始；但「完整硬體原型」還是「階段性可展示版本」的具體交付要求 **未確認**，不要當成老師已指定的細節。
- 初步內部目標：**2026-10-30（W4 星期五）** 可展示 Demo，留緩衝；這只是使用者與 ChatGPT 的規劃，不是老師正式日期。
- 第一優先：MC-38、Buzzer 實測，再做基本箱體；同時盡快向老師確認 W5 實際交付要求與尚缺零件的優先程度。
- 第二優先：根據實際零件與安全規格完成電子鎖/占用狀態/ESP32–Backend 的實體整合；不要將 Mock PASS 當作實體 PASS。
- 軟體已經足夠可用，減少不必要 Frontend 重設計；必要的 User-Friendly 問題做 targeted fixes。
- 使用者的 ChatGPT Plus 預計 **2026-10-26** 到期，需準備新帳號交接：專案文檔、Git Commit 狀態、Hardware 進度、下一步任務。不要假設新帳號可以存取舊對話。

## 8. Future Enhancement（已討論、**未批准進 MVP**）

### Resident-Controlled Delivery Approval

使用者希望保留概念，日後讓 Resident 有選擇批准／拒絕的權利，涵蓋：

1. **Unexpected Parcel：** Courier 請求送未預先註冊的包裹，通知 Resident；Resident 選擇 Approve / Reject，獲批准且實際箱體安全可用時才建立短期配送授權。
2. **Additional Delivery while Occupied：** 如果箱中已有第一個包裹，第二位 Courier 也想送貨，讓 Resident 做出接受／拒絕決定。

**重要安全警告：** 對單一隔間箱而言，Resident 批准第二次配送**不能保證安全**；第二位 Courier 一開門就可能拿走既有包裹。除非日後做出實體隔離／防回取結構等可信方案，**仍要維持 occupied → block new delivery**。不能只是加一個 Approve 按鈕便繞過安全機制。

這兩點只是設計想法，**不代表已實作或已批准 PRD 變更**；W5 前優先完成現有 MVP 實體測試。

## 9. Local Demo 與 Future Deployment

- 當前是本機 Web + Node/Express Backend + SQLite，`Start-SmartParcel.cmd` 一鍵啟動；演示需要電腦運行，但**不需要 Codex**。
- **線上部署尚未實作／未選供應商**。之後要讓使用者用手機直接連網頁，不依賴個人筆電一直開機；需 HTTPS、Cookie / Reverse Proxy、production API routing、SQLite 持久儲存／備份、安全 Secrets、Live ESP32 Transport 等部署審查。
- README 列出 Render / Fly 等**候選**方案，不能解讀為已選擇或已部署；正式環境不准開 Mock Controls。
- Telegram Live integration 尚未配置與驗證。

## 10. Current Immediate State / Next Actions（2026-10-24）

1. **Pre-staging Git snapshot:** HEAD, main, and origin/main are at 4044603. The reviewed worktree has 13 modified tracked files, 23 untracked files, and no staged changes. The user approved four logical commits and a push to origin/main. No stage, commit, or push has occurred yet.
2. **Completed software changes:** Resident/Courier UI restructuring and API feedback; guarded development-only occupied mock recovery and empty-initializer conflict checks; corresponding backend/frontend regression tests; local startup support, README, and handoff updates.
3. **Database, environment, credentials, and generated files:** backend/dev.db exists and is ignored by backend/.gitignore (*.db); it was not opened or modified. No local .env files exist. Backend and frontend ignore rules cover environment files; backend/.env.example contains only a replacement placeholder. The high-confidence scan of changed/untracked text found no private-key or GitHub, Slack, or Telegram credential markers. No generated test-results, coverage, or logs were found; the feedback test file is source code.
4. **Verification evidence:** Existing 2026-10-24 records report backend tests 37/37, frontend feedback checks 8/8, backend/frontend TypeScript checks, backend build, frontend production build, and an isolated-database browser walkthrough passing. Application code has not changed since those checks, so this backup task reuses that evidence rather than rerunning them. git diff --check passed.
5. **Approved commit 1 — feat: refine web workflows and mock recovery:** Resident/Courier frontend improvements, API feedback, backend guarded mock recovery, and associated tests. Include UI changes under Smart Parcel Management System UI/.figma/make/site.json, src/App.tsx, src/index.css, src/phase2/**, src/phase3/**, src/ui/**, checks/feedback.test.ts; and backend/src/routes/mockDeviceRoutes.ts and backend/src/phase3.test.ts.
6. **Approved commit 2 — chore(dev): add local startup tooling:** Start-SmartParcel.cmd, backend/src/server.ts, and Smart Parcel Management System UI/vite.config.ts.
7. **Approved commit 3 — chore(hardware): add initial ESP32 serial test:** hardware/ESP32_Initial_Test/ESP32_Initial_Test.ino only. It prints to Serial and contains no sensor GPIO or wiring; previous ESP32 upload/Serial PASS is user-reported historical evidence.
8. **Approved commit 4 — docs: update setup and project handoff:** README.md, AGENTS.md, mackdown AI prompt.md, PROJECT_HANDOFF.md, and PROJECT_PROGRESS.md. The post-push checkpoint will be recorded in the handoff documents using verified Git output.
9. **Explicitly excluded and preserved:** mackdown20prompt.md; prototype/legacy/App.tsx.txt and its README, whose original is already in Git history at 4044603; and report/FYP 2 Skeleton.docx. No files are to be removed.
10. **After push:** Record the four actual commit hashes and branch synchronization from Git; report remaining modified/untracked files and excluded-file preservation. The next work, after this backup, is physical MC-38 NC door-sensor testing followed by Active Buzzer testing. No GPIO or wiring values are approved.
11. **Other open software evidence:** UI-04's historical login/session symptom was not reproduced. Source review found authentication failure can leave prior Resident data visible; that is a likely explanation, not a confirmed trigger. Collection write/reload handling, request timeouts, Telegram live delivery, and user assessment remain pending. They are not part of this task.

## 11. Chronological Progress Log（持續追加，保留歷史）

| 日期 | 事件 / 決定 | 驗證或限制 |
| --- | --- | --- |
| 2026-10-13 | Phase 4 最後已 Push 的基準 `4044603`；Frontend Redesign 進行中，之後 Codex 完成並待 Visual Review。 | Backend 31 tests 已在 Phase 4 通過；較晚 Frontend 改動未 Commit。 |
| 2026-10-13～20 | Codex 完成 UI Redesign、UX Refinement、錯誤訊息、`README.md`、`Start-SmartParcel.cmd`。 | Codex 回報各項 TypeScript / Build / Backend 31 tests 過關；需以現有 Git 狀態重新核對。 |
| 2026-10-19 | 第一批硬體清點到貨；ESP32 CP2102 成功上傳及 Serial 通訊；`.ino` 儲存於 `hardware/ESP32_Initial_Test/`。 | MC-38 / Buzzer 真實測試尚未開始。 |
| 2026-10-20 | Windows 安裝 Node.js / pnpm，雙擊啟動腳本成功起前後端；`/health` 返回 `{"status":"ok"}`；Resident UI 正常登入。 | 這是本機服務與軟體驗證，不是實體硬體整合。 |
| 2026-10-20 | Resident 登記 Parcel `123`、產生通知；Courier 完成開門／放入／關門 Mock Demo；Resident Collection 亦由使用者確認成功。 | Mock Device PASS，未測實體門磁、Parcel Sensor 或 Electronic Lock。 |
| 2026-10-20 | 發現 UI-02 Profile 無修改密碼，保留 UI-01 錯誤提示改善需驗證；同日討論 Unexpected Parcel / 多位 Courier 的 Resident Approval。 | Future Enhancement 方案未批准實作；單隔間的 Occupied 阻擋必須保留。 |
| 2026-10-21 | 重啟 Backend 後按 Initialize empty mock box，使 Parcel `111` 仍 `READY_FOR_COLLECTION`，但模擬設備 `Parcel Absent`，Collection 無法開始。 | Open Issue UI-03；需安全的開發 Mock 恢復設計，不可放鬆正式 Fail-Safe。 |
| 2026-10-21 | 建立本 `mackdown AI prompt.md`，讓 Codex 接續分析並在每次實質討論後更新。 | 文件初稿來自 ChatGPT 對話 + 歷史 handoff + 使用者提供的 README；尚未替代 Codex 讀取最新 Repo。 |
| 2026-10-21 | Codex 接手檢查 continuity docs、approved PRD/Architecture/Design、Git 狀態及 recovery 相關 backend code；建立正式 `mackdown AI prompt.md`（保留原 `mackdown20prompt.md`）與根目錄 `AGENTS.md`。 | HEAD=`4044603`，`main` 與 `origin/main` 相同；既有工作樹 dirty、無 staged changes。Source 確認 empty mock initializer 無條件回報 absent，collection 要求 present；未讀取或修改本機資料庫，未跑 tests，未改 application code。Recovery 設計與實體測試仍 pending。 |
| 2026-10-21 | 使用者要求先確認目前 software 問題。Codex 以 Prisma 唯讀查詢確認 Parcel `111`=`READY_FOR_COLLECTION`，delivery session=`COMPLETED`；最新持久化 Mock `DeviceState`=`parcelPresent=false`, `door=CLOSED`, `lock=LOCKED`。 | 不含 Resident 私人欄位；資料庫列是 last-known mock snapshot，不代表重啟後 live state。`initialize-empty-box` 無條件設 absent，UI 未依 READY parcel 隱藏或停用；現有 restart 測試未覆蓋此 endpoint，未執行測試、未修改應用程式碼或資料庫。需後續設計開發專用、明確模擬 occupied/ready 的安全恢復流程；不可由 parcel status 推定真實硬體 occupancy。 |
| 2026-10-21 | 使用者要求急改含糊錯誤消息，已完成 UI-05：新增 `src/ui/deviceFeedback.ts`、更新 CollectionPanel/DeviceStatus、共用 apiRequest、Resident refresh 和 Courier 錯誤標題；新增 `checks/feedback.test.ts`。 | 8/8 isolated checks、frontend TypeScript 與 Vite build 通過；未連接或修改本機 DB，未改 backend safety/API contracts、未實作 occupied mock recovery。UI-04 未重現，只改善登入失效提示。同步 handoff/progress，全部保持 unstaged/uncommitted；沒有 commit/push。 |
| 2026-10-23 | 使用者要求思考剩餘改善；核對 continuity docs、Git、approved requirements 與相關 source。建議順序為 mock recovery → auth 失效狀態處理 → 操作結果確認/中斷恢復 → 瀏覽器異常路徑驗證，並保留 Telegram/ESP32 整合的 MVP 待辦。 | 確認 refreshData 缺登入失效時的 resident 清理、collection 寫入與後續讀取共用 catch、request 無內建 timeout、Courier session 僅 component state；未重現歷史 UI-04 或網路故障。方案皆待後續實作任務，僅更新本文件；未改應用程式碼/DB、未執行測試、未 commit/push。HEAD=`4044603`，既有未提交變更保留。 |

| 2026-10-23 | 使用者要求新 Codex chat 的英文工作 prompt；準備 UI-03 mock recovery 的完整交接範圍、限制與驗收要求。 | 僅更新永久文件和提供 prompt；未建立/傳送其他 chat、未修改應用程式碼/DB、未執行測試、未 commit/push。工作樹仍 dirty 且無 staged 變更，原有修改全部保留；UI-04 留待下一個獨立任務。 |
| 2026-10-23 | 使用者明確要求調查、實作並驗證 UI-03；已重新閱讀 AGENTS、continuity docs、README、approved PRD/Architecture/Design，並核對實際 dirty Git tree 與 initializer/device boundary/startup recovery/collection/courier/UI code。 | 程式碼確認根因：mock adapter 為 in-memory、重啟後 UNKNOWN；empty initializer 無條件設定 absent；collection 仍要求 current/present，courier 仍拒絕已有 waiting parcel。10/21 Parcel `111` DB 查詢是歷史證據，本次未讀寫本機 DB。已決策加入明確受控 recovery、拒絕歧義/active/未關門情況、避免空箱初始化與 waiting parcel 衝突，並保留所有 fail-safe；實作與測試尚未完成。 |
| 2026-10-23 | UI-03 實作階段：新增 occupied scenario recovery API、有效 delivery evidence/owner/single-box/active and interrupted-session guards、simulation audit event；empty initializer 改為拒絕 waiting parcel/unsafe state，且不再補寫舊 session 的 doorClosedAt。新增 Resident 開發工具按鈕與 waiting parcel 指引，更新 blocker/error messages、README restart/recovery/collection 流程，並新增 restart-to-collection 和 authorization/conflict regression tests。 | 尚未跑編譯或測試；測試必須使用 disposable SQLite，不連接 backend/dev.db。UI browser verification pending。Recovery 只設定 in-memory mock report，不更改 parcel/session status、collection evidence 或 physical occupancy truth。 |
| 2026-10-23 | UI-03 初步 TypeScript 檢查：backend 執行 pnpm exec tsc --noEmit -p tsconfig.json 通過；frontend 執行相同 TypeScript no-emit check 通過。 | 新增 backend regression tests 尚未執行；正在準備隔離 SQLite。Frontend build、測試與瀏覽器 walkthrough pending。未讀寫 backend/dev.db，無 commit/push。 |
| 2026-10-23 | 驗證進度：新增後的 backend TypeScript check 通過；frontend TypeScript check 與 Vite production build 通過。Backend suite 已在新建的 temp SQLite（四份已提交 migration）啟動，前段原有測試通過，全部結果待完成。Frontend feedback test 曾 7/8 通過，唯一失敗是舊斷言仍要求 recovery unavailable；已更新為驗證新 Recovery 指引，尚待重跑。 | Test DB 位於使用者 Temp 下的本次隨機目錄，不是 backend/dev.db。No source test failure in implementation has been established yet; suite still running. Browser verification pending. |
| 2026-10-24 | UI-03 完成：確認 mock restart 使 in-memory state unknown，原空箱初始化無條件報 absent；新增受限的 occupied simulation recovery、等待 parcel 時拒絕空箱初始化、Resident 指引與 README 操作流程。 | Backend 37/37；frontend feedback checks 8/8；backend/frontend TypeScript、backend build、frontend production build 均通過。Disposable SQLite browser walkthrough 完成 restart → explicit occupied recovery → normal collection → COLLECTED。`backend/dev.db` 未讀寫；無硬體/Telegram驗證，無 commit/push。 |

| 2026-10-24 | 使用者貼回另一 chat 的 UI-03 完成報告；本 chat 檢查 Git、recovery route、frontend wiring、test cases 及 continuity/README，確認對應實作存在，修正 Immediate State 中仍描述舊 initializer 與未開始交接的過期文字。 | 測試 PASS 與 browser walkthrough 是完成任務的既有紀錄，本 chat 未獨立重跑、未讀寫 dev.db。下一步建議使用者 demo 驗收，software 接續 UI-04；未開始新功能，未改 application code，未 commit/push，保留所有既有變更。 |
| 2026-10-24 | 使用者要求在下一硬體階段前審查 Git 備份。重新讀取 AGENTS、continuity 文件、README 與已批准規格；盤點完整 Git 狀態及 tracked/untracked 檔案，整理三個待批准 commit groups 與排除項，更新本文件。 | HEAD/main/origin/main=4044603；13 個 tracked 修改、23 個 untracked、0 staged。backend/dev.db 被忽略且未讀寫；無本機 .env；範例 token 是 placeholder；credential-marker scan 無命中，repo 無生成測試輸出。重用 10/24 已記錄的 37/37 backend、8/8 frontend checks、typechecks/builds 與 isolated browser evidence；git diff --check 通過，且 untracked text scan 只找到既有 mackdown 標題的刻意 Markdown hard line breaks。未修改 app code、未 stage/commit/push；等待使用者批准。備份後先實測 MC-38 NC，再測 Active Buzzer；GPIO/接線未定。|
| 2026-10-24 | 使用者批准將已審查變更整理為四個指定 commit，要求逐組 explicit staging/review，並授權推送到 origin/main；依新結構更新本節。 | 批准後尚未 stage/commit/push。程式碼驗證沿用本日既有紀錄；commit hashes 與 branch sync 只會在推送後依 Git 實際輸出寫入。excluded 檔案保持原樣。|

---

### 更新模板（每次討論後由 Codex 複製成新紀錄）

```markdown
#### YYYY-MM-DD — <主題>
- User request / problem:
- Findings (verified vs assumed):
- Decision (approved / proposal / pending):
- Code/doc changes (paths; or none):
- Tests and evidence (or not run):
- Remaining issue / next action:
- Git status (if checked):
```

**每次更新後，請同時檢查第 10 節的 Immediate State 是否仍正確；勿只在文末追加而保留過期的「下一步」。**
