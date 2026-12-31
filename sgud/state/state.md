# 現況(state)

本檔記當前已開發功能之最新狀態(各功能做到哪裡、對應之規則帳本條目與測試檔、已知缺口與待辦、最近一次驗證或發布之版本),只記現況、不寫過程(過程見 `sgud/exp/experience.md`)。藍圖(規則)見 `sgud/rule/rulebook.md`(R-DIAG-01 之細節見 `sgud/rule/rulebook_diag.md`)。

- 套件版本:`package.json` 1.2.94(發布由使用者或主控負責).相依:`wsemi` ^1.9.134(診斷輸出與遮罩、字串良構檢核、可讀性探針、`iseint`、`isstr`、`getErrorMessage` 之共用模組)、`mongodb` ^7.10.1(非自有套件;驅動升版時依〈驅動 7.9.1 調適〉重測回顯形態).
- 本檔於 2026-10-28(mongo-run01)首次建立;更早之功能現況請以 `sgud/rule/rulebook.md` 之 R-FIND-01、R-ORMSTR-01 與〈破壞性變更紀錄〉為準。

- 2026-12-27 主控驗收(排程第 1681 項):`opt`、`opt.url`、`opt.db`、`opt.cl` 給了而無效者建構時拒絕(規則 R-STOREOPT-01);自寫探測 66 項全符合,整套 `npm test`(經測試鎖)6,872 passing、0 failing(12 分).
- 2026-12-27(排程第 1687 項,晚於 1.2.89):`insert`、`insertBulk`、`save` 於打包後之 `dist` 亦以呼叫當下之位元組寫入(原與呼叫端共用 `Buffer`,呼叫後改動即存入改後之值);規則 R-ROWUNIT-01 第 6 點,測試 `unit-bufcopy`.全套 `npm test`(經測試鎖)6794 passing / 0 failing(11 分);複製移至 `src/cloneRows.mjs`,原始碼盤點之測試與 `test/tools/diagMutRun.mjs` 已隨之更新.

## 功能現況

| 功能 | 規則帳本 | 測試檔 | 現況 |
|---|---|---|---|
| 條件(find)系列白名單(`select`、`delAll`、`delAllGfs`、`_findGfs`) | R-FIND-01 | `api-find-whitelist`、`api-find-whitelist-gfs`、`api-basic` | 完成 |
| 決定儲存位置之設定(`opt`、`opt.url`、`opt.db`、`opt.cl`)給了而無效者建構時拋錯,不改用預設;未給(`undefined`、`null`,含 `opt: null`)者取預設 | R-STOREOPT-01 | `unit-storeopt`(工具 `test/tools/storeOptCases.mjs`、`storeOptWatch.mjs`) | 完成(2026-12-27;晚於 1.2.90) |
| 字串良構檢核(主鍵、資料字串值與鍵名、`opt.url/db/cl`)、`new MongoClient` 於 `try` 內 | R-ORMSTR-01 | `api-wellformed`、`api-basic`、`api-gfs`、`api-find-whitelist-gfs` | 完成 |
| 基本操作、事件(`change`/`error`)、`autoGenPk`、GridFS、跨行程併發 | (README) | `api-basic`、`api-gfs`、`api-insertbulk-rs` | 完成 |
| `insert`、`insertBulk`、`insertGfs` 全有全無,只略過主鍵已存在者;`delGfs`、`delAllGfs` 遇他方先刪視為未命中 | R-ATOMIC-01 | `unit-insertatomic`、`unit-gfsfail`、`api-basic`、`api-insertbulk-rs`、`api-gfs` | 完成(見下) |
| 寫入之列不得帶可呼叫之 `toBSON` | R-ROWOBJ-01 | `unit-keyname` | 完成(見下) |
| `change`、`error` 經 wsemi `evEmit` 派發:每個訂閱函數皆被呼叫,拋錯與 `async` 拒絕各輸出一次診斷;`insert`、`insertBulk` 之事件 `data` 不含 `_id` | R-EVSEND-01、R-EVRES-01 | `unit-eventsend`、`api-diaglog` | 完成(2026-12-29;晚於 1.2.92) |
| 批次之元素須為物件,否則整批拒絕;是否陣列只看 `Array.isArray`,自訂標籤之物件為一列;內建型別(含 `Blob`、`URL` 等)帶欄位者亦不是一列 | R-ROWSHAPE-01 | `unit-rowshape`、`unit-hasrows`、`unit-keyname` | 完成(2026-12-29) |
| 檢核通過之值即寫入之值:原型上之存取器不執行;他領域之內建值同本領域;不能讀取之位元組值(緩衝區已分離,或縮小至容不下該值)拒絕;呼叫當下之快照 | R-OWNDATA-01、R-SNAPSHOT-01 | `unit-copyrows`、`unit-copybytes`、`unit-hideaccessors`、`unit-interfere` | 完成(2026-12-29) |
| 寫入之無效 `Date` 存為 `null` | R-BADDATE-01 | `unit-copyrows`、`unit-rowinput` | 完成(2026-12-29) |
| GridFS 讀寫之複製量與檔案大小成正比;`insertGfs` 只存入 `u8a` 本身之位元組,不讀其自帶之同名屬性 | R-GFSBYTES-01、R-OWNDATA-01 規則 8 | `unit-gfsbytes` | 完成(2026-12-31;晚於 1.2.94) |
| `insertGfs`、`delGfs` 之每一列皆檢查型別標籤可否讀取,讀取拋錯者整批拒絕,不依批次長度而異(`delGfs` 之 `ownKeys` 陷阱拋錯者尚未統一,見帳本已知限制 8) | R-READABLE-01 規則句 10 | `unit-rowshape`、`api-readable` | 完成(2026-12-31;晚於 1.2.94) |
| 資料頂層之鍵 `_id`、含 `.`、`$` 開頭者拒收 | R-KEYNAME-01 | `unit-keyname`、`api-basic`、`api-insertbulk-rs` | 完成(見下) |
| 輸入之列:同一物件於一批內出現多次者各為一列、寫入之 `undefined` 欄視為未給、`[{}]` 為一列、無數據時仍檢核選項、`save` 同批同主鍵以最後一筆為準 | R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01、R-SAMEPK-01 | `unit-rowinput`、`api-basic`、`api-insertbulk-rs` | 完成(見下) |
| 時限選項 `connectTimeoutMs`、`queryTimeoutMs`,逾時者補 `code: 'TIMEOUT'` | R-TIMEOUT-01 | `unit-timeout` | 完成(見下) |
| 關閉連線失敗不改變結果;`change` 事件之 `res` 為複本;`option.autoInsert` 只有 `false` 關閉新增 | R-CLOSE-01、R-EVRES-01、R-READABLE-01 | `unit-closefail`、`unit-resopt`、`unit-diagwire`、`api-readable` | 完成(見下) |
| **診斷輸出與對外錯誤值之遮罩(遷移至 wsemi 共用模組,mig-mongo)** | R-DIAG-01(依 dspec〈診斷輸出與遮罩〉) | `unit-diagwire`、`unit-diaglog`、`unit-urlerr`、`api-diaglog` | 完成(見下) |
| **連線於操作空檔被中斷,行程不終止(第 209 項,查證結論:不屬實,`src` 未改)** | R-CLIENTERR-01 | `api-clienterr`(+`test/tools/clientErrScenario.mjs`) | 完成(見下) |
| **主鍵「未帶」與「給了而不合格」之分界(2026-11-19 omg492i;wsemi 1.9.69 連動修正)**:只有 `undefined`、`null`、`''` 視為未帶(`autoGenPk` 開自動產生/關整批 reject);給了而非字串(數字、布林、物件、陣列、包裝物件、`Symbol`、`BigInt`、`Proxy` 等)一律 `invalid id: not a string`,不補值、不隨 `autoGenPk` 改變 | R-PKGIVEN-01 | `api-pk-given`(247 案;oro557d3 將 `selectByPk`/`selectByPkGfs` 之不可讀 `pk` 兩案由「回 `null`」改為 reject,各拆為 2 入口)、`api-wellformed`(〈String 包裝物件之 id 應 reject〉) | 完成(見下) |
| **讀取即拋錯(不可讀)之輸入依原失敗通道拒絕,改用 wsemi `chkReadable`(2026-11-20 oro557d、oro557d3,第 557 項)**:6 個收資料容器之入口之 `data`、`insert`/`save` 之 `option` 與 `option.returnList`/`option.autoInsert`、`insertGfs` 之 `u8a`、`selectByPk`/`selectByPkGfs` 之 `pk`、建構 `opt`/`opt.autoGenPk`/`opt.url`/`opt.db`/`opt.cl` 為不可讀者,整批 reject(`error` 事件恰一次)或建構同步 throw,固定詞彙 `invalid <名稱>: must be a readable value`;容器可讀而成員為拋錯之存取器者亦轉固定詞彙(讀取處見帳本);可讀而型別不符者不變(`pk` 為 `5`、包裝物件等仍回 `null`) | R-READABLE-01 | `api-readable`(825 案;含 S9 之 A1~A6 逐代號)、`api-pk-given`(247 案)、`unit-diagwire`(100 案,含 wsemi 1.9.116 語料 wire 案 R28;`new Error(` 計數 2,另有 `src/chkStoreOpt.mjs`) | 完成(見下;2026-11-20 oro557d4 起複製階段之巢狀不可讀值亦轉固定詞彙,A3、A4) |
| **主鍵只認自有可列舉之資料屬性(2026-11-20 omg569,第 569 項全族)**:列之 `id` 為繼承(原型鏈上,不論值之型別)或自有不可列舉者視為未帶:`insert`/`insertBulk`/`save` 於 `autoGenPk` 開補新 `id`(`Object.defineProperty` 設為自有可列舉資料屬性)、關整批 reject `invalid data[<k>].id, autoGenPk is false`;`del`/`delGfs` 該筆 `ok:0` `invalid id: not a string`,不刪除庫內同值之列/檔案;`insertGfs` 修前即合規 | R-PKOWN-01 | `api-pk-own`(408 案) | 完成(見下) |
| **建構子不改寫呼叫端之 `opt`、字串判定用 `isstr`、錯誤訊息用 `getErrorMessage`(空訊息補 `unknown error`)、`writeErrors` 索引用 `iseint`(2026-12-17,mg1207;全庫審計 MG1、MG3、MG4、MG5)**:`url`/`db`/`cl` 之預設值只存區域變數、不寫回 `opt`(凍結之 `{}` 可建構);`typeof … 'string'` 3 處改 `isstr`(語意逐值相同);`getErrMsg` 包 wsemi `getErrorMessage`(永不拋錯);`insert` 之 `writeErrors` 索引改 `iseint(k, { use: 'index' })` 並以轉換值記錄 | R-OPTPURE-01、R-ISSTR-01、R-ERRMSG-01、R-INSERTIDX-01 | `unit-ctoropt`(68 案)、`unit-faultvalue`(94 案)(皆不起容器;偽驅動 `test/tools/fakeMongo.mjs` 新增 `buildRaw`) | 完成(見下) |

### R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01、R-SAMEPK-01(晚於 1.2.88)

- 規則、入口對照與盤點指令見 `sgud/rule/rulebook_row.md`;不相容變更見 README〈破壞性變更〉之「晚於1.2.88」一節與 `rulebook_breaking.md` 第 9 項.
- 實作:`cloneData`(`src/copyRows.mjs`、`src/cloneRows.mjs`)逐元素各自深拷貝;`src/hasRows.mjs` 集中判定有無數據,六個入口共用;`updateOne` 與 4 處 `insertMany` 明定 `ignoreUndefined: true`;`save` 於選項檢核後才回傳無數據之結果.
- 舊版已把 `undefined` 存成 `null` 之列不遷移,同一資料表可能兩種並存.

### R-ATOMIC-01、R-ROWOBJ-01、R-KEYNAME-01、R-TIMEOUT-01、R-CLOSE-01、R-EVRES-01(晚於 1.2.87)

- 規則、站點與盤點指令見 `sgud/rule/rulebook_write.md`;不相容變更見 README〈破壞性變更〉之「晚於1.2.87」一節與 `rulebook_breaking.md` 第 8 項.
- 路徑:去重後 1 筆者單次寫入;2 筆以上於 replica set、分片叢集用交易,於 standalone 以補償(刪除本批已寫入者)達成;GridFS 兩種部署皆以清除達成.補償所依之 `_id` 由本套件於送出前補上,不受連線字串之 `forceServerObjectId` 影響;逐筆錯誤之索引為輸入陣列之位置.
- 已知缺口(皆為無交易可用或只有用戶端時限之固有限制,README 已寫明):standalone 於補償前他方已看得到該列;行程中途終止、逾時而伺服器較晚完成寫入者可能殘留;交易路徑於伺服器不回應時約 120 秒加 3 倍時限後才落定;每次建立新連線另受驅動之 `connectTimeoutMS` 限制,只能由連線字串設定;`delAll`、`delAllGfs` 不保證全有全無;預設定序不是二進位比對之資料表不支援.
- 未驗證:真實之分片叢集(只以假伺服器驗路徑判定)、`mongodb+srv` 連線字串、寫入確認(write concern)未達成時之結果.
- 待主控:w-orm 系列規格之 w-orm-mongodb 一節須更新;時限選項之名稱與預設須與 w-orm-postgresql 一致,該套件改動時本套件跟著改.伺服器端時限(`maxTimeMS`)未做.
- 連線字串帶 `w=0` 時,除 `insertBulk`(standalone)與 `insertGfs` 恆回報全數寫入外,各操作之計數恆為 0(含 `insert` 之 `returnList` 各筆、`delGfs`、`delAllGfs`).

### R-OPTPURE-01 等四條(2026-12-17,mg1207)

- 實作(`src/WOrmMongodb.mjs`):①建構段 `let url = readKey('url')`(`db`、`cl` 同)讀得原值,其檢核與預設由 `getLoc` 為之(R-STOREOPT-01),其後讀區域變數,不寫回 `opt`;`opt` 為原始值者由 `chkOpt` 拒絕,`null` 同未給;②建構與 `insertGfs`/`delGfs` 之 `id` 探針共 3 處改 `isstr`;③`getErrMsg(err)` = `getErrorMessage(err)`,回 `''` 時回 `msgUnknown`(`'unknown error'`;函式名保留,為原始碼掃描與變異工具之錨);逐筆 `err` 之 `outMsg(err)` 對空訊息直接回 `msgUnknown`、非空才 `diag.mask`(固定詞彙不經遮罩,外審 mg1207 第 1 則所修,`diagMutRun` 之 `outMsg-never-mask` 錨改為 `return diag.mask(msg)`);④`insert` 之 `kpSkip[Number(k)] = true`,條件 `iseint(k, { use: 'index' })`(原 `isnum(k)`,`import` 已移除)。另更正 `insertGfs` 內 `u8aOks` 處已過時之註解(wsemi 1.9.79 起以內部槽判定、不讀 `Symbol.toStringTag`;見下〈最近一次驗證〉之待辦,已結案)。
- 不相容變更(README〈破壞性變更〉、JSDoc、帳本〈破壞性變更紀錄〉第 7 項已同步;`version` 未改):建構後 `opt.url/db/cl` 不再被填入預設值;空訊息之 `err` 一律 `unknown error`;無原型物件等外來值不再使取得訊息拋錯;數字字串索引之 `writeErrors` 與數字等價。細節見帳本。
- 已知缺口/待辦:無;「小數、負數索引不可由輸出觀察」與「`isstr` 無修前紅」見帳本已知限制 1、2。

### 驅動 7.9.1 調適(2026-11-27,第 679 項,R-DIAG-01)

- 現況:外部依賴 `mongodb` 由 7.9.0 升 7.9.1(`package.json` `^7.9.1`,由主控改好);`src/` **未改**、防護(`diag.err`、`getDiagSecrets`、`mongoHostEcho`)不拆。驅動 7.9.1 對連線字串解析失敗之訊息不再回顯片段(35 種形態全數不含憑證),僅**整數值**(`maxPoolSize`/`heartbeatFrequencyMS` 之負值、`family`)仍回顯;形態對照見帳本 `sgud/rule/rulebook_diag.md`〈驅動版本與回顯〉。
- `test/unit-urlerr.test.mjs` 依驅動新行為改寫為三組(922 案,修改前於 7.9.1 為 288 紅):①真驅動不回顯 37 形態(輸出與驅動原錯誤逐字相同、不含憑證、不過度遮罩);②真驅動整數回顯 8 形態(遮除整數憑證、非憑證原樣);③替身驅動(新增 `test/tools/urlerrLegacy.mjs`,經 `fakeMongo` 之 `ctor` 接縫)重現 7.9.0 之 29 種回顯形態;`urlerrWorker.mjs` 加環境變數 `LEGACY`;`diagMutRun.mjs` 加 `DIAGMUT_TESTS`、`TOOLS` 補 `urlerrLegacy.mjs`。
- 驗證:單檔 922 passing(連跑 4 次);全套(`npm test`,`quiet-run --lock`)6046 passing / 0 failing / 0 pending(7m21s);「拿掉本庫遮罩」之變異於新檔 334 紅(整數回顯組 55、替身組 253、stderr 26),不回顯組 0(設計如此);新測試(7.9.1)與舊測試(7.9.0 鏡像)對既有 53 個變異之殺死名單逐項相同(各 13 殺死、40 存活〔由 `unit-diagwire`/`unit-diaglog` 殺死〕);細節見 `sgud/exp/experience.md`〈驅動 7.9.1 調適〉。
- 已知缺口/待辦:`no-patterns`(拿掉 `mongoHostEcho`)變異於 `unit-urlerr` 新舊兩版皆存活(URL 導出之秘密已涵蓋主機位址項,樣式為備援),未補案;驅動日後再升版時依帳本〈驅動版本與回顯〉步驟重測各形態之回顯。

### R-PKOWN-01 主鍵只認自有可列舉之資料屬性(2026-11-20,omg569,第 569 項)

- 實作(`src/WOrmMongodb.mjs`):`isOwnPk(v)`(`Object.prototype.propertyIsEnumerable.call(v, 'id')`,不呼叫 getter)、`setPk(v, id)`(物件之列一律 `defineProperty`,非物件之列賦值)、`getDelPk(v)`(自有可列舉者讀其值,其餘以 `peek` 取值而不執行存取器,繼承者回 `undefined`)、`procPk`(`id` 為未帶或 `!isOwnPk(v)` → 補值/整批 reject)、`del`/`delGfs` 之取值改 `getDelPk`。判定先取值、值為未帶即短路,只有值為給了才查描述子。站點全集、修前/修後與盤點指令見帳本 R-PKOWN-01。
- 不相容變更(README〈破壞性變更〉、JSDoc、帳本〈破壞性變更紀錄〉第 6 項已同步;`version` 未改):見上表列。
- 已知缺口/待辦(待主控裁示,見帳本 R-PKOWN-01 已知限制):①自有可列舉 `id` 而原型上有 frozen/僅 getter 之同名 `id` 時 `cloneDeep` 拋 `TypeError`(修前即有,`insert`/`insertBulk`/`save`/`del` 整批 reject `invalid data: must be a readable value`,`insertGfs`/`delGfs` 正常),非本規則所引入,未改;②`delGfs` 之 `Proxy` 列僅以 `get` 陷阱虛擬 `id` 者視為未帶。

### R-PKGIVEN-01 主鍵「給了而不合格」(2026-11-19,omg492i)

- 修正:`src/WOrmMongodb.mjs` `procPk` 由 `!isestr(v.id)` 改為 `=== undefined || null || ''`(`v.id` 只取一次);其餘入口(`chkPk`、`del`、`delGfs`、`selectByPk`、`selectByPkGfs`)程式未改,以測試釘住。不相容變更(`insert({ id: 5 })` 由靜默換新 id 寫入改為拒絕;`save` 於 `autoGenPk:false` 對非字串 id 由整批 reject 改為該筆 `ok:0`),README〈破壞性變更〉、JSDoc、帳本 R-PKGIVEN-01 與〈破壞性變更紀錄〉第 4 項已同步;`version` 未改。
- 已知缺口/待辦(待主控裁示):①`id: ''` 於 `autoGenPk:true` 仍視為未帶而自動產生(README 既有行為,`api-basic` 案釘住),是否改為拒絕 `string is empty` 屬另一次不相容變更;②(**已解除**,2026-11-20 oro557d,見下節 R-READABLE-01)資料容器(`data`)為已撤銷或 `Symbol.toStringTag` 拋錯之物件時原視為「無數據」正常結果,現整批 reject `invalid data: must be a readable value`。

### R-READABLE-01 讀取即拋錯(不可讀)之輸入(2026-11-20,oro557d,第 557 項)

- 實作:`src/WOrmMongodb.mjs` 之 `isUnreadable(data)`(`chkReadable(data, { ownKeys: isobj(data), elements: 'first' })`;陣列 `[0]` 由 `elements: 'first'` 直接讀取)、`rejectUnreadable(mode, name)`(`error` 事件恰一次、數據參數 `null`,後 reject `ownErr` 固定詞彙)、建構段 `readKey`/`throwUnreadable`;探針只放判斷函數回 `false` 之分支內(6 入口之 `!iseobj(data) && !isearr(data)`、`!isbol(returnList)`、`!isbol(autoInsert)`、`!isbol(autoGenPk)`、`!isu8arr(u8a)`、`selectByPk`/`selectByPkGfs` 之 `!isestr(pk)`、建構 `typeof v === 'string'` 之 else)。站點全集與判準見帳本 R-READABLE-01。
- 不相容變更(README〈破壞性變更〉、JSDoc、帳本〈破壞性變更紀錄〉第 5 項已同步;`version` 未改):`data` 不可讀由「無數據之正常結果」改 reject;`option`/`opt` 不可讀由原生錯誤(或靜默取預設)改固定詞彙;`u8a` 不可讀訊息加 `: must be a readable value`;`selectByPk`/`selectByPkGfs` 之 `pk` 不可讀由回 `null` 改 reject `invalid pk: must be a readable value`(oro557d3)。
- oro557d3(2026-11-20 接續,主控裁定):①`selectByPk`/`selectByPkGfs` 之 `pk` 於 `!isestr(pk)` 分支內 `chkReadable(pk)`(預設,只讀標籤),不可讀者 reject `invalid pk: must be a readable value`(`error` 事件恰一次、數據參數 `null`、不連線),可讀而非字串仍 `null`(`src` 另有 `selectByPk`/`selectByPkGfs` 各 1 處新探針,`chkReadable(` 共 11 處);②存取器核對:建構 `opt` 四鍵、`option.returnList`/`option.autoInsert`、長度為 1 之陣列 `[0]` 之讀取處交件時即為固定詞彙,不需改碼,由 S3、S8 釘住;`opt.logDetail`/`opt.funLog` 存取器維持(wsemi `getDiag`);③前一輪(oro557d2)被終止所留之 `rejectIn`/`chkUnreadable`(存取器維持原例外文字,違反規則四第 2 點更正)已整批還原。
- **oro557d4(2026-11-20,第 557 項全族對齊輪 A1~A6;主控更正規則四第 3 點)**:逐代號實測(探針 724 格,修前 = 本輪開始之工作樹)A1、A2、A5、A6 與頂層之 A4 已合(0 格差異),**A3 不合 → 已改**:①`cloneData` 之 catch 回 `null`(不再 `throw diag.err(err)`),`insert`/`insertBulk`/`save`/`del` 之 `if (data === null) { return rejectUnreadable(<入口>, 'data') }`(4 處);②`insertGfs`:展開(含陣列元素讀取)包 `try` → `mkReadErr('data')`,再 `each(rows)` 掃 `id` 值(`!== undefined/null` 且非字串者 `isUnreadable(id)`)與 `u8a` 值(`chkReadable`)先於逐筆檢核,`u8aOks` 記 `isu8arr` 判定供逐筆檢核沿用(wsemi 1.9.78 以前有效 `u8a` 標籤只讀一次;1.9.79 起以內部槽判定、標籤讀 0 次,「判定一次或兩次」已不可觀察,見帳本 R-READABLE-01 規則句 10);③`delGfs`:`data`/`ids` 之讀取包 `try` → `mkReadErr('data')`,`id` 值不可讀(`chkPk` 回非 `null` 之分支內 `isUnreadable(id)`)整批 reject;④**A4**:`mkReadErr` 登記於 `readErrs`(WeakSet),`emitError` 對其傳 `null`(`insertGfs` 之 `u8a` 不可讀之數據參數由原值改 `null`)。全部走固定詞彙 `invalid data: must be a readable value`、`error` 事件恰一次、不連線、不寫入、不刪除;複製處不分辨原因(原型為 `null` 之 `Date`、50000 層巢狀亦同)。GFS 系只讀實際用到之欄位(`insertGfs`:展開之自有存取器、`id`/`u8a` 之值;`delGfs`:`id`),其餘欄位不被讀取而維持成功;範圍只到複製處(複製之後讀取原型上之存取器所拋者維持外來錯誤診斷出口)。不相容變更(README〈破壞性變更〉、JSDoc、帳本〈破壞性變更紀錄〉第 5 項、R-DIAG-01 S4 已同步;`version` 未改)。
- 已知缺口/待辦(詳見帳本 R-READABLE-01 已知限制):①(**已解除**,2026-12-29)原型上之存取器不再執行(R-OWNDATA-01);`id` 為物件而其內部成員不可讀者,doc 4 入口 `invalid data: …`、GFS 兩入口為 `invalid id: not a string`/`ok:0`(無深拷貝階段之自然差異,待主控確認);`insertGfs` 之 `u8a` 為已撤銷之 `Proxy` 之訊息為 `invalid data[<k>].u8a: must be a readable value`(沿用 oro557d 之 V19 詞彙,非 `invalid data: …`,待主控確認是否統一);②`option.autoInsert` 可讀而非布林值之處理不變(**主控已裁維持**);③wsemi `chkReadable` 之 `ownKeys` 讀取範圍缺口(繼承鍵之 receiver 描述子)與讀鍵成本,已併入 wsemi 批 10(不發 issue,主控裁定),列回饋。

### R-CLIENTERR-01 連線空檔中斷(2026-10-31,第 209 項)

- 結論:本套件 `src` 之 2 處 `.on('error'` 皆為 GridFS 串流(Node 串流,驅動不預掛);`MongoClient`、`Connection`、`ConnectionPool`、`Server`、`Monitor`、`Topology`、`ClientSession`、cursor、`GridFSBucket` 皆由驅動於建構時預掛 noop `error` 監聽(7.5.0 與 7.8.0 同),空檔中斷不會使行程終止,**不須自掛**,`src`/README/`version` 未改。逐物件表見帳本。
- 實測(自建 docker 容器,standalone 帶認證與 replica set 各一;每情境獨立子行程;代理切斷):11 函數 × 2 容器 × 每個連線池取用位置之 RST、FIN、`killAllSessions`、對照組(語句進行中被切斷)與 `docker restart`(真實重啟 mongod),共 600 餘案 0 終止(證據在主控證據夾與 `sgud/exp/experience.md`)。
- 新增守護測試:`test/api-clienterr.test.mjs`(driver contract、11 函數 RST/FIN/對照組、`insertBulk` 交易路徑、拿掉 GridFS 串流 `error` 監聽之變異須使行程終止)+ `test/tools/clientErrScenario.mjs`;驅動升版後之第一道防線(驅動不再預掛某物件之監聽時 driver contract 案先紅)。
- 已知缺口/待辦:無須處理之缺陷;注入點為驅動內部檔,升版移位時須改接縫(帳本已知限制 1)。

### R-DIAG-01 診斷輸出與遮罩(2026-10-29,mig-mongo;原 mongo-run01 之自寫 `src/getDiag.mjs` 已刪)

- 實作:`src/WOrmMongodb.mjs` 建構段 `getDiag(opt, { secrets: getDiagSecrets({ urls: [url] }), codes: ['mongoServer'], patterns: ['mongoHostEcho'], safeKeys: ['mode'] })`(wsemi);`ours`/`ownErr`/`cvFind`/`outErr`/`outMsg`/`closeClient`/`cloneData` 為本套件之接縫;`src/` 之其餘 4 檔不使用診斷出口。
- 站點:11 函數之批次 `catch` 皆 `res = outErr(err)`(外來值經 `diag.err`、固定詞彙錯誤原樣);逐筆 `err`(save、del、delGfs)經 `outMsg` → `diag.mask`;`finally` 內關閉連線之外來值經 `diag.err`(`try` 外 `cloneDeep` 之外來值自 2026-11-20 oro557d4 起不再轉出、不經 `diag.err`,改固定詞彙 `invalid data: must be a readable value`,見 R-READABLE-01);`emitChange`/`emitError` 之訂閱函數拋錯 → `diag(…, 'log')`(stdout)。全表見 `sgud/rule/rulebook_diag.md`。
- 對外行為變化(README〈破壞性變更〉):`logDetail` 輸出多標籤且為遮罩副本;含憑證之對外錯誤值為同類別副本(不再原地改寫),擴及全部外來值;單獨帳號不遮(`proxyUsername` 之值原樣、`CORP/帳號` → `***/***`);固定詞彙錯誤不遮。resolve 內容與事件 payload 不變(`test/tools/diagGolden.json` 對照 HEAD)。
- 已知缺口/待辦:
  1. 摘要 `errType` 對驅動錯誤類別恆為 `Error`(未宣告 `types`;待主控裁示是否宣告驅動類別名,不影響遮罩)。
  2. P8:`getDiagBriefErr` 不需另讀 `codeName`(真驅動 24 種錯誤形態實測,證據在主控證據夾 `agent-out/mig-mongo-p8-證據.json`)。
  3. 驅動自身日誌(`MONGODB_LOG_*`、`mongodbLogPath`)與 `process.emitWarning` 不經出口(預設關閉;文件化,不改)。
  4. `dist/`、`docs/` 未重新建置(發布流程自動產製);已於暫存目錄打包驗證:UMD 工廠相依為 `mongodb`、`stream`、`util`(`util` 為 Node 內建,由 `src/hasRows.mjs`、`src/copyRows.mjs`、`src/cloneRows.mjs` 使用)。
  5. 發布與版號由主控/使用者決定;`package-lock.json` 因 Verdaccio 不寫 `resolved` 而有大量噪音 diff(見 experience)。
  6. 下游:凡以含憑證之 reject 做 `===` 身分比較、或依賴 `logDetail` 裸輸出格式者受影響;依賴本套件之 `w-orm-*` 上層(如 w-serv-orm 之 mongo 後端)請留意 reject 副本與單獨帳號不遮。

## 最近一次驗證

- 2026-12-31 GridFS 之列與位元組(hz2055;R-READABLE-01 規則句 10、R-OWNDATA-01 規則 8、R-GFSBYTES-01;晚於 1.2.94;wsemi 1.9.134;共用檔未改):全套 `npm test` **7326 passing / 0 pending / 0 failing**;修前紅 9 案;8 處改回舊寫法皆轉紅;變異檢查(改動行)32 項殺 31、等價 1.
- 2026-12-30 共用檔、內建型別之判定、不能讀取之位元組值(or1923;R-ROWSHAPE-01、R-OWNDATA-01、R-STOREOPT-01;統一規格 T15;晚於 1.2.93;wsemi 1.9.132):四檔與其測試於 w-orm-lowdb、w-orm-lmdb、w-orm-level、w-orm-mongodb 逐位元組相同;`insertGfs` 之 `u8a` 不能讀取者連線前拒絕.全套 `npm test` **7316 passing / 0 pending / 0 failing**;改前改後對拍 300 組、4,200 個操作 0 處不同;機械變異 共用檔 335 項殺 327(其餘 6 項等價、2 項為懸置),其餘改動 98 項殺 97(餘 1 項等價).
- 2026-12-29 事件發送、資料複製與輸入形狀(kc1775;R-EVSEND-01、R-EVRES-01、R-ROWSHAPE-01、R-OWNDATA-01、R-SNAPSHOT-01、R-BADDATE-01、R-GFSBYTES-01;wsemi 1.9.129):全套 `npm test` 31 檔 **7152 passing / 0 failing / 0 pending**.修前紅(改前 `src` 搭現行 6 個測試檔)193 案;42 處改動逐處改回皆有案轉紅.改前改後對拍(真 standalone 與 replica set,880 次隨機操作)回傳值、事件、資料庫內容 0 處不同,事件之 `_id` 除外(R-EVRES-01 之預期差異).變異檢查(改動行,抽樣 199 項)殺 177;其餘 22 項為補案 15(重跑皆被殺)、等價 5、走到變異處而懸置 2.打包後之檔重跑 8 個單元檔 542 passing.
- 打包:外部相依多出 Node 內建之 `util`,已列入 `toolg/gDistRollup.mjs` 之 `globals` 與 `external`(2026-12-29),編譯無警告.

- 2026-12-27 決定儲存位置之設定(ob1681 與修正輪 ob1681b;R-STOREOPT-01;wsemi 1.9.128):全套 `npm test` 之全部 25 檔逐檔執行 6872 passing/0 failing(修正輪只改 JSDoc 與 README).修前紅(改前 `src` 搭 `unit-storeopt`)120 案中 81 紅,其餘 39 案為前後皆綠之對照.變異檢查(改動行全數):85 項殺 70,存活 15 項皆為共用檔 `src/chkStoreOpt.mjs` 內以點結尾之規則(本套件三鍵不套),逐項比對為等價.新舊對拍(替身驅動,有效設定 300 種、隨機操作 1,500 組):回傳值、事件、`new MongoClient` 之引數與各資料表方法之引數 0 處不同.下游 w-runq-ws 之 `api-mongo-flow`、`api-mongo-input` 以工作樹之 `src` 執行:14 passing/0 failing.
- 已知限制:`cl: 'a'` 之 GridFS 與 `cl: 'a.files'`、`cl: 'a.chunks'` 之一般資料表為同一處,不檢,README 與 JSDoc 已載明不可並用(R-STOREOPT-01 之 8.).

- 2026-12-26 發布前驗證:`npm test` **6792 passing / 0 failing / 0 pending**(13 分鐘,exit 0;wsemi 1.9.127).另以獨立之模型比對真實 mongo:8:`insert`、`save`、`del` 之隨機操作,單機與副本集各 900 組,0 不符;同一程式對 1.2.88 跑 300 組有 304 處不符(鑑別力).
- 2026-12-26 `insert`、`insertBulk` 之 `undefined` 欄(R-UNDEF-01 擴及三個寫入函數;`version` 未改):整套 23 檔逐檔依序執行 **6792 passing / 0 failing / 0 pending**(較前次增 30 案:`unit-rowinput` 18、真伺服器案 6 × 2 種部署).改前改後對拍小樣本:一般輸入 846 組 0 處不同;含 `undefined` 者 154 組,差異皆只有「值為 `undefined` 之鍵不再存成 `null`」.

- 2026-12-26 輸入之列五條(`version` 未改;wsemi 1.9.127):全套 `npm test` **6762 passing / 0 failing / 0 pending**(以 `--jobs 1` 依序執行,15 分鐘,exit 0;較前次增 215 案:`unit-rowinput` 168、真伺服器案 23 × 2 種部署、`api-readable` 1).同一份程式之前一次執行(預設並行,同時另有大量寫盤之程式)有 1 案失敗:mongod 停頓而驅動之監控逾時中斷連線,`api-pk-own` 單跑 408 案與全套重跑皆綠.改前改後對拍(真 standalone 與 replica set,6426 組)14 組不同,皆為帶 `id` 之同一物件出現兩次者,儲存內容相同,見 `rulebook_breaking.md` 第 9 項.

- 2026-12-24 末輪(四項低度補正後之最終樹):全套 `npm test` **6547 passing / 0 failing / 0 pending**(19 分鐘,exit 0).

- 2026-12-24 補正(R-ATOMIC-01 之 `_id` 補上與逐筆錯誤索引、R-ROWOBJ-01、R-KEYNAME-01 之拋錯 `_id`、R-TIMEOUT-01 之整機不回應、wsemi 1.9.126 連動;`version` 未改):只跑受影響之檔,**未跑全套**.單元檔(不需 docker):`unit-insertatomic` 57、`unit-keyname` 102、`unit-timeout` 49、`unit-faultvalue` 98、`unit-gfsfail` 22、`unit-closefail` 22、`unit-resopt` 28、`unit-ctoropt` 68、`unit-diagwire` 102、`unit-diaglog` 24、`unit-urlerr` 922;真伺服器:`api-readable` 823、`api-pk-own` 408、`api-insertbulk-rs` 46、`api-basic` 177、`api-pk-given` 247、`api-wellformed` 2510;皆 0 failing / 0 pending.改前之 `src` 搭新測試:四個單元檔 72 案轉紅;逐項改回之變異 22 項全數轉紅;eslint 對 `src`、`test` 0 錯誤.

- 2026-12-24 初版(R-ATOMIC-01、R-KEYNAME-01、R-TIMEOUT-01、R-CLOSE-01、R-EVRES-01;`version` 未改):全套 `npm test` **6447 passing / 0 failing / 0 pending**(19 分鐘,exit 0).新增單元檔 6 個(`unit-insertatomic`、`unit-gfsfail`、`unit-keyname`、`unit-timeout`、`unit-closefail`、`unit-resopt`),真伺服器案置於 `test/lib/api-atomic.mjs`、`api-insertbulk-rs`、`api-gfs`.修前紅:標 `red:` 之 159 案於改前 `src` 全數轉紅.機械變異於 624 個候選抽 200 項,首輪殺 191,其餘 9 項中 5 項補案後轉為被殺、4 項為等價;診斷輸出變異 63 項全數殺死;eslint 對 `src`、`test` 全部 0 錯誤.未測:分片叢集只以假伺服器驗路徑判定,未以真叢集驗證.

- 2026-12-17 mg1207(MG1、MG3、MG4、MG5,未發布;`version`、`package.json`、`package-lock.json` 本輪未由本任務改動):全套 `npm test`(`quiet-run --lock`,終版程式)**6211 passing / 0 failing / 0 pending**(16m50s,exit 0;較 2026-11-27 之 6046 增 165 案:新增之 `unit-ctoropt` 68 + `unit-faultvalue` 94 = 162,其餘 3 案之來源〔2026-11-27 之後他檔之增減〕未逐一核對)。修前(`git show HEAD:src/WOrmMongodb.mjs` 複本 + 新測試檔)`unit-ctoropt` 68 案 22 紅/46 綠、`unit-faultvalue` 94 案 56 紅/38 綠,合計 162 案 78 紅/84 綠,修後全綠;5 個單元檔 1208 綠。mutcheck(終版 `src`)`killed 67/73 survived 0 timeout 6`,逾時 6 以 `--bail` 重跑 6/6 被殺,合計 73/73 被殺、0 存活;eslint 對 `src/WOrmMongodb.mjs`、兩個新測試檔 0 錯誤;`private-guard` CLEAN。外審 1 家(`oc-deepseek`,Console 免費檔)3 則皆屬實並已處理(固定詞彙不經遮罩、案數、註解筆誤)。證據在主控任務 `20261217175147` 之 `agent-out/mg1207-修正報告.md`。

- 2026-11-26 omg492k(wsemi 1.9.79 型別判斷改內部槽判定之下游連動,排程第 492 項批 10;未發布,`src`/`package.json`/`version` 未改):`api-readable` S5 〈標籤僅讀一次〉案於 wsemi 1.9.79 讀 0 次而紅(全庫連動跟跑 5592 綠/1 紅),改寫為 2 案(覆寫標籤之真 `Uint8Array` 標籤存取器讀 0 次、照常寫入、取回位元組相同)並於 S4 加偽造標籤之一般物件被拒 1 案;全套 `npm test`(`quiet-run --lock`)**5595 passing / 0 failing / 0 pending**(11m05s,exit 0);eslint 對 `src/WOrmMongodb.mjs`、`test/api-readable.test.mjs` 0 錯誤;`private-guard` CLEAN。鑑別力(鏡像根植入,不動 `src`):把 wsemi `isu8arr` 退回讀標籤,新案 3 案全紅(讀 1 次/拒收覆寫標籤之真 `Uint8Array`/收下偽造標籤之物件)、舊案綠(讀 1 次)、疊「逐筆檢核重判」則舊案紅(讀 2 次);「重判」變異搭 1.9.79 對 4 檔 3638 案全綠(等價變異,原意②不可觀察);「判定恆 `true`」變異 S4 14 案紅。證據在主控任務 `20261116102625` 之 `agent-out/omg492k-修正報告.md`。
- 已知缺口/待辦(待主控裁示):`src/WOrmMongodb.mjs` `insertGfs` 內一則註解(`u8aOks` 處)仍寫「u8a之標籤僅讀一次, 同修改前」,wsemi 1.9.79 起已不成立(程式行為無誤、`u8aOks` 沿用判定結果屬無觀察差異之寫法);本輪不得改 `src`,待下一次改 `src` 時更正註解(**2026-12-17 mg1207 已更正**)。

- 2026-11-20 第 569 項 omg569(主鍵只認自有可列舉之資料屬性,未發布;`version` 未改):全套 `npm test`(`quiet-run --lock`)**5593 passing / 0 failing / 0 pending**(13m,exit 0;較 oro557d4 之 5185 增 408 案,皆為 `api-pk-own`)。`api-pk-own`(408 案,單檔約 2 分鐘)修前(`git archive HEAD src`)142 紅/266 綠、修後 408 綠;探針 288 格(入口 6 × 形狀 12 × seed 2 × `autoGenPk` 2)修前/修後 120 格不同、168 格相同;變異 22 項(含 M18 雙重)中 20 項轉紅、2 項等價存活(`insertGfs` 兩道防線之一單獨移除);eslint 對 `src/WOrmMongodb.mjs`、`test/api-pk-own.test.mjs` 0 錯誤;`audit-own-pkg` 必修 0、待判讀 0;sonnet 唯讀複審 1 項採納(`setPk` 不查描述子)、測試補強 3 處、規則外既有缺陷 1 項(帳本 R-PKOWN-01 已知限制 4,待主控裁示)(主控任務 `20261120123046` 之 `agent-out/omg569-修正報告.md`、`omg569-evidence/`)。

- 2026-11-20 第 557 項 oro557d4(全族對齊輪 A1~A6,未發布;`version` 未改):全套 `npm test`(`quiet-run --lock`)**5185 passing / 0 failing / 0 pending**(12m22s,exit 0;較 oro557d3 之 4808 增 377 案:`api-readable` 452 → 825、`unit-diagwire` 93 → 97、`api-pk-given` 247 不變)。修前(oro557d3 交件版 `src` + 本輪 3 個測試檔)1169 案 859 綠/310 紅、修後 1169 綠;探針 724 格修前/修後 316 格不同(皆 A3、A4)、408 格相同(A1、A2、A5、A6 與 A4 頂層修前已合)。變異新增 21 項(A3 15、A4 4、`u8a` 標籤 2)、前兩輪 51 項重跑、`diagMutRun` 53 項,共 125 項全轉紅;1 項等價變異預期存活。eslint 對 `src/WOrmMongodb.mjs`、`test/api-readable.test.mjs`、`test/api-pk-given.test.mjs` 0 錯誤(`unit-diagwire` 16、`diagMutRun` 4 為 HEAD 既有);`audit-own-pkg` 必修 0、待判讀 0;sonnet 唯讀複審 1 中(`u8a` 標籤多讀,已修)1 工具(`diagMutRun` 變異失效,已修)3 註解(已修)(主控任務 `20261120043625` 之 `agent-out/oro557d4-修正報告.md`、`oro557d4-evidence/`)。

- 2026-11-20 第 557 項 oro557d3(接續修正,未發布;`version` 未改):全套 `npm test`(`quiet-run --lock`)**4808 passing / 0 failing / 0 pending**(11m52s,exit 0;較 oro557d 之 4726 增 82 案:`api-readable` 372 → 452〔S6 改寫、S7 +2、S8 +29〕、`api-pk-given` 245 → 247)。首次全套 4804 綠/2 紅(`api-pk-given` 原釘住不可讀 `pk` 回 `null`,已改釘 reject)。`api-readable` 修前(oro557d 交件時之 `src`)439 綠/13 紅、修後 452 綠;`api-pk-given` 修前 243 綠/4 紅、修後 247 綠;對 oro557d2 半成品跑新測試 44 紅。變異新增 18 項(`pk` reject 10、存取器 6、`chkOrmStr` 拆出 2)全轉紅,oro557d 既有 33 項重跑全轉紅,0 存活;行為表 350 格修前/修後 4 格不同(皆 `pk`)(主控任務 `20261120043625` 之 `agent-out/oro557d3-修正報告.md`、`oro557d3-evidence/`)。eslint 對 `src/WOrmMongodb.mjs` 與 `test/api-readable.test.mjs` 0 錯誤;`audit-own-pkg` 必修 0、待判讀 0。

- 2026-11-20 第 557 項 oro557d(未發布;`version` 未改):全套 `npm test`(`quiet-run --lock`)**4726 passing / 0 failing / 0 pending**(11m21s,exit 0;較 4354 增 372 案,皆為 `api-readable`)。`api-readable`(372 案,單檔約 50 秒)修前(`git archive HEAD src`)147 紅/225 綠(綠者為對照案)、修後 372 綠;變異 33 項(規則二 25、規則一 8)全轉紅、0 存活;行為表 320 格修前/修後 37 格不同(主控任務 `20261120043625` 之 `agent-out/oro557d-修正報告.md`、`oro557d-evidence/`)。eslint 對 `src/WOrmMongodb.mjs` 與 `test/api-readable.test.mjs` 0 錯誤。獨立複審(sonnet 唯讀)1 中已修、4 低記入帳本已知限制。

- 2026-10-31 第 209 項(未發布;`version` 未改):全套 `npm test`(`quiet-run --lock`)**4109 passing / 0 failing**(4m48s,exit 0;較 mig-mongo 之 4093 增 16 案,皆為 `api-clienterr`)。`api-clienterr` 16 案:driver contract 2、11 函數 standalone 各 1、`insertBulk` replica set 交易路徑 1、變異 2(拿掉上傳/下載串流 `error` 監聽,行程須終止)。探測(非常駐測試,證據在主控證據夾 `agent-out/mongo-evidence/`):11 函數 × standalone/replica set × 每個連線池取用位置之 RST 89+FIN 89+`killAllSessions` 84(序列)+語句進行中 53+`docker restart` 44,共 359 案 0 行程終止;另 1 案(並行時 `killAllSessions` 互擾種子寫入)判為情境互擾。`unit-diagwire` 之 `DISPOSITION` 表因 wsemi 1.9.33 新增 `A11`、`C14`、`U22` 補 n/a 後全綠。
- 2026-10-29 mig-mongo(未發布;發布版本由主控決定):全套 `npm test`(`quiet-run --lock`)**4093 passing / 0 failing / 0 pending**(5m,exit 0)。診斷輸出相關:`unit-diagwire` 93 + `unit-diaglog` 24 + `unit-urlerr` 471 + `api-diaglog` 25(自建 docker 容器)。修前紅(以 `git archive HEAD src` 之舊碼跑新三個單元檔):588 案中 88 紅(其餘為「固定詞彙原樣」等守護案,修前綠屬正常);變異 53 個全數殺死、0 存活、0 未套用。細節與證據見 主控任務 `20261029002013` 之 `agent-out/mig-mongo-修正報告.md`。
- 前一次(2026-10-28 mongo-run01,自寫 `getDiag.mjs` 版):全套 4055 passing。
