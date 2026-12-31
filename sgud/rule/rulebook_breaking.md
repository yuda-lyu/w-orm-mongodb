# 規則帳本:破壞性變更紀錄

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.

## 破壞性變更紀錄

1. **2026-10-17 條件(find)白名單**(第 33 項批 1d;版號由發布流程決定,本次未改 `version`):
   - 白名單外運算子/形狀由「交伺服器」改為本套件入口 reject:`$regex $options $exists $not $nor $where(字串)$expr $text $jsonSchema $comment $type $mod $elemMatch $size $all $bitsAllSet`、地理空間運算子、點路徑(`'a.b'`)、欄位層 `$and/$or`、含 `-`/空白/`$` 開頭之欄名、RegExp 值、陣列值、巢狀物件等值.README/`g-basic.mjs`/`api-basic.test.mjs` 之 `{ name: { $regex: 'PeT', $options: 'i' } }` 改寫(改為 `select` 後於記憶體過濾,或以 `$in`/`$gte` 等白名單內寫法).
   - 現況「靜默放行」改為 reject(修正):`Map`/`Set`/類別實例/僅 Symbol 鍵/條件在原型上之物件/`new String` 頂層;函數值與 Symbol 值(原被 BSON 略過致條件消失→全表)、`undefined` 值(原序列化為 null,命中 null/缺欄列)、稀疏陣列、不可列舉鍵、存取器;`$nin:[]`、`$and:[{}]`、`$or:[{}]`、`$expr:true`(原為恆真,使 `delAll` 刪光全表).`$and:[]`、`$or:[]` 原由伺服器拒收,現改為連線前拒收;`{f:{}}`、`{f:{$ne:[20]}}` 原依文件值/陣列值等值比對(非恆真,視資料而定),現一律 reject.
   - 純量收斂:BigInt、Buffer、NaN、±Infinity、無效 Date、包裝物件、含 NUL 或孤立代理字元之字串 reject(原依 BSON 表示交伺服器比對,多半無命中);`$gt…$lte`、`$in/$nin` 元素不收 `null`.
   - `delAllGfs`/`_findGfs`(含 `delGfs` 逐筆條件)同一白名單;`metadata.*` 點路徑條件不再可用.
   - 不變:`{}`/未給/`undefined` 為全部;白名單內形狀之命中集合(MongoDB 式語意);`select` 回傳去除 `_id`.
   - 無過渡期(fail-closed,dspec〈一之三〉D11).庫外專案若依賴被移除之運算子,改為 `select` 後在記憶體過濾.
2. **2026-10-28 診斷輸出**(R-DIAG-01,mongo-run01;版號由發布流程決定,本次未改 `version`):
   - `change`/`error` 訂閱函數拋錯時,console 預設改為只輸出 `change handler threw { mode, errType, errCode? }` / `error handler threw { … }`,不再輸出整個錯誤(訊息、堆疊、其中的資料值與 id);要還原舊輸出加 `logDetail: true`,或以 `funLog(label, safe, detail)` 接收。連線憑證於所有管道以 `***` 遮罩。
   - 驅動在連線字串無法解析時所拋之錯誤(`Unable to parse 帳號:密碼 with URL` 等,含 `cause.input` 與 stack)中的憑證改為 `***`;類別、原型、訊息前綴不變;不含憑證之訊息不變。(驅動 `mongodb` 7.9.1 起上列形態多數已不回顯,遮罩維持為防護層,見 `sgud/rule/rulebook_diag.md`〈驅動版本與回顯〉。)
   - 不變:各操作 resolve/reject 內容、`change`/`error` 事件 payload 與時機(對照 HEAD golden)。
3. **2026-10-29 診斷輸出與遮罩改由 wsemi 共用模組擁有**(R-DIAG-01,mig-mongo;需 `wsemi` ≥ 1.9.31;版號由發布流程決定,本次未改 `version`;不保留舊行為):
   - `opt.logDetail` 為 `true` 之輸出由舊版 `console.log(err)` 裸輸出改為 `console.log(label, 錯誤之遮罩副本)`(多標籤、副本不沿用使用端原型,仍為 stdout);預設輸出與 `funLog` 引數不變。
   - 對外之錯誤值(各函數 reject、`error` 事件之訊息、逐筆 `err`):由「只原地遮罩 `new MongoClient` 解析失敗之錯誤」擴及**全部外來錯誤值**(驅動與後端之錯誤、關閉連線之錯誤、使用端輸入存取器於複製時拋出之值);含憑證者為**同類別之副本**(非同一物件、不原地改寫),不含憑證者為原物件;單獨之帳號不遮(`proxyUsername` 之值被回顯時原樣;`CORP/帳號` 遮為 `***/***`);本套件自身以固定詞彙組成之錯誤(`invalid id/data/find/opt…`)不經遮罩。
   - 不變:各操作 resolve 內容、`change`/`error` 事件 payload 與時機(對照 HEAD golden)。
4. **2026-11-19 主鍵「給了而不合格」一律拒絕**(R-PKGIVEN-01,omg492i;wsemi 1.9.69 連動;版號由發布流程決定,本次未改 `version`;不保留舊行為):
   - `insert`/`insertBulk`/`insertGfs`/`save` 之 `id` 為給了而非字串(數字、布林、物件、陣列、`String`/`Number`/`Boolean` 包裝物件、`Symbol`、`BigInt`、`Date`、函式、`Proxy` 等):由「`autoGenPk` 開時靜默換成新 id 寫入;關時 `autoGenPk is false`」改為 `invalid id: not a string at [data[<k>].id]`(`insert`/`insertBulk`/`insertGfs` 整批 reject,`save` 該筆 `ok:0`;不隨 `autoGenPk` 改變)。`save` 於 `autoGenPk:false` 時由整批 reject 改為該筆 `ok:0`。
   - 不變:未帶(`undefined`/`null`/鍵不存在/`''`)之行為;`del`/`delGfs`/`selectByPk`/`selectByPkGfs`;合法字串 id;`opt.autoGenPk`/`option.returnList` 給非布林值取預設(1.9.69 起 `Boolean` 包裝物件不再被視為布林)。
5. **2026-11-20 讀取即拋錯(不可讀)之輸入依原失敗通道拒絕**(R-READABLE-01,oro557d,排程第 557 項;改用 wsemi 1.9.70 之 `chkReadable`;版號由發布流程決定,本次未改 `version`;不保留舊行為):
   - `insert`/`insertBulk`/`save`/`del`/`insertGfs`/`delGfs` 之 `data` 為不可讀(已撤銷之 Proxy、`Symbol.toStringTag`/`ownKeys` 陷阱拋錯、陣列 `length`/`[0]` 讀取拋錯等):由「視為無數據而正常 resolve(`{ n: 0, … }` 或 `[]`)」改為整批 reject `invalid data: must be a readable value`(`error` 事件於 reject 前恰一次,數據參數為 `null`,不連線、不寫入、不刪除)。
   - `insert` 之 `option`/`option.returnList`、`save` 之 `option`/`option.autoInsert` 不可讀:由「reject 原生錯誤(無事件)」或「靜默取預設/交驅動」改為整批 reject `invalid option: …`/`invalid option.returnList: …`/`invalid option.autoInsert: must be a readable value`(`error` 事件恰一次)。
   - `insertGfs` 之 `u8a` 不可讀:訊息由 `invalid data[<k>].u8a` 改為 `invalid data[<k>].u8a: must be a readable value`。
   - 建構 `opt` 容器/鍵不可讀:由同步 throw 原生錯誤/原例外改為 `invalid opt: …`/`invalid opt.<鍵>: must be a readable value`;`opt.autoGenPk` 之不可讀值由「取預設 `true`」改為同步 throw;`opt.url/db/cl` 之不可讀非字串值由「不檢核」改為同步 throw。
   - `selectByPk`/`selectByPkGfs` 之 `pk` 不可讀(已撤銷之 Proxy、`Symbol.toStringTag` 拋錯、`get` 陷阱拋錯等;2026-11-20 oro557d3,主控規則四第 5 點):由「回 `null`」改為整批 reject `invalid pk: must be a readable value`(`error` 事件恰一次,數據參數 `null`,不連線);可讀而非字串(`5`、包裝物件、`{}`、`ownKeys` 陷阱拋錯之物件等)仍回 `null`。
   - 存取器(容器可讀而其成員為拋錯之 getter;oro557d3 核對,不需改碼):建構 `opt.url/db/cl/autoGenPk`、`option.returnList`、`option.autoInsert`、長度為 1 之陣列 `data` 之 `[0]` 於 oro557d 即為固定詞彙,不含存取器所拋之原例外文字(由「原例外/原生錯誤」改固定詞彙已含於上列各項);oro557d4 對拋出值之 6 種型別(Error、字串、`null`、`undefined`、數字、物件)補測釘住。
   - **複製階段之巢狀不可讀值(2026-11-20 oro557d4,第 557 項全族對齊輪 A3;主控更正規則四第 3 點)**:資料內部之 `id`、欄位、列之成員、陣列其後之元素、`u8a` 欄為已撤銷之 `Proxy`、陷阱拋錯之物件或拋錯之存取器,於複製處(`insert`/`insertBulk`/`save`/`del` 之 `cloneDeep`;`insertGfs` 之展開與元素讀取;`delGfs` 之元素與 `id` 讀取)拋錯者:由「reject 該物件所拋之原例外(`insert`/`insertBulk`/`save`/`del` 不發 `error` 事件;`insertGfs`/`delGfs` 發一次且數據參數為呼叫端原值)」改為整批 reject 固定詞彙 `invalid data: must be a readable value`(`error` 事件恰一次、數據參數 `null`,不連線、不寫入、不刪除);可讀而無法複製者(原型為 `null` 之 `Date`、過深之巢狀)之訊息由原生錯誤文字改同一固定詞彙。`insertGfs`/`delGfs` 之 `id` 為不可讀之值(非自有存取器)由「`insertGfs`:`invalid id: not a string`;`delGfs`:該筆 `ok:0` 附 `invalid id: not a string`」改為同上整批 reject(消除與 `insert` 系之不一致)。
   - **A4(同輪)**:`insertGfs` 之 `u8a` 不可讀之 `error` 事件數據參數由呼叫端原值改 `null`(訊息 `invalid data[<k>].u8a: must be a readable value` 不變);入口階段之後之拒絕與逐筆失敗之數據參數不變。
   - 不變:可讀而型別不符(`data` 為 `5`/字串/`null`/`{}`/`[]` 等視為無數據;`returnList`、`autoGenPk` 非布林取預設;`url/db/cl` 非字串不檢核;`opt` 為 `null`/`5` 之原生 `TypeError`);`select`/`delAll`/`delAllGfs` 之 `find` 不可讀 `invalid find`;複製**之後**讀取原型上之存取器等所拋者之診斷出口(已知限制 1);`opt.logDetail`/`opt.funLog` 之讀取(wsemi `getDiag`)。
6. **2026-11-20 主鍵只認自有可列舉之資料屬性,繼承者視為未帶**(R-PKOWN-01,omg569,排程第 569 項全族;版號由發布流程決定,本次未改 `version`;不保留舊行為):
   - `insert`/`insertBulk`/`save` 之列 `id` 為繼承(原型鏈上,如 `Object.create({ id })`、類別原型上之 getter、frozen 原型,不論繼承值之型別)或自有不可列舉(下有繼承值者):`insert`/`insertBulk` 由「寫入無 `id` 欄之列」(繼承字串)或「整批 reject `not a string`」(繼承數字、物件)改為視為未帶——`autoGenPk` 開補新 `id`(UUIDv7,自有可列舉資料屬性,庫內同值之列原封不動)、關整批 reject `invalid data[<k>].id, autoGenPk is false`;`save` 由「以繼承值為查詢條件覆寫同值之列或以該值新增」(繼承字串)或「該筆 `ok:0`」(繼承數字、物件)改為同上。
   - `del`/`delGfs` 之列 `id` 為繼承字串(`delGfs` 另含自有不可列舉者):由「刪除庫內同值之列/檔案」改為該筆 `ok:0` 附 `invalid id: not a string at [data[<k>].id]`,不刪除、每筆一次 `error` 事件。
   - 不變:自有可列舉之 `id`(含自有遮蔽繼承、自有存取器)、`id` 為 `undefined`/`null`/`''`/鍵不存在、繼承空字串(修前即未帶)、繼承數字/物件於 `del`/`delGfs`(`not a string`);`insertGfs`(展開複本只含自有可列舉屬性,修前即合規);`selectByPk`/`selectByPkGfs`(純量);非主鍵欄之繼承欄位(BSON 不寫入);鍵全在原型上之單一物件(無數據早退)。
7. **2026-12-17 建構子不改寫 `opt`、錯誤訊息改用 `getErrorMessage`、`writeErrors` 索引改 `iseint`**(R-OPTPURE-01、R-ISSTR-01、R-ERRMSG-01、R-INSERTIDX-01,run mg1207,2026-12-15 全庫審計 MG1、MG3、MG4、MG5;`wsemi` ≥ 1.9.116;版號由發布流程決定,本次未改 `version`;不保留舊行為):
   - **建構後 `opt.url`、`opt.db`、`opt.cl` 不再被填入預設值**(MG1):原建構子於這三者為假值時把預設值寫回呼叫端之 `opt`(`opt.url = …`),使用端若於建構後自 `opt` 讀回預設值(例如以 `opt.url` 組別的連線)會得到 `undefined`;凍結、封存、不可擴充或屬性唯讀之 `opt` 原於建構時被拋 `TypeError`(嚴格模式),現可建構。實例之連線位址、資料庫、資料表名稱不變(預設值仍為 `mongodb://127.0.0.1:27017`、`worm`、`test`)。`opt` 為 `null`/原始值仍拋原生 `TypeError`(訊息文字由 `Cannot create property …` 改為 `Reflect.get called on non-object`)。
   - **逐筆 `err` 與 `error` 事件之訊息參數**(MG4):①訊息為空(`new Error('')`、`undefined`、`null`、`''`、`{ message: '' }`、`NaN`)原為 `'Error'`、`'undefined'`、`'null'`、`''` 等,現一律為固定詞彙 `unknown error`(`ok:0` 之 `err` 不再為空字串;同級套件 w-orm-level、w-orm-lowdb、w-orm-postgresql 同詞彙);②無原型物件、`toString` 拋錯之外來值原於取得訊息時拋 `TypeError`(逐筆路徑之 `outMsg` 於 `catch` 內拋出而不得該筆之 `{ ok: 0, err }`;`emitError` 路徑使 `error` 事件靜默丟失並記 `error handler threw`),現得非空字串、`error` 事件恰一次;③非字串 `message`(`{ message: 123 }`)原為 `'[object Object]'`,現為 `'123'`;`{ code: 1 }` 等無訊息之物件原為 `'[object Object]'`,現為其 JSON 文字。非空訊息仍經 `diag.mask` 遮除憑證;補上之固定詞彙 `unknown error` 不經遮罩(密碼恰為 `error`、`unknown`、`unknown error` 者亦原樣,外審 mg1207 第 1 則)。
   - **`insert` 之 `writeErrors` 索引**(MG5):`returnList:true` 時驅動回之 `writeErrors[k].index`/`err.index` 為數字字串(`'1'`、`' 1 '`、`'1.0'`、`'01'`)者,原被記成不同之鍵而遺漏該筆之標記,現與數字 `1` 等價;小數、負數、`Infinity`、`4294967295` 以上等無效索引不再被記入(輸出不可見之髒資料,無外部可觀察之差異)。
   - **`isstr`**(MG3):無外部可觀察之差異(`isstr` 即 `typeof v === 'string'`)。
   - 不變:各操作之 resolve/reject 內容與事件時機(有效輸入)、`url`/`db`/`cl` 之預設值、`opt` 為 `null`/原始值之錯誤類別、R-ORMSTR-01 之孤立代理字元檢核與訊息。
8. **2026-12-24 寫入之全有全無、鍵名、時限、關閉連線**(R-ATOMIC-01、R-ROWOBJ-01、R-KEYNAME-01、R-TIMEOUT-01、R-CLOSE-01、R-EVRES-01、R-READABLE-01 第 2、3 點;晚於 1.2.87;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.87」一節):
   - `insert` 遇主鍵以外之唯一欄位衝突由「略過而回 `nInserted: 0`、`ok: 1`」改為整批 `reject`(`code: 11000`);多筆而其一失敗由「其餘已寫入」改為本批皆不寫入,錯誤為真正失敗者,其逐筆錯誤之索引為輸入陣列之位置。
   - replica set、分片叢集上 2 筆以上之 `insert` 改用交易,受伺服器之交易時限(預設 60 秒)限制。
   - 連線字串帶 `w=0` 時,`insert` 之 `returnList` 各筆 `nInserted` 由恆為 1 改為恆為 0。
   - `insert`、`insertBulk`、`save` 之列不是一般物件者(標籤不是 `[object Object]`,或帶可呼叫之 `toBSON`)由「存入未經檢核之內容」或原生錯誤改為固定詞彙拒收。
   - `insert`、`insertBulk`、`save` 之頂層鍵 `_id`(含繼承與不可列舉者)、含 `.`、以 `$` 開頭者改為拒收。
   - 單一指令預設 5 分鐘時限,逾時者 `code` 為 `'TIMEOUT'`(補償或清除亦失敗者在 `err.cause.code`);新增 `opt.connectTimeoutMs`、`opt.queryTimeoutMs`。
   - 關閉連線失敗由「以關閉之錯誤 `reject`、無事件」改為不影響結果,只交診斷輸出。
   - 補償失敗之訊息由刪除之錯誤改為固定詞彙,原錯誤置於 `cause`。
   - `insertGfs` 多檔而其一失敗由「先前之檔留存、失敗者遺留 chunks」改為本批皆清除;`delGfs`、`delAllGfs` 遇他方先刪由失敗改為未命中,計數由命中數改為實際刪除數(`w=0` 時恆為 0)。
   - `change` 事件之 `res` 由回傳值本體改為複本。
   - `save` 之 `option.autoInsert` 為可讀而非布林值者,由「不新增而回 `ok: 1`」改為取預設 `true`。
   - 長度為 1 之陣列,其 `[0]` 只有屬性描述子讀不到而值可讀者,由「不可讀而拒收」改為照常處理(wsemi 1.9.126 之 `chkReadable`)。
   - 不變:有效輸入之回傳結構、計數與逐筆順序;主鍵已存在之略過;`insertBulk` 遇主鍵重複整批 `reject` 且訊息為驅動所給;事件之時機與 `data` 引數;條件(find)白名單、主鍵與字串良構之檢核;`save` 之重試與欄位合併;讀取與刪除函數不建索引。
9. **2026-12-26 輸入之列**(R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01;w-orm 系列統一規格之 2026-12-26 增訂;晚於 1.2.88;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.88」一節):
   - `insert`、`insertBulk`、`save` 之值為 `undefined` 之欄由「存成 `null`」改為視為未給:新增之列沒有該鍵,`save` 既有之列保留庫內之值(原被清掉)。讀回新增之列由「該欄為 `null`」變成「沒有該欄」,以 `=== null` 判斷者須改;舊版已存成 `null` 者不遷移。巢狀物件與 `Map` 內之 `undefined` 鍵由存成 `null` 改為不存入;陣列內者仍為 `null`。
   - 同一物件於一批內出現多次而未帶主鍵者,由「`insert` 只寫入 1 筆、`insertBulk` 整批 `reject`、`save` 只存成 1 筆」改為各自補主鍵而寫入多筆;某列同時為他列之欄值者,該欄值不再被補上 `id`(`insert`、`insertBulk` 另有 `_id`)。帶 `id` 之同一物件出現多次者,儲存內容不變;各列之 `_id` 不再共用,故 `insertBulk` 之重複鍵訊息所指之索引由 `_id_` 改為 `id_1`。
   - `[{}]` 由「無數據」改為一列沒有主鍵之資料(六個入口)。
   - `save` 無數據而選項不可讀者,由回 `[]` 改為整批 `reject`。
   - 不變:陣列內之 `undefined` 存 `null`;其餘無數據之形態;`save` 同批同主鍵依輸入次序套用(R-SAMEPK-01,本即如此)。
10. **2026-12-27 決定儲存位置之設定**(R-STOREOPT-01;w-orm 系列統一規格 T14;晚於 1.2.90;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.90」一節):
   - `opt.url`、`opt.db`、`opt.cl` 為空字串、`0`、`false`、`NaN` 者由「用預設」改為建構時拋錯;其他非字串由「建構成功,操作時才失敗」改為建構時拋錯。
   - `opt` 為字串、數字等原始值者由原生 `TypeError` 改為固定詞彙;為陣列、函數、`Map`、`Date` 等者由照收改為拋錯;為 `null` 者由原生 `TypeError` 改為視為未給。
   - 不變:`undefined` 取預設、有效設定下之一切結果、其他鍵之處置、不可讀與孤立代理字元之訊息。
11. **2026-12-29 事件之派發、列之形狀、輸入之複製**(R-EVSEND-01、R-ROWSHAPE-01、R-OWNDATA-01、R-BADDATE-01、R-EVRES-01;w-orm 系列統一規格;晚於 1.2.92;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.92」一節):
   - `insert`、`insertBulk`、`save` 之陣列內有不是物件之元素者一律整批拒收,訊息由 `invalid data: not an object at [data[<k>]]` 改為 `invalid data[<k>]: must be an object`,並先於主鍵之檢核;`save` 原為該筆 `ok: 0` 而其他筆照常。
   - 帶自訂 `Symbol.toStringTag` 而有自有可列舉欄位之物件,由無數據或拒收改為一列;自有鍵讀取即拋錯者由無數據改為不可讀而拒收。
   - 寫入之無效 `Date` 由存成 1970 年改為存 `null`。
   - `insert`、`insertBulk` 之事件 `data` 不再含本套件加上之 `_id`。
   - 同一事件之每個訂閱函數皆被呼叫;拋錯者與被拒絕之 `async` 訂閱函數各輸出一次診斷。
   - 列之原型上之存取器不執行、不檢核;以其提供之 `id` 視為未帶,以其提供之 `toBSON` 不使該列被拒收。
   - 緩衝區已分離之 `Buffer` 由存成 0 個位元組改為整批拒收。
   - 不變:有效輸入之回傳值、計數、庫內容、事件之名稱與引數及其時機;無數據之形態;`del`、`delGfs` 之逐筆 `ok: 0`;帶可呼叫 `toBSON` 者之處置與訊息。
12. **2026-12-30 內建型別之判定與不可讀之位元組值**(R-ROWSHAPE-01、R-OWNDATA-01、R-STOREOPT-01;w-orm 系列統一規格 T15;晚於 1.2.93;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.93」一節):
   - 帶欄位之 `Blob`、`File`、`URL`、`AbortSignal` 等與其子類別之實例,及以內建類別之原型為原型之物件(`Object.create(Map.prototype)`、以函數寫成之 `Error` 子類別),由存成一列改為不是一列:批次內者整批拒絕,單獨給予者視為無數據,`del` 該筆 `ok: 0`。標籤為 `Object` 之空 `Map` 為唯一元素者由無數據改為拒絕;帶自訂標籤之空陣列為唯一元素者由拒絕改為無數據。
   - 緩衝區縮小至容不下該檢視之位元組值,由存成 0 個位元組(`DataView` 為空物件)改為整批拒絕;`insertGfs` 之 `u8a` 為此種者由存成空檔改為連線前拒絕 `invalid data[<k>].u8a: must be a readable value`(緩衝區已分離者原即如此)。
   - 原型鏈上有 `Proxy` 之陣列、`Map`、`Set`、`Date`、位元組值,複本之原型改為該類別之原型。
   - `opt` 為帶欄位之 `Blob`、`File`、`DOMException`、標籤為 `Object` 之 `Map` 者由照收改為建構時拒絕;標籤為 `Array`、`Map` 等之一般物件由拒絕改為照收。
   - 不變:有效輸入之回傳值、計數、庫內容與事件;繼承 `EventTarget` 之類別實例仍為一列。
13.**2026-12-31 GridFS 之列與位元組**(R-READABLE-01、R-OWNDATA-01 規則 8;晚於 1.2.94;不保留舊行為;逐項之 Before、Now、What to do 見 README〈破壞性變更〉之「晚於1.2.94」一節):
   - `insertGfs`、`delGfs` 之批次內有型別標籤讀取拋錯之列者,由照常處理改為整批拒絕 `invalid data: must be a readable value`,與只有該列時相同.
   - `insertGfs` 之 `u8a` 自帶 `buffer`、`byteOffset`、`byteLength` 之屬性者,由依該些屬性取得位元組改為存入其本身之位元組.
   - 不變:其餘輸入之回傳值、庫內容與事件;大檔仍以同一塊記憶體分塊送出.
