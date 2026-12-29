# 規則帳本:診斷輸出與對外錯誤值之遮罩(R-DIAG-01 之細節)

本檔為 R-DIAG-01 之細節(站點全集、盤點指令、測試、變異、已知限制);規格來源、宣告與規則句 1~6 見 `sgud/rule/rulebook_misc.md` 之 R-DIAG-01 節。

**站點全集與處置**(函數名為準;`Grep` 重跑見盤點指令)

| # | 站點 | 值之來源 | 處置 |
|---|---|---|---|
| S1 | 11 個公開函數之批次 `catch`:`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`、`insertGfs`、`selectByPkGfs`(`else` 分支;`ENOENT` 判定用原值)、`delGfs`、`delAllGfs` | 驅動、後端、使用端存取器(外來);`procPk`/`procDocs`/`cvFind` 之固定詞彙(自身) | `res = outErr(err)`:外來→`diag.err`、自身→原樣(`error` 事件與 `Promise.reject` 同一值) |
| S2 | 逐筆 `err`:`saveOne` catch、`del` 逐筆 catch、`delGfs` 逐筆 catch | 驅動(外來) | `err: outMsg(err)` → `diag.mask`;`error` 事件之訊息為同一字串 |
| S2' | 逐筆 `err: msgBad`/`msgBads[k]`(`saveOne` 不合格早退、`del`、`delGfs`) | 本套件固定詞彙 | 原樣(刻意不包) |
| S3 | `finally` 內 `closeClient`(11 處) | 驅動(外來) | 2026-12-24 起**不對外拋出**,只經 `diag('client end failed', …, 'log')`(R-CLOSE-01);原為 `diag.err` 遮罩後拋出而取代操作之結果 |
| S4 | `cloneData`(`insert`、`insertBulk`、`save`、`del`,`try` 之外) | 使用端輸入之存取器/Proxy(外來) | 2026-11-20 oro557d4(第 557 項 A3)起**不再轉出外來值、不經 `diag.err`**:複製處拋錯者回 `null`,呼叫端 `rejectUnreadable` 走固定詞彙 `invalid data: must be a readable value` + `error` 事件恰一次(數據參數 `null`,R-READABLE-01 規則句 10);原為 `diag.err` 遮罩後轉出且不發 `error` 事件。原型上之存取器於複製後不執行(R-OWNDATA-01) |
| S5 | `genClient()`(11 呼叫點,皆在 `try` 內) | 驅動解析連線字串(外來) | 經 S1;樣式 `mongoHostEcho` 遮回顯之主機位址項 |
| S6 | 內部轉手:`_writeGfs` 與 `selectByPkGfs` 之 `pm.reject(err)`(各 1 處)、`_uploadGfs` 與 `_insertByTx` 之 `throw err`、`_insertByUndo` 與 `undoAndThrow` 之 `throw errIns`、`_findGfs` 之 `Promise.reject(res)` | 驅動 | 不遮(原值供 `isDupIdx`、`isDupCode`、`ENOENT` 判定與 `delGfs` 逐筆使用),由接住處之 S1/S2 遮罩後才對外 |
| S7 | 建構期 `throw new Error('invalid opt.<名>: …')` | 本套件固定詞彙 | 原樣(不包) |
| S8 | `emitChange`/`emitError` 交給 `evEmit` 之 `funError` → `diag(…, 'log')`(2 處),同步拋錯與回傳之 promise 被拒絕各一次(R-EVSEND-01) | 使用端訂閱函數(外來) | 經 `getDiag`(預設只輸出標籤與摘要) |
| S8' | `closeClient`、`undoAndThrow` 之 catch → `diag(…, 'log')`(2 處,2026-12-24) | 驅動(外來) | 同上;`undoAndThrow` 另拋固定詞彙(不遮),其 `cause` 經 `outErr` 遮罩(R-ATOMIC-01 規則句 7) |
| S9 | `console`/`process.stdout|stderr`/`emitWarning`(src) | — | 0 處(除 wsemi 內之 `getDiag`) |
| S10 | 驅動自身日誌(`MONGODB_LOG_*`、`mongodbLogPath`)與 `process.emitWarning` | 驅動 | 預設關閉,環境變數明示開啟,不經本套件出口;README 載明(不改) |

**盤點指令**(重跑;結果須與上表一致;皆由 `test/unit-diagwire.test.mjs`「站點盤點」案鎖定)

- `Grep "res = outErr\(err\)" src/` → 11 處;`Grep "res = err\b" src/` → 1 處(`_findGfs` 內)。
- `Grep "err: outMsg\(err\)" src/` → 3 處;`Grep "err: getErrMsg\(" src/` → 0 處。
- `Grep "await closeClient\(client, '|client\.close\(\)" src/` → 11 處(各帶自己之操作別)與 1 處(`closeClient` 內);`Grep "data = cloneData\(data(, true)?\)|copyRows\(|cloneDeep\(" src/WOrmMongodb.mjs` → 4 處、1 處(`cloneData` 內)與 1 處(`emitChange`,註解不計);複製本身在 `src/copyRows.mjs` 與 `src/cloneRows.mjs`(R-OWNDATA-01、R-ROWUNIT-01)。
- `Grep "cvOrmFind\(|find = cvFind\(find\)" src/` → 1 處與 4 處;`Grep "throw ownErr\(|new Error\(" src/`(去註解)→ 5 處與 3 處(建構期 throw 2〔`throwUnreadable`、url/db/cl〕、`ownErr` 內)。
- `Grep "new MongoClient\(|client = genClient\(\)" src/` → 1 處與 11 處;`Grep "\bdiag\(" src/` → 4 處且皆 `'log'` 結尾(標籤 `change handler threw`、`error handler threw`、`client end failed`、`undo partial insert failed`)。
- `Grep "console\.|process\.(stdout|stderr)|emitWarning" src/` → 0 處(`src/` 之 5 檔皆然;只有 `WOrmMongodb.mjs` 使用診斷出口);驅動端:`Grep "emitWarning|process\.(stdout|stderr)|console\." node_modules/mongodb/lib`(見 `sgud/exp/experience.md`)。

**對應測試**(`npm test` 即全跑;單檔:`npx mocha test/unit-diagwire.test.mjs --timeout 60000`)

| 測試檔 | 內容 |
|---|---|
| `test/unit-diagwire.test.mjs`(不連線,假驅動 `test/tools/fakeMongo.mjs`) | **接線測試**:①wsemi 共用語料(`wsemi/src/_diagCases.mjs`)wire 子集(wsemi 1.9.116 時 24 案;R28〔錯誤持有共用之連線資源:agent、socket、http2 Session、undici 分派器,副本內為 `[Object]`,不含憑證亦為副本〕適用:`detail+reject` 加接線版,於 11 函數之接縫與 ctor 斷言語料期望)之處置表(`DISPOSITION`,語料新增 wire 案時「分類完整」案轉紅)× 真實呼叫點:`error`/`change` 兩站之 `funLog` detail、11 函數 × 驅動接縫外來值之 reject(語料 10 案 `detail+reject`,含 R28)、C01/O01/O15/R01/R02/R04/R11/R12 之接線版;②固定詞彙原樣:本套件自身之固定詞彙錯誤全集 12 型(整批 reject 與逐筆 err、`error` 事件)× 9 個為其子字串之密碼,與對照組(密碼非子字串)逐項相同;③S2(save、del、delGfs 逐筆,含字串值與無憑證)、S3(11 函數關閉連線失敗:不改結果,細節經遮罩)、S7(`insert`、`insertBulk` 清除失敗:固定詞彙不遮、`cause` 與細節遮罩)、S4(4 函數 cloneDeep 存取器)、S5(11 函數 `new MongoClient` 拋錯);④站點盤點(原始碼掃描) |
| `test/unit-diaglog.test.mjs`(不連線) | 單一出口掃描(無 `console`、無 `src/getDiag.mjs`、無內建模組);11 函數 × `error` 訂閱函數拋錯、`change` 站點(皆 `console.log`,stdout)、非 Error 值、`logDetail`/`funLog` 與選項型別/getter/快照、診斷輸出不使操作之 reject 變例外、`funLog` 回傳 reject 之 promise |
| `test/unit-urlerr.test.mjs`(不連線;三組,依驅動 7.9.1 之行為調適,見〈驅動版本與回顯〉) | ①**真驅動不回顯形態**:35 種連線字串形態 × 11 函數(驅動 7.9.1 之原錯誤不含憑證):reject 與驅動原錯誤同類別(原型相同)、訊息逐字相同、message/stack/cause/inspect 無憑證、`error` 事件 payload;各形態另有「驅動原錯誤不含憑證」之基準案(驅動日後再度回顯即轉紅,提示改列第②組);②**真驅動仍回顯形態**:8 種整數值形態(憑證為整數或負整數置於 `maxPoolSize`/`heartbeatFrequencyMS`/`family`;一般設定值、單獨帳號、合法整數之不得遮罩案)× 11 函數:驅動原錯誤確實含該片段、本套件輸出之憑證遮為 `***`、非憑證原樣;③**替身驅動重現 7.9.0 之回顯形態**:27 種形態(7.9.0 與 7.9.1 原訊息不同者) × 11 函數(經 `fakeMongo` 之 `ctor` 接縫注入 `test/tools/urlerrLegacy.mjs` 產生之錯誤:類別取自驅動、訊息含回顯片段、`cause.input` 含回顯字串):遮罩後訊息逐字等於預期、各回顯片段不得出現;另:建構函式固定詞彙;非字串 url(含 `String` 包裝物件)於建構時拒絕而不含連線字串之片段(R-STOREOPT-01);固定詞彙(find 白名單外)原樣;spy 驗 `MongoClient` 仍以原 url 建立;子行程未捕獲 reject 之 stderr(第②組之遮罩案以真驅動、第③組之遮罩案以替身驅動〔`urlerrWorker.mjs` 之環境變數 `LEGACY`〕) |
| `test/api-diaglog.test.mjs`(自建 docker 容器) | 8 個會發 `change` 之函數 + `error` 站點之預設輸出;`logDetail`(label 加遮罩副本);`funLog`;選項型別/快照;回傳契約對照 HEAD golden;驅動執行期連線錯誤不含帳密 |
| `test/tools/fakeMongo.mjs`、`diagScenario.mjs`、`diagGoldenGen.mjs`、`diagGolden.json`、`urlerrWorker.mjs`、`urlerrLegacy.mjs` | 假驅動(`ctor`/`connect`/`db`/`close`/`col` 接縫注入外來值)、共用情境、golden 產生器、golden(HEAD 產生)、子行程腳本(環境變數 `LEGACY` 有給時改以替身驅動)、替身驅動之錯誤產生器(重現驅動 7.9.0 之回顯形態) |

**變異**(須轉紅;於 `./tmp/diagmut/work/<名>/` 之複本執行,不動 `src/`;執行器 `test/tools/diagMutRun.mjs`〔入庫〕,以主控之安靜執行器加 `--lock` 包:`quiet-run --lock --name <名> -- node test/tools/diagMutRun.mjs [名稱子字串…]`,離開碼 0 表全數殺死;環境變數 `DIAGMUT_TESTS=<測試檔名,逗號分隔>` 只跑所列之檔,用於判定某變異是否被該檔〔而非另兩檔〕殺死;用法見 `sgud/exp/experience.md`):漏包批次 catch(11 函數各一)、誤包固定詞彙(`outErr` 恆包、`ownErr` 不登記、`cvFind` 不登記、4 處 `ownErr` 退回裸 `new Error`、4 處 `cvFind` 退回 `cvOrmFind`)、逐筆 err 未遮(`outMsg` 不遮、3 站各退回 `getErrMsg`)、`closeClient`/`cloneData` 不遮與 11+4 站旁路、宣告退化(秘密為空、無 `patterns`/`codes`/`safeKeys`、`opt` 未傳)、level 改 `'error'`、摘要移除、自寫遮罩。結果見 mig-mongo 報告與 `sgud/exp/experience.md`;最近一次 2026-12-24,63 項全數殺死。

**驅動版本與回顯**(2026-11-27,第 679 項:驅動 `mongodb` 7.9.0 → 7.9.1,`package.json` 範圍 `^7.9.1`;防護不拆,測試依驅動新行為調適)

- **7.9.1 之行為變化**(對 `npm pack mongodb@7.9.0` 解包之驅動與 `node_modules/mongodb` 7.9.1 各實跑 `new MongoClient(url)`,先以 35 種連線字串形態比對兩版(7.9.0 有 18 種含憑證片段),再以 20 種選項值形態探 7.9.1 仍回顯者;7.9.1 之 35 種形態**全數**不含任何憑證片段,選項值形態中僅整數值仍被回顯):

| 形態 | 驅動 7.9.0(回顯) | 驅動 7.9.1 |
|---|---|---|
| 主機位址項解析失敗(缺 `@` 主機、反向書寫、`host:abc`、多主機之一、IPv6 括號不成對、`:99999`;`MongoRuntimeError`) | `Unable to parse <主機位址項> with URL`,`cause.input` = `iLoveJS://<項>` | 固定 `Unable to parse host with URL`,`cause.input` 已移除(`cause` 仍為 `TypeError: Invalid URL`) |
| 非整數之選項值(`maxPoolSize=<憑證>` 等;`MongoParseError`) | `Expected X to be stringified int value, got: <值>` | `Expected X to be stringified int value`(不帶值) |
| 帳號段含 `/` 等未編碼字元 | `Username contains unescaped characters <帳號>` | 固定 `Username contains unescaped characters` |
| 無 `=` 之參數、未知參數 | `URI option "<整段參數>" cannot be specified with no value`(`MongoAPIError`,整段回顯) | 未知參數先檢核:`connection string contains unsupported options, at position: N`(`MongoParseError`,只報位置);已知選項無值:`URI option "<驅動自有名稱>" …` |
| 重複參數、`authMechanism`、`compressors`、`srvAllowedHostsSuffix`、`readConcern`/`writeConcern`/`pkFactory` 值 | 回顯值或參數名 | 不帶值、改用驅動自有名稱 |
| **整數值**(`maxPoolSize`、`heartbeatFrequencyMS` 等負值:`X can only be a positive int value, got: <整數>`;`family`:`Option 'family' must be 4 or 6 got <整數>.`) | 回顯 | **仍回顯**(7.9.1 之 `got:` 改為剖析後之整數,非原字串) |
| 固定訊息(密碼含未編碼之 `@`/`/`、`%` 不合法、`srv` 帶 port、scheme 錯、空主機、`mongodb://`) | 固定 | 不變 |

- **規則(防護層不拆)**:`outErr`/`diag.err`、`getDiagSecrets({ urls: [url] })`、樣式 `mongoHostEcho` 全數保留(`src/` 未改);驅動不再回顯 ≠ 本套件可不遮罩:其他形態(上表末列之整數憑證)、日後驅動版本、他驅動路徑仍可能回顯。
- **測試之三組基準**(`unit-urlerr`):①真驅動 7.9.1 不回顯形態以「本套件輸出與驅動原錯誤逐字相同、任何可見文字不含憑證」為準(含不得過度遮罩案),各形態之「驅動原錯誤不含憑證」基準案於驅動再度回顯時轉紅(須改列第②組並補期望);②真驅動仍回顯形態以整數值憑證為準(基準案斷言驅動原錯誤確實含該整數);③7.9.0 之回顯形態以**替身驅動**重現(`urlerrLegacy.mjs`,訊息與 `cause.input` 取自 7.9.0 實跑,類別取自驅動匯出),使 `mongoHostEcho` 樣式與非整數之各回顯形態仍有鑑別力(缺此組則 `no-patterns` 變異不再被 `unit-urlerr` 殺死)。**驅動再升版時**:先對新版驅動逐形態實跑 `new MongoClient(url)`(列 `message`、`cause`、`cause.input`,並比對兩版訊息之差異),再決定各形態屬哪一組;各形態之舊版訊息可以 `npm pack mongodb@<舊版>` 解包後對照。
- **變異證明**(拿掉本套件遮罩,`DIAGMUT_TESTS=unit-urlerr.test.mjs`):見 `sgud/exp/experience.md`〈驅動 7.9.1 調適(第 679 項)〉。

**已知限制**

1. wsemi 之已知限制(dspec §5):載入前已掛同名 `Error.prepareStackTrace` hook、私有欄位無法複製、Node < 20.16 或瀏覽器無 `util.types` 時 Proxy 不可偵測、reject 清單之短密碼(< 4 字元)不遮、未走訪之捨棄子樹內之 rejected Promise 不標記等;驅動自身日誌與 `process.emitWarning` 不經出口(S10)。
2. 第三方原生層直接寫 stderr 者不在 JS 層可攔範圍(本套件無此類相依)。
3. **摘要 `errType` 對驅動錯誤恆為 `Error`**(`MongoServerError`、`MongoNetworkError` 等不在 wsemi 內建類別名,本套件未宣告 `types`):摘要用於「訂閱函數拋出之值」與(2026-12-24 起)關閉連線失敗、清除失敗之驅動錯誤,後二者以標籤與 `errCode` 分辨原因;若需列驅動類別名,於 `cfg.types` 宣告(待裁示,不影響遮罩)。`errCode` 對 `MongoServerError` 之整數 `code`(`11000`、`13`、`18`、`59` 等)依 `mongoServer` 集合收錄,集合外(如 `40324`、`73`)不收。
4. **P8(`getDiagBriefErr` 是否另讀 `codeName`)結論:不需要**。2026-10-29 以真驅動(mongodb 7.5.0、`mongo:8` 容器)24 種錯誤形態實測:`MongoServerError` 與 `MongoBulkWriteError` 之 `code` 恆為**整數**(`codeName` 為字串且僅部分錯誤帶自有資料屬性),`mongoServer` 集合內之 `codeName` 字串從不命中(`code` 非字串);凡 `codeName` 在集合內者其整數 `code` 亦在集合內(0 例僅 `codeName` 命中),集合外者(`40324`/`Location40324`、`73`/`InvalidNamespace`)兩者皆不在;網路類錯誤(`MongoServerSelectionError`、`MongoNetworkError`)無 `code`。證據:主控任務 `20261029002013` 之 `agent-out/mig-mongo-p8-證據.json`(逐項 `code`/`codeName`/摘要)。
5. 單獨帳號於對外錯誤值不遮(D3/Q3):如查詢參數 `proxyUsername` 之值被驅動回顯時原樣(修改前遮罩);`帳號:密碼` 並列形式與 `proxyPassword` 之值照遮。`/` 分段:`CORP/帳號` 遮為 `***/***`。
6. 含憑證之對外錯誤為**同類別之副本**(非同一物件,非原地改寫);不含憑證者為原物件。下游若以錯誤物件之身分比較(`===`)含憑證之 reject,身分不同。
