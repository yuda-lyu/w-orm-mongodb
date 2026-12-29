# 規則帳本

本檔為套件設計與開發階段之規則帳本,為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.

## 索引

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook_find.md` | 條件(find)之支援範圍、頂層語意、系列白名單與入口檢核 | 〔條件(find)之支援範圍〕、〔delAll 與 find 之頂層語意〕、〔系列條件白名單〕、R-FIND-01 |
| `rulebook_str.md` | 字串良構(孤立代理字元、NUL)之接線 | R-ORMSTR-01 |
| `rulebook_pk.md` | 主鍵之「未帶」與「給了而不合格」、只認自有可列舉之屬性 | R-PKGIVEN-01、R-PKOWN-01 |
| `rulebook_readable.md` | 讀取即拋錯(不可讀)之輸入 | R-READABLE-01 |
| `rulebook_write.md` | 寫入之全有全無與補償、列不得帶可呼叫之 `toBSON`、頂層鍵名、時限、關閉連線、`change` 事件之內容 | R-ATOMIC-01、R-ROWOBJ-01、R-KEYNAME-01、R-TIMEOUT-01、R-CLOSE-01、R-EVRES-01 |
| `rulebook_row.md` | 輸入之列:列以陣列之元素為單位、寫入之 `undefined` 欄視為未給、`[{}]` 為一列、無數據時仍檢核選項、同批同主鍵以最後一筆為準 | R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01、R-SAMEPK-01 |
| `rulebook_evt.md` | 事件經 `evEmit` 派發、批次之元素須為物件、檢核通過之值即寫入之值、無效 `Date` 存為 `null`、呼叫當下之快照、GridFS 之複製量 | R-EVSEND-01、R-ROWSHAPE-01、R-OWNDATA-01、R-BADDATE-01、R-SNAPSHOT-01、R-GFSBYTES-01 |
| `rulebook_misc.md` | 決定儲存位置之設定給了而無效者拒絕;建構子不改寫 `opt`、字串判定、錯誤訊息、`writeErrors` 索引;診斷輸出之規格來源、宣告與規則句 1~6;連線於操作空檔中斷 | R-OPTPURE-01、R-ISSTR-01、R-ERRMSG-01、R-INSERTIDX-01、R-DIAG-01(規則句)、R-CLIENTERR-01、R-STOREOPT-01 |
| `rulebook_diag.md` | 診斷輸出與對外錯誤值遮罩之站點全集、盤點指令、測試、變異、已知限制 | R-DIAG-01(細節) |
| `rulebook_breaking.md` | 各次不相容變更 | 〈破壞性變更紀錄〉 |
