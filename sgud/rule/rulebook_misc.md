# 規則帳本:建構子、錯誤訊息、診斷輸出之宣告、連線中斷

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.

## R-OPTPURE-01 建構子不改寫呼叫端傳入之 `opt`;R-ISSTR-01 字串判定用 wsemi `isstr`;R-ERRMSG-01 錯誤訊息用 wsemi `getErrorMessage`;R-INSERTIDX-01 `writeErrors` 之索引用 wsemi `iseint`(2026-12-17,run mg1207;2026-12-15 全庫審計 MG1、MG3、MG4、MG5)

**規則句**

1. **R-OPTPURE-01**:建構子對呼叫端傳入之 `opt` 只讀不寫(含新增、改寫、刪除鍵與 `defineProperty`)。`url`、`db`、`cl` 之預設值(`mongodb://127.0.0.1:27017`、`worm`、`test`)只存於建構子內之區域變數 `url`/`db`/`cl`,其後一律讀該變數(「檢查之值即使用之值」,同 R-ORMSTR-01)。故:`Object.freeze({})`、封存(`seal`)、不可擴充(`preventExtensions`)、唯讀屬性、僅有 getter 之存取器、無 `set`/`defineProperty`/`deleteProperty` 陷阱之 `Proxy` 皆可建構;同一個 `opt` 可建構多個實例;建構後 `opt` 之鍵與值逐位同建構前;建構失敗(`autoGenPk`、`url`、`db`、`cl` 不可讀或含孤立代理字元)時 `opt` 亦未被寫入。未給(`undefined`、`null`)者取預設值,**預設值不變**;給了而無效者與 `opt` 為原始值者拒絕,`opt` 為 `null` 者同未給(R-STOREOPT-01,2026-12-27;原為假值一律取預設、`null` 與原始值拋原生 `TypeError`)。
2. **R-ISSTR-01**:判定「值是否為原始字串」一律用 wsemi `isstr`(`typeof v === 'string'`,1.9.116 原始碼;`''` 收、`String` 包裝物件與偽造 `Symbol.toStringTag` 之物件不收、永不拋錯),不再手寫 `typeof`。站點全集 3 處:`insertGfs` 與 `delGfs` 之 `id` 探針(`!isstr(id)`)、`isDupIdx` 之錯誤訊息(2026-12-24);建構之 url/db/cl 檢核與 `optClient` 之 `url` 於 2026-12-27 移除,改由 `chkStoreOpt.mjs` 判定(R-STOREOPT-01)。語意與原 `typeof` 逐值相同,故行為不變(測試為逐值對照,修前後皆綠)。
3. **R-ERRMSG-01**:自外來錯誤值取得訊息文字一律用 wsemi `getErrorMessage`(永不拋錯,恆回字串);原自寫之 `get(err, 'message')` + `isestr` + `String(err)` 於無原型物件(`Object.create(null)`)、`toString` 拋錯之物件上 `String(err)` 會拋 `TypeError`。**空訊息補固定詞彙 `unknown error`**(`getErrMsg(err)` 為包裝:`getErrorMessage(err)` 回 `''` 時回 `unknown error`;函式名保留,因 `unit-diagwire` 之原始碼掃描、`diagMutRun` 之變異與 `api-readable` 之盤點皆以名稱為錨):`ok:0` 之逐筆 `err`(`save`、`del`、`delGfs`)與 `error` 事件之訊息參數不得為空字串;同級套件(w-orm-level、w-orm-lowdb、w-orm-postgresql)用同一詞彙。拋出之值的**非空訊息**仍經 `diag.mask`(`outMsg`)遮除憑證;**補上之固定詞彙 `unknown error` 為本套件自身之詞彙,不經遮罩**(`outMsg` 先取 `getErrorMessage(err)`,為 `''` 者直接回 `msgUnknown`,否則才 `diag.mask`;不得寫成 `diag.mask(getErrMsg(err))`:對固定字串挖空會讓缺口反推短密碼,如密碼恰為 `error` 時逐筆 `err` 變成 `unknown ***`、密碼為 `unknown error` 時變成 `***`,且與整批 `error` 事件〔`emitError` 本即不經遮罩〕不一致;2026-12-17 外審 mg1207 第 1 則,已修)。`emitError` 之 try/catch 保留,但 `getErrMsg` 不再拋錯,故不再有「事件靜默丟失並記 `error handler threw`」之路徑。
4. **R-INSERTIDX-01**:`insert` 於無交易之路徑(`_insertByUndo`)自驅動之 `writeErrors` 取得「該批第幾筆失敗」之索引,以 wsemi `iseint(k, { use: 'index' })` 判定(0 收;小數、負數、`Infinity`、BigInt、`4294967295` 以上、十六進位字串、包裝物件、非數字字串不收),**以轉換值記錄**(`Number(k)`;`iseint` 之契約為先判定再用 `Number(v)`;2026-12-24 起無效者記為 `null`:主鍵已存在者照舊略過且不標記任何列,其他重複鍵錯誤無從以主鍵查證而依失敗處理),故 `' 1 '`、`'1.0'`、`'01'` 與 `1` 等價記到第 1 筆。原 `isnum(k)` 讓小數、負數、`Infinity`、數字字串原樣成為 `kpSkip` 之鍵(可觀察之後果:數字字串被記成不同之鍵而遺漏該筆;無效鍵為不可見之髒資料)。

**站點全集與盤點指令**(2026-12-17 實跑,以 Grep 工具對 `src/WOrmMongodb.mjs`)

| 規則 | 指令 | 預期 | 實跑(修前 HEAD → 修後) |
|---|---|---|---|
| R-OPTPURE-01 | `^[^*/]*\bopt(\.\w+\|\[[^\]]+\])\s*=[^=]`(程式碼中對 `opt` 之屬性賦值) | 0 | 3 → 0 |
| R-OPTPURE-01 | `\bopt\.(url\|db\|cl)\b` | 只命中 JSDoc 與註解 | 8 處,皆 JSDoc/註解 |
| R-ISSTR-01 | `\bisstr\(`;`typeof \w+ [!=]== 'string'` | 3;0(2026-12-27 起,原 5;0) | 修前 `typeof` 3 處(建構 `v`、`insertGfs` 與 `delGfs` 之 `id`)→ `isstr(` 3 處(行 146、1881、2198)、`typeof … 'string'` 0 |
| R-ERRMSG-01 | `\bgetErrorMessage\(`;`String\(err\)`;`getErrMsg\(`;`\bmsgUnknown\b`;`diag\.mask\(` | 2;0;定義 1 + 呼叫 1(`emitError`);4(註解 1 + 定義 1 + 回傳 2);2(註解 1 + `outMsg` 內 1,其引數為已排除空訊息之 `msg`) | 2026-12-17 實跑依序 2(`outMsg` 行 218、`getErrMsg` 行 308);0;定義 1(行 307)+ `emitError` 1(行 352);4(行 170 註解、171、220、310);2(行 216 註解、行 222) |
| R-INSERTIDX-01 | `\biseint\(`;`\bisnum\(` | 2(`_insertByUndo`;另 1 為 `readMs`,R-TIMEOUT-01);0 | 修後 1(行 994);0(`import` 亦已移除) |

**對應測試**(皆為 `unit-`,不起容器,偽驅動為 `test/tools/fakeMongo.mjs` 之 `build`/`buildRaw`/`run`)

- `test/unit-ctoropt.test.mjs` 68 案(`mocha --grep` 實數:`MG1: constructor does not rewrite` 32 案 = R-OPTPURE-01、`MG3: isstr parity` 36 案 = R-ISSTR-01):R-OPTPURE-01(32 案,其中修前紅 22、修前綠 10〔原始值 `opt` 之 `TypeError` 對照 7 等〕:`{}`、假值、部分給定、三者皆給、凍結/封存/不可擴充、唯讀屬性、無 setter 之存取器、無寫入陷阱之 `Proxy`、函式作 `opt`、同一 `opt` 建兩個實例、建構後改 `opt` 不影響實例、建構失敗後 `opt` 維持原狀〔關閉原 V9 缺口〕、`url`/`db`/`cl`/`autoGenPk` 各讀恰一次〔dspec 〈輸入參數之檢測機制〉V11;修前 `url`/`db`/`cl` 各讀兩次〕、`null`/`5`/`''`/`'abc'`/`true`/`Symbol`/`1n` 仍拋 `TypeError`)與 R-ISSTR-01(36 案,修前亦全綠;逐值對照:url/db/cl 之原始字串、孤立代理字元、NUL、`String` 包裝物件、偽造標籤之物件、非字串、已撤銷之 `Proxy`;`insertGfs`/`delGfs` 之 `id` 探針對已撤銷之 `Proxy`、包裝物件、偽造標籤、`5`、`true`、`{}`、`[]`;**有效原始字串之 `id` 不進可讀性探針**〔於 `String.prototype[Symbol.toStringTag]` 暫設計數存取器,有效字串 `id` 讀 0 次、`String` 包裝物件 `id` 讀 ≥1 次作對照組,`insertGfs`、`delGfs` 各 2 案;另「不合格之原始字串 `id`」〔含 NUL、孤立代理字元,`delGfs` 另含空字串〕經 `chkPk` 拒絕而不探針 5 案,因 `delGfs` 之探針在 `chkPk` 失敗分支內、有效字串不進該分支;補殺 mutcheck 之 M048、M064〕)。
- `test/unit-faultvalue.test.mjs` 94 案(`mocha --grep` 實數:`MG4: error message` 67 案 = R-ERRMSG-01、`MG5: writeErrors` 27 案 = R-INSERTIDX-01):R-ERRMSG-01(67 案;`save` 之 `updateOne`、`del` 之 `deleteOne` 逐筆拋 非空訊息〔原樣〕、無原型物件、數字訊息、`toString` 拋錯、`message` getter 拋錯〔皆得非空字串、`ok:0`、`error` 事件恰一次、不外洩內部詞彙〕,空訊息六種〔`new Error('')`、`undefined`、`null`、`''`、`{message:''}`、`NaN`〕得 `unknown error`;批次層 `insert` 之 `connect` 拋各種值:`error` 事件恰一次、訊息為字串、`funLog` 無 `error handler threw`;**固定詞彙不經遮罩 33 案**〔外審 mg1207 第 1 則:`url` 之密碼為 `error`、`unknown`、`unknown error` 三種,`save`/`del` 各以 `new Error('')`、`undefined`、`null`、`''` 拋出,`err` 與 `error` 事件皆須恰為 `unknown error`〔不得為 `unknown ***`、`***`〕24 案;`save`/`del` 之非空訊息 `auth <密碼> failed` 仍遮為 `auth *** failed` 6 案;整批 `insert` 之 `connect` 拋空訊息,`error` 事件為 `unknown error` 3 案〕)與 R-INSERTIDX-01(27 案;`returnList:true` 加驅動回 `writeErrors`:有效索引 0、1、2 與巢狀 `err.index`、數字字串 `' 1 '`/`'1.0'`/`'01'` 記到第 1 筆、超出範圍之 3 與 99 無影響、無效值批次〔1.5、0.5、-1、`Infinity`、4294967295、`'abc'`、`'1.5'`、`'0x1'`、`''`、`null`、`undefined`、`true`、`[1]`、`{}`、`NaN`、`1n`〕不被記錄、以 `Object.prototype` 上之暫設 setter 為哨兵斷言無效鍵從未被寫入 `kpSkip`,`finally` 移除)。
- 既有釘住不動且仍綠:`unit-diagwire`(`err: outMsg(err)` ×3、`err: getErrMsg(` ×0、`new Error(` ×3)、`unit-diaglog`、`unit-urlerr`、`api-readable`(`chkReadable(` 11 處、`null`/`5`/`''` 之 `TypeError`)。
- 單檔執行:`npx mocha --no-parallel test/unit-ctoropt.test.mjs test/unit-faultvalue.test.mjs --timeout 180000`(約 5 秒)。

**修前紅/修後綠**(修前 = `git archive HEAD src test/tools test/unit-diagwire.test.mjs` 之舊碼 + 本輪新增之 2 個測試檔與 `fakeMongo.mjs`,置於複本目錄跑):`unit-ctoropt` 68 案 22 紅 46 綠(紅全為 R-OPTPURE-01;綠者為 R-ISSTR-01 逐值對照〔含有效字串與不合格字串 `id` 不探針 9 案,`isstr` 與 `typeof` 逐值相同故修前亦綠,其鑑別力由 mutcheck 之 M048、M064 證〕與原始值 `opt` 之 `TypeError` 對照,修前綠為設計);`unit-faultvalue` 94 案 56 紅 38 綠(紅:R-ERRMSG-01 52〔原 34 案中 25 + 固定詞彙不經遮罩 33 案中 27〕、R-INSERTIDX-01 4;綠者為非空訊息原樣、批次層字串訊息、非空訊息之密碼遮罩與有效索引對照);兩檔合計 162 案修前 78 紅 84 綠,修後全綠;5 個單元檔(上列 2 個 + `unit-diagwire`、`unit-diaglog`、`unit-urlerr`)1208 綠;全套 `npm test` 6211 passing / 0 failing(2026-12-17)。(修前複本之 `src` 改取 `git show HEAD:src/WOrmMongodb.mjs`〔LF〕,首輪之 `git archive` 複本為 CRLF,與 HEAD 逐字相同僅換行不同;兩者之紅燈數相同。)

**已知限制**

1. R-INSERTIDX-01 之「小數、負數」索引**無法經由輸出觀察**:`kpSkip` 只於整數索引被讀取(`map(data)` 之 `k`),無效鍵為寫入而不讀之髒資料;故可觀察之紅燈為數字字串(轉換值)與 `Object.prototype` 哨兵,不可虛構「回傳值不同」之案。
2. R-ISSTR-01 因 `isstr` 與 `typeof` 逐值相同,無「修前紅」之案,以對照案證等價,並以 `Grep` 盤點(`typeof … 'string'` 0 處)釘住「不再手寫」。
3. 空訊息詞彙 `unknown error` 屬行為變更(見〈破壞性變更紀錄〉7)。該詞彙**不經 `diag.mask`**:`outMsg` 對空訊息直接回 `msgUnknown`(外審 mg1207 第 1 則修前,逐筆 `err` 曾對補上之詞彙再遮罩,密碼恰含其字樣時變成 `unknown ***`);非空訊息仍遮。本套件不得把補上之詞彙交給 `diag.mask`,以測試之 33 案釘住。

**變異**(主控之 mutcheck 對本輪改動行〔建構段、`readKey`、`outMsg`、`getErrMsg`、`writeErrors` 索引、2 處 `id` 探針〕,測試檔為上列 5 個單元檔)。**終版 `src`(含外審 #1 之 `outMsg` 修正)**:首跑 `killed 67/73 survived 0 timeout 6`(較外審前多出之 6 個變異在 `outMsg` 行 218~222,全被殺;逾時 6:M001、M003~M006、M061,變異使測試懸置);逾時以 `--rerun --status timeout --test-timeout 8000 --bail` 重跑 `killed 6/6`(基準 1208 passing);**合計 73/73 被殺、0 存活、0 等價**,跑後 `src` 與 mutcheck 備份之原檔 `cmp` 相同。**外審前之版本**(補案過程之紀錄):首跑 `killed 60/67 survived 2 timeout 5`;存活 2(M048、M064:`isstr(id)` 之引數換成 `undefined` 使有效/不合格之原始字串 `id` 多做一次無害之探針,輸出不變,**只能由「探針讀 `String.prototype` 之標籤」觀察**)以 `unit-ctoropt` 補案殺死;逾時 5(M001、M003~M006:變異使測試懸置)以 `--test-timeout 8000 --bail` 重跑轉為被殺;補案與重跑後 67/67 被殺、0 存活、0 等價。`delGfs` 之探針在 `chkPk` 失敗分支內,故殺 M064 須用不合格之原始字串 `id`(有效字串不進該分支)。

## R-DIAG-01 診斷輸出與對外錯誤值之遮罩(依 dspec〈診斷輸出與遮罩〉;2026-10-29 mig-mongo 遷移至 wsemi 共用模組)

**規格與單一擁有者**:跨套件規格為主控規格〈診斷輸出與遮罩〉(dspec)(原則 D1~D5、裁定 Q1~Q4 與 P1~P9;設計 `dnow\20261029002013\agent-out\diag-run01-設計.md` §6);遮罩、摘要、診斷出口之實作與形態規則由 **wsemi** 擁有(`getDiag`、`getDiagSecrets`、`maskDiagText`、`maskDiagCopy`、`maskDiagErr`、`maskDiagUrl`、`getDiagBriefErr`、`genDiagFunLog`;wsemi 之規則帳本 `sgud/rule/rulebook_diag.md` R-DIAG-01 為準,各函數 JSDoc 為用法之準)。本套件**只宣告**秘密來源、代碼集合、具名樣式、`safeKeys` 與呼叫點,**不得另寫等價遮罩**(D1);mongo-run01(2026-10-28)自寫之 `src/getDiag.mjs` 已刪。

**本套件之宣告與規則句**

1. **宣告**(`src/WOrmMongodb.mjs` 建構段,唯一一處):`getDiag(opt, { secrets: getDiagSecrets({ urls: [url] }), codes: ['mongoServer'], patterns: ['mongoHostEcho'], safeKeys: ['mode'] })`。選項(`opt.logDetail` 僅 `=== true`、`opt.funLog` 僅函數)由 `getDiag` 於建構時取快照,其後改動 `opt` 不影響實例;秘密由建構時之 `url` 導出(wsemi 已處理連線字串之複合認證參數、寬鬆百分比解碼、無 `@` 之反向筆誤等)。不宣告 `types`、`nested`、`paths`、`values`(見已知限制 3)。
2. **外來值之 catch 站點包 `diag.err`;套件自身以固定詞彙組成之 reject 不包**(D3、設計 §6.5-1,固定字串被挖空即可反推短密碼)。實作:`ours`(WeakSet)登記本套件自身之錯誤——`ownErr(msg, cause)`(`procPk`、`procDocs`、`undoAndThrow`、`insertGfs` 共 5 處 throw;另 `mkReadErr` 內 1 處,R-READABLE-01;`cause` 只有 `undoAndThrow` 給,須先經 `outErr` 遮罩)與 `cvFind`(`cvOrmFind` 之接縫,其 `invalid find: …` 為固定詞彙,使用端存取器拋錯亦被其轉為固定詞彙);`outErr(err)` = `ours.has(err) ? err : diag.err(markTimeout(err))`(補逾時代碼,R-TIMEOUT-01),各函數批次 `catch` 以 `res = outErr(err)` 取得對外之值(reject 與 `error` 事件之訊息同源)。建構期之 `invalid opt.<名>` throw 為固定詞彙,不包。
3. **逐筆 `err` 於建立時 `diag.mask`**:`save`/`del`/`delGfs` 逐筆失敗(驅動呼叫之外來值)以 `outMsg(err)`:取 `getErrorMessage(err)`,空訊息者回固定詞彙 `unknown error`(`msgUnknown`,**不遮罩**),其餘 `diag.mask(msg)`(2026-12-17 起;原式 `diag.mask(getErrMsg(err))` 會把補上之固定詞彙再遮罩,見 R-ERRMSG-01);本套件自身之逐筆 `err: msgBad`(`invalid id: …`、`invalid data: …`)原樣。
4. **其餘外來值接縫**:`closeClient`(`finally` 內關閉連線;2026-12-24 起驅動拋錯不再對外拋出,只交診斷輸出,R-CLOSE-01)、`cloneData`(`insert`/`insertBulk`/`save`/`del` 於 `try` 之外複製使用端輸入;**2026-11-20 oro557d4 起**複製處拋錯者〔存取器與 Proxy 陷阱拋出之外來值〕不再轉出、不經 `diag.err`,一律回 `null` 並由呼叫端 `rejectUnreadable` 走固定詞彙 `invalid data: must be a readable value` + `error` 事件恰一次〔R-READABLE-01 規則句 10〕;複製**之後**才讀取之外來值〔原型上之存取器〕仍於批次 `catch` 經 `outErr` 遮罩)、`genClient`(`new MongoClient(url)` 之同步拋錯,各呼叫點皆在 `try` 內,由批次 `catch` 遮罩;**不再原地遮罩**)。
5. **`emitChange`/`emitError` 之訂閱函數拋錯**:`diag('change handler threw' | 'error handler threw', { mode, ...diag.brief(err) }, () => err, 'log')`:預設只輸出標籤與 `{ mode, errType, errCode? }`,不取細節;`logDetail` 為 `console.log(label, 遮罩副本)`(**level 為 `'log'`**——舊版為 `console.log(err)`,維持 stdout;無 `bare` 參數,logDetail 之標籤不再省略);2026-12-24 起另有兩個同形站點:`client end failed`(`closeClient`,R-CLOSE-01)與 `undo partial insert failed`(`undoAndThrow`,R-ATOMIC-01),其外來值為驅動之錯誤;`funLog(label, safe, detail)` 取代 console。`emitError` 不再遮罩(其同時收自身之固定詞彙錯誤;外來值已於站點遮罩);`data` 為呼叫端輸入,屬回傳契約,不在規則內。
6. **回傳契約**:各操作 resolve 內容、`change`/`error` 事件之 payload 與時機不變(`test/tools/diagGolden.json` 由修改前之 git HEAD 程式產生,**不得以現行程式重產**,見 `test/tools/diagGoldenGen.mjs` 檔頭);改變者僅列於 README〈破壞性變更〉:`logDetail` 輸出格式、對外錯誤值之遮罩範圍(含憑證者為同類別之副本、不再原地改寫;單獨帳號不遮;`***/***`)。

**索引**:站點全集與處置(S1~S10)、盤點指令、對應測試、變異、已知限制(含 P8 結論)見 `sgud/rule/rulebook_diag.md`(節號 R-DIAG-01 不變)。

## R-CLIENTERR-01 連線於操作空檔被中斷時,行程不得因未被監聽之 error 事件而終止(2026-10-31,第 209 項;查證結論:不屬實,src 未改)

**起因**:姊妹套件 w-orm-postgresql(第 162 項)實測「驅動只在無進行中語句時於 client 發 `error` 事件,無人監聽即終止行程」;依共通要求查證本套件 `src` 之 2 處 `.on('error'`(皆為 GridFS 串流,**無任何 `MongoClient` 監聽**)是否涵蓋全部連線物件。

**結論(逐物件,mongodb 驅動 7.5.0〔`node_modules`〕與 7.8.0〔`npm pack` 解包〕讀碼+實測)**:本套件**不需**自掛 `MongoClient` 之 `error` 監聽。驅動於其自建之每個 `EventEmitter` 建構時皆預掛空操作監聽 `this.on('error', noop)`,Node 之「無監聽之 `error` 事件拋出」不會發生;socket 與訊息串流之 `error` 由 `Connection` 自掛(`onSocketError`/`onTransformError` → `cleanup`,只發 `close`,並使在途指令以 `MongoNetworkError` reject)。**唯一不預掛者為 GridFS 之讀/寫串流**(Node `Readable`/`Writable`,驅動以 `destroy(err)`/`callback(err)` 發 `error`),本套件已各自掛 1 處(`_writeGfs`〔2026-12-24 前在 `_uploadGfs` 內〕、`selectByPkGfs`)。

| 物件 | 建立處(src) | 驅動預掛(7.5.0 / 7.8.0 同) | 本套件自掛 | 判準 |
|---|---|---|---|---|
| `MongoClient` | `genClient`(11 站點) | `mongo_client.js:66` noop | 無 | 免(驅動已掛) |
| `Topology`/`Server`/`Monitor`/`ConnectionPool`/`Connection` | 驅動內部 | `topology.js:60`、`server.js:45`、`monitor.js:40`、`connection_pool.js:83`、`connection.js:67` noop;socket 自掛 | 無 | 免 |
| `ClientSession` | `insert`、`insertBulk` 交易路徑 `client.startSession()`(`_insertByTx`、`_insertBulkByTx`) | `sessions.js:41` noop | 無 | 免 |
| `FindCursor`(`toArray`) | `select`、`getExistIds`、`_findGfs` | `abstract_cursor.js:72` noop | 無 | 免 |
| `GridFSBucket` | `new mongodb.GridFSBucket` 4 處 | `gridfs/index.js:31` noop | 無 | 免 |
| `GridFSBucketWriteStream` | `_writeGfs`(`openUploadStreamWithId`) | **無**(Node `Writable`) | `sm.pipe(ws).on('error')` | 已套 |
| `GridFSBucketReadStream` | `selectByPkGfs`(`openDownloadStreamByName`) | **無**(Node `Readable`) | `sm.on('error')` | 已套 |
| `stream.Readable`(`_writeGfs` 內 `sm`) | `_writeGfs` | — | 無(只 `push` 已在記憶體之資料塊、不會自發 `error`) | 刻意不掛 |
| `ChangeStream` | 本套件未用 | — | — | 不適用 |

**規則句**

1. 11 個公開函數於「連線池取用連線之前」(操作空檔,含 `connect()` 之後、各指令之間、`close()` 之前)連線被切斷(RST、FIN),行程不終止(離開碼 0、stderr 無未處理之 `error`/reject),該次操作以既有 resolve/reject 回報,不新增通道。
2. 對照組:指令送出後、回應被扣住時被切斷,行程亦不終止。
3. GridFS 上傳/下載串流之 `error` 必由本套件監聽(驅動不預掛);`src` 中 `openUploadStream*(`、`openDownloadStream*(` 各恰 1 處且皆緊接 `.on('error'`。
4. `MongoClient` 只在 `genClient` 內建立(R-ORMSTR-01 第 8 點),新增任何自建之驅動物件(如 `ChangeStream`、自建串流)須先確認其 `error` 是否由驅動預掛,未預掛者本套件自掛並經 `diag`(R-DIAG-01)輸出安全摘要。
5. 驅動升版後須重跑本節測試:`api-clienterr` 之「driver contract」案若失敗,表示驅動不再預掛某物件之 `error` 監聽,須補掛(此時本規則由「免」改「須套」)。

**盤點指令**(重跑;結果須與上表一致)

- 本套件之 `error` 監聽:`Grep "\.on\('error'" src/WOrmMongodb.mjs` → 恆為 2 處(`_writeGfs`、`selectByPkGfs`),皆為 GridFS 串流。
- 驅動預掛:`Grep "this\.on\('error', (utils_1\.)?noop\)" node_modules/mongodb/lib` → 須含 `mongo_client.js`、`sessions.js`、`abstract_cursor.js`、`gridfs/index.js`、`cmap/connection.js`、`cmap/connection_pool.js`、`sdam/topology.js`、`sdam/server.js`、`sdam/monitor.js`。
- 驅動發 `error` 事件之處:`Grep "emit\((\w+\.)?ERROR|emit\('error'" node_modules/mongodb/lib` → 7.5.0 只有 `change_stream.js`(3 處,本套件未用)與 `sdam/topology.js:405`(相容性錯誤,Topology 已預掛,並經 `mongo_client.js:252-253` 之 `MONGO_CLIENT_EVENTS` 轉送至 `MongoClient`,其亦已預掛)。
- 驅動物件之建立:`Grep "new mongodb\.|new MongoClient|openUploadStream|openDownloadStream|\.watch\(|startSession" src/WOrmMongodb.mjs` → 只可命中 `genClient`、`GridFSBucket`(4)、`openUploadStreamWithId`(1)、`openDownloadStreamByName`(1)、`startSession`(2)。

**對應測試**(單檔:`npx mocha --no-parallel test/api-clienterr.test.mjs --timeout 180000`)

| 測試檔 | 內容 |
|---|---|
| `test/api-clienterr.test.mjs` + `test/tools/clientErrScenario.mjs` | ①driver contract:驅動物件預掛 `error` 監聽、GridFS 串流為 0、對預掛者發 `error` 不拋;`src` 之 GridFS 串流皆掛監聽、`MongoClient` 單一接縫。②自建容器(standalone 帶認證、replica set 各一)上,每個情境於獨立子行程,經 TCP 代理於**每一個**連線池取用之前以 RST 切斷全部連線(含監控連線)、第 1 個位置另以 FIN 切斷、另有指令送出後回應被扣住再切斷之對照組:11 函數(standalone)+`insertBulk` 交易路徑(replica set),斷言離開碼 0、無未處理之 `error`、有 RESULT、注入確實發生。③變異:拿掉上傳/下載串流之 `error` 監聽(`test/_tmp/clienterr/` 之 src 副本,取代點須恰 1 次),重複鍵/查無檔案及語句進行中之中斷須使行程終止,本套件版同情境不終止。 |

**已知限制**

1. 注入點為驅動內部檔(`lib/cmap/connection_pool.js` 之 `checkOut`、`lib/cmap/connection.js` 之 `command`),僅於子行程內修補;驅動升版移位時子行程以離開碼 4 回報而使測試失敗,須改接縫而非放寬。
2. 未涵蓋:伺服端永久不可用(`opt.connectTimeoutMs`,預設 30 秒後 reject)、整機凍結(無 socket 事件,由驅動心跳逾時落定)、連線正常而指令不回應(由 `opt.queryTimeoutMs` 落定,R-TIMEOUT-01,`unit-timeout`)、TLS/代理(`proxyHost`)連線;這些路徑之 socket `error` 同樣由 `Connection` 自掛。
3. 伺服端全域動作之情境(`killAllSessions`、`docker restart`)只在探測期以序列方式實測,未納入 `api-clienterr`(會波及同容器上並行之子行程);其結果與重現法見 `sgud/exp/experience.md`。

## R-STOREOPT-01 決定儲存位置之設定給了而無效者,建構時拒絕,不改用預設(2026-12-27;統一規格 T14)

- **狀態**:已套(2026-12-27,ob1681,第 1681 項;晚於 1.2.90)。
- **成因**:`opt.url`、`opt.db`、`opt.cl` 為空字串等假值時原改用預設,資料寫進預設之資料表而沒有任何提示(常見於環境變數已設而內容為空);其他非字串者建構成功,於各操作時才失敗。
- **規則句**
  1. **未給**:`opt` 與三鍵為 `undefined`、`null` 者取預設(`mongodb://127.0.0.1:27017`、`worm`、`test`)。
  2. **三鍵無效**:給了而不是有內容之字串者(空字串、數字、布林、包裝物件、物件、陣列、函數等)拋 `invalid opt.<鍵>: must be a non-empty string`。只有空白之字串照收。
  3. **`opt` 無效**:給了而不是物件者拋 `invalid opt: must be an object`。類別實例、無原型物件、模組命名空間、自訂標籤之物件與 `Proxy` 照收,繼承之鍵照讀;陣列、函數、`Map`、`Date`、包裝物件等內建型別不收。
  4. **時機與訊息**:建構時同步拋 `Error`,先於建立 `MongoClient` 與任何連線;固定詞彙,不回顯輸入值。不可讀者(R-READABLE-01)、含孤立代理者(R-ORMSTR-01)之訊息不變。
  5. **每鍵只讀一次**:`readKey` 讀得之值即檢核之值與使用之值。`opt` 之 `Symbol.toStringTag` 由 `chkOpt` 讀一次以判定是否為物件,先於各鍵;可讀性探針不讀有效之 `opt`(`api-readable` S5)。
  6. **不套以點結尾之規則**(T14〈不同之名稱不得落到同一處〉):三鍵為連線字串、資料庫名與資料表名,不組成檔案路徑。`getLoc` 之第 4 引數給 `() => null`。
  7. **不適用**:`autoGenPk`、逾時二項、`logDetail`、`funLog` 等不決定儲存位置之鍵,可讀而型別不符者仍忽略並用預設。
  8. **不可並用之資料表名稱**(只載明,不檢):GridFS 函數之檔案存於 `<cl>.files` 與 `<cl>.chunks`,故同一資料庫內不可同時使用 `cl: 'a'` 之檔案儲存與 `cl: 'a.files'`、`cl: 'a.chunks'` 之一般資料表。既有資料可能已用此類名稱,故不拒絕;載於 README〈Example for GridFS〉與 JSDoc `opt.cl`。
- **單一擁有者**:`src/chkStoreOpt.mjs` 之 `chkOpt`、`getLoc`,與測試案例表 `test/tools/storeOptCases.mjs` 於 w-orm-lmdb、w-orm-level、w-orm-lowdb、w-orm-mongodb、w-orm-postgresql、w-orm-reladb 檔名與內容相同,改其一須各套件同步。
- **盤點指令**:①Grep `src/WOrmMongodb.mjs` 搜 `chkOpt\(|getLoc\(`,預期 `chkOpt(` 1 處且先於各鍵之讀取,`getLoc(` 3 處;②共用之二檔與他套件以 `sha1sum` 比對相同。
- **測試**:`unit-storeopt`(120 案:三鍵 × 無效值 15 種、`opt` 35 種、`null`、未給、照收之 `opt` 形式、名稱 24 種、每鍵讀取次數、多鍵次序;每一拒絕案同時斷言沒有建立 `MongoClient`、沒有連線),修前紅 81 案,其餘 39 案為前後皆綠之對照;`unit-ctoropt`、`api-readable` 之相關案依本規則改寫。
