# 規則帳本:事件之派發、列之形狀、輸入之複製與快照、無效日期、GridFS 之位元組

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.各條於 2026-12-29 建立(kc1775;晚於 1.2.92).R-EVSEND-01、R-ROWSHAPE-01、R-OWNDATA-01、R-SNAPSHOT-01 依 w-orm 系列統一規格,各套件一致.

盤點指令以 Grep 對 `src/WOrmMongodb.mjs` 執行,命中數為 2026-12-29 實跑,註解內之命中不計.

## 共用之函數

| 檔與函數 | 行為 |
|---|---|
| `src/hasRows.mjs` 之 `isRow(v)` | 是否為一列:一般物件、類別實例、無原型物件;是否為陣列只看 `Array.isArray`;內建型別(`Date`、`Map`、`Set`、`RegExp`、`Error`、包裝物件、位元組值、`Promise` 等)以內部槽判定而不是一列;帶自訂 `Symbol.toStringTag` 之物件須有自有可列舉之字串鍵 |
| 同上之 `hasRows(data)` | 是否有列(R-EMPTYROW-01);不可讀者回 `false`,由其後之可讀性檢核分辨 |
| `src/copyRows.mjs` 之 `copyRows(data, bNullDate)` | 逐列各自複製,一律回傳陣列;遮蔽繼承之存取器;他領域之內建值改為本領域之原型;`bNullDate` 為真者另將無效 `Date` 改為 `null` |
| 同上之 `chkRows(rows)` | 各元素皆為一列者回 `null`,否則回索引最小者之訊息 |
| 同上之 `peek(v, k)` | 取值而不執行存取器 |
| `src/cloneRows.mjs` | 深層複製(R-ROWUNIT-01),位元組值以 wsemi `cloneData` 複製;給予 `origins` 者記入不複製而仍為原物件者 |

同族套件(w-orm-lmdb、w-orm-level、w-orm-lowdb、w-orm-postgresql)有相近之檔;讀取之鍵依各自之驅動而異,不逐字相同.

## R-EVSEND-01 `change`、`error` 經 wsemi `evEmit` 派發

**規則句**

1. 兩事件一律以 `evEmit(ee, <事件>, <引數陣列>, { funError })` 派發,不得直接呼叫 `ee.emit`;GridFS 三函數亦同.
2. 每個訂閱函數皆被呼叫;同步拋錯者與回傳之原生 Promise 被拒絕者,各經 `funError` 輸出一次診斷,不影響操作之結果,不成為未處理之拒絕.操作不等待 `async` 之訂閱函數.
3. 診斷之標籤為 `change handler threw`、`error handler threw`,摘要與去向見 R-DIAG-01.
4. `change` 於操作整批成功後發出,含 0 筆異動者,實際筆數看 `res`;沒有訂閱函數者不複製、不輸出(R-EVRES-01).

**盤點指令**:`evEmit\(` 2(`emitChange`、`emitError` 各一);`ee\.emit\(` 0.

**測試**:`test/unit-eventsend.test.mjs`,於子行程執行 `test/tools/eventSendScenario.mjs` 並計數 `unhandledRejection` 為 0.

## R-ROWSHAPE-01 批次之元素須為物件

**規則句**

1. `insert`、`insertBulk`、`save` 之陣列內有元素不是一列(`isRow` 為假)者,先於連線與主鍵之檢核整批拒絕,訊息為 `invalid data[<k>]: must be an object`,`k` 為索引最小者;`error` 事件恰一次,與 `autoGenPk` 無關.
2. 無數據之形態不變(R-EMPTYROW-01).
3. `del`、`delGfs` 不整批拒絕:該筆 `ok: 0`、`invalid id: not a string at [data[<k>].id]`;`del` 不採用其上另掛之 `id`.
4. 判定不得以 `Symbol.toStringTag` 分辨陣列:帶自訂標籤之物件為一列,帶自訂標籤之陣列仍為陣列.
5. 檢核之先後:複製 → 元素之形狀(`assertRows`)→ `toBSON`(R-ROWOBJ-01)→ 主鍵 → 字串良構 → 頂層鍵名.

**盤點指令**:`assertRows\(` 3(定義 1;`procDocs`〔`insert`、`insertBulk`〕、`save` 各 1).

**測試**:`test/unit-rowshape.test.mjs`、`test/unit-keyname.test.mjs`.

## R-OWNDATA-01 檢核通過之值即寫入之值:不執行呼叫端之程式

**規則句**

1. `insert`、`insertBulk`、`save`、`del` 之資料只於複製時讀取一次;其後之檢核、主鍵判定、序列化與事件皆只讀複本,不經原型鏈執行存取器.
2. 作法:`copyRows` 於複本之各層物件遮蔽繼承之存取器,以自有不可列舉之資料屬性蓋過,值為略過存取器後原型鏈上之第一個資料屬性,沒有者為 `undefined`;自有可列舉之欄位與原型皆不變.遮蔽之鍵為可列舉之存取器,與 `constructor`、`toBSON`、`Symbol.toStringTag`、列之 `id`.一般物件之原型鏈上有 `Proxy` 者無從遮蔽,原型改為 `Object.prototype`.
3. `_bsontype` 與驅動之版本 Symbol 不遮蔽:`ObjectId`、`Decimal128` 等以不可列舉之存取器提供此二者,遮蔽則失去型別.
4. 不複製而仍為原物件者(`Error`、以存取器或唯讀屬性自訂標籤之巢狀物件)不得改動;以物件身分判定(`cloneRows` 之 `origins`).
5. 他領域(vm、jest)之 `Date`、`Map`、`Set`、`ArrayBuffer`、`SharedArrayBuffer`、型別陣列、`DataView`,複本之原型改為本領域之同類,其結果與本領域者相同;`Buffer` 於各領域為同一類別,不改.
6. 自有之存取器於複製時讀取一次,轉為資料屬性;原型上之可列舉資料屬性不存入,其字串仍受良構檢核(R-ORMSTR-01).
7. 緩衝區已分離之位元組值整批拒絕:`invalid data: must be a readable value`.

**盤點指令**:`copyRows\(` 1(`cloneData` 內);`cloneRows\(` 0(只由 `copyRows` 呼叫);`chkOrmData\(` 1,其引數為複本.

**測試**:`test/unit-copyrows.test.mjs`.

**已知限制**:①規則 4 之物件與 `Map` 之鍵仍為呼叫端之物件;②複製時以賦值建立欄位,原型上有同名 setter 者由其處理;③型別陣列子類別之原型上之存取器不遮蔽;④自訂 `_bsontype` 之類別以存取器提供該值者仍會被驅動讀取.

## R-BADDATE-01 寫入之無效 `Date` 存為 `null`

**規則句**

1. `insert`、`insertBulk`、`save` 之資料內之無效 `Date`(時刻為 `NaN`),於複製時改為 `null`:欄位、巢狀物件之鍵、陣列之元素、`Map` 之值皆同.事件之 `data` 亦為 `null`.
2. 理由:BSON 不能表示無效之時刻,驅動存成 `1970-01-01T00:00:00.000Z`,讀回與真正之 1970 年無從分辨.
3. `del` 不寫入,不套.條件(find)內之無效 `Date` 照舊拒絕(R-FIND-01);主鍵為無效 `Date` 者為給了而非字串(R-PKGIVEN-01):`id` 先於改值前判定.
4. `Set` 之元素不寫入(驅動存為空物件),不改.

**盤點指令**:`cloneData\(data, true\)` 3(`insert`、`insertBulk`、`save`).

**測試**:`test/unit-copyrows.test.mjs`(逐位置)與 `test/unit-rowinput.test.mjs`.

## R-SNAPSHOT-01 呼叫當下之快照

**規則句**

1. 各函數之資料、條件、`option`、主鍵,皆於第一個 `await` 之前取成複本或取值完畢;返回後改動原物件(改值、加鍵、刪鍵)不影響該次操作.
2. 例外:`insertGfs` 之 `u8a` 不另行複製(大量數據之成本),README 載明完成前不得改動.其 `id` 與陣列於呼叫當下取值.

**測試**:`test/unit-copyrows.test.mjs`〈snapshot〉(各函數逐一改動);`test/unit-interfere.test.mjs`(隨機操作,呼叫後隨即改動輸入且訂閱函數隨機失敗,與未受干擾者比對回傳值與庫內容).

## R-GFSBYTES-01 GridFS 之複製量與檔案大小成正比

**規則句**

1. `selectByPkGfs` 收集各塊,結束時配置一次總長之 `Uint8Array` 並逐塊填入;不得於每塊到達時重新配置並合併.
2. `insertGfs` 以 `u8a` 同一塊記憶體之檢視分塊送出(`_writeGfs`),不先複製整份.
3. 中途出錯者以該錯誤 `reject`,不回傳部分內容.

**盤點指令**:`Buffer\.concat|new Uint8Array\(` 1(`selectByPkGfs`).

**測試**:`test/unit-gfsbytes.test.mjs`(空檔、單塊、多塊、中途出錯;複製總位元組與塊數成正比).
