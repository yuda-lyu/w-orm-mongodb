# 規則帳本:寫入之全有全無、頂層鍵名、時限、關閉連線、事件之結果

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.六條規則皆於 2026-12-24 建立(晚於 1.2.87).

共同目標:呼叫端收到 `reject` 時庫內沒有本批資料;收到成功時被略過者只有主鍵已存在者;補償動作不刪到別人的資料;伺服器不回應時操作必在時限(含驅動建立新連線之時限,見 R-TIMEOUT-01)內落定.

各節之盤點指令以 Grep 對 `src/WOrmMongodb.mjs` 執行,命中數為 2026-12-24 實跑;註解與 JSDoc 內之命中另計者於表內註明.

## R-ATOMIC-01 `insert`、`insertBulk`、`insertGfs` 為全有全無,只有主鍵已存在者可略過

**規則句**

1. **略過之判定**.`insert` 與 `insertGfs` 只略過主鍵已存在者.重複鍵錯誤屬哪個索引,以伺服器訊息之固定開頭判定(`isDupIdx`:`E11000 duplicate key error collection: <db>.<cl> index: <索引名> `):資料表名與索引名在使用者資料之前,只比對開頭即不受資料內容影響.不得改用「訊息含某字樣」判定.驅動之逐筆寫入錯誤不帶 `keyPattern`,故無結構化欄位可用.
2. **主鍵與其他唯一欄位同時衝突**時伺服器只回報先檢查到之索引(依索引建立順序),故重複鍵而非主鍵索引者,須以主鍵再查一次:已存在即略過,不存在才是失敗.查證本身失敗者視為不存在(從嚴,依失敗處理).
3. **同批重複之主鍵**於送出前去除,只送首筆;`returnList` 依原輸入之位置回報.
4. **路徑**.去重後 1 筆者單次 `insertMany` 本即全有全無,不查部署、不用交易、不補償.2 筆以上依 `canUseTx`:有交易可用者(replica set、分片叢集)一律用交易;否則補償.
   - 交易(`_insertByTx`):交易內撞鍵會使整個交易作廢,故先以 `getExistIds` 查出已存在者,只送其餘.查後才被他方插入者:伺服器回可重試之衝突,由 `withTransaction` 重跑;若回重複鍵錯誤,以新交易整段再跑 1 次,仍為重複鍵錯誤才拋出.
   - 補償(`_insertByUndo`):`insertMany(ordered: false)`,逐筆錯誤全屬「主鍵已存在」者為略過;有任一筆不是,或逐筆錯誤為空(斷線、逾時,寫入與否不明),即清除本批後拋出.
5. **拋出之錯誤為真正失敗者**.驅動取第 1 筆逐筆錯誤為 `message` 與 `code`,該筆若為被略過者,換成第 1 筆真正失敗者之內容;該筆沒有訊息者用固定詞彙 `write operation failed`(同驅動之詞彙),不留被略過者之訊息.
   - **逐筆錯誤之索引為輸入陣列之位置**(`setErrIdx`):同批重複者與已存在者不送出,驅動所給者為送出位置,拋出前換回;補償與交易兩路徑皆同,清除失敗而置於 `cause` 者亦同.改寫驅動逐筆錯誤內層 `err.index`(外層之 `index` 為其存取器),改寫失敗不得影響其後之清除與拋出.
6. **清除**(`undoAndThrow`、`undoRows`).以本次於用戶端產生之 `_id` 刪除,每 10000 個一段.
   - `_id` 由本套件於送出前補上(`setRids`,`insert` 與 `insertBulk` 共用),**不得交由驅動補**:連線字串帶 `forceServerObjectId=true` 時驅動不補而由伺服器產生,失敗後即無從刪除;驅動於送出前即失敗者也可能只補了一部分.
   - 呼叫端不得給予 `_id`(R-KEYNAME-01)、列須為物件(R-ROWSHAPE-01)且不帶可呼叫之 `toBSON`(R-ROWOBJ-01)是本點成立之前提.
   - `undoRows` 仍濾除沒有 `_id` 之列(防護):`undefined` 會被序列化成 `null` 而刪到 `_id` 為 `null` 之列.
7. **清除失敗**.拋固定詞彙 `can not undo partial insert, some data may remain`(`ownErr`,不經遮罩),原錯誤經 `outErr` 遮除憑證後置於 `cause`,清除之錯誤交診斷輸出(標籤 `undo partial insert failed`).外層訊息不得引用 `cause` 之文字;JSDoc 與 README 須寫明 `cause` 可能含資料值.
8. **GridFS**.驅動之 GridFS 寫入不支援交易,兩種部署皆以清除達成:每檔上傳前先產生並記下 `files_id`,任一檔失敗(主鍵已存在者除外)即以 `delFiles` 清除本批全部.`delFiles` 先 `files` 後 `chunks`,他方先刪者為未命中而非錯誤;`delGfs`、`delAllGfs` 亦用它,回報之 `nDeleted` 為實際刪除數.
9. **GridFS 上傳逐塊送出**(`_writeGfs`,每塊同 `chunkSizeBytes`).一次交付整個檔案時驅動會同時送出全部 chunk,其一失敗時其餘仍在途,較晚寫入者會落在清除之後而殘留.
10. **查詢已存在者一律明定 `readPreference: 'primary'`**:次要節點可能尚未複製到,且交易內不得讀次要節點(連線字串帶 `readPreference` 時驅動即拋錯).

**站點全集**

| 站點 | 判準 | 處置 |
|---|---|---|
| `insert` | 2 筆以上 | 交易或補償 |
| `insertBulk` | 不分筆數 | 交易或補償;不略過任何衝突 |
| `insertGfs` | 不分筆數 | 清除 |
| `save` | 逐筆 `updateOne(upsert)`,單筆本即原子 | 不套;`isDupKeyError` 只供決定是否重試,**不得**改為只認主鍵索引(併發 `upsert` 時兩個唯一索引可能同時衝突而只回報其一,不重試會誤報失敗) |
| `del`、`delGfs` | 逐筆各自回報 | 不套 |
| `delAll`、`delAllGfs` | 可直接重送 | 不套,README〈限制〉寫明不保證全有全無 |

**盤點指令**

| 樣式 | 命中 | 說明 |
|---|---|---|
| `collection\.insertMany\(` | 4 | `_insertByTx`、`_insertByUndo`、`_insertBulkByTx`、`_insertBulkByCompensate` 各 1;新增者須歸入交易或補償 |
| `undoAndThrow\(` | 3 | 定義 1,呼叫 2(`undoRows`、`insertGfs`) |
| `undoRows\(` | 3 | 定義 1,呼叫 2(`insert`、`insertBulk` 之補償) |
| `setRids\(` | 3 | 定義 1,呼叫 2(`insert`、`insertBulk`);新增以 `_id` 補償之入口須先呼叫 |
| `delRids\(` | 3 | 定義 1,呼叫 2(`insert`、`insertBulk`),於補償之後、發事件之前(R-EVRES-01) |
| `setErrIdx\(` | 3 | 定義 1,呼叫 2(`_insertByTx`、`_insertByUndo`);`insertBulk` 全數送出,送出位置即輸入位置,不套 |
| `delFiles\(` | 5 | 定義 1,呼叫 4(`_uploadGfs` 清除已存在者所遺之 chunks、`insertGfs`、`delGfs`、`delAllGfs`) |
| `getExistIds\(` | 3 | 定義 1,呼叫 2 |
| `isDupIdx\(` | 3 | 定義 1,呼叫 2(`insert`、`_uploadGfs`) |
| `isDupKeyError\(` | 2 | 定義 1,呼叫 1(`save`) |
| `canUseTx\(` | 3 | 定義 1,呼叫 2 |
| `\.startSession\(` | 2 | `_insertByTx`、`_insertBulkByTx` |
| `\.deleteMany\(` | 4 | `undoRows`、`delFiles` 2、`delAll`;前三者之條件為本套件自建 |
| `openUploadStreamWithId\(`;`openUploadStream\(`;`bucket\.delete\(` | 1;0;0 | 上傳一律先定 `files_id`;不用驅動之逐檔刪除 |

**對應測試**

| 檔 | 內容 |
|---|---|
| `test/unit-insertatomic.test.mjs` | 真驅動連假伺服器(`test/tools/fakeMongod.mjs`):略過與失敗之分辨、第 1 筆真正失敗者、逐筆錯誤之索引、路徑選擇、查找與寫入與提交同屬一個交易(同一 `lsid` 與 `txnNumber`,`autocommit` 為 `false`)、交易重跑、清除之範圍與失敗、分段、`forceServerObjectId`、`w=0` |
| `test/unit-faultvalue.test.mjs` | `setErrIdx` 對兩種錯誤形狀、無效索引、凍結之錯誤 |
| `test/unit-gfsfail.test.mjs` | GridFS 之清除、清除失敗、他方先刪、已存在者不受影響、上傳逐塊 |
| `test/lib/api-atomic.mjs`(由 `api-basic`、`api-insertbulk-rs` 掛上) | 同一組案於真實之 standalone 與 replica set;含兩個行程同時寫入 |
| `test/api-insertbulk-rs.test.mjs` | 另一交易持有同一主鍵而提交或回滾、`readPreference`、`w=0` |
| `test/api-gfs.test.mjs` | 真伺服器上 `insertGfs` 之清除 |

**變異**(2026-12-24,機械變異工具對本檔五條規則之改動行,624 個候選抽 200):首輪殺 191,其餘 9 個中 5 個補案後轉為被殺,4 個為等價(`undoRows` 之濾除條件改取真值、上傳迴圈多推一塊空內容、無待查證者時仍進入查證、驅動恆有之 `insertedCount` 之預設值).分段大小(`nChunk`)失效會變成逐筆刪除,以 1 萬筆之案驗證時只會耗盡記憶體而不轉紅,故另有以 3 筆驗證指令數之案.假伺服器之中止交易只還原該交易自己寫入者:若還原成交易前之整份資料,他方於交易期間寫入者會一併消失,「交易外寫入」之變異即測不出.

**已知限制**

1. 補償不是交易:行程於寫入或補償途中中止者殘留;逾時或斷線而伺服器於補償之後才完成寫入者殘留;補償前他方已看得到該列,其 `insert` 得「已存在」、其 `save` 更新成功,該列其後隨補償消失.
2. 提交交易之回覆遺失者結果不明,但只會是全部寫入或全部未寫入.
3. 逾伺服器交易時限(預設 60 秒)之一批整批 `reject`,須由呼叫端分批.
4. `w=0` 時衝突與失敗皆無從得知,見 README〈限制〉;`insert`(含 `returnList` 之各筆)、`save`、`del`、`delAll`、`delGfs`、`delAllGfs` 之計數恆為 0(刪除類取實際刪除數),`insertGfs` 恆回報已寫入.
5. 主鍵已存在而該列又不合資料表之驗證條件者:伺服器先檢查驗證條件,故單筆(兩種部署)與 standalone 之多筆皆 `reject`;交易路徑先查出已存在者而不送,故為略過.兩者皆不留下資料,不另查證以求一致.
6. 索引名恆為 `id_1`、`filename_1` 之前提:本套件自行建立;既有同鍵而異名之索引者建立即失敗,不會進到判定.
7. 主鍵以逐字比對,資料表之預設定序須為二進位比對;不分大小寫之定序不支援,README〈限制〉寫明.
8. 未驗證:真實之分片叢集(只以假伺服器驗路徑判定)、`mongodb+srv` 連線字串、寫入已生效而寫入確認未達成(write concern 逾時)時之結果.
9. 拋出之錯誤另有驅動之 `insertedIds`(以送出位置為鍵),不換算.

## R-ROWOBJ-01 寫入之列不得帶可呼叫之 `toBSON`

**規則句**

1. `insert`、`insertBulk`、`save` 之各筆不得帶可呼叫之 `toBSON`(自有、不可列舉或繼承).不合者於連線前拒收,訊息為固定詞彙 `invalid data: not an object at [data[<k>]]`;`insert`、`insertBulk` 整批 `reject`,`save` 該筆 `ok: 0` 且同批其他筆照常.不是物件之元素另依 R-ROWSHAPE-01 整批拒絕,並先於本條.
2. 理由:驅動對帶 `toBSON` 者存其回傳值,不是本套件所檢核與補上 `id`、`_id` 之自有欄位;寫入之內容未經檢核,且失敗時以 `_id` 刪不到本批已寫入者,或刪到別人的列.
3. **複製之前判定**(`getPres`):不可列舉之 `toBSON` 於複本上看不出.取值以 `peek`,不執行存取器;以存取器提供之 `toBSON` 於複本上遮蔽(R-OWNDATA-01),驅動亦不會呼叫.自有之存取器於複製時讀成資料屬性,故複本上再判一次(`procDoc`).
4. 判定時拋錯者(`Proxy` 之陷阱)於此視為未帶,由其後之複製(不可讀者整批拒絕)或複本上之判定處置.逐筆各自判定,一筆拋錯不影響其他筆.
5. 先於補主鍵與其他檢核;`autoGenPk` 為假時,`save` 遇此種列而無 `id` 者亦只該筆 `ok: 0`.
6. 沒有 `toBSON` 之類別實例照收,只存自有可列舉之欄位.只管各筆本身,欄位之值不受限.
7. `insertGfs` 展開為新物件且只用 `id`、`u8a`,不套;`del`、`delGfs` 只讀 `id`,不套.

**盤點指令**:`getPres\(` 4(定義 1,呼叫 3:`insert`、`insertBulk`、`save`);`procDoc\(` 3(定義 1,呼叫 2:`procDocs`、`save`).新增把呼叫端之列交給 `insertMany`、`updateOne` 之入口,須經 `getPres` 與 `procDoc`.

**對應測試**:`test/unit-keyname.test.mjs`(各種帶 `toBSON` 之列 × 3 個入口、不連線、固定詞彙、呼叫端之物件不被改寫)與〈what stays accepted〉(對照).

## R-KEYNAME-01 資料頂層之鍵不得為 `_id`、含 `.`、以 `$` 開頭

**規則句**

1. `insert`、`insertBulk`、`save` 之資料,頂層之鍵為下列者於連線前拒收;訊息為固定詞彙,不寫出呼叫端之鍵名:
   - `_id`,含自有、不可列舉、繼承:`invalid data: key is reserved at [data[<k>]._id]`.
   - 自有可列舉而含 `.`:`invalid data: key contains "." at [data[<k>].<invalid key>]`.
   - 自有可列舉而以 `$` 開頭:`invalid data: key starts with "$" at [data[<k>].<invalid key>]`.
2. **`_id` 之判定在複製之前與之後各一次**.驅動以讀取 `doc._id` 判斷是否已有而決定要不要產生,BSON 則只送自有可列舉之鍵:繼承或不可列舉之 `_id` 會使「讀得之值」與「庫內之值」不同,補償即刪到別人的列而留下本批的列.深拷貝只取可列舉者,故不可列舉者須於複製前(`getPres`)判定;繼承者與可列舉者於複本上判定(`chkDoc`,檢查之值即使用之值).
   - 兩處之判定皆只看鍵是否存在,不讀其值,故不執行存取器;以存取器提供之 `_id` 亦為保留鍵.
   - 本套件自行加上之 `_id` 於寫入結束後、發事件前移除(R-EVRES-01),故事件之 `data` 可直接交給 `insert`、`save`.
3. 巢狀物件內之鍵不限:`save` 之 `$set` 只把頂層之鍵當成路徑.
4. 通道同孤立代理字元(R-ORMSTR-01):`insert`、`insertBulk` 整批 `reject` 且不連線;`save` 該筆 `ok: 0` 且同批其他筆照常.檢核順序為主鍵、字串良構、頂層鍵名.
5. 判定放在本套件,不移到 wsemi 之 `chkOrmData`:只有本後端以 `$set` 與 `_id` 運作,放共用函數會使其他後端一併拒收.
6. `insertGfs` 只寫 `id` 與 `u8a`,不檢.

**盤點指令**:`getPres\(` 4(見 R-ROWOBJ-01);`chkDoc\(` 2(定義 1,呼叫 1 於 `procDoc`);`getMsgRid\(` 3(定義 1,呼叫 2:`chkDoc`、`procDoc`);`\$set` 於程式碼 1(`save` 之 `updateOne`),另註解 1.新增任何把呼叫端之鍵交給 `$set` 等更新運算子之處,須先經 `procDoc`.

**對應測試**:`test/unit-keyname.test.mjs`(三個入口 × 三種鍵、繼承與不可列舉、讀取時拋錯之 `_id`、不連線、同批其他筆、庫內既有之列不被刪除、巢狀鍵對照);真伺服器案於 `test/lib/api-atomic.mjs`.

**已知限制**:空字串鍵不在本規則,`save` 由伺服器拒絕並回 `ok: 0`.

## R-TIMEOUT-01 操作皆有時限

**規則句**

1. 選項為 `opt.connectTimeoutMs`(驅動之 `serverSelectionTimeoutMS`)與 `opt.queryTimeoutMs`(驅動之 `socketTimeoutMS`,預設 300000);名稱與預設與 w-orm-postgresql 一致,改動須兩套件一起.
2. 有效值為 `iseint(v, { use: 'timer', min: 1 })`,轉為數字後使用;可讀而無效者視為未給;不可讀者建構時同步拋 `invalid opt.<名>: must be a readable value`.各鍵於建構時只讀一次.
3. 優先序:選項之有效值、連線字串之同義參數、預設.驅動以選項蓋過連線字串,故 `connectTimeoutMs` 未給時不傳;`queryTimeoutMs` 未給時,連線字串沒有 `socketTimeoutMS=`(不分大小寫)才傳預設.
4. 不使用驅動之 `timeoutMS`(現行驅動無作用),不改 `connectTimeoutMS` 與心跳設定(它同時是監控連線之時限,調小會使忙碌而正常之伺服器被判為斷線).
   - 故每次建立新連線另受 `connectTimeoutMS`(預設 30 秒,只能由連線字串設定)限制,規則句 1 之兩選項不影響它.逾時之連線不再使用,驅動之自動重試、補償之刪除、關閉連線各須另建新連線,整機不回應時可能多等兩次以上;落定之上限為三項時限合計,README〈時限〉與 JSDoc 須寫明.
   - `connectTimeoutMs` 不宜低於 1000 毫秒:斷線後驅動至少隔 500 毫秒才重新探測伺服器,時限過短則補償之刪除等不到可用伺服器而失敗.不在程式內設下限,只寫明於 README 與 JSDoc.
5. 逾時之錯誤補 `code: 'TIMEOUT'`(`markTimeout`),類別、`name`、`message` 不動.只以驅動之類別判定(`MongoServerSelectionError`、`MongoNetworkTimeoutError`,以及 `cause` 為 `MongoNetworkTimeoutError` 之 `MongoNetworkError`),不比對訊息.最後一種為整機不回應時由驅動之監控先中斷執行中之指令者;`cause` 不是逾時者為一般斷線,不標;`insertMany` 逾時者為 `MongoBulkWriteError` 而逾時錯誤在其 `errorResponse`,須一併看.已有 `code` 者不改.補碼集中於 `outErr`,在遮罩之前.
6. 時限為單一指令之上限,不是整個操作之上限;估法見 README〈時限〉.
7. 補償或清除亦失敗者,最外層為固定詞彙之錯誤而沒有 `code`,逾時與否看 `err.cause.code`;README 之範例須同時判斷兩處.

**盤點指令**:`readMs\(` 3(定義 1,呼叫 2);`markTimeout\(` 2(定義 1,呼叫 1 於 `outErr`);`new MongoClient\(` 1 且第二引數為 `optClient`.

**對應測試**:`test/unit-timeout.test.mjs`(11 個函數各自於指令不回應時落定、`hello` 不回應、整機不回應而由監控先中斷、有效值與無效值交給驅動之結果、連線字串之優先序、不可讀之選項、斷線與重複鍵不得被標、`cause` 不是逾時之網路錯誤不得被標).

**已知限制**

1. 只有用戶端時限:逾時後伺服器可能仍在執行,寫入之結果不明.單筆寫入遇斷線者結果同樣不明,且不帶 `code`.
2. 伺服器收下連線而不回應握手者,`reject` 之當下該連線可能仍在(見 R-CLOSE-01).
3. 交易路徑由驅動於 120 秒內反覆重試,每次另含中止交易之指令,故上限約為 120 秒加 3 倍時限(預設值時約 15 分鐘),調小 `queryTimeoutMs` 不縮短這 120 秒.測試不得以「數秒內落定」要求此路徑.
4. 逐筆結果(`save`、`del`、`delGfs`)之 `err` 為字串,不帶代碼.

## R-CLOSE-01 關閉連線失敗不改變操作之結果

**規則句**:`closeClient(client, mode)` 於 `finally` 執行時結果已定案,關閉失敗只交診斷輸出(標籤 `client end failed`,摘要含操作別),不拋出.已成功者照常 `resolve` 並發 `change`;已失敗者以原錯誤 `reject` 並發 `error` 事件,不得被關閉之錯誤取代.讀取類亦同.

**盤點指令**:`closeClient\(` 12(定義 1,呼叫 11,各帶自己之操作別);`client\.close\(\)` 1(`closeClient` 內).

**對應測試**:`test/unit-closefail.test.mjs`(11 個函數 × 操作成功與失敗);`test/unit-diagwire.test.mjs` S3(遮罩);`test/unit-closeconn.test.mjs`(11 個函數 × 握手、認證、指令各回錯誤而伺服器不關線:`reject` 之當下未關閉之連線為 0).

**已知限制**:伺服器收下連線而不回應握手者,`reject` 之當下仍有 1 條連線,為驅動之監控連線,沒有公開介面可中止;由驅動於 `connectTimeoutMS`(預設 30 秒)內關閉(`unit-closeconn` 釘住其終會關閉).

## R-EVRES-01 `change` 事件之 `res` 為複本,`data` 不含 `_id`

**規則句**

1. `emitChange` 於有訂閱者時才發出,並傳 `cloneDeep(res)`:訂閱函數改寫之不得影響回傳值.無訂閱者時不複製(大量列之 `returnList` 省去一次複製).`data` 不複製,屬呼叫端輸入之複本.派發方式見 R-EVSEND-01.
2. `insert`、`insertBulk` 於寫入結束後、發事件前移除自己加上之 `_id`(`delRids`),成功與失敗皆然.`_id` 為內部欄位,留在 `data` 內者再交給 `insert`、`save` 會因 R-KEYNAME-01 被拒收.
3. 移除須在補償(`undoRows`)之後:補償以 `_id` 刪除.

**盤點指令**:`cloneDeep\(` 1(`emitChange`);`delRids\(` 3(定義 1,呼叫 2).

**對應測試**:`test/unit-resopt.test.mjs`〈change event〉(8 個整批發出之函數與 `save` 逐筆之 `insert` 事件);`test/unit-eventsend.test.mjs`(`data` 不含 `_id`,可再交給 `save`、`insert`);`test/api-diaglog.test.mjs`(固定預期值).
