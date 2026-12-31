# w-orm-mongodb
An operator for mongodb in nodejs.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-orm-mongodb.svg?style=flat)](https://npmjs.org/package/w-orm-mongodb) 
[![license](https://img.shields.io/npm/l/w-orm-mongodb.svg?style=flat)](https://npmjs.org/package/w-orm-mongodb) 
[![npm download](https://img.shields.io/npm/dt/w-orm-mongodb.svg)](https://npmjs.org/package/w-orm-mongodb) 
[![npm download](https://img.shields.io/npm/dm/w-orm-mongodb.svg)](https://npmjs.org/package/w-orm-mongodb) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-orm-mongodb.svg)](https://www.jsdelivr.com/package/npm/w-orm-mongodb)

## 定位
以MongoDB為後端之w-orm系列資料庫操作套件

## 何時用 / 不適用
- 適用:已有 MongoDB 伺服器,要以 w-orm 系列共用之函數存取文件數據
- 適用:要以 GridFS 儲存大型二進位內容(專屬函數 `insertGfs`、`selectByPkGfs`、`delGfs`、`delAllGfs`)
- 不適用:免架設伺服器之本機內嵌情境,請用 w-orm-lmdb、w-orm-level 或 w-orm-lowdb
- 不適用:關聯式資料庫請用 w-orm-reladb 或 w-orm-postgresql;需聚合管線、正規表示式查詢等 MongoDB 原生功能者請直接用官方 driver(`find` 僅支援系列白名單)

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WOrmMongodb | [opt], [opt.url], [opt.db], [opt.cl], [opt.autoGenPk], [opt.connectTimeoutMs], [opt.queryTimeoutMs], [opt.logDetail], [opt.funLog] | 操作資料庫(MongoDB) |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-orm-mongodb
```

## 用法

前置條件:本機已啟動 MongoDB(`127.0.0.1:27017`)。實例之方法為 `select(find)`、`selectByPk(pk)`、`insert(data, option)`、`insertBulk(data)`、`save(data, option)`、`del(data)`、`delAll(find)`、`insertGfs(data)`、`selectByPkGfs(pk)`、`delGfs(data)`、`delAllGfs(find)`,並發出 `change`、`error` 事件。

```js
import WOrm from 'w-orm-mongodb'

let wo = WOrm({ url: 'mongodb://127.0.0.1:27017', db: 'worm', cl: 'users' })

console.log(await wo.insert([{ id: 'peter', value: 123 }, { id: 'rosemary', value: 456 }]))
// => { n: 2, nInserted: 2, ok: 1 }
console.log(await wo.selectByPk('peter'))
// => { id: 'peter', value: 123 }
console.log(await wo.select({ value: { $gt: 200 } }))
// => [ { id: 'rosemary', value: 456 } ]
console.log(await wo.save({ id: 'peter', value: 321 }))
// => [ { n: 1, nInserted: 0, nModified: 1, ok: 1 } ]
console.log(await wo.del([{ id: 'peter' }, { id: 'rosemary' }]))
// => [ { n: 1, nDeleted: 1, ok: 1 }, { n: 1, nDeleted: 1, ok: 1 } ]

//GridFS
console.log(await wo.insertGfs({ id: 'file-1', u8a: new Uint8Array([1, 2, 3]) }))
// => { n: 1, nInserted: 1, ok: 1 }
let f = await wo.selectByPkGfs('file-1')
console.log(f.u8a.length)
// => 3
console.log(await wo.delGfs({ id: 'file-1' }))
// => [ { n: 1, nDeleted: 1, ok: 1 } ]
```

#### Example for collection
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-mongodb/blob/master/g-basic.mjs)]
```alias
import WOrm from './src/WOrmMongodb.mjs'
//import WOrm from './dist/w-orm-mongodb.umd.js'

let opt = {
    url: 'mongodb://username:password@127.0.0.1:27017',
    db: 'worm',
    cl: 'users',
}

let rs = [
    {
        id: 'id-peter',
        name: 'peter',
        value: 123,
    },
    {
        id: 'id-rosemary',
        name: 'rosemary',
        value: 123.456,
    },
    {
        id: '',
        name: 'kettle',
        value: 456,
    },
]

let rsm = [
    {
        id: 'id-peter',
        name: 'peter(modify)'
    },
    {
        id: 'id-rosemary',
        name: 'rosemary(modify)'
    },
    {
        id: '',
        name: 'kettle(modify)'
    },
]

async function test() {

    //wo
    let wo = WOrm(opt)

    //on change, 操作整批成功後發出(含0筆異動, 實際筆數看res)
    wo.on('change', function(mode, data, res) {
        console.log('change', mode)
    })

    //on error, 操作發生錯誤時發出, 整批性錯誤於reject前、逐筆失敗於該筆定案後
    //註: 事件僅為附加通知, 錯誤仍可由reject或逐筆之err欄位取得; 正常結果不會發出
    wo.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })

    //delAll
    await wo.delAll()
        .then(function(msg) {
            console.log('delAll then', msg)
        })
        .catch(function(msg) {
            console.log('delAll catch', msg)
        })

    //insert
    await wo.insert(rs)
        .then(function(msg) {
            console.log('insert then', msg)
        })
        .catch(function(msg) {
            console.log('insert catch', msg)
        })

    //save
    await wo.save(rsm, { autoInsert: false })
        .then(function(msg) {
            console.log('save then', msg)
        })
        .catch(function(msg) {
            console.log('save catch', msg)
        })

    //select all
    let ss = await wo.select()
    console.log('select all', ss)

    //select
    let so = await wo.select({ id: 'id-rosemary' })
    console.log('select', so)

    //select by $and, $gt, $lt
    let spa = await wo.select({ '$and': [{ value: { '$gt': 123 } }, { value: { '$lt': 200 } }] })
    console.log('select by $and, $gt, $lt', spa)

    //select by $or, $gte, $lte
    let spb = await wo.select({ '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 200 } }] })
    console.log('select by $or, $gte, $lte', spb)

    //select by $or, $and, $ne, $in, $nin
    let spc = await wo.select({ '$or': [{ '$and': [{ value: { '$ne': 123 } }, { value: { '$in': [123, 321, 123.456, 456] } }, { value: { '$nin': [456, 654] } }] }, { '$or': [{ value: { '$lte': -1 } }, { value: { '$gte': 400 } }] }] })
    console.log('select by $or, $and, $ne, $in, $nin', spc)

    //select by regex, $regex與$options不在條件(find)白名單內(會reject), 需要模糊比對時改為select後於記憶體過濾
    let sr = ss.filter(function(v) {
        return /PeT/i.test(v.name)
    })
    console.log('selectReg', sr)

    //selectByPk, 由id直接查找單筆, 不需如select提取全部符合數據再處理
    let sbi = await wo.selectByPk('id-rosemary')
    console.log('selectByPk', sbi)

    //selectByPk by id not existed
    let sbn = await wo.selectByPk('id-not-existed')
    console.log('selectByPk by id not existed', sbn)

    //del
    let d = ss.filter(function(v) {
        return v.name === 'kettle'
    })
    await wo.del(d)
        .then(function(msg) {
            console.log('del then', msg)
        })
        .catch(function(msg) {
            console.log('del catch', msg)
        })

}
test()
// change delAll
// delAll then { n: 0, nDeleted: 0, ok: 1 }
// change insert
// insert then { n: 3, nInserted: 3, ok: 1 }
// change save
// save then [
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 1, nInserted: 0, nModified: 1, ok: 1 },
//   { n: 0, nInserted: 0, nModified: 0, ok: 1 }
// ]
// select all [
//   { id: 'id-peter', name: 'peter(modify)', value: 123 },
//   { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 },
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   }
// ]
// select [ { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 } ]
// select by $and, $gt, $lt [ { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 } ]
// select by $or, $gte, $lte [
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   }
// ]
// select by $or, $and, $ne, $in, $nin [
//   {
//     id: 'id-rosemary',
//     name: 'rosemary(modify)',
//     value: 123.456
//   },
//   {
//     id: {random id},
//     name: 'kettle',
//     value: 456
//   }
// ]
// selectReg [ { id: 'id-peter', name: 'peter(modify)', value: 123 } ]
// selectByPk { id: 'id-rosemary', name: 'rosemary(modify)', value: 123.456 }
// selectByPk by id not existed null
// change del
// del then [ { n: 1, nDeleted: 1, ok: 1 } ]
```

## 破壞性變更

### `insertGfs`、`delGfs`之每一列皆檢查可否讀取、`u8a`只存入其本身之位元組(晚於1.2.94)

函數之名稱、引數、回傳形狀與事件之名稱、引數皆不變。不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `insertGfs`、`delGfs`之陣列內有2筆以上，其中有讀取`Symbol.toStringTag`即拋錯之物件 | 照常處理 | 整批`reject`：`invalid data: must be a readable value`，`error`事件恰一次且數據參數為`null`，不連線；與只有該筆時相同，亦同`insert`系 | 先濾除，或另建一般物件，如`{ id: v.id, u8a: v.u8a }` |
| `insertGfs`之`u8a`自帶名為`buffer`、`byteOffset`、`byteLength`之屬性 | 依該些屬性取得位元組 | 存入`u8a`本身之位元組，不讀取該些屬性 | 無 |

### 內建型別之值不是一列、內容不能讀取之位元組值拒收(晚於1.2.93，`w-orm-*`系列一致)

函數之名稱、引數、回傳形狀與事件之名稱、引數皆不變。不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `Blob`、`File`、`URL`、`Headers`、`AbortSignal`等內建型別之值與其子類別之實例，掛有欄位者；以內建類別之原型為原型之物件(`Object.create(Map.prototype)`、以函數寫成之`Error`子類別) | 存入其自有欄位 | 不是一列：在陣列內者`insert`、`insertBulk`、`save`整批`reject`(`invalid data[<k>]: must be an object`)，單獨給予者視為無數據，`del`不刪除 | 先取出欄位，如`insert({ ...v })`。自訂類別，含繼承`EventTarget`者，不受影響 |
| 位元組值所用之`ArrayBuffer`已縮小(`resize`)而容不下該值 | 存為0個位元組 | 整批`reject`：`invalid data: must be a readable value` | 縮小前先取得複本 |
| `insertGfs`之`u8a`為上列之值 | 存成空檔 | 連線前整批`reject`：`invalid data[<k>].u8a: must be a readable value` | 同上 |
| `opt`為`Blob`、`File`、`DOMException`等內建型別之值 | 照讀其上之`url`等 | 建構時`throw`：`invalid opt: must be an object` | 給一般物件 |

### 批次內不是物件之元素整批拒收、無效`Date`存為`null`、事件資料不含`_id`、每個訂閱函數皆被呼叫、原型上之存取器不執行(晚於1.2.92)

函數之名稱、引數、回傳形狀與事件之名稱、引數皆不變。不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `insert`、`insertBulk`之陣列內有不是物件之元素(`null`、數字、字串、陣列、函數、`Date`、`Map`等) | 整批`reject`，訊息為`invalid data: not an object at [data[<k>]]` | 整批`reject`，訊息為`invalid data[<k>]: must be an object`，先於主鍵之檢核 | 以訊息文字判斷者改比對新訊息；或先濾除，如`rows.filter((v) => v)` |
| `save`之陣列內有上述元素 | 該筆`ok: 0`，同批其他筆照常寫入 | 整批`reject`，不寫入任何一筆，訊息同上 | 先濾除，或改接`catch` |
| `insert`、`insertBulk`、`save`之列帶自訂`Symbol.toStringTag` | 不在陣列內者視為無數據；在陣列內者拒收 | 有自有可列舉之欄位者為一列，存入該些欄位；`del`以其`id`刪除 | 不要存入者先行濾除 |
| 資料內之無效`Date`(如`new Date('abc')`，含巢狀物件與陣列元素) | 存成`1970-01-01T00:00:00.000Z` | 存為`null` | 先前誤存為1970年者須自行查出更正。條件(find)內之無效`Date`仍`reject` |
| `insert`、`insertBulk`之`change`、`error`事件之`data` | 各列含本套件加上之`_id` | 不含`_id`，可直接再交給`insert`、`save` | 不要自事件取用`_id` |
| `Buffer`之記憶體已被轉移(`structuredClone`、`postMessage`之轉移清單) | 存為0個位元組 | 整批`reject`：`invalid data: must be a readable value`，同型別陣列 | 寫入後才轉移 |

另有兩項現行行為，使用端須留意：

- 同一事件之每個訂閱函數皆被呼叫；拋錯者與被`reject`之`async`訂閱函數各輸出一次診斷，不影響操作與其他訂閱函數。故不能以拋錯阻止其他訂閱函數，須於各函數內判斷。
- 列之原型上之存取器不執行、不檢核，於事件之`data`內取值為`undefined`。需要該值者改為自有欄位，如`{ ...v, name: v.name }`。

### `opt`、`opt.url`、`opt.db`、`opt.cl`給了而無效者，建構時拋錯(晚於1.2.90，`w-orm-*`系列一致)

不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `opt.url`、`opt.db`、`opt.cl`為空字串、`0`、`false`、`NaN` | 忽略而用預設值(`mongodb://127.0.0.1:27017`、`worm`、`test`)，資料寫進沒有人指定之資料表而沒有任何提示 | 建構時拋`invalid opt.<名>: must be a non-empty string`，不建立連線 | 常見於環境變數已設而內容為空：給有內容之字串，或不給該鍵以使用預設值。先前誤寫之資料在預設之資料庫或資料表內 |
| 上列三鍵為其他非字串(數字、`URL`物件、`String`包裝物件、陣列等) | 建構成功，於各操作時才由驅動拋錯，或以其轉成之文字連線 | 同上 | 給字串，如`url.href`、`String(v)` |
| `opt`給了而不是物件(字串、數字、陣列、函數、`Map`、`Date`等) | 字串、數字等原始值拋原生`TypeError`；陣列、函數等照收而全部用預設值 | 建構時拋`invalid opt: must be an object` | 給`{ url, db, cl }`。類別實例與無原型物件照收 |
| `opt`為`null` | 拋原生`TypeError` | 視為未給，全部用預設值，同`undefined` | 無 |

三鍵為`undefined`或`null`者仍為未給，使用預設值。

### `insert`、`insertBulk`、`save`之`undefined`欄視為未給、`[{}]`為一列、同一物件於一批出現多次者各為一列、無數據時仍檢核選項(晚於1.2.88，`w-orm-*`系列一致)

不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `save`既有之列，欄值為`undefined` | 存成`null`，庫內既有之值被清掉 | 視為未給：保留庫內之值，不計入內容是否相同 | 以`undefined`清空欄位者改給`null` |
| `insert`、`insertBulk`、`save`所新增之列，欄值為`undefined` | 存成`null` | 不存入該鍵 | 需要`null`者明確給`null` |
| 讀回上述新增之列 | 該欄為`null` | 沒有該欄，取值為`undefined` | 以`=== null`判斷者改用`== null`；以條件查詢者用`{ 欄: null }`，值為`null`與沒有該欄之列皆命中 |
| 巢狀物件、`Map`內某鍵之值為`undefined`(三個函數) | 該鍵存成`null` | 不存入該鍵。`save`仍以巢狀物件整個取代原欄位，故庫內同名之巢狀鍵不保留；陣列內之`undefined`仍存為`null` | 需要`null`者明確給`null`；`save`須保留原巢狀鍵者先讀出再合併 |
| 同一物件於一批內出現多次而未帶`id`，如`insert([row, row])` | `insert`只寫入1筆；`insertBulk`整批`reject`；`save`只存成1筆 | 各自補`id`，寫入多筆 | 只要1筆者先行去除重複 |
| 同一物件既為某一列，又為另一列之欄值 | 該欄值被補上`id`(`insert`、`insertBulk`另有`_id`) | 欄值不變 | 無 |
| `data`為`[{}]`(陣列只有1筆，該筆為沒有可列舉欄位之物件) | 視為無數據，回`{ n: 0, nInserted: 0, ok: 1 }`或`[]` | 為一列沒有主鍵之資料：`insert`、`insertBulk`、`save`補`id`後寫入(`autoGenPk`為`false`者整批`reject`)；`insertGfs`整批`reject`；`del`、`delGfs`該筆`ok: 0` | 不要寫入空列者先行濾除。不在陣列內之`{}`仍為無數據 |
| `save`無數據(如`[]`)，而`option`或`option.autoInsert`讀取即拋錯 | 回`[]` | 整批`reject`，同有數據時 | 無 |

舊版已存成`null`之欄不遷移，讀回仍為`null`，故同一資料表可能兩種並存。`save`同批內`id`相同者亦不變，依輸入次序套用，以最後一筆為準。帶`id`之同一物件出現多次者，結果與儲存內容不變，惟`insertBulk`整批`reject`之訊息所指之索引由`_id_`改為`id_1`(`code`仍為`11000`)，`insert`之`change`事件資料內各列之`_id`不再相同。

### `insert`、`insertGfs`改為全有全無、只收一般物件、拒收三種頂層鍵名、操作皆有時限、關閉連線失敗不改變結果(晚於1.2.87)

目標為：收到`reject`時庫內沒有本批資料，收到成功時被略過者只有主鍵已存在者，伺服器不回應時操作必在時限(含驅動建立新連線之時限，見〈時限〉)內落定。不保留舊行為，亦不提供相容選項：

| 項目 | 原行為(Before) | 現行為(Now) | 呼叫端須做之事(What to do) |
|---|---|---|---|
| `insert`遇主鍵以外之唯一欄位衝突(如`email`另有唯一索引) | 視同主鍵已存在：回`nInserted: 0`、`ok: 1`，不發`error`事件 | 整批`reject`，`code`為`11000` | 原以`nInserted: 0`判斷此種衝突者，改接`catch` |
| `insert`多筆而其中一筆失敗(唯一欄位衝突、驗證失敗、斷線等) | 其餘各筆已寫入；`reject`之訊息可能是主鍵重複而非真正原因 | 本批皆不寫入；`reject`之訊息與`code`為真正失敗者 | 依賴部分寫入者改為逐筆呼叫。standalone之限制見〈限制〉 |
| replica set、分片叢集上2筆以上之`insert`，連線字串帶`w=0` | 寫入並回`nInserted: 0` | 整批`reject`且不寫入(交易不支援`w=0`) | 改用預設之寫入確認，或逐筆呼叫 |
| replica set、分片叢集上2筆以上之`insert` | 不使用交易，不受交易時限限制 | 以交易寫入，受伺服器之交易時限限制(預設60秒)，超過者整批`reject`且不寫入 | 大量數據分批呼叫 |
| `insert`之`option.returnList`為`true`，連線字串帶`w=0` | 各筆`nInserted`恆為`1`，已存在者亦然 | 恆為`0`，與預設模式之合計一致 | 需要逐筆結果者不可使用`w=0` |
| `insert`、`insertBulk`、`save`之某筆不是一般物件(見〈資料之列〉) | `Map`存入其項目，帶`toBSON`者存入其回傳值，皆未經檢核；帶`Symbol.toStringTag`之類別實例照存；`null`、數字、字串整批以原生錯誤`reject`；陣列、`Date`於`save`存成無意義之列 | `insert`、`insertBulk`整批`reject`且不連線，`save`該筆`ok: 0`，訊息為`invalid data: not an object at [data[<k>]]` | 寫入前轉為一般物件，如`Object.fromEntries(map)`、`{ ...v }` |
| `insert`、`insertBulk`、`save`之資料頂層鍵為`_id`(含繼承、不可列舉者)、含`.`、以`$`開頭 | 接受：自備之`_id`於`insertBulk`失敗時會使庫內既有之列被刪除；`save`把含`.`之鍵當成巢狀路徑而改寫他欄，`insert`則存成同名之欄 | `insert`、`insertBulk`整批`reject`且不連線，`save`該筆`ok: 0`(訊息見〈資料之鍵名〉) | 寫入前去除`_id`；更新巢狀欄位者改給整個物件 |
| 單一指令之時限 | 不限時，伺服器不回應時操作永不落定 | 預設5分鐘(`opt.queryTimeoutMs`)，逾時者`reject`，`code`為`'TIMEOUT'`；補償或清除亦失敗者在`err.cause.code` | 長時間之刪除或建索引調大`queryTimeoutMs`；寫入逾時者結果不明，先查再決定是否重試(見〈時限〉) |
| 操作已有結果而關閉連線失敗 | 一律`reject`為關閉之錯誤，已成功者亦然，且不發`error`事件 | 不影響結果：成功者照常`resolve`並發`change`，失敗者以原錯誤`reject`並發`error` | 需要得知關閉失敗者用`opt.funLog`(標籤`client end failed`) |
| `insertGfs`多檔而其中一檔失敗 | 先前之檔留存，失敗之檔遺留讀不到之`chunks` | 本批之檔案與`chunks`皆清除後`reject` | 依賴部分寫入者改為逐檔呼叫 |
| `delGfs`、`delAllGfs`執行中檔案被他方先刪除 | `delGfs`該筆`ok: 0`；`delAllGfs`整批`reject`而其餘檔案未刪 | 視為未命中，屬正常結果；計數改為實際刪除數，故連線字串帶`w=0`者恆為`0`(原為命中數) | 判斷是否刪除看`nDeleted`；需要計數者不可使用`w=0` |
| `save`之`option.autoInsert`為可讀而非布林值(`null`、`0`、`''`、`'false'`、`1`、`{}`、`Boolean`包裝物件) | 不新增而回`ok: 1` | 視為未給，用預設`true`而新增 | 不要新增者明確給`false` |
| 各入口之`data`為長度1之陣列，其`[0]`之值可讀而讀取屬性描述子即拋錯(特製之`Proxy`) | 視為不可讀，整批`reject` | 依其值照常處理(`[0]`為空者即無數據) | 無 |
| `change`事件之`res` | 與回傳值為同一物件，訂閱函數改寫之即改到回傳值 | 複本 | 不得以改寫`res`影響回傳值 |

補償或清除本身失敗時，`reject`之訊息由刪除之錯誤改為固定詞彙`can not undo partial insert, some data may remain`，原錯誤置於`cause`(連線憑證已遮罩，但可能含資料值，不得原樣回給遠端)。

### 建構子不改寫傳入之`opt`、錯誤訊息改用`wsemi`之`getErrorMessage`(空訊息為`unknown error`)、`writeErrors`索引改只認有效整數(需`wsemi`≥1.9.116，不保留舊行為)

| 項目 | 原行為 | 現行為 |
|---|---|---|
| 建構`WOrm(opt)`時`opt.url`、`opt.db`、`opt.cl`未給 | 把預設值(`mongodb://127.0.0.1:27017`、`worm`、`test`)**寫回呼叫端之`opt`**；凍結、封存、不可擴充或屬性唯讀之`opt`於建構時拋`TypeError` | 預設值只存於實例內部，**不寫回`opt`**(建構後`opt.url`等仍為未給)，凍結之`{}`亦可建構，同一個`opt`可建構多個實例；實例所用之位址、資料庫、資料表名稱與預設值不變。`opt`為`null`或原始值者之處置見上方「晚於1.2.90」一節 |
| 逐筆失敗之`err`(`save`、`del`、`delGfs`)與`error`事件之訊息參數，其錯誤值之訊息為空(如`new Error('')`、`undefined`、`null`、空字串、`NaN`) | `'Error'`、`'undefined'`、`'null'`、空字串等 | 固定詞彙`unknown error`(`ok: 0`之`err`不再為空字串，與`w-orm-*`系列同詞彙)；其餘情形之訊息文字不變，非空訊息遮罩憑證之行為不變；固定詞彙`unknown error`為本套件自身之詞彙，不經遮罩(密碼恰為`error`、`unknown`者亦原樣，不會變成`unknown ***`) |
| 外來錯誤值為無原型物件(`Object.create(null)`)或`toString`拋錯之物件 | 取得訊息時拋`TypeError`：逐筆失敗之`err`不得，`error`事件靜默丟失並記`error handler threw` | 一律得非空字串，`error`事件恰發一次 |
| 外來錯誤值之`message`為非字串(如`{ message: 123 }`)或無`message`之物件(如`{ code: 1 }`) | `'[object Object]'` | 數字轉字串(`'123'`)、物件轉其JSON文字 |
| `insert`(`returnList: true`)驅動回之`writeErrors`索引為數字字串(`'1'`、`' 1 '`、`'1.0'`、`'01'`) | 被記成不同之鍵而遺漏該筆之標記 | 與數字`1`等價；小數、負數、`Infinity`等無效索引不被記入 |

### 主鍵(`id`)只認自有可列舉之資料屬性，繼承者視為未帶(第569項，`w-orm-*`系列一致)

列之`id`若為**繼承**(定義於原型鏈上，如`Object.create({ id: 'a9' })`、類別原型上之`get id()`、frozen原型，不論繼承值為字串、數字或物件)或**自有不可列舉**，視為「未帶主鍵」：MongoDB驅動(BSON)只序列化自有可列舉之屬性，但複製後之列仍會經原型讀得繼承之`id`而判為「已帶」，結果是寫入無`id`欄之列，或以繼承值為查詢條件覆寫、新增、刪除庫內同值之列。不設過渡期：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| `insert`、`insertBulk`之列`id`為繼承字串，且`autoGenPk`為`true`或`false` | 寫入**無`id`欄**之列(`resolve`成功；與庫內同值之列亦不衝突) | `autoGenPk`為`true`：補新`id`(UUIDv7，自有可列舉之資料屬性)寫入，庫內同值之列原封不動；為`false`：整批`reject`，`invalid data[<k>].id, autoGenPk is false`，同批皆不寫入 |
| `save`之列`id`為繼承字串 | 以繼承值為查詢條件：庫內有同值之列則**覆寫該列**(`nModified: 1`)，無則以該值新增(`$set`不含`id`，由查詢條件帶入) | 同上列(`autoGenPk`為`true`補新`id`新增；為`false`整批`reject`)，庫內同值之列不被覆寫 |
| `del`、`delGfs`之列`id`為繼承字串(含`delGfs`之自有不可列舉者) | **刪除庫內同值之列／檔案** | 視為未給主鍵：該筆`ok: 0`附`err`(`invalid id: not a string at [data[<k>].id]`)，不刪除；每筆一次`error`事件，同批皆不合格時不連線 |
| 繼承之`id`為數字、物件(給了而非字串) | `insert`、`insertBulk`整批`reject`、`save`該筆`ok: 0`(`invalid id: not a string …`)；`del`、`delGfs`該筆`ok: 0` | `insert`、`insertBulk`、`save`視為未帶(同上，補新`id`或整批`reject`)；`del`、`delGfs`不變(`invalid id: not a string …`) |
| 繼承之`id`為空字串 | 已視為未帶(空字串本即為未帶) | 不變；`del`、`delGfs`仍為`invalid id: string is empty …` |
| `insertGfs`之列`id`為繼承 | 淺拷貝之複本只含自有可列舉屬性，已視為未帶 | 不變 |
| `id`為自有可列舉(含自有屬性遮蔽原型之同名屬性、自有存取器)、或`id`為`undefined`、`null`、鍵不存在、空字串 | — | 不變 |
| 非主鍵欄之繼承欄位 | 不寫入(BSON只存自有可列舉屬性) | 不變(不在本規則範圍) |
| `selectByPk`、`selectByPkGfs` | 收純量；傳入列物件回`null` | 不變 |

判定先以既有路徑取值，值為未帶即短路；只有值為「給了」才查描述子(`propertyIsEnumerable`，不呼叫存取器)。補新`id`以`Object.defineProperty`定義為自有可列舉之資料屬性(原型之`id`為frozen或僅有getter時，賦值於嚴格模式會拋`TypeError`)。一般之資料物件(物件字面值、`JSON.parse`之結果)不受影響。

### 讀取即拋錯(不可讀)之輸入依原失敗通道拒絕，不再被當成「無數據」或預設值(`w-orm-*`系列一致)

呼叫端給的資料容器(`data`)、選項(`option`、`opt`)、主鍵參數(`selectByPk`、`selectByPkGfs`之`pk`)若**讀取即拋錯**(已撤銷之`Proxy`、`Symbol.toStringTag`或陷阱拋錯之物件、陣列`length`或`[0]`之讀取拋錯、拋錯之存取器等)，與「可讀而型別不符」分開處理：不可讀者以固定詞彙拒絕(`invalid <名稱>: must be a readable value`，不含原例外文字、不回顯值)，可讀而型別不符者維持既有處理。不設過渡期：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| `insert`、`insertBulk`、`save`、`del`、`insertGfs`、`delGfs`之`data`為讀取即拋錯者(如已撤銷之`Proxy`) | 與`5`、`'abc'`、`null`一併視為「無數據」，resolve正常結果(`{ n: 0, nInserted: 0, ok: 1 }`或`[]`)，無事件(1.9.68以前之wsemi為reject) | 整批`reject`：`invalid data: must be a readable value`；`error`事件於`reject`前恰發一次(數據參數為`null`)，不連線、不寫入、不刪除 |
| `data`為可讀而型別不符(`5`、字串、`null`、`undefined`、`{}`、`[]`、`Map`等) | 視為「無數據」，resolve正常結果 | 不變(`[{}]`不在此列，見〈資料之列〉) |
| `insert`之`option`、`save`之`option`為讀取即拋錯者(已撤銷之`Proxy`、陷阱拋錯) | `reject`原生錯誤(如`Cannot perform 'get' on a proxy that has been revoked`)，不發`error`事件 | 整批`reject`：`invalid option: must be a readable value`，`error`事件恰一次(數據參數為`null`) |
| `insert`之`option.returnList`、`save`之`option.autoInsert`為讀取即拋錯者(含拋錯之存取器) | `returnList`被當成非布林而取預設`false`；`autoInsert`原值交給驅動(靜默不插入)；存取器拋錯者`reject`原生錯誤 | 整批`reject`：`invalid option.returnList: must be a readable value`、`invalid option.autoInsert: must be a readable value`，`error`事件恰一次(數據參數為`null`) |
| `option.returnList`可讀而非布林值(含`Boolean`包裝物件) | 取預設`false` | 不變(`save`之`option.autoInsert`可讀而非布林值者，其後之版本改為取預設`true`，見本章「晚於1.2.87」一節) |
| `insertGfs`之`u8a`為讀取即拋錯者(值為已撤銷之`Proxy`等) | `invalid data[<k>].u8a` | `invalid data[<k>].u8a: must be a readable value`；`error`事件之數據參數為`null`(可讀而非`Uint8Array`者仍為`invalid data[<k>].u8a`，數據參數不變) |
| 建構`opt`為讀取即拋錯者(已撤銷之`Proxy`、陷阱拋錯)或其`url`、`db`、`cl`、`autoGenPk`鍵為拋錯之存取器 | 同步`throw`原生錯誤或原例外 | 同步`throw`：`invalid opt: must be a readable value`、`invalid opt.<鍵>: must be a readable value` |
| 建構`opt.autoGenPk`為讀取即拋錯之值(已撤銷之`Proxy`、`Symbol.toStringTag`拋錯之物件等) | 非布林值而取預設`true` | 同步`throw`：`invalid opt.autoGenPk: must be a readable value`(可讀而非布林值仍取預設`true`) |
| 建構`opt.url`、`opt.db`、`opt.cl`為讀取即拋錯之非字串值 | 不檢核，建構成功(使用時才失敗) | 同步`throw`：`invalid opt.<名>: must be a readable value`(可讀之非字串值見上方「晚於1.2.90」一節) |
| 建構`opt`為`null`、`5`等可讀而型別不符 | 原生`TypeError` | 該次不變；其後之處置見上方「晚於1.2.90」一節 |
| `selectByPk`、`selectByPkGfs`之主鍵參數`pk`為讀取即拋錯之物件(已撤銷之`Proxy`、`Symbol.toStringTag`拋錯之物件等) | 回傳`null`(與任何非字串之主鍵同一通道) | `reject`：`invalid pk: must be a readable value`；`error`事件於`reject`前恰發一次(數據參數為`null`)，不連線 |
| `selectByPk`、`selectByPkGfs`之`pk`為可讀而非字串(`5`、`String`包裝物件、`{}`、`null`、`undefined`、空字串、含NUL或孤立代理字元之字串等) | 回傳`null` | 不變(回傳`null`，不連線、不發事件) |
| 容器可讀而其成員為拋錯之存取器：建構`opt`之`url`、`db`、`cl`、`autoGenPk`，`option.returnList`、`option.autoInsert`，長度為1之陣列`data`而`[0]`為存取器 | 同步`throw`或`reject`存取器所拋之原例外(其文字由呼叫端之物件決定，可能含機敏字串) | 於讀取處捕捉並轉為同列之固定詞彙(`invalid opt.<鍵>: …`、`invalid option.<鍵>: …`、`invalid data: …`)，不含存取器所拋之原例外文字，依該入口之原失敗通道拒絕 |
| `select`、`delAll`、`delAllGfs`之`find`為讀取即拋錯之物件 | `reject`：`invalid find: an exception was thrown while reading the condition at [find]` | 不變(條件(find)白名單) |

判定方式：wsemi之`chkReadable`僅於判斷函數(`iseobj`、`isearr`等)回`false`之分支內才探針，有效輸入不經探針、不多讀；讀取範圍與判斷函數逐項同源(自有鍵只對標籤為`[object Object]`者讀，故`Buffer`、型別陣列、`Map`、`String`包裝物件等視為「可讀而型別不符」，不展開其索引鍵)。陣列長度為1者，`chkReadable`直接讀取`[0]`(同`isearr`，存取器會被呼叫一次)，讀取拋錯者即為不可讀。`opt.logDetail`、`opt.funLog`之讀取由wsemi之`getDiag`擁有(不可讀者視為未給)，不在本變更範圍。

**資料內部之巢狀不可讀值(複製階段)**：資料元素或巢狀值不可讀(如`data = [已撤銷之Proxy]`、長度大於1之陣列其後之元素為拋錯之存取器、`id`為`Proxy`或拋錯之存取器、其他欄位或`u8a`欄為拋錯之存取器、陷阱拋錯之物件)，於資料複製處(`insert`、`insertBulk`、`save`、`del`為深拷貝；`insertGfs`為陣列元素之讀取與展開；`delGfs`為陣列元素與其`id`之讀取)拋錯者，與頂層不可讀走同一通道：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| 複製處拋錯(`insert`、`insertBulk`、`save`、`del`、`insertGfs`、`delGfs`；含可讀而無法複製者，如原型為`null`之`Date`、過深之巢狀、記憶體已被轉移之位元組值) | `reject`該物件所拋之原例外(文字由呼叫端之物件決定，可能含機敏字串)；`insert`、`insertBulk`、`save`、`del`不發`error`事件，`insertGfs`、`delGfs`發一次且數據參數為呼叫端原值 | 整批`reject`：`invalid data: must be a readable value`；`error`事件於`reject`前恰發一次、數據參數為`null`；不連線、不補值、不寫入、不刪除。複製處不分辨拋錯之原因，亦不轉出其例外文字 |
| `insertGfs`、`delGfs`之`id`為不可讀之值(已撤銷之`Proxy`、`Symbol.toStringTag`或`ownKeys`陷阱拋錯之物件等；非自有存取器) | `insertGfs`：`invalid id: not a string …`；`delGfs`：該筆`ok: 0`附`invalid id: not a string …`(與`insert`系之原例外不一致) | 同上列(整批`reject`、`invalid data: must be a readable value`)，與`insert`系一致；探針只置於「`id`給了而非字串」之分支內 |

GFS系之處置：`insertGfs`、`delGfs`不深拷貝(`insertGfs`僅寫入`id`與`u8a`，`delGfs`僅讀`id`，其餘欄位不寫入、不讀取亦不檢核)，故只有實際讀取之處才算「複製處」：`insertGfs`之元素讀取(每一筆皆含其`Symbol.toStringTag`)、展開(拋錯之存取器、`ownKeys`陷阱拋錯之元素、已撤銷之`Proxy`元素)與`id`、`u8a`之值；`delGfs`之元素讀取(每一筆皆含其`Symbol.toStringTag`)與`id`；其餘欄位(如`delGfs`、`insertGfs`之非`id`／`u8a`欄為已撤銷之`Proxy`或巢狀值不可讀)不被讀取，維持成功。範圍只到複製處為止：複製之後不執行原型上之存取器；讀取`Error`值之`message`等所拋者屬外來錯誤之診斷出口，維持原例外(經`outErr`遮除連線憑證)，不在本變更範圍；此原例外文字由呼叫端之物件決定，請勿於其中放置機敏字串。

**入口階段拒絕之`error`事件**(上列不可讀拒絕，含頂層、選項、存取器、巢狀值、`insertGfs`之`u8a`值、`selectByPk`之`pk`)之數據參數一律為`null`(不把不可讀之值交給訂閱函數)；入口階段之後之整批拒絕(如`invalid id: not a string`、`autoGenPk`為`false`而缺`id`、`invalid data: string contains lone surrogate`、`insertGfs`之`u8a`可讀而非`Uint8Array`)與逐筆失敗之數據參數不變。

### 給了而不合格之主鍵(`id`)一律拒絕，不再靜默替換為新`id`(詳見下方「Primary key」)

主鍵為資料之身分，呼叫端給了錯值卻被換成新`id`寫入，事後無從對應。本版起，**只有**`id`為`undefined`、`null`(含鍵不存在)與空字串(既有文件化之行為)視為「未帶主鍵」，其餘一律視為「給了」；給了而非字串(數字、布林、物件、陣列、`String`包裝物件、`Symbol`、`BigInt`等)者**拒絕**，不補值、不替換，不設過渡期：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| `insert`、`insertBulk`、`insertGfs`、`save`之`id`為數字、布林、物件、陣列、`Symbol`、`BigInt`、`Date`、函式等非字串，且`autoGenPk`為`true` | 視為未帶而自動產生新`id`並寫入(如`insert({ id: 5 })`寫入的是新產生之`id`，原值消失) | `insert`、`insertBulk`、`insertGfs`整批`reject`且不寫入任何一筆；`save`該筆`ok: 0`附`err`，同批其他筆照常。訊息皆為`invalid id: not a string at [data[<k>].id]`(固定詞彙、不回顯值) |
| 同上，且`autoGenPk`為`false` | `reject`：`invalid data[<k>].id, autoGenPk is false`(`save`亦同，整批) | 同上列(依主鍵檢核拒絕，不隨`autoGenPk`改變)；`save`改為該筆`ok: 0`附`err`，不再整批`reject` |
| `String`包裝物件(`new String('a')`)作為`id` | 舊版即拒收(`invalid id: not a string …`)；wsemi 1.9.69起其判斷函數不收包裝物件，以其判定「未帶」之套件改為把它靜默換成新`id`寫入 | 拒收(`invalid id: not a string …`)，與舊版一致 |
| `insertGfs`之`id`為讀取即拋錯或已撤銷之`Proxy` | 同上，被換成新`id` | 第557項全族對齊輪起(見上節末)：`reject`：`invalid data: must be a readable value`(曾為`invalid id: not a string …`)；`id`為可讀而非字串者仍為`invalid id: not a string …` |
| `id`為`undefined`、`null`、鍵不存在、空字串 | `autoGenPk`為`true`自動產生；為`false`整批`reject`(`invalid data[<k>].id, autoGenPk is false`) | 不變 |
| `del`、`delGfs`、`selectByPk`、`selectByPkGfs`之`id`/`pk`為非字串 | 該筆`ok: 0`附`err`；`selectByPk`、`selectByPkGfs`回`null` | 不變(`selectByPk`、`selectByPkGfs`之`pk`為「讀取即拋錯」者例外，見上節) |
| `opt.autoGenPk`、`insert`之`option.returnList`給了非布林值(含`Boolean`包裝物件) | 部分以包裝物件之真假值生效(如`new Boolean(false)`視為真) | 非布林值一律忽略並用預設(`autoGenPk`為`true`、`returnList`為`false`)，不拒絕 |

`insert`、`insertBulk`、`save`、`del`對「讀取即拋錯或已撤銷之`Proxy`」作為`id`者(或`id`為會拋錯之存取器)，於資料複製階段即整批`reject`：`invalid data: must be a readable value`(`error`事件恰一次、數據參數為`null`；第557項全族對齊輪起，原為該物件所拋之原例外且不發`error`事件)，不走`invalid id`詞彙，同樣不補值、不寫入、不刪除；`delGfs`對此類`id`亦同(原為該筆`ok: 0`)。

### 字串良構檢核(`w-orm-*`系列一致，詳見下方「字串良構檢核」)

MongoDB的BSON會把孤立代理字元(UTF-16代理對被拆開後只剩一半，`String.prototype.isWellFormed()`為`false`者)無聲改寫為`U+FFFD`，使不同的`id`寫成同一個`id`(`insert`誤判已存在、`save`覆寫他筆、`del`誤刪他筆、`selectByPk`命中他筆)，文件內不同鍵名撞成同一鍵(值被覆蓋)，寫入值與讀回值不同。本版起於到達MongoDB之前檢核並拒收，不設過渡期：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| 主鍵`id`含孤立代理字元或NUL | 被BSON改寫為`U+FFFD`(NUL則照存)而命中或覆寫他筆 | `insert`/`insertBulk`/`insertGfs`整批`reject`且不寫入任何一筆；`save`/`del`/`delGfs`該筆`ok: 0`附`err`，同批其他筆照常；`selectByPk`/`selectByPkGfs`回`null` |
| 寫入資料(`insert`/`insertBulk`/`save`)之字串值、鍵名(含巢狀物件、陣列元素、`Map`/`Set`內容)含孤立代理字元 | 被BSON改寫為`U+FFFD`，鍵名撞鍵時值被覆蓋 | `insert`/`insertBulk`整批`reject`；`save`該筆`ok: 0`附`err`。值與鍵名之NUL不檢查(鍵名含NUL仍由驅動拒收) |
| `opt.url`、`opt.db`、`opt.cl`含孤立代理字元 | 兩個不同名稱改寫後共用同一資料表 | 建構時`throw` |
| 非字串、空字串之`id`的`del`/`delGfs`錯誤訊息 | `invalid id[<回顯值>]` | 固定詞彙、不回顯值：`invalid id: not a string at [data[<k>].id]`、`invalid id: string is empty at [data[<k>].id]` |
| `String`包裝物件(`new String('a')`)作為`id` | 被BSON以字元索引存成子文件(`{ 0: 'a' }`)，`selectByPk('a')`查不到 | 視為非字串而拒收(`invalid id: not a string …`) |
| `delGfs`之`id`含NUL或孤立代理字元 | 該筆`ok: 0`，`err`為`invalid find: …` | 該筆`ok: 0`，`err`為`invalid id: … at [data[<k>].id]`，且`insertGfs`同樣拒收，不再有「可寫入卻刪不掉」之不對稱 |
| 建構後改動`opt.url`/`opt.db`/`opt.cl` | 每次呼叫皆重讀`opt`，改動即時生效 | 建構時即取值並檢核，其後一律使用該值(檢查之值即使用之值)，建構後改動`opt`不影響已建立之實例，須重新建構 |
| `opt.url`無效(如`http://…`、`mongodb://`、`not a url`) | `selectByPk`、`insert`、`insertBulk`、`save`、`del`、`insertGfs`、`selectByPkGfs`、`delGfs`同步`reject`但**不發`error`事件** | 11個函數一致：`reject`，且`error`事件於`reject`前恰發一次 |

錯誤訊息一律為固定詞彙、不回顯值，與`select`/`delAll`之`invalid find`同一系列詞彙(見下方「字串良構檢核」)。

### 條件(find)白名單

`select(find)`、`delAll(find)`、`delAllGfs(find)`之條件(find)改為**系列條件白名單**(`w-orm-*`系列一致，詳見下方「條件(find)白名單」)，白名單外之輸入一律於到達MongoDB之前以`invalid find: 原因 at [路徑]`整批`reject`，不設過渡期：

| 項目 | 原行為 | 現行為 |
|---|---|---|
| `$regex`、`$options`、`$exists`、`$not`、`$nor`、`$where`、`$expr`、`$text`、`$jsonSchema`、`$comment`、`$type`、`$mod`、`$elemMatch`、`$size`、`$all`、地理空間等運算子 | 交由MongoDB伺服器處理(`$where`字串會於伺服器執行) | `reject` |
| 點路徑(`{ 'a.b': 1 }`)、含連字號或空白之欄名、欄位層`$and`/`$or`、RegExp值、陣列值、巢狀物件等值 | 交由MongoDB伺服器處理 | `reject` |
| 頂層為`null`、陣列、字串、數字、布林、函數、`Date`、`Map`、`Set`、類別實例等非條件物件 | 部分被驅動拒收；`Map`、`Set`、類別實例、僅Symbol鍵之物件被放行 | 一律`reject`，不視為`{}` |
| 函數值、Symbol值、不可列舉鍵、稀疏陣列之洞 | 被BSON序列化略過，條件消失(`delAll`刪光全表) | `reject` |
| 存取器(getter)屬性、Symbol鍵 | 存取器於序列化時被執行；Symbol鍵被忽略 | `reject` |
| `undefined`值 | 被序列化為`null`，命中欄位為`null`或缺欄之數據 | `reject` |
| NaN、±Infinity、無效`Date`、BigInt、Buffer、字串含NUL或孤立代理字元 | 依BSON表示交由MongoDB伺服器比對(多半無命中) | `reject` |
| `$nin: []`、`$and: [{}]`、`$or: [{}]`、`$expr: true` | 條件為恆真，`delAll`刪光全表 | `reject` |
| `$and: []`、`$or: []` | 由MongoDB伺服器拒收 | `reject`(改為連線前拒收，訊息為`invalid find: ...`) |
| `{ f: {} }`、`{ f: { $ne: [20] } }` 等文件值或陣列值之等值比對 | 交由MongoDB伺服器依文件值或陣列值比對 | `reject` |
| `$gt`、`$gte`、`$lt`、`$lte`之`null`值，`$in`、`$nin`元素含`null` | 交由MongoDB伺服器處理 | `reject`(`null`僅可用於欄位等值、`$eq`、`$ne`) |
| `delAllGfs`之GridFS條件 | `metadata.*`等點路徑可用 | 同一白名單，點路徑不可用(`delGfs`之`id`含NUL或孤立代理字元者改由主鍵檢核拒收，見上方「字串良構檢核」) |

未變：`{}`、未給、`undefined`皆代表全部；白名單內之條件，命中集合不變(MongoDB式語意)；`select`回傳仍不含`_id`。需要被移除之功能者(如模糊比對)，請改為`select`後於記憶體過濾。

### 診斷輸出與對外錯誤值之遮罩(`opt.logDetail`、`opt.funLog`，`w-orm-*`系列一致)

本套件只於三種情形自行輸出，皆為不改變操作結果或無法由回傳值得知之錯誤：①`change`或`error`事件的訂閱函數拋錯，或其回傳之promise被`reject`(每個各一次)；②操作已有結果而關閉連線失敗；③清除本批已寫入者失敗(`insert`、`insertBulk`、`insertGfs`)。所有輸出皆經**單一出口**：[wsemi](https://github.com/yuda-lyu/wsemi)之`getDiag`(遮罩、摘要、輸出規則皆由wsemi之共用模組`getDiag`、`getDiagSecrets`、`maskDiagText`、`maskDiagCopy`、`maskDiagErr`、`getDiagBriefErr`擁有，各函數之用法與已知限制見其說明；本套件只宣告秘密來源、代碼集合與具名樣式，不另寫遮罩)。服務的console常被收進日誌系統，訂閱函數與資料庫之錯誤訊息可能帶有主鍵(下游系統中可能是使用者識別或電子郵件)、資料值或連線字串，不應預設落入日誌，故**預設只輸出固定標籤與不含個資之摘要**。連線字串與帳密(`opt.url`整串、帳密段、密碼、URL編碼與解碼形式、查詢參數中名稱含`pass`/`pwd`/`secret`/`token`/`credential`/`user`者之值，如`tlsCertificateKeyFilePassword`、`proxyPassword`、`proxyUsername`與`authMechanismProperties`內的`AWS_SESSION_TOKEN`)於**診斷輸出之任何管道**(預設、`logDetail`、`funLog`)一律以`***`取代。

| 選項 | 預設 | 說明 |
|---|---|---|
| `opt.logDetail` | `false` | 為`true`時於console輸出標籤與遮罩後之細節(`console.log(label, 該錯誤之遮罩副本)`)。可能含資料值與id，**僅供除錯**。非`true`之值一律忽略並用預設(型別錯誤處理同`opt.autoGenPk`)。 |
| `opt.funLog` | 無 | 函數`(label, safe, detail)`。給予時診斷輸出**只**交給它、不寫console。`label`為固定標籤，`safe`為不含個資之摘要(只含`mode`、`errType`、`errCode`)，`detail`為完整細節(無細節時不帶此引數)，其中連線憑證已以`***`取代，供使用端自行遮罩或轉送至自己的日誌。`detail`是**遮罩拷貝**且有大小與深度上限(規則見wsemi之`maskDiagCopy`)，不會執行使用端的getter、自訂`inspect`等程式，不改動原物件。非函數之值忽略；`funLog`拋錯、回傳reject之原生promise，皆不影響操作。 |

兩個選項皆於建構時取值，其後改動`opt`不影響已建立之實例。

預設輸出：

| 位置 | 舊版 | 現在 |
|---|---|---|
| `change`訂閱函數拋錯 | `console.log(err)`：整個錯誤，含訂閱函數自行放入訊息的任何內容 | `change handler threw { mode: 'insert', errType: 'Error' }`：操作別、錯誤類別，以及(有時)機器代碼(`ECONNREFUSED`類、`ERR_`開頭、不大於99999的整數) |
| `error`訂閱函數拋錯 | `console.log(errEmit)` | `error handler threw { mode: 'select', errType: 'Error' }` |
| 關閉連線失敗 | 不輸出(改以該錯誤`reject`) | `client end failed { mode: 'insert', errType: 'Error' }` |
| 清除本批已寫入者失敗 | 不輸出(改以刪除之錯誤`reject`) | `undo partial insert failed { mode: 'insertBulk', errType: 'Error', errCode: 13 }`：`errCode`為刪除失敗之原因，本次寫入之原錯誤見`reject`之`cause` |

```alias
// 正式環境: console上只有標籤與摘要
let wo = WOrm({ url, db, cl })

// 除錯: 輸出標籤與遮罩後細節(連線憑證仍遮罩)
let wd = WOrm({ url, db, cl, logDetail: true })

// 轉送至自己的日誌，自行遮罩
let wf = WOrm({
    url, db, cl,
    funLog: (label, safe, detail) => {
        logger.info({ label, safe }) // safe不含個資
        // detail含完整文字、鍵與值(僅連線憑證已遮罩)，離開行程前請自行遮罩
    },
})
```

**破壞性變更**(診斷輸出與遮罩改由wsemi之共用模組擁有，需`wsemi`≥1.9.31，不保留舊行為)：各函數 resolve 之內容、`change`與`error`事件之 payload 與時機皆與舊版相同(有固定預期值測試逐一比對)，改變的是下列輸出與錯誤值：

- **`opt.logDetail`為`true`之輸出格式**：由舊版的`console.log(err)`裸輸出，改為`console.log(label, 錯誤之遮罩副本)`——多了標籤(`change handler threw`或`error handler threw`)，細節為遮罩後之**副本**(不沿用使用端之原型)，仍輸出至stdout。預設輸出(只有標籤與摘要)與`funLog`之引數不變。
- **對外之錯誤值(各函數之`reject`、`error`事件之訊息引數、`save`/`del`/`delGfs`逐筆結果之`err`)**：舊版只對`new MongoClient(url)`解析連線字串失敗之錯誤做**原地**遮罩；本版起擴及**全部**外來錯誤值(驅動與後端拋出之錯誤、關閉連線之錯誤、使用端輸入之存取器於複製時拋出之值)：含連線憑證者(整串連線字串、帳密段、`帳號:密碼`並列形式、密碼(4字元以上)、查詢參數中名稱含`pass`/`pwd`/`secret`/`token`/`credential`/`user`者之值、`authMechanismProperties`內之秘密屬性值、畸形連線字串之片段，含其百分比解碼、URL編碼等驅動可能回顯之形式，另含驅動回顯之`Unable to parse <主機位址> with URL`中不合主機樣式者)以`***`取代，如`Unable to parse *** with URL`。
  - **含憑證者改為「同類別之副本」，不再原地改寫**：副本與原錯誤同類別(`instanceof`成立、原型與`code`等非憑證欄位保留)但不是同一個物件；不含憑證者仍為驅動原物件(身分不變)。
  - **單獨之帳號不取代**(只遮憑證，與儲存路徑同)：例如查詢參數`proxyUsername`之值被驅動回顯時原樣(修改前會遮罩)；`帳號:密碼`並列形式、`proxyPassword`之值照遮。帳號段含`/`者，驅動回顯之`CORP/帳號`改為`***/***`(`/`兩側之片段各自遮罩；修改前為單一`***`)。
  - **本套件自身以固定詞彙組成之錯誤不經遮罩**(`invalid id: …`、`invalid data: …`、`invalid find: …`、`invalid opt.<名>: …`，及錯誤值無訊息時補上之`unknown error`)，即使密碼恰為其中之字樣也原樣(遮罩固定字串會讓缺口反推密碼)。
  - 不含憑證之解析失敗(如`Invalid scheme, expected connection string to start with "mongodb://" or "mongodb+srv://"`)訊息與驅動原訊息完全相同。`opt.url`為`String`包裝物件者於建構時即拋錯，不進入連線。
- 摘要(`safe`)只含`mode`(本套件填入之固定操作別)、`errType`與`errCode`：`errType`為內建錯誤類別名(驅動之`MongoServerError`等類別一律列為`Error`)，`errCode`依wsemi宣告之集合(系統錯誤名、Node與TLS代碼，及MongoDB伺服端錯誤碼與其`codeName`，如`11000`)。
- 未涵蓋：①驅動執行期的連線錯誤(認證失敗、連不上)由驅動產生，實測其訊息只含位址(`connect ECONNREFUSED 127.0.0.1:27017`)或固定文字(`Authentication failed.`)，不含帳密；若日後含憑證，同樣會被上列規則遮罩；②MongoDB驅動自身的日誌(`MONGODB_LOG_*`環境變數或`mongodbLogPath`選項，預設關閉，開啟後驅動會輸出指令與資料)與`process.emitWarning`(如過時選項警告)不經本套件的出口，也不受`funLog`控制；③短於4字元之密碼於對外錯誤值不取代(取代會把訊息中之同字樣一併吞掉，其本身也無保密價值；診斷輸出之細節不設下限，單獨帳號至少3字元)；其餘已知限制見wsemi之`getDiag`、`getDiagSecrets`、`maskDiagErr`說明。

## Return values

本套件屬`w-orm-*`系列，七個函數`select`、`selectByPk`、`insert`、`insertBulk`、`save`、`del`、`delAll`之回傳結構依系列統一規格：

```alias
select(find)        → [ {...}, {...} ]                    無符合為 []
selectByPk(pk)      → {...} | null

insert(data, option)              → { n, nInserted, ok }            已存在者跳過，其他失敗整批reject且不寫入任何一筆
insert(data, {returnList: true})  → [ { n, nInserted, ok }, ... ]   與輸入等長保序
insertBulk(data)                  → { n, nInserted, ok }            衝突即整批reject且不寫入任何一筆
save(data, option)  → [ { n, nInserted, nModified, ok }, ... ]
del(data)           → [ { n, nDeleted, ok }, ... ]
delAll(find)        → { n, nDeleted, ok }

單筆失敗            → { ..., ok: 0, err: '...' }          僅 save、del
整批失敗            → Promise.reject(err)
```

各計數欄位之語義：

| 欄位 | 語義 |
|---|---|
| `n` | `insert`為輸入筆數；`save`與`del`為id命中筆數(`0`或`1`)；`delAll`為實際刪除筆數 |
| `nInserted` | 實際插入筆數 |
| `nModified` | 實際更新筆數。合併後內容與現值相同而未寫入者為`0` |
| `nDeleted` | 實際刪除筆數 |
| `ok` | `1`成功、`0`該筆失敗 |
| `err` | 失敗訊息，僅於`ok`為`0`時出現 |

判讀準則：

| 要判斷什麼 | 看什麼 |
|---|---|
| 這批有沒有撞到既有主鍵 | `insertBulk`是否`reject` |
| 這批有幾筆是新資料 | `insert`之`nInserted` |
| 這批**是哪幾筆**是新資料 | `insert(data, {returnList: true})`之各元素`nInserted === 1` |
| 這筆是不是新資料 | `save`之`nInserted === 1` |
| 這筆內容有沒有實際寫入 | `save`之`nModified === 1` |
| 這筆有沒有真的被刪 | `nDeleted` |
| 整批有沒有失敗 | Promise是否`reject` |
| 個別筆有沒有失敗 | 逐筆之`ok === 0`，訊息取`err` |

`save`之「內容相同」判定基準為**將待儲存物件合併進現值之後，結果與現值相同**，由MongoDB於伺服器端逐欄位比對。故僅給部份欄位且該些欄位值皆與現值相同時，`nModified`亦為`0`。

`save`對未給之欄位：

- **值為`undefined`之欄位視為未給**：庫內之值保留，不寫成`null`，也不計入內容是否相同；新增之列沒有該鍵。要清空欄位者給`null`。
- 巢狀物件內值為`undefined`之鍵同樣不存入。巢狀物件一律整個取代原欄位，故庫內同名之巢狀鍵不保留，須保留者先讀出再合併。
- 陣列內之`undefined`存為`null`，以保留其後元素之位置。
- 同批內`id`相同者依輸入次序逐筆套用，以最後一筆為準；較後者未給之欄位，保留較前者所寫之值。

```alias
//庫內為 { id: 'a', name: 'peter', value: 1, profile: { role: 'user', age: 20 } }
await wo.save({ id: 'a', name: undefined, value: 2 })
// => { id: 'a', name: 'peter', value: 2, profile: { role: 'user', age: 20 } }
await wo.save({ id: 'a', name: null, profile: { role: 'admin', age: undefined } })
// => { id: 'a', name: null, value: 2, profile: { role: 'admin' } }
```

`del`對未帶有效`id`者不送查詢條件，直接回`ok: 0`並附`err`，以免`undefined`經序列化為`null`而誤刪`id`為`null`之數據。

## 條件(find)白名單

`select(find)`、`delAll(find)`、`delAllGfs(find)`之`find`只支援下列系列白名單(`w-orm-*`系列一致)，其餘一律整批`reject`，訊息為`invalid find: 原因 at [路徑]`(不回顯值)，且不建立連線、不讀取、不刪除。檢核由`wsemi`之`cvOrmFind`負責，檢核後之條件副本才交給MongoDB(檢查之值即使用之值)。

| 項目 | 說明 |
|---|---|
| 全部 | 未給、`undefined`、`{}`皆為全部數據。除此之外`find`須為一般物件(原型為`Object.prototype`或`null`)，`null`、陣列、字串、數值、布林、函數、`Date`、`RegExp`、`Map`、`Set`、類別實例等一律`reject`，不視為`{}` |
| 欄位等值 | `{ 欄: 純量 }`，多欄為AND |
| 欄位運算子 | `$eq $ne $gt $gte $lt $lte`(值為純量)、`$in $nin`(值為純量陣列) |
| 文件層邏輯 | `$and`、`$or`(值為條件物件之非空陣列) |
| 純量 | 字串、有限數字、布林、有效`Date`；`null`僅可用於欄位等值、`$eq`、`$ne`；字串不得含NUL與孤立代理字元 |
| 空集合 | `$in: []`恆假(命中0筆)；`$nin: []`、`$and: []`、`$or: []`、`$and`/`$or`之元素為`{}`、運算子物件為`{}`一律`reject` |
| 欄名 | 1~128個UTF-16碼元(以字串`length`計)，符合`^[\p{L}_][\p{L}\p{M}\p{N}_]*$`，禁`__proto__`；點路徑、`$`開頭、含連字號/空白/引號者`reject`。`_bsontype`為BSON保留欄名，雖符合文法，MongoDB driver無法將其作為一般欄位送出而會`reject`(不會命中或刪除任何數據) |
| 上限 | 邏輯巢狀深度32、`$and`/`$or`長度1000、`$in`/`$nin`長度10000、節點總數100000 |
| 其餘 | `$not $nor $regex $options $exists $type $where $expr $function $text $elemMatch $size $all $mod`、地理空間、欄位層`$and`/`$or`、`undefined`值、函數值、Symbol鍵與值等白名單外輸入一律`reject` |

語意為MongoDB伺服器原生行為(MongoDB式)：

- 欄位值以BSON型別比對，`{ age: '20' }`不命中數字`20`；字串區分大小寫。
- `{ f: null }`、`{ f: { $eq: null } }`會命中欄位為`null`或缺欄之數據；因此欄名拼錯時，`delAll({ 拼錯之欄: null })`、`$ne`、`$nin`會命中全部數據，呼叫`delAll`前須確認欄名。
- `$ne`(比較值非`null`)、`$nin`會命中欄位為`null`或缺欄之數據，`$ne: null`則僅命中欄位存在且非`null`者。需明確表達時可用可攜寫法(與`w-orm-*`其他套件之結果一致)：排除null為`{ $and: [{ f: { $ne: null } }, { f: { $ne: x } }] }`，含null為`{ $or: [{ f: null }, { f: { $ne: x } }] }`。
- 同一`find`，`select`命中之數據即`delAll`刪除之數據。

`delAll`/`delAllGfs`使用須知：

- 不給條件(未給、`undefined`、`{}`)即刪除全部數據，不另行確認；給了條件才是部分刪除。經資料通道(如`w-serv-webdata`)呼叫者語意與本套件一致，不另加限制。
- 傳了值卻不是條件物件(`null`、陣列、字串等)會整批`reject`，不會視為`{}`。
- 條件須審慎：`undefined`值會`reject`而非被忽略，`$nin: []`會`reject`，`$in: []`為恆假(刪除0筆)；條件值若來自可能為`undefined`、`null`或空陣列之變數，呼叫端須先自行判斷。建議先以`select(find)`確認命中範圍再刪除。
- `delAll`須審慎使用，非必要不用；刪除單筆請用`del`。

## insert 的 returnList

聚合的`nInserted`回答「有幾筆是新的」，回答不了「**是哪幾筆**」——而後者正是去重的產出物（下游只對新資料做昂貴動作）。`option.returnList`把函數內部本就算出的逐筆判定交出來，免得呼叫端為了知道哪幾筆而把批次退化成單筆呼叫。

| `option.returnList` | 回傳 |
|---|---|
| `false`（預設） | `{ n, nInserted, ok }` |
| `true` | 與輸入**等長且保序**之陣列，元素為`{ n, nInserted, ok }` |

逐筆元素：已插入者`nInserted`為`1`，主鍵已存在而跳過者（含同批重複之非首筆）為`0`；`n`與`ok`恆為`1`——`insert`的任何錯誤都是整批性錯誤而`reject`，故逐筆元素不出現`ok: 0`與`err`。連線字串帶`w=0`者不知寫入與否，各筆`nInserted`恆為`0`。

```alias
let rs = await wo.insert([
    { id: 'a', name: 'x' },
    { id: 'b', name: 'y' },  //假設b已存在
    { id: 'c', name: 'z' },
], { returnList: true })
// => [ {n:1,nInserted:1,ok:1}, {n:1,nInserted:0,ok:1}, {n:1,nInserted:1,ok:1} ]

//取出本次真正新增的那幾筆
let rsNew = data.filter((v, k) => rs[k].nInserted === 1)
```

不變式：陣列長度等於輸入筆數，且`rs.filter(v => v.nInserted === 1).length`等於預設模式的`nInserted`。輸入無效時回`[]`。

回傳形式的切換是**靜態**的——呼叫點寫死取值即知回傳形狀。兩種取值是兩份契約，共用的結果處理程式碼不要跨不同取值的呼叫點混用。

`save`與`del`不提供此選項，因為它們本來就回等長保序的逐筆陣列，資訊已經在裡面（`rs[i].nInserted === 1`、`rs[i].nModified === 1`）；`insertBulk`也不提供，因為成功時逐筆恆為已插入（零資訊量）、失敗時整批`reject`而無部分結果。

## insert vs insertBulk

兩者**衝突政策不同，不是同一個操作的加速版**：

| 情形 | `insert` | `insertBulk` |
|---|---|---|
| 主鍵已存在 | 跳過該筆，整批`ok: 1` | **整批`reject`，且不寫入任何一筆** |
| 同批重複主鍵 | 僅首筆計入`nInserted` | 視為衝突，整批`reject` |
| 其他唯一欄位衝突(主鍵不存在者) | 整批`reject`，且不寫入任何一筆 | 同左 |
| 其他失敗(驗證失敗、斷線、逾時等) | 整批`reject`，且不寫入任何一筆(限制見下) | 同左 |
| `nInserted` | 實際插入筆數，`0 ≤ nInserted ≤ n` | 成功時恆等於`n` |
| 適用場景 | 一般寫入，資料表可能已有既有資料 | 批次匯入，本即預期無衝突 |

確無衝突時兩者的可觀察結果完全相同（皆回`{ n, nInserted: n, ok: 1 }`），差異只在主鍵衝突時顯現。需要逐筆處置者用`insert`；`insertBulk`不提供逐筆結果，故不出現`ok: 0`與`err`。

重送同一批資料時主鍵與其他唯一欄位皆會衝突，MongoDB只回報其中之一；`insert`對此以主鍵再查一次，主鍵已存在者仍為跳過，不會因為回報的是其他欄位而`reject`。

因逐筆錯誤而`reject`者，`err.writeErrors`內各筆之`err.index`為該筆於輸入陣列之位置。

**本套件的`insertBulk`不比`insert`快多少**——單筆寫入時`insert`直接送出；2筆以上於replica set與分片叢集上，`insert`多一次以主鍵查詢已存在者。提供`insertBulk`是為了語義（主鍵衝突即整批拒絕）與跨套件的可替換性。

### 全有全無的達成方式

`insert`與`insertBulk`依部署而異，由套件於執行期以`hello`回應自動判定（`setName`或`msg`為`isdbgrid`），每個實例判定一次；`insertGfs`因驅動之GridFS寫入不支援交易，兩種部署皆以清除達成：

| 函數與部署 | 作法 |
|---|---|
| `insert`、`insertBulk`於replica set / 分片叢集 | 以交易包覆`insertMany`，失敗即回滾；`insert`於交易內先查出主鍵已存在者，只送其餘 |
| `insert`、`insertBulk`於standalone | **無交易可用**，改以補償動作：失敗後刪除本次已寫入者，再`reject` |
| `insertGfs` | 任一檔失敗後刪除本批各檔之`files`與`chunks`，再`reject` |

`insert`去除同批重複後只有1筆者，單次寫入本即全有全無，不使用交易亦不補償。

補償動作刪除的依據是**本次在用戶端產生的`_id`**(由本套件於送出前補上，連線字串帶`forceServerObjectId=true`者亦同)：呼叫端給予`_id`者一律拒收（見〈資料之鍵名〉），故與呼叫前既有資料的`_id`必不相同，縱使該筆的`id`已存在也不會誤刪既有資料。`insertGfs`同理，以本次產生之檔案識別碼清除。

補償或清除本身失敗時，`reject`之訊息為`can not undo partial insert, some data may remain`，表示庫內可能留有本批之部分資料；`cause`為寫入時之原錯誤，刪除失敗之原因由診斷輸出（標籤`undo partial insert failed`）取得。

> **standalone 與 `insertGfs` 的限制**：補償不是交易，下列三種情形無法保證，需要嚴格保證者請部署 replica set（單成員即可啟用交易；`insertGfs`於任何部署皆受此限）：
>
> - 行程於寫入或補償途中中止（斷電、強制終止），已寫入的部分會殘留。
> - 逾時或斷線者，伺服器於補償之後才完成該次寫入，該部分會殘留。
> - 補償之前他方已看得到本批已寫入之列：他方`insert`同一`id`會得到「已存在」，`save`同一`id`會更新成功，其後該列隨補償消失。

## Events

操作物件為`EventEmitter`，發出`change`與`error`兩種事件，供於單一處集中觀察資料異動與失敗，不必在每個呼叫點各自包裝。

```alias
change  (mode, data, res)   操作整批成功後，整批一次(含 0 筆異動，實際筆數看 res)
error   (mode, data, err)   整批性錯誤於 reject 前；逐筆失敗於該筆定案後，每筆一次

mode    函數名稱，如 'insert'、'save'、'del'、'delAll'、'select'、'selectByPk'、'insertGfs' 等
data    輸入數據(已補上套件產生之 id，不含內部欄位 _id)，無輸入數據者（如 delAll、select、selectByPk）為 null
res     操作結果之複本，內容同 resolve 值；改寫它不影響回傳值
err     錯誤訊息字串(訊息為空者為'unknown error')
```

```alias
let wo = WOrm(opt)

wo.on('change', function(mode, data, res) {
    console.log('change', mode, res)
})

wo.on('error', function(mode, data, err) {
    console.log('error', mode, err)
})
```

**事件僅為附加通知，不承擔任何回傳義務。** 凡經由事件送出之資訊，必同時經由正規管道送達——整批性錯誤經`Promise.reject`，逐筆失敗經該筆之`err`欄位，操作結果經 resolve 值。把全部事件移除之後，呼叫端仍能取得完整資訊。

**操作行為不因監聽者之有無而改變。** 同一份程式碼、同一組輸入，於有註冊監聽與未註冊監聽兩種情況下，回傳值與 resolve／reject 之選擇完全相同。本套件之`EventEmitter`採`eventemitter3`（`wsemi`之`evem()`），其於`'error'`無監聽者時僅回傳`false`而不拋出；Node 內建之`events.EventEmitter`具「`'error'`無監聽者時將錯誤拋出」之語義，故不採用。

**每個訂閱函數皆會被呼叫，其失敗不影響操作之結果。** 訂閱函數拋錯，或`async`訂閱函數被`reject`者，不影響其他訂閱函數，亦不成為未處理之拒絕；各輸出一次診斷，預設只有標籤與摘要，不輸出其訊息(見上方「診斷輸出」，`opt.logDetail`、`opt.funLog`)。操作不等待`async`之訂閱函數。

**正常結果不發出`error`。** `insert`全數已存在、`save`合併後內容相同而未寫入、`del`主鍵未命中、`delAll`條件無命中、`selectByPk`查無數據，皆為正常結果而非錯誤。

**收到`error`不表示該次呼叫失敗。** 逐筆失敗時整批仍 resolve，欲判斷整批成敗仍依上方「判讀準則」。

**關閉連線失敗不發出事件，亦不改變結果。** 每次操作結束時會關閉連線，此時結果已定案，關閉失敗只交診斷輸出(標籤`client end failed`)。

`save`於逐筆插入時另發出`mode`為`'insert'`之`change`事件，供區辨新增與更新。讀取函數（`select`、`selectByPk`、`selectByPkGfs`）不發出`change`。

## Primary key

本套件之主鍵欄位固定為`id`，尚未支援由呼叫端指定。`id`為無業務語義之識別碼。

主鍵由誰產生，由建構設定`opt.autoGenPk`決定：

| `opt.autoGenPk` | 行為 |
|---|---|
| `true`（預設） | `insert`、`insertBulk`、`save`、`insertGfs`於輸入未帶`id`(`id`為`undefined`、`null`、鍵不存在或空字串，或`id`非自有可列舉之屬性即繼承者)時，由套件以`genIDSeq()`自動產生（UUIDv7，時間有序） |
| `false` | 套件一律不產生`id`，`id`須由呼叫端於寫入前自備 |

`autoGenPk: false`之定位為**依賴注入**：`id`的產生規則改由呼叫端掌握（如採用外部發號器、以業務欄位組合、沿用上游系統既有識別碼），套件不介入。採用此設定後，**`id`之唯一性、格式與是否與既有資料衝突，皆由呼叫端自負**。

`autoGenPk`為建構層設定，**不得於`insert`與`save`之`option`逐次覆寫**——主鍵由誰產生是整個資料表的政策，若逐次可改，同一資料表將混入兩種來源之`id`而難以追溯。

`autoGenPk: false`而輸入未帶`id`時，以`Promise.reject`拋出，屬整批性錯誤而不進入逐筆結果。主鍵檢查於任何寫入之前一次完成，故整批`reject`時**同批之有效筆數亦不會被寫入**。

**給了`id`而不合格者一律拒絕，不補值、不替換，且不隨`autoGenPk`改變**：只有`undefined`、`null`(含鍵不存在)與空字串視為未帶；給了而非字串(數字、布林、物件、陣列、`String`包裝物件、`Symbol`、`BigInt`、`Date`、函式等)、或為含NUL、孤立代理字元之字串者，依「字串良構檢核」拒絕(`invalid id: <原因> at [data[<k>].id]`，不回顯值)，通道同該入口既有之主鍵檢核：`insert`、`insertBulk`、`insertGfs`整批`reject`，`save`該筆`ok: 0`附`err`。理由：主鍵為資料之身分，呼叫端給了錯值卻換成新`id`寫入，事後無從對應。

**主鍵只認自有可列舉之資料屬性**：列之`id`為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未帶，`autoGenPk`為`true`補新主鍵、為`false`整批`reject`(`invalid data[<k>].id, autoGenPk is false`)，不得以繼承值寫入無`id`欄之列、覆寫或刪除庫內同值之列；補值以`Object.defineProperty`定義為自有可列舉之資料屬性。

`del`不受`autoGenPk`影響，於任一設定下皆不補值——未帶有效`id`者(含`id`為繼承或自有不可列舉者)視為該筆無法處理，回`ok: 0`並附`err`，不刪除庫內同值之列。

```alias
//預設: 未帶id者自動產生
let wo = WOrm({ url, db: 'worm', cl: 'users' })
await wo.insert({ name: 'peter' }) // => { n: 1, nInserted: 1, ok: 1 }

//關閉: id須自備
let woOff = WOrm({ url, db: 'worm', cl: 'users', autoGenPk: false })
await woOff.insert({ id: 'id-peter', name: 'peter' }) // => { n: 1, nInserted: 1, ok: 1 }
await woOff.insert({ name: 'peter' })                 // => reject: invalid data[0].id, autoGenPk is false
```

## 資料之列

`insert`、`insertBulk`、`save`之各筆須為**物件**，不合者於連線與寫入之前拒收：

| 該筆 | 處置 |
|---|---|
| 不是物件：`null`、數字、字串、陣列、函數，及`Date`、`Map`、`Blob`、`URL`等內建型別之值與其子類別之實例(不論有無欄位) | 三個函數皆整批`reject`，訊息為`invalid data[<k>]: must be an object`，先於主鍵之檢核，與`autoGenPk`無關；`error`事件一次 |
| 帶可呼叫之`toBSON`(自有或繼承)，其存入者為`toBSON`之回傳值而不是本套件所檢核之欄位 | `insert`、`insertBulk`整批`reject`，`save`該筆`ok: 0`附`err`而同批其他筆照常，訊息為`invalid data: not an object at [data[<k>]]` |

- `del`對不是物件之元素為該筆`ok: 0`附`err`；`delGfs`只看元素自有之`id`，沒有者亦同。
- 是否為陣列只看`Array.isArray`。沒有`toBSON`之類別實例，與帶自訂`Symbol.toStringTag`而有自有可列舉欄位之物件，皆為一列。
- **只存自有可列舉之欄位**：原型上之存取器不執行亦不寫入，檢核通過之值即寫入之值。
- 只管各筆本身，欄位之值不受限；惟內容不能讀取之位元組值(記憶體已被轉移，或縮小至容不下該值)使整批`reject`，訊息為`invalid data: must be a readable value`。
- **無效之`Date`存為`null`**(如`new Date('abc')`)，巢狀物件與陣列元素內者同；讀回即為`null`。條件(find)內之無效`Date`則`reject`。
- 函數返回後即可改動所傳入之資料、條件、主鍵與選項，不影響該次操作；惟`insertGfs`之`u8a`不另行複製，須待其完成。
- `data`本身既不是陣列也不是物件者(含直接傳入一個`Map`、`Blob`等內建型別之值)視為無數據，不在此列；陣列只有1筆而該筆為`null`、`undefined`、空字串、`NaN`或空陣列者亦同，回無數據之結果而不拒收。
- 陣列之每個元素各為一列。同一物件於一批內出現多次而未帶`id`者，各自補`id`而為多列；其中一列同時為另一列之欄值者，該欄值不受影響。
- `[{}]`為一列沒有主鍵之資料，與較長陣列內之`{}`同樣處置：`autoGenPk`為`true`時補`id`後寫入，為`false`時整批`reject`；`insertGfs`因沒有`u8a`而`reject`，`del`、`delGfs`該筆`ok: 0`。不在陣列內之`{}`為無數據。
- 欄值為`undefined`者視為未給，不存入該鍵，讀回之列沒有該鍵；巢狀物件與`Map`內者同，陣列內之`undefined`存為`null`以保留位置。`save`既有之列則保留庫內之值(見〈Return values〉)。

## 資料之鍵名

`insert`、`insertBulk`、`save`之資料，其**頂層**之鍵不得為下列三種，於連線與寫入之前拒收。訊息為固定詞彙，不寫出呼叫端之鍵名：

| 頂層之鍵 | 訊息 | 理由 |
|---|---|---|
| `_id`，含繼承自原型者與不可列舉者(事件之`data`不含`_id`，可直接交給`insert`、`save`) | `invalid data: key is reserved at [data[<k>]._id]` | `_id`為MongoDB內部欄位，`select`不回傳它，寫入與讀回即不一致；且補償動作以`_id`刪除本批已寫入者，由呼叫端給予時會刪到既有之列 |
| 含`.` | `invalid data: key contains "." at [data[<k>].<invalid key>]` | `save`會把它當成巢狀路徑而改寫他欄，`insert`則存成同名之欄，兩者結果不同；且含`.`之欄無法以條件(find)查詢 |
| 以`$`開頭 | `invalid data: key starts with "$" at [data[<k>].<invalid key>]` | 同上 |

- `insert`、`insertBulk`整批`reject`，不連線、不寫入任何一筆；`save`該筆`ok: 0`附`err`，同批其他筆照常。事件比照其他檢核失敗。
- **巢狀物件內之鍵不受限**，`{ id: 'a', profile: { 'x.y': 1, _id: 2 } }`照常存取。
- 要更新巢狀欄位者給整個物件：`save({ id: 'a', profile: { role: 'admin' } })`會以該物件取代整個`profile`，須保留其他子欄位者先讀出再合併。
- 由`select`取得之資料不含`_id`，可直接交給`save`；自行以官方driver讀出者須先去除`_id`。
- `insertGfs`只寫入`id`與`u8a`，其餘鍵不寫入，故不檢核。
- 此規則只有本套件有，其他`w-orm-*`套件照存這些鍵；由其他套件改用本套件時須先確認資料不含之。

## 字串良構檢核

BSON以UTF-8存放字串，**孤立代理字元**(高代理後無低代理，或低代理前無高代理，`String.prototype.isWellFormed()`為`false`)無法編碼而被改寫為`U+FFFD`，且不同的孤立字元(`'\uD800'`、`'\uDC00'`)與`U+FFFD`改寫後完全相同。若不檢核，`'a\uD800'`會與`'a�'`成為同一個`id`，造成覆寫、誤刪、命中他筆。本套件於到達MongoDB之前檢核並拒收(`U+FFFD`本身與成對代理，如emoji、CJK擴充B區字，為良構，照常接受)：

| 檢核對象 | 規則 |
|---|---|
| 主鍵`id`(各函數之`id`/`pk`參數與資料之`id`欄) | 須為字串，不得為空字串，不得含孤立代理字元，**亦不得含NUL**(與`find`同標準) |
| 寫入資料之字串值與鍵名(`insert`、`insertBulk`、`save`；含巢狀物件、陣列元素、`Map`/`Set`內容、`RegExp`之`source`、`Error`之`message`等) | 不得含孤立代理字元；值之NUL不檢查 |
| 儲存位址`opt.url`、`opt.db`、`opt.cl` | 須為有內容之字串(`undefined`、`null`為未給)，不得含孤立代理字元，建構時即`throw` |

各函數之處置(與既有「無效主鍵」同形)：

| 函數 | 處置 |
|---|---|
| `insert`、`insertBulk`、`insertGfs` | 寫入前檢核整批，任一筆不合格即整批`reject`、不連線、不寫入任何一筆；`error`事件於`reject`前發一次，`change`不發；以索引最小之不合格筆為準，同一筆內主鍵先於資料，同一物件內鍵名先於值 |
| `save`、`del`、`delGfs` | 該筆回`ok: 0`並附`err`，同批其他筆照常；每個失敗筆各發一次`error`事件；同批皆不合格時不連線 |
| `selectByPk`、`selectByPkGfs` | 回`null`(不`reject`、不發事件、不連線)；`pk`為讀取即拋錯之物件者例外，`reject`：`invalid pk: must be a readable value`(`error`事件恰一次) |
| `select`、`delAll`、`delAllGfs` | 條件值與欄名依「條件(find)白名單」(`invalid find: …`) |
| 建構 `WOrm(opt)` | `opt.url`/`opt.db`/`opt.cl`不合格即`throw` |

錯誤訊息為固定詞彙、不回顯值(路徑中之鍵名若不合格以`<invalid key>`標示)：

```alias
invalid id: string contains lone surrogate at [data[1].id]
invalid id: string contains NUL at [data[1].id]
invalid id: not a string at [data[1].id]            // 給了而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)，所有收主鍵之寫入與刪除入口皆同，不隨autoGenPk改變、不補值
invalid id: string is empty at [data[1].id]            // del、delGfs：空字串(insert、insertBulk、save、insertGfs於autoGenPk為true時視為未帶而自動產生id)
invalid data: string contains lone surrogate at [data[1].meta.tags[0]]
invalid opt.cl: string contains lone surrogate
```

`[data[<k>]…]`之`<k>`為該筆在輸入陣列內之索引(單一物件為`0`)。`autoGenPk: false`而輸入未帶`id`時之既有訊息`invalid data[<k>].id, autoGenPk is false`不變。

檢核**不隨`autoGenPk`改變**：`autoGenPk: false`時同樣檢核。檢核作用於套件已複製之數據(`insertGfs`、`delGfs`為取一次`id`)，檢查之值即寫入或查找之值。

### 已知限制

- 輸入數據之`id`須為**自有可列舉之資料屬性**，繼承(原型鏈上，如類別之存取器、`Object.create({ id })`)或自有不可列舉者一律視為未帶(`insert`、`insertBulk`、`save`、`insertGfs`於`autoGenPk`為`true`時自動產生、為`false`時`reject`；`del`、`delGfs`該筆`ok: 0`)，見〈破壞性變更〉。MongoDB驅動亦只序列化自有可列舉屬性，一般之資料物件(物件字面值、`JSON.parse`之結果)不受影響。以`Proxy`作為`delGfs`之列(不複製)而僅以`get`陷阱虛擬`id`、目標物件無該自有屬性者，亦視為未帶。
- `insertGfs`只寫入`id`(檔名)與`u8a`(內容為位元組)，其餘欄位不寫入，故不檢核資料之其他欄位；`u8a`內容不屬字串。`u8a`不另行複製，故於回傳之Promise完成前不得改動其內容；`insert`、`insertBulk`、`save`則以呼叫當下之值寫入。
- `String`包裝物件(`new String(...)`)作為**資料值**時，其字串值受檢核，但BSON以字元索引存成子文件，成對代理會被拆成孤立碼元，本套件不解包、不改存放形式；實務上資料不會使用`String`包裝物件。
- 欄位之值帶自訂`toJSON`、`toBSON`等序列化函式者，其輸出不在檢核範圍；整筆資料帶`toBSON`者拒收(見〈資料之列〉)。
- 資料鍵名含NUL不由本套件檢核(值之NUL亦不檢查)，鍵名含NUL者由MongoDB驅動拒收，其錯誤訊息為驅動所產生，會含鍵名片段；本套件自身之訊息一律不回顯值。
- 不合格筆之`n`：`save`為`1`(沿用既有逐筆失敗之形狀`{ n: 1, nInserted: 0, nModified: 0, ok: 0, err }`)，`del`/`delGfs`為`0`(`{ n: 0, nDeleted: 0, ok: 0, err }`)；判斷是否真的寫入或刪除請一律看`ok`、`nInserted`、`nModified`、`nDeleted`。

### 既有資料

本套件不自動遷移既有資料。舊版寫入之孤立代理字元**已被BSON改寫為`U+FFFD`**，內容已損且無從還原；因`U+FFFD`為良構字串，`isWellFormed()`無法檢出，只能以「含`U+FFFD`」作候選，再人工確認是否為被改寫之舊列(正常使用`U+FFFD`者同樣會被列出)：

```alias
let rs = await wo.select()
let cand = rs.filter(r => typeof r.id === 'string' && r.id.includes('�'))

//以良構之U+FFFD同形id清除候選舊列
await wo.del(cand.map(r => ({ id: r.id })))

//或依其他欄位條件清除，或以delAll()清空全表(審慎使用)
```

以孤立代理字元定址舊列(`del({ id: 'a\uD800' })`、`selectByPk('a\uD800')`)已被拒收，不會再命中以`U+FFFD`存放之他筆。

## 時限

| 選項 | 預設 | 說明 |
|---|---|---|
| `opt.connectTimeoutMs` | `30000` | 等到可用伺服器之上限(毫秒) |
| `opt.queryTimeoutMs` | `300000` | **單一指令**等待伺服器回應之上限(毫秒) |

```alias
let wo = WOrm({ url, db: 'worm', cl: 'users', connectTimeoutMs: 5000, queryTimeoutMs: 60000 })

//補償或清除亦失敗者最外層沒有code, 原錯誤在cause
let isTimeout = (err) => err.code === 'TIMEOUT' || (err.cause && err.cause.code === 'TIMEOUT')

wo.insert(rows)
    .catch((err) => {
        if (isTimeout(err)) {
            // 時限內未完成, 是否已寫入不明: 先查再決定, 或以自備之id重送
        }
    })
```

另有驅動之`connectTimeoutMS`(預設`30000`，只能由連線字串設定)限制**每次建立新連線**之時間，上列兩個選項不影響它。伺服器收下連線而不回應握手時，操作`reject`之當下該連線可能仍在，由驅動於`connectTimeoutMS`內關閉；其餘失敗於`reject`時皆已關閉連線。逾時之連線不再使用，驅動之自動重試、補償之刪除與關閉連線各須另建新連線；整機不回應時，一次操作可能因此多等兩次以上。

- `connectTimeoutMs`不宜低於`1000`：斷線後驅動至少隔500毫秒才重新探測伺服器，時限過短則補償之刪除等不到可用伺服器而失敗，留下本批已寫入者。
- 有效值為`1`至`2147483647`之整數，數字或整數字串皆可；其他值(`0`、負數、小數、`null`等)視為未給。讀取即拋錯者建構時同步`throw`：`invalid opt.connectTimeoutMs: must be a readable value`。兩者於建構時取值，其後改動`opt`無效。
- 優先序為：選項之有效值、連線字串之同義參數(`serverSelectionTimeoutMS`、`socketTimeoutMS`)、預設。連線字串之`timeoutMS`於現行驅動無作用。
- 逾時者`reject`，`code`為`'TIMEOUT'`，錯誤類別與訊息為驅動所給；`save`、`del`、`delGfs`之逐筆逾時為該筆`ok: 0`附`err`。伺服器未啟動或位址連不上者亦等到`connectTimeoutMs`為止，同為`'TIMEOUT'`。斷線、重複鍵等其他錯誤不帶此代碼。
- **整機不回應**(主機暫停、網路中斷而連線未關閉)由驅動之監控先發現，取預設值時約40秒即中斷執行中之指令，同為`'TIMEOUT'`。其後還要等可用伺服器者(讀取與replica set上寫入之自動重試、補償之刪除)每次再加`connectTimeoutMs`。
- 補償或清除亦失敗者(`can not undo partial insert, some data may remain`)**最外層沒有`code`**，逾時與否看`err.cause.code`。伺服器持續不回應時，standalone之多筆`insert`、`insertBulk`與任何部署之`insertGfs`即屬此類。
- **寫入與刪除逾時者結果不明**：時限只在用戶端，伺服器可能仍在執行。重試前先查，或以自備之`id`重送(`insert`會跳過已寫入者)；未帶`id`而由套件產生者，重送會寫入第二份。單筆寫入遇斷線者結果同樣不明(不帶`'TIMEOUT'`)，處置相同。
- 建索引、刪除大量數據可能超過5分鐘，請調大`queryTimeoutMs`。

時限是每個指令各自計算，不是整個操作之上限。指令不獲回應時，整個操作落定之時間約為`queryTimeoutMs`之下列倍數：

| 操作 | 上限約為 |
|---|---|
| `select`、`selectByPk`、`selectByPkGfs`、`delAllGfs` | 2倍(驅動對讀取自動重試1次；`delAllGfs`先查找再刪除) |
| 單筆`insert` | standalone為1倍；replica set由驅動重試1次，約2倍。遇其他唯一欄位衝突者另加以主鍵查證之2倍 |
| 多筆`insert`、`insertBulk`於replica set | **120秒加約3倍(預設值時約15分鐘)**：驅動於120秒內反覆重試整個交易，每次另含中止交易之指令；調小`queryTimeoutMs`不會縮短這120秒 |
| 多筆`insert`、`insertBulk`於standalone | 寫入1倍，另加補償之刪除1倍(逾10000筆者每10000筆一次)。遇其他唯一欄位衝突者另加以主鍵查證之2倍 |
| `insertGfs` | 1個小檔於standalone約4倍、replica set約5倍(查找2倍、寫入1或2倍、清除1倍) |
| `save`、`del`、`delGfs` | 逐筆各自計時，每筆至多2倍 |
| `delAll` | 1倍 |

上表另加建立連線與首次寫入時建立索引之時間；整機不回應者見上列說明。

## 限制

- **每次操作各開一條連線，結束即關閉**：同時進行之操作數即為連線數。大量並行之呼叫請由呼叫端限制同時數，或合併為一次多筆呼叫。
- **連線字串帶`w=0`(不等待寫入確認)時，衝突與失敗皆無從得知**：`insert`(含`returnList: true`之各筆)、`save`、`del`、`delAll`、`delGfs`、`delAllGfs`之計數恆為`0`(寫入與刪除仍會執行)；`insertBulk`於standalone、`insertGfs`於任何部署一律回報全數寫入，已存在同一`id`者亦然；於replica set上`insertBulk`與多筆`insert`會`reject`(交易不支援`w=0`)。需要計數或全有全無者不可使用`w=0`。
- **主鍵以逐字比對**，資料表之預設定序須為二進位比對(MongoDB未另設定時即是)。預設定序不分大小寫者，唯一索引視`'A'`與`'a'`為同一主鍵，`save`、`del`、`selectByPk`會命中大小寫不同之他筆，`insert`之略過與否亦依部署而異，本套件不支援。
- **寫入已完成而未達連線字串所要求之write concern者會`reject`，但資料已在庫內**(如`w=majority`而多數成員離線)，屬結果不明，處置同逾時。
- **一批過大之寫入須分批**：交易另受伺服器之交易時限限制(預設60秒)，超過者整批`reject`且不寫入任何一筆。
- **提交交易之回覆遺失者**(提交當下斷線)結果不明，但只會是全部寫入或全部未寫入，不會是部分。
- **主鍵已存在、而該列又不合資料表之驗證條件者**：伺服器先檢查驗證條件，故單筆`insert`與standalone之多筆`insert`為`reject`；replica set與分片叢集之多筆`insert`先查出已存在者而不送出，故為跳過。兩者皆不寫入該筆。
- **`delAll`、`delAllGfs`不保證全有全無**：執行中斷線或逾時者可能已刪除一部分，可直接重送。
- standalone之補償與`insertGfs`之清除見〈全有全無的達成方式〉。
- **GridFS之孤立`chunks`**：上傳或刪除途中斷線、行程中止者，可能留下沒有對應`files`之`chunks`。它們只占空間，不影響讀取、寫入與刪除，亦不會被`selectByPkGfs`、`delGfs`、`delAllGfs`觸及。上傳中之檔案同樣是先有`chunks`而後有`files`，兩者外觀相同，**不得只憑查無`files`即認定為孤立**；要清理者須先確定沒有任何上傳在進行。

## Upgrading

本套件會於`id`欄位建立唯一索引，此為`insert`之「已存在則跳過」與`save`之「不遺失更新」所必需，無法關閉。**若既有資料表內已存在重複`id`，建立索引會失敗，`insert`與`save`會直接`reject`。** 升級前請先清除重複數據：

```alias
// 找出重複id
db.users.aggregate([
    { $group: { _id: '$id', n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
])
```

清除重複數據後即可正常使用。索引僅於首次寫入時建立一次，已存在同樣索引時MongoDB不會重建亦不報錯。

GridFS同理，`insertGfs`會於`<cl>.files`之`filename`欄位建立唯一索引：

```alias
// 找出重複id
db['usersGfs.files'].aggregate([
    { $group: { _id: '$filename', n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
])
```

`selectByPkGfs`、`delGfs`、`delAllGfs`皆不建立索引，故既有數據縱使尚存重複`id`亦可正常查詢與清除，`delGfs`會將同一`id`之多筆一併刪除並如實回報`nDeleted`。

#### Example for unique id and concurrency
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-mongodb/blob/master/g-unique.mjs)]

```alias
import WOrm from './src/WOrmMongodb.mjs'
//import WOrm from './dist/w-orm-mongodb.umd.js'

let opt = {
    url: 'mongodb://username:password@127.0.0.1:27017',
    db: 'worm',
    cl: 'usersUnique',
}

async function test() {

    //wo
    let wo = WOrm(opt)

    //delAll
    await wo.delAll()

    //insert, 同批含重複id時僅首筆成功
    let ri = await wo.insert([
        { id: 'id-dup', name: 'dup-1' },
        { id: 'id-dup', name: 'dup-2' },
        { id: 'id-uniq', name: 'uniq' },
    ])
    console.log('insert with duplicated id', ri)
    console.log('selectByPk(id-dup)', await wo.selectByPk('id-dup'))

    //insert, 對已存在id再插入則跳過而不覆寫
    let re = await wo.insert({ id: 'id-dup', name: 'dup-3' })
    console.log('insert existed id', re)
    console.log('selectByPk(id-dup)', await wo.selectByPk('id-dup'))

    //insert, 併發對同一id插入10次, nInserted總和為1
    let rc = await Promise.all(Array.from({ length: 10 }, (v, k) => {
        return wo.insert({ id: 'id-race', k })
    }))
    console.log('sum of nInserted by 10 concurrent insert', rc.reduce((sum, v) => sum + v.nInserted, 0))
    console.log('records of id-race', (await wo.select({ id: 'id-race' })).length)

    //save, 併發對同一全新id儲存不同欄位, 僅一次為插入, 各欄位皆保留
    let rs = await Promise.all(Array.from({ length: 5 }, (v, k) => {
        return wo.save({ id: 'id-new', [`f${k}`]: k })
    }))
    console.log('count of nInserted===1 by 5 concurrent save', rs.filter((v) => v[0].nInserted === 1).length)
    console.log('records of id-new', (await wo.select({ id: 'id-new' })).length)
    console.log('selectByPk(id-new)', await wo.selectByPk('id-new'))

}
test()
// insert with duplicated id { n: 3, nInserted: 2, ok: 1 }
// selectByPk(id-dup) { id: 'id-dup', name: 'dup-1' }
// insert existed id { n: 1, nInserted: 0, ok: 1 }
// selectByPk(id-dup) { id: 'id-dup', name: 'dup-1' }
// sum of nInserted by 10 concurrent insert 1
// records of id-race 1
// count of nInserted===1 by 5 concurrent save 1
// records of id-new 1
// selectByPk(id-new) { id: 'id-new', f0: 0, f1: 1, f2: 2, f4: 4, f3: 3 }
// 註: 併發儲存之各欄位皆會保留, 惟欄位順序取決於各次儲存之完成順序, 故每次執行不盡相同
```

#### Example for GridFS
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-orm-mongodb/blob/master/g-gfs.mjs)]

GridFS函數之參數與回傳形狀比照一般操作，數據物件為`{ id, u8a }`：

| GridFS函數 | 對應一般函數 | 回傳 |
|---|---|---|
| `selectByPkGfs(id)` | `selectByPk` | `{ id, u8a }` 或 `null` |
| `insertGfs(data)` | `insert` | `{ n, nInserted, ok }` |
| `delGfs(data)` | `del` | `[ { n, nDeleted, ok }, ... ]` |
| `delAllGfs(find)` | `delAll` | `{ n, nDeleted, ok }` |

檔案存於`<cl>.files`與`<cl>.chunks`兩個資料表，故同一資料庫內不可同時使用`cl: 'a'`之檔案儲存與`cl: 'a.files'`、`cl: 'a.chunks'`之一般資料表。

`delAllGfs(find)`之`find`適用上方「條件(find)白名單」(`<cl>.files`之欄位如`filename`、`length`、`uploadDate`可用，`metadata.*`等點路徑不可用)，不給條件即刪除全部檔案。

`insertGfs`同樣具備「已存在則跳過」語義，以`<cl>.files`之`filename`唯一索引達成，升級前提與一般操作相同；其他失敗者清除本批全部檔案後`reject`(見〈全有全無的達成方式〉)。`delGfs`與`delAllGfs`執行中被他方先刪除之檔案視為未命中，不計入`nDeleted`。GridFS無法於單一原子操作內取代既有內容，故不提供`saveGfs`，更新請以`delGfs`後再`insertGfs`完成。

```alias
import WOrm from './src/WOrmMongodb.mjs'
//import WOrm from './dist/w-orm-mongodb.umd.js'


//GridFS函數之參數與回傳形狀比照一般操作:
//數據物件為{ id, u8a }, insertGfs收物件或陣列, delGfs收物件或陣列並回傳等長陣列
let opt = {
    url: 'mongodb://username:password@127.0.0.1:27017',
    db: 'worm',
    cl: 'usersGfs',
}

//genU8a, 產生內容可複現之測試數據
function genU8a(n) {
    let u8a = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
        u8a[i] = i % 256
    }
    return u8a
}

async function test() {

    //wo
    let wo = WOrm(opt)

    //on change, 操作整批成功後發出(含0筆異動, 實際筆數看res)
    wo.on('change', function(mode, data, res) {
        console.log('change', mode)
    })

    //on error, 操作發生錯誤時發出, 整批性錯誤於reject前、逐筆失敗於該筆定案後
    //註: 事件僅為附加通知, 錯誤仍可由reject或逐筆之err欄位取得; 正常結果不會發出
    wo.on('error', function(mode, data, err) {
        console.log('error', mode, err)
    })

    //u8a, 亦可為瀏覽器或nodejs取得之任何Uint8Array
    let u8a = genU8a(1000)

    //delAllGfs
    await wo.delAllGfs()
        .then(function(msg) {
            console.log('delAllGfs then', msg)
        })
        .catch(function(msg) {
            console.log('delAllGfs catch', msg)
        })

    //insertGfs
    let gi = await wo.insertGfs({ id: 'id-file', u8a })
    console.log('insertGfs', gi)

    //insertGfs, 已存在id者跳過且不覆寫
    let gr = await wo.insertGfs({ id: 'id-file', u8a: genU8a(50) })
    console.log('insertGfs existed id', gr)

    //selectByPkGfs
    let gs = await wo.selectByPkGfs('id-file')
    console.log('selectByPkGfs id', gs.id)
    console.log('selectByPkGfs u8a.length', gs.u8a.length)
    console.log('selectByPkGfs u8a[0..3]', gs.u8a[0], gs.u8a[1], gs.u8a[2], gs.u8a[3])

    //selectByPkGfs by id not existed
    let gn = await wo.selectByPkGfs('id-not-existed')
    console.log('selectByPkGfs by id not existed', gn)

    //insertGfs, 一次插入多筆
    let gm = await wo.insertGfs([
        { id: 'id-a', u8a: genU8a(10) },
        { id: 'id-b', u8a: genU8a(20) },
    ])
    console.log('insertGfs multi', gm)

    //delGfs
    let gd = await wo.delGfs({ id: 'id-file' })
    console.log('delGfs', gd)

    //delGfs by id not existed
    let gdn = await wo.delGfs({ id: 'id-not-existed' })
    console.log('delGfs by id not existed', gdn)

    //delAllGfs
    let gda = await wo.delAllGfs()
    console.log('delAllGfs', gda)

}
test()
// change delAllGfs
// delAllGfs then { n: 0, nDeleted: 0, ok: 1 }
// change insertGfs
// insertGfs { n: 1, nInserted: 1, ok: 1 }
// change insertGfs
// insertGfs existed id { n: 1, nInserted: 0, ok: 1 }
// selectByPkGfs id id-file
// selectByPkGfs u8a.length 1000
// selectByPkGfs u8a[0..3] 0 1 2 3
// selectByPkGfs by id not existed null
// change insertGfs
// insertGfs multi { n: 2, nInserted: 2, ok: 1 }
// change delGfs
// delGfs [ { n: 1, nDeleted: 1, ok: 1 } ]
// change delGfs
// delGfs by id not existed [ { n: 0, nDeleted: 0, ok: 1 } ]
// change delAllGfs
// delAllGfs { n: 2, nDeleted: 2, ok: 1 }

```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-orm-mongodb/WOrmMongodb.html).
