# 規則帳本:主鍵

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.

## R-PKGIVEN-01 主鍵「未帶」與「給了而不合格」之分界(2026-11-19,omg492i;wsemi 1.9.69 連動之修正)

**成因**:wsemi 第 8 批(1.9.69)使判斷函數不收 `String` 包裝物件(使用者 2026-11-16 W-20:`isestr(new String('x'))` 為 `false`)、並以 `typeof`/`tagOf`(內含 `try`)判定,使原以 `!isestr(v.id)` 判「未帶主鍵」之 `procPk` 把**所有**非字串之 `id`(含包裝物件、`Proxy`)視為未帶而靜默換成 `genIDSeq()` 後寫入;`insert({ id: 5 })` 等非字串於修前即同樣被靜默替換(README 原文「其餘非字串依 autoGenPk 補值或拒收」)。主鍵為資料之身分,呼叫端給了錯值而換成新 id 寫入,事後無從對應。

**規則句**

1. **未帶主鍵**僅 `id` 為 `undefined`、`null`(含鍵不存在)與空字串(`''`,既有文件化行為,README〈字串良構檢核〉訊息表;見已知限制 1)。`autoGenPk:true` 時自動產生;`false` 時整批 reject `invalid data[<k>].id, autoGenPk is false`(`save` 亦整批 reject,既有)。判定以 `===` 比對,**不得**改用 `isestr` 等語意隨 wsemi 版本變動之判斷函數,且不呼叫被檢測值之任何方法或陷阱(`Proxy` 值不得因判定而拋錯)。
2. **給了而非字串**(數字、布林、物件、陣列、`String`/`Number`/`Boolean` 包裝物件、`Symbol`、`BigInt`、`Date`、函式、讀取即拋錯或已撤銷之 `Proxy` 等)一律依 `chkPk` 拒絕 `invalid id: not a string at [data[<k>].id]`(固定詞彙、不回顯值),**不補值、不替換**,**不隨 `autoGenPk` 改變**(`autoGenPk:false` 時亦為此訊息,不再是 `autoGenPk is false`)。
3. **通道依入口既有之失敗通道**:`insert`/`insertBulk`/`insertGfs` 於連線與寫入之前整批 reject(`error` 事件恰一次、`change` 不發、同批有效筆不寫入);`save` 該筆 `ok:0` 附 `err`(同批其他筆照常,每個失敗筆各一次 `error`;同批皆不合格不連線);`del`/`delGfs` 該筆 `ok:0`;`selectByPk`/`selectByPkGfs` 回 `null`(不連線、不發事件;`pk` 讀取即拋錯者例外,見 R-READABLE-01 規則句 7)。
4. **執行參數**(`opt.autoGenPk`、`insert` 之 `option.returnList`)給了非布林值(含 `Boolean` 包裝物件)依 K3 取預設(`true`/`false`),不拒絕。
5. 單一包裝套到多個呼叫點:`procPk` 之呼叫點 3 處(`procDocs`〔`insert`、`insertBulk` 共用〕、`save`、`insertGfs`),`chkPk` 之獨立呼叫點 2 處(`del`、`delGfs`),`selectByPk`/`selectByPkGfs` 為各自之內聯檢核;測試逐點接線(見變異)。

**入口全集與修前/修後**(修前＝工作樹乾淨之本庫現行版+wsemi 1.9.69;探測 `./tmp/omg492i/probe*.mjs` 為一次性,結果見 2026-11-19 omg492i 修正報告)

| 入口 | 通道 | 給了非字串:修前 | 給了非字串:修後 | 未帶(`undefined`/`null`/`''`) |
|---|---|---|---|---|
| `insert`(`procDocs`) | 整批 reject | `autoGenPk` 開:靜默換新 id 寫入;關:`autoGenPk is false` | `invalid id: not a string` | 不變 |
| `insertBulk`(`procDocs`) | 整批 reject | 同上 | 同上 | 不變 |
| `insertGfs` | 整批 reject | 同上(含 `Proxy`) | 同上 | 不變 |
| `save` | 逐筆 | 開:靜默換新 id 並寫入;關:整批 reject `autoGenPk is false` | 該筆 `ok:0`,`err` 同上 | 不變(關:整批 reject) |
| `del`、`delGfs` | 逐筆 | `ok:0 not a string` | 不變 | `ok:0`(不補值) |
| `selectByPk`、`selectByPkGfs` | `null`(`pk` 讀取即拋錯者 oro557d3 起整批 reject `invalid pk: must be a readable value`,見 R-READABLE-01) | `null` | 不變(可讀而非字串仍 `null`) | `null` |

**wsemi 1.9.69 後語意改變之其餘站點**(`Grep "isestr\(|isbol\(|isnum\(|isarr\(|isearr\(|iseobj\(|isu8arr\(" src/WOrmMongodb.mjs`;1.9.68 與 1.9.69 之 `isestr/isstr/isnbr/isbol` 由 `Object.prototype.toString`/lodash 改 `typeof`,`isobj/isarr/isu8arr` 之標籤判定加 `try`〔拋錯者回 `false`〕)

| 站點 | 呼叫端給的值? | 語意改變 | 處置 |
|---|---|---|---|
| `procPk` 之 `isestr(v.id)` | 是(資料身分) | 包裝物件、`Proxy` 由「字串/拋錯」變「未帶」 | **已修**(規則句 1、2) |
| `selectByPk`、`selectByPkGfs` 之 `!isestr(pk) \|\| chkOrmStr(pk) !== null` | 是(`pk`) | 包裝物件:兩版皆回 `null`;`Proxy`:1.9.68 reject(陷阱拋錯),1.9.69 回 `null` | oro557d 維持(回 `null`);**2026-11-20 oro557d3 已改(R-READABLE-01)**:可讀而非字串者仍 `null`(`isestr` 兼負空字串之判定,不可移除),不可讀者(`!isestr` 之分支內 `chkReadable(pk) !== ''`)整批 reject `invalid pk: must be a readable value`(`error` 事件恰一次) |
| `isbol(autoGenPk)`(建構) | 是(執行參數) | `Boolean` 包裝物件:1.9.68 視為布林(其真值恆真,`new Boolean(false)` 亦開),1.9.69 起非布林 → 預設 `true` | 依 K3 取預設(規則句 4;`new Boolean(false)` 之實際效果不變:開) |
| `isbol(returnList)`(`insert`) | 是(執行參數) | `Boolean` 包裝物件:1.9.68 恆為真值而回逐筆陣列,1.9.69 起 → 預設 `false`(聚合物件) | 依 K3 取預設(規則句 4;`new Boolean(true)` 之結果由陣列變聚合物件) |
| `iseobj(data)`/`isearr(data)`(`insert`、`insertBulk`、`save`、`del`、`insertGfs`、`delGfs` 之輸入容器) | 是(資料容器,非身分) | 包裝物件:兩版皆非容器;**已撤銷或 `Symbol.toStringTag` 拋錯之物件**:1.9.68 reject(陷阱拋錯),1.9.69 起非容器 | **已改(2026-11-20 oro557d,R-READABLE-01)**:可讀而型別不符者維持「無數據」之正常結果(`insert(5)`、`insert('abc')`、`insert(null)`),不可讀者(已撤銷之 Proxy、`Symbol.toStringTag`/`ownKeys` 陷阱拋錯等)整批 reject `invalid data: must be a readable value`(原已知限制 2 已解除) |
| `isu8arr(v.u8a)`(`insertGfs`) | 是(資料) | 已撤銷或拋錯之 `Proxy`:1.9.68 拋錯,1.9.69 回 `false` → `invalid data[<k>].u8a`;**1.9.79 起(omg492k)**改以內部槽判定(不讀 `Symbol.toStringTag`、不觸發 `Proxy` 陷阱、對任何輸入不拋錯):偽造標籤為 `Uint8Array` 之一般物件為 `false`(→ `invalid data[<k>].u8a`;標籤判定之舊版會收下並寫入)、標籤被覆寫為他值之真 `Uint8Array` 為 `true`(標籤判定之舊版拒收;`Buffer` 兩版皆 `true`) | 拒絕通道不變;不可讀者訊息改為 `invalid data[<k>].u8a: must be a readable value`(R-READABLE-01),可讀而非 `Uint8Array` 仍為 `invalid data[<k>].u8a` |
| `isestr(message)`(`getErrMsg`;2026-12-17 起改 wsemi `getErrorMessage`) | 否(外來錯誤之 `message`) | `message` 為 `String` 包裝物件者改走 `String(err)` | **2026-12-17 已改(R-ERRMSG-01)**:`getErrMsg` 不再自寫(`get(err, 'message')` + `isestr` + `String(err)`,後者遇無原型物件拋 `TypeError`),取得訊息改 wsemi `getErrorMessage`(永不拋),空訊息補固定詞彙 `unknown error` |
| `isestr(get(hello, 'setName'))`、`isestr(msgBad)` ×3、`isearr(writeErrors)`、`iseobj(v)`(`selectByPk` 讀回)、`isbol(_canUseTx)` | 否(驅動回應、內部旗標) | 無 | 不適用 |
| `isnum(k)`(`insert` 之 `writeErrors` 內 `index`;2026-12-17 起改 `iseint(k, { use: 'index' })`) | 否(驅動回應) | `isnum` 收小數、負數、`Infinity`、數字字串,記入 `kpSkip` | **2026-12-17 已改(R-INSERTIDX-01)**:只記有效陣列索引,以轉換值記錄 |
| 建構 `typeof v === 'string'`(`opt.url/db/cl`;2026-12-17 起改 `isstr(v)`,2026-12-27 起改由 `chkStoreOpt.mjs` 之 `getLoc` 判定,R-STOREOPT-01)、`typeof id !== 'string'`(`insertGfs`/`delGfs` 之 `id` 探針,同改 `!isstr(id)`)、`save` 之 `option.autoInsert` | 是 | 無(`isstr` 即 `typeof v === 'string'`,wsemi 1.9.116 原始碼) | 2026-12-17 已改(R-ISSTR-01,逐值相同);其「不可讀」之處置見 R-READABLE-01(2026-11-20) |

**盤點指令**

- `Grep "procPk\(" src/WOrmMongodb.mjs` → 恆為 1 處定義 + 3 處呼叫(`procDocs`〔供 `insert`/`insertBulk` 共用〕、`save`、`insertGfs`),呼叫端不得內聯另一份「未帶」判定。
- `Grep "isestr\(v\.id\)|isestr\(id\)" src/WOrmMongodb.mjs` → 0 處(主鍵之「未帶」判定不得用 `isestr`)。
- `Grep "isbol\(" src/WOrmMongodb.mjs` → `autoGenPk`、`returnList`、`_canUseTx` 共 3 處(執行參數,K3);2026-11-20 起另有 `save` 之 `!isbol(autoInsert)` 1 處(不可讀者拒絕,可讀而非布林值取預設 `true`,R-READABLE-01),共 4 處。

**對應測試**(單檔:`npx mocha --no-parallel test/api-pk-given.test.mjs --timeout 180000`,約 30 秒):`test/api-pk-given.test.mjs` 247 案(oro557d3 起;原 245)——`insert`/`insertBulk`/`insertGfs` × `autoGenPk` 開關 × 16 類非字串 `id`(整批 reject、不寫入、不連線、`error` 恰一次、`change` 不發、不回顯值);`save` 同矩陣(`ok:0`、同批其他筆照常);讀取即拋錯或已撤銷之 `Proxy` 值與自有存取器拋錯 × `insert`/`insertBulk`/`save`/`del`(複製階段 reject、無事件、既有列原樣)、`insertGfs`、`delGfs`、`selectByPk`/`selectByPkGfs`;`del`/`delGfs`/`selectByPk`/`selectByPkGfs` × `autoGenPk` 開關 × 16 類對既有列不誤中且不連線;未帶(鍵不存在、`undefined`、`null`、`''`)× 4 入口 × `autoGenPk` 開關(生成 UUIDv7/整批 reject);單一物件輸入(索引 0)與 `returnList:true`;批次內最小索引與有效筆不寫入;`opt.autoGenPk`/`option.returnList` 非布林取預設;合法字串 id 原樣(對照)。另 `api-wellformed` 〈String 包裝物件之 id 應 reject〉(`test/api-wellformed.test.mjs:571`)為本修正之原紅燈。

**變異**(須轉紅;於 `./tmp/omg492i/mut/<名>/` 之複本執行,執行器為一次性腳本,不動 `src/`):修前碼與 15 項變異全數轉紅、0 存活——判定還原為 `!isestr`(m1)、改為 `typeof !== 'string'`(m2)、拿掉空字串/`null`/`undefined` 之一(m3、m4、m5)、`chkPk` 放行數字(m6)、`procPk` 之 3 個呼叫點逐點改回舊寫法(`procDocs`、`save`、`insertGfs`;m7a、m7b、m7c)、`del`/`delGfs` 之 `chkPk` 放行數字(m8、m9)、`selectByPk`/`selectByPkGfs` 不檢核(m10、m11)、`opt.autoGenPk`/`option.returnList` 之布林判定改為只擋 `undefined`/`null`(m12、m13)。各案 passing/failing 數見 2026-11-19 omg492i 修正報告。

**已知限制**

1. 空字串(`''`)作為 `id` 於 `autoGenPk:true` 時仍視為「未帶」而自動產生(README 既有文件化行為,`api-basic` 既有案釘住);若要改為「給了而為空字串 → `invalid id: string is empty`」屬另一次不相容變更,需主控裁示。
2. (**已解除**,2026-11-20 oro557d,見 R-READABLE-01)原:`insert`/`insertBulk`/`save`/`del`/`insertGfs`/`delGfs` 之輸入容器(`data`)為已撤銷或拋錯之物件時,於 wsemi 1.9.69 起視為「無數據」之正常結果(1.9.68 為 reject);現改為整批 reject `invalid data: must be a readable value`,包裝物件、數字、字串、`null` 等可讀而型別不符者維持「無數據」。
3. (**已解除**,2026-11-20 oro557d4,第 557 項全族對齊輪 A3,見 R-READABLE-01 規則句 10)原:`insert`/`insertBulk`/`save`/`del` 對讀取即拋錯或已撤銷之 `Proxy` 作為 `id`、或 `id` 為會拋錯之自有存取器,於資料複製階段(`cloneData`)reject 該物件所拋之原例外(不發 `error` 事件);`insertGfs` 對 `Proxy` 值為 `invalid id: not a string`、對自有存取器為原例外;`delGfs` 對 `Proxy` 值為該筆 `ok:0`、對自有存取器為原例外。**現行**:6 個入口一律走與頂層不可讀相同之通道——整批 reject 固定詞彙 `invalid data: must be a readable value`(不含原例外文字,`error` 事件恰一次、數據參數 `null`,不補值、不連線、不寫入、不刪除);`insertGfs`/`delGfs` 之 `id` 為不可讀之值(非自有存取器)於「`id` 給了而非字串」之分支內探針(`isUnreadable(id)`),未改動「檢查之值即使用之值」之單次讀取設計;可讀而非字串者仍 `invalid id: not a string`(測試 `api-pk-given` 〈given unreadable id …〉改釘)。
4. (**已解除**,2026-11-20 omg569,第 569 項,見 R-PKOWN-01)原:`id` 須為**自有可列舉之資料屬性**(2026-11-19 omg492i 實測,修前即如此,非 omg492i 引入):不可列舉之自有 `id` 被 `cloneDeep` 與淺拷貝丟掉而視為未帶,`del`/`delGfs` 以 `get` 讀得而拒絕;定義於原型上之 `id`,`insertGfs` 之 `{ ...v }` 丟掉而視為未帶,其餘入口讀得其值(原型上為字串者寫入無 `id` 欄之列、`save` 以其覆寫或新增同值之列、`del`/`delGfs` 刪除同值之列;非字串者拒絕)。**現行**:繼承者與自有不可列舉者全入口一律視為未帶(R-PKOWN-01)。

## R-PKOWN-01 主鍵只認自有可列舉之資料屬性,繼承者視為未帶(2026-11-20,omg569,排程第 569 項全族;依 w-serv-orm R-OBJ-01 規則 7 ①與共同規則一)

**成因**:`cloneDeep` 保留原型、只複製自有可列舉鍵;`procPk` 以 `v.id` 讀得原型上之值而判「已帶」,而 BSON 只序列化自有可列舉之屬性。`del`/`delGfs`(`delGfs` 不複製)以 `get(v, 'id')` 沿原型讀得其值。實測(真 MongoDB 容器 `mongo:8`,standalone,入口 6 × 形狀 12 × 有無同值既有列 2 × `autoGenPk` 2 = 288 格):繼承字串 → `insert`/`insertBulk` 寫入**無 `id` 欄**之列(`resolve` 成功,與庫內同值之列不衝突)、`save` 以繼承值為查詢條件**覆寫同值之既有列**(`nModified:1`)或以該值新增、`del`/`delGfs` **刪除庫內同值之列/檔案**;繼承非字串(數字、物件)→ 既有拒絕(`invalid id: not a string`);`insertGfs` 因 `{ ...v }` 只展開自有可列舉屬性而修前即合規。

**規則句**

1. **主鍵只認自有可列舉之資料屬性**:列之 `id` 為**繼承**(原型鏈上,不論值之型別)或**自有不可列舉**者視為未帶:`autoGenPk` 開則補新主鍵(`setPk`:一律以 `Object.defineProperty` 設為自有可列舉資料屬性〔`writable`/`enumerable`/`configurable` 皆真,同賦值所建〕,**不用賦值**——原型之 `id` 為 frozen 或只有 getter 時,嚴格模式賦值拋 `TypeError`;`setPk` 內不查描述子〔呼叫端已判定未帶〕;非物件之列於補主鍵之前已拒收,見 R-ROWOBJ-01)、關則照既有之「未帶」處置(整批 reject `invalid data[<k>].id, autoGenPk is false`,`save` 亦同)。
2. **判定不得多讀有效輸入,亦不得執行繼承之存取器**(後半 2026-12-29 增,R-OWNDATA-01)。`procPk` 讀複本之 `v.id`(繼承之存取器已遮蔽),值為未帶即短路,給了才查描述子(`Object.prototype.propertyIsEnumerable.call(v, 'id')`,不呼叫 getter):`id === undefined || null || '' || !isOwnPk(v)`。`getDelPk` 對自有可列舉者讀其值;其餘以 `peek` 取資料屬性之值,有效字串者視為未給,已為無效之值〔繼承空字串、數字〕沿用原訊息。`Proxy` 之任何讀取皆執行其陷阱,且只有讀取其值才知是否可讀(拋錯者整批拒絕),故先讀值一次,值有效者才查描述子。
3. **`del`/`delGfs`**:繼承之主鍵(含自有不可列舉)視為未給主鍵,該筆 `ok:0` 附既有之無效主鍵訊息 `invalid id: not a string at [data[<k>].id]`,每筆一次 `error` 事件,同批皆不合格不連線,**不得刪除庫內同值之列/檔案**;`save` 不得以繼承值覆寫或 upsert 同值之列;`insert`/`insertBulk` 不得因繼承值而寫入無 `id` 欄之列。
4. `selectByPk`/`selectByPkGfs` 收純量,不適用(測試釘住傳列物件回 `null`、不連線、不發事件)。
5. **非主鍵欄之繼承可列舉欄位**:既有處置不變(BSON 只存自有可列舉屬性,繼承欄位不寫入;不在本規則範圍,測試釘住)。
6. `delGfs` 不複製 `data`:列為 `Proxy` 而僅以 `get` 陷阱虛擬 `id`、目標物件無該自有屬性者視為未帶(描述子查詢經 `getOwnPropertyDescriptor` 陷阱);查描述子拋錯者與元素讀取同通道(`invalid data: must be a readable value`,於 `getDelPk` 所在之 `try` 內)。

**站點全集**(盤點指令見下;判準:已套/不適用)

| 站點 | 取值 | 處置 |
|---|---|---|
| `procPk` ← `procDocs`(`insert`、`insertBulk` 共用)、`save`、`insertGfs`(3 個呼叫點) | `v.id` → `isOwnPk` | 已套(`setPk` 補值);`insertGfs` 之 `{ ...v }` 展開使繼承值不可見,`procPk` 為縱深 |
| `getDelPk` ← `del`(複製後之複本)、`delGfs`(原物件) | `isOwnPk` → `v.id`,其餘 `peek(v, 'id')`;`Proxy` 先讀 `v.id` 再 `isOwnPk` | 已套 |
| `chkDoc`/`chkPk(v.id)`、`saveOne` 之 `{ id: v.id }`、`_uploadGfs(v.id)` | 作用於 `procPk` 之後之複本(`id` 已為自有) | 不適用(下游) |
| `selectByPk`、`selectByPkGfs`、`select`/`delAll`/`delAllGfs`(條件) | 純量 `pk`/條件白名單 | 不適用 |

**修前/修後**(入口 × 形狀,seed 含與繼承值同值之既有列;探針 `probe-before/after` 共 288 格,修前後差異 120 格,皆為下列繼承形狀之 `autoGenPk` 真假分支)

| 入口 | 繼承字串/類別 getter/frozen 原型/自有不可列舉(有繼承值者) | 繼承數字、物件 |
|---|---|---|
| `insert`、`insertBulk` | 修前:寫入無 `id` 欄之列。修後:`autoGenPk` 開補新 UUIDv7、關整批 reject `autoGenPk is false`,既有同值之列原封不動 | 修前:整批 reject `not a string`。修後:同左(視為未帶) |
| `save` | 修前:同值列則覆寫(`nModified:1`)、無則以該值新增。修後:同上(補新 id/整批 reject),同值列不動 | 修前:該筆 `ok:0`。修後:視為未帶 |
| `del`、`delGfs` | 修前:刪除同值之列/檔案。修後:該筆 `ok:0`,`not a string`,不刪除 | 不變(`not a string`) |
| `insertGfs` | 不變(修前即補新 id/reject) | 不變 |

自有可列舉(含自有遮蔽繼承、自有存取器)、`id` 為 `undefined`/`null`/`''`/鍵不存在:全入口不變。繼承空字串:修前即未帶,不變(`del`/`delGfs` 仍 `string is empty`)。

**盤點指令**

(2026-12-30 實跑,註解內之命中不計)

- `Grep "propertyIsEnumerable" src/WOrmMongodb.mjs` → 恆為 1 處(`isOwnPk`);`Grep "isOwnPk\(" src/WOrmMongodb.mjs` → 1 處定義 + 3 處呼叫(`getDelPk` 2、`procPk` 1)。
- `Grep "getDelPk\(" src/WOrmMongodb.mjs` → 1 處定義 + 2 處呼叫(`del`、`delGfs`);`Grep "get\(v, 'id'\)" src/WOrmMongodb.mjs` → 0 處;`Grep "peek\(v, 'id'\)" src/WOrmMongodb.mjs` → 僅 `getDelPk` 內 1 處(呼叫端不得內聯另一份取值)。
- `Grep "procPk\(" src/WOrmMongodb.mjs` → 1 處定義 + 3 處呼叫(同 R-PKGIVEN-01);`Grep "\.id = " src/WOrmMongodb.mjs` → 0 處(補值不得以賦值,見規則句 1);`Grep "Object\.defineProperty\(v, 'id'" src/WOrmMongodb.mjs` → 僅 `setPk` 內 1 處。

**對應測試**(單檔:`npx mocha --no-parallel test/api-pk-own.test.mjs --timeout 180000`,約 1.5 分鐘,自建 docker 容器 `worm-test-mongodb-pkown`,環境變數 `WORM_PKOWN_CT` 可覆寫容器名):`test/api-pk-own.test.mjs` 408 案——入口 6(`insert`、`insertBulk`、`save`、`insertGfs`、`del`、`delGfs`)× 形狀 15(繼承字串/數字/物件/空字串、類別 getter〔字串、數字〕、frozen 原型、自有不可列舉〔無繼承、下有繼承字串〕、無 `id` 鍵、無原型且無 `id`;對照:自有可列舉、自有遮蔽繼承、自有欄位名為 `propertyIsEnumerable`/`hasOwnProperty`、無原型之自有 `id`)× seed 2(`same`:與繼承值同值之既有列〔字串 `a9`、字串 `123`、文件另有數字 `123`〕、`other`)× `autoGenPk` 2 = 360 案;`change` 事件資料之新 `id` 為自有可列舉可寫可設定之資料屬性 20 案;批次(逐筆各自判定、同批兩筆繼承不撞鍵、最小索引、同批之有效 `del`)、單一物件輸入、鍵全在原型上之單一物件(`iseobj` 早退之既有契約)、S2(`delGfs` 之 `Proxy` 陷阱記錄:未帶/無效值不查描述子、有效字串查一次、`get` 虛擬值與原型繼承值不刪;自有存取器僅讀一次;`null`/原始值列之既有訊息;`insert([{…}, null])`、`insert([5])` 原為原生錯誤,2026-12-24 起為 R-ROWOBJ-01 之固定詞彙)、`selectByPk`/`selectByPkGfs`(純量)、非主鍵欄之繼承欄位。修前(`git archive HEAD src`)408 案 142 紅/266 綠(綠者為自有 id 對照、繼承數字/物件之 `del`/`delGfs`、`insertGfs` 全部、`null`/原始值列之既有訊息等),修後 408 綠。

**變異**(須轉紅;於 `./tmp/omg569/mut/<名>/` 之複本執行,執行器為一次性腳本,不動 `src/`;基準 408/408 綠):21 項中 19 項轉紅、2 項等價存活——`procPk` 拿掉 `!isOwnPk`(101 紅)、`isOwnPk` 改 `in`(=修前行為,142 紅)、`isOwnPk` 改 `hasOwnProperty`(8 紅)、`isOwnPk` 改呼叫列物件自身方法 `v.propertyIsEnumerable('id')`(28 紅)、`procPk` 先查描述子再取值(1 紅)、`procPk` 只對字串查描述子(39 紅);`setPk` 改賦值(26 紅)、補值不可列舉(68 紅)、補值不可寫不可設定(20 紅);`getDelPk` 不查自有(42 紅)、先查描述子再取值(7 紅)、對任何字串即查(10 紅)、對任何給了之值即查(11 紅)、回 `''` 而非 `undefined`(41 紅);`del`、`delGfs` 兩站點各改回舊寫法 `get(v, 'id')`(18、24 紅);`procPk` 之 3 個呼叫點逐點改回舊寫法(`insert`、`insertBulk`、`save`;35、33、34 紅)。**等價存活 2 項**:`insertGfs` 之呼叫點改回舊 `procPk`、`insertGfs` 之展開改為保留原型——二者之一失效時另一道(展開只取自有可列舉屬性/`procPk`)仍擋住繼承值,故不可觀測(縱深);兩道同時移除(M18)則 33 案轉紅。

**已知限制**

1. `delGfs` 之 `Proxy` 列:僅以 `get` 陷阱虛擬 `id`、目標物件無該自有屬性者視為未帶(規則句 6;`del`、`insert` 系因複製後為普通物件,無此情形)。
2. 非主鍵欄之繼承可列舉欄位:各庫既有處置不變(本庫為不寫入),不在本規則範圍(規則句 5)。
3. 單一物件鍵全在原型上(`insert(Object.create({ id: 'a9' }))`,無自有鍵)為 wsemi `iseobj` 判無數據之早退(`{ n: 0, nInserted: 0, ok: 1 }`,`save`/`del` 為 `[]`),不在本規則範圍(測試釘住)。
4. **自有可列舉 `id` 而原型上有 frozen(唯讀)或僅 getter 之同名 `id`**(`Object.defineProperty(Object.create(Object.freeze({ id: 'zz' })), 'id', { value: 'a1', enumerable: true, writable: true, configurable: true })`):`cloneDeep` 複製時以賦值寫入而拋 `TypeError`,`insert`/`insertBulk`/`save`/`del` 整批 reject `invalid data: must be a readable value`;`insertGfs`(展開)、`delGfs`(不複製)正常處理。**修前即如此**(對 HEAD 實測),屬複製階段(R-READABLE-01)與本規則之交界,非本規則所引入,未改;是否改為以 `Object.defineProperty` 複製(自寫複製)需主控裁示。
