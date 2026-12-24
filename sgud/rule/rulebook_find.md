# 規則帳本:條件(find)

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.

## 〔條件(find)之支援範圍〕(主控 2026-10-16 依使用者交辦寫入;2026-10-17 第 33 項實作後改寫)

- 系列盤點與處置原則:主控規格〈w-orm系列條件語法支援盤點〉(dspec)(〈一之一〉頂層語意、〈一之三〉白名單與定案細節).
- 轉譯路徑:**不轉譯**.`select`、`delAll`、`delAllGfs`、`_findGfs` 先以 wsemi 之 `cvOrmFind` 檢核並取得全新 null 原型複本(R-FIND-01),再以 `collection.find(複本)`、`collection.deleteMany(複本)`、`bucket.find(複本)` 交 MongoDB driver 7.5.0.
- 支援範圍:**系列條件白名單**(欄位等值純量、`$eq $ne $gt $gte $lt $lte`、`$in $nin`、文件層 `$and $or`;細節見〈系列條件白名單〉).MongoDB 伺服器之其餘運算子(`$regex $options $exists $not $nor $where $expr $text $jsonSchema $comment $type $mod $elemMatch $size $all` 與地理空間等)、點路徑、欄位層 `$and/$or`、RegExp 值、陣列值等**一律不支援**,於到達伺服器之前 reject.
- 不支援之處置:本套件於入口 reject(整批性錯誤,`invalid find: <原因> at [<路徑>]`),**不再**交由伺服器判定.
- 語意:伺服器原生語意(MongoDB 式).`$ne`(比較值非 null)/`$nin` 會命中欄位為 null 或缺欄之數據,`$ne:null` 僅命中欄位存在且非 null 者;欄位值以 BSON 型別比對(`{age:'20'}` 不命中數字 20);字串區分大小寫;陣列欄位之元素包含仍為伺服器行為,但因白名單不收陣列值/點路徑,實務上僅限純量等值對陣列欄元素之命中.可攜寫法:排除 NULL `{$and:[{f:{$ne:null}},{f:{$ne:x}}]}`、含 NULL `{$or:[{f:null},{f:{$ne:x}}]}`.
- **非缺陷聲明**:本套件之值語意差異(NULL、大小寫、型別比對)屬設計.**不得**僅因「其他 w-orm 套件之語意不同」而視為缺陷、撰寫建議書或自行改變;改變語意須主控同意.白名單外之輸入是否被拒收,則屬系列最低要求(見下).
- **系列最低要求(違反者才屬缺陷)**:①同一 find 於 select 命中之數據即 delAll 刪除之數據;②不支援之運算子與無法轉譯之值必須 reject,不得靜默忽略、改變語意或擴大刪除範圍;③不得因條件清單恰為空或值為 `undefined` 而刪全表.

## 〔delAll 與 find 之頂層語意〕(主控 2026-10-16 依使用者裁示寫入;全系列規格)

- **`delAll()` 不給條件就是全刪;給條件才是部分刪除.**「不給條件」指:未傳 find、傳 `undefined`、或傳空物件 `{}`——三者皆為全部(select 亦同).
- **傳了值但不是條件物件者一律 reject**(使用者裁示 B):`null`、陣列、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等,以整批性錯誤 reject,不得視同 `{}` 而全刪.適用於所有接受 find 之函數.
- 規格出處:主控規格〈w-orm系列條件語法支援盤點〉(dspec)〈一之一〉.
- 狀態:**已實作**(2026-10-17,R-FIND-01);案例 T01–T31 逐案對公開 `select`/`delAll` 執行.

## 〔系列條件白名單〕(使用者 2026-10-17 裁示;主控寫入,定案細節以 dspec〈一之三〉6. 為準)

- 全文與定案細節在主控規格〈w-orm系列條件語法支援盤點〉(dspec)〈一之三〉;本節為摘要,兩者不一致時以 dspec 為準.
- **只支援白名單,其他一律不支援(reject,整批性錯誤,不得靜默忽略)**:
  1. 頂層:未給、`undefined`、`{}` 為全部;其餘須為條件物件,否則 reject(〈delAll 與 find 之頂層語意〉).
  2. 欄位直接等值 `{欄: 純量}`,多欄隱含 AND.純量=字串、有限數字(含 `-0`)、布林、有效 Date;`null` 僅可作欄位直接等值、`$eq`、`$ne` 之值.
  3. 欄位運算子 `$eq $ne $gt $gte $lt $lte`(純量)、`$in $nin`(純量陣列;`$in:[]` 恆假允許,`$nin:[]` reject).
  4. 文件層 `$and`、`$or`(非空條件物件之非空陣列).
  5. 其餘(`$not $nor $regex $options $exists $where $expr $function $like $ilike $custom`、子查詢、欄位層 `$and/$or`、sequelize `Op` Symbol、函數值、`undefined` 值、點路徑、含 `-` 或空白之欄名等)一律 reject.
  6. 欄名 `^[\p{L}_][\p{L}\p{M}\p{N}_]*$`、1–128 字元、禁 `__proto__`;上限:邏輯深度 32、`$and/$or` 長度 1000、`$in/$nin` 長度 10000、節點 100000;本套件不下調(傳 `cvOrmFind` 之預設).
- **delAll 之 JSDoc 須載明使用須知**(使用者 2026-10-17):不給條件(未給、`undefined`、`{}`)即刪除全部;傳非條件物件會 reject;白名單外運算子會 reject;delAll 須審慎使用、非必要不用.經 w-serv-webdata 資料通道呼叫者語意與本套件一致,不另加限制.已套於 `delAll`、`delAllGfs`.
- 狀態:**已實作**(見 R-FIND-01).

## R-FIND-01 條件(find)之入口檢核(2026-10-17,第 33 項批 1d)

**單一擁有者**:規則本體在 wsemi `cvOrmFind`(`wsemi/src/cvOrmFind.mjs`),契約案例表在 `wsemi/src/_cvOrmFindCases.mjs`(純資料).本套件只負責「接線」:於正確之位置呼叫、其後只用複本;**不得**在本套件內自行放寬運算子/欄名、自行補丁檢核規則、或另寫形狀檢核.後端專屬之值限制(本套件無:MongoDB 以 BSON 型別比對,不需欄位型別檢核)才可留在本套件.

**規則句**

1. `select`、`delAll`、`delAllGfs` 於建立 `MongoClient` **之前**呼叫 `find = cvOrmFind(find)`;`_findGfs` 於呼叫 `bucket.find` 之前亦呼叫(縱深;其餘呼叫者 `delGfs` 逐筆之 `{filename:id}` 亦經此).此後函數內一律只用 `find` 複本(`collection.find`、`deleteMany`、`bucket.find` 皆不得收到呼叫端原物件——「檢查之值即使用之值」).
2. 檢核失敗為整批性錯誤:於函數既有之 `try` 內拋出,走既有之 `catch → isErr → emitError(mode, null, err) → Promise.reject(err)`;`emitError` 於 reject 之前**恰一次**;`change` 不發;`invalid find: <原因> at [<路徑>]` 原樣 reject(不包裝、不回顯值);不建立 `MongoClient`、不連線、不達伺服器、不讀取、不刪除.
3. 空條件:複本無自有鍵 → 以該空複本交 driver(全部).`delAll()`、`delAll(undefined)`、`delAll({})`、`delAll(Object.create(null))` 皆刪全部(最低要求③之例外,見〈delAll 與 find 之頂層語意〉).
4. 本套件無 `close`/`isClosed`,故無「closed 先於檢核」之順序問題.
5. 本套件不轉譯條件;白名單內之形狀,值語意為 MongoDB 伺服器原生(〈條件(find)之支援範圍〉).
6. `select` 回傳仍以 `omit(v,'_id')` 去除資料庫內部欄位;檢核不影響此行為.
7. `delGfs` 之逐筆條件 `{ filename: id }` 經 `_findGfs` 檢核(縱深).**第 66 項起**(R-ORMSTR-01):`id` 含 NUL 或孤立代理字元者已由 `delGfs` 入口之主鍵檢核先拒收(該筆 `n:0`、`ok:0`、`err:'invalid id: … at [data[<k>].id]'`,尚未查找、不建立 `bucket`),不再走到 `_findGfs` 之 `invalid find: …`;`delGfs` 不再以訊息前綴判別 `n`(查找/刪除途中失敗恆為 `n:1`).

**站點全集與判準**(行號為 2026-10-17 實作後)

| 站點 | 檔案:行 | 入口檢核 | 判準 |
|---|---|---|---|
| `select` | `src/WOrmMongodb.mjs:416`(檢核 :427;第 66 項後行號,日後以函數名為準) | `find = cvOrmFind(find)` 在 `new MongoClient` 之前 | 已套 |
| `delAll` | 同 :1340(檢核 :1351) | 同上 | 已套 |
| `_findGfs` | 同 :1650(檢核 :1658) | `bucket.find` 之前 `find = cvOrmFind(find)`(對 `delAllGfs` 已檢核之複本為冪等) | 已套 |
| `delAllGfs` | 同 :1873(檢核 :1884) | 同 `select`,並將複本交 `_findGfs` | 已套 |
| `deleteMany({ _id: { $in } })`(`undoRows`,`_id` 為本套件產生,呼叫端不得給予,R-KEYNAME-01;`delFiles`)、`deleteMany({ files_id: { $in } })`(`delFiles`)、`find({ id: { $in } })`(`getExistIds`)、`findOne({ filename })`(`_uploadGfs`)、`findOne({ id: pk })`、`updateOne({ id })`、`deleteOne({ id })` | 同 | 無(條件為本套件內部自建、非呼叫端之 find) | 刻意不套 |

**盤點指令**(重跑;結果須與上表一致)

- 入口全集:`Grep "find = cvOrmFind\(find\)" src/WOrmMongodb.mjs` → 4 處(`select`、`delAll`、`_findGfs`、`delAllGfs`,檔內出現順序);`Grep "cvOrmFind" src/WOrmMongodb.mjs` 另有 1 行 import 與 1 行說明註解.
- 呼叫端 find 之使用點:`Grep "\.find\(|deleteMany\(|bucket\.find" src/WOrmMongodb.mjs` → 每一處不是收「檢核後複本」,就是內部自建條件(上表末列).新增任何 `find`/`deleteMany`/`bucket.find` 而其參數來自函數參數者,必須先過 `cvOrmFind`.
- 舊式遺留:`Grep "iseobj\(find\)" src/WOrmMongodb.mjs` 須 0 處;`Grep "\$regex|\$where" src README.md g-basic.mjs` 之命中只可是「不支援」之說明文字(JSDoc、README 破壞性變更/白名單節、`g-basic.mjs` 之改寫註解),不得出現於可執行程式碼.

**對應測試**(`npm test` 即全跑;單檔:`npx mocha test/api-find-whitelist.test.mjs --timeout 180000`)

| 測試檔 | 內容 |
|---|---|
| `test/api-find-whitelist.test.mjs` | 契約案例表(`wsemi/src/_cvOrmFindCases.mjs`)241 案逐案對公開 `select` 與 `delAll`:OK/ALL 比對 `ids.mongo`、`delAll` 刪除集合=`select` 命中集合、`n=nDeleted`;REJ 則兩函數皆 reject、訊息以 `invalid find: ` 開頭、資料不變、`error` 事件於 reject 前恰一次、`change` 不發.本套件專屬:壞 find 不建立 `MongoClient`(以 `MongoClient` 計數替身)、壞 find 不達伺服器(profiler 無任何該集合之操作;正向對照 select、delAll 各一)、`$where` 字串/函數 立即 reject 且不執行、檢查之值即使用之值(翻轉式 Proxy 6 處:頂層欄、運算子物件、`$in` 元素、`$and` 元素、`$or` 元素內欄位、Date 值;並斷言原物件僅被描述子讀取 1 次、未被 get 讀取)、`select` 之 `_id` 排除維持、`delAll()`/`delAll({})`/`delAll(undefined)` 全刪、`_bsontype` 欄名安全性(reject 或無命中,不命中/不刪任何數據) |
| `test/api-find-whitelist-gfs.test.mjs` | `delAllGfs` 同規則:REJ 案 reject 且檔案不變、error 一次/change 不發、`delAllGfs()`/`{}` 全刪、`{filename}` 等值與白名單內運算子命中集合、翻轉式 Proxy 4 處;壞 find 不建立 `MongoClient`、不達伺服器;`delGfs` 逐筆 `{filename:id}` 之 NUL/孤立代理 id(存在與不存在)逐筆失敗 `n:0 ok:0`、error 每失敗筆一次、change 一次 |
| `test/api-basic.test.mjs`(既有,已改) | 原「select by regex」改為斷言 `$regex` 被 reject(白名單外) |

**變異(須轉紅;於 `./tmp/mut/<名>/` 之複本執行,不動 `src/`;執行器 `tmp/mut/run.mjs`,tmp 被 `.gitignore`,重建法見 `sgud/exp/experience.md`)**:M1×4 四個入口(`select`、`delAll`、`_findGfs`、`delAllGfs`)各自拿掉 `cvOrmFind`;M2×4 各入口檢核後仍用原物件;M3×3 `select`/`delAll`/`delAllGfs` 檢核移到 `new MongoClient` 之後;M4×3 失敗時不發 `emitError`;M5×3 `emitError` 發兩次;M6×2 `delAll`/`delAllGfs` 失敗時 `emitChange`;M7 `select` 去掉 `omit(_id)`;M8×2 `select`/`delAll` 把壞 find 吞掉改當 `{}`;M9 `select` 包裝錯誤訊息;M11×3 `select`/`delAll`/`delAllGfs` 檢核後額外讀一次原物件;M12×3 同三者檢核後把複本內物件值換回原巢狀參照(M11/M12 為外審後補強翻轉式 Proxy 與讀取計數後新增).2026-10-17 結果:基準(未變異)全綠;29 個相異變異中 28 轉紅(執行器另含 1 個與 M1-`_findGfs` 重複者);唯一存活者 `M2-_findGfs`(`_findGfs` 檢核後用原物件)為**等價變異**——`_findGfs` 只有兩個呼叫者(`delAllGfs` 傳入已檢核之複本、`delGfs` 傳入內部自建之 `{ filename: id }`),原物件與複本不可區分,無法以輸出觀測.

**已知限制**

1. 值語意(NULL、大小寫、型別)依 MongoDB 伺服器,與 SQL 式後端不同,屬設計(dspec〈一之三〉7.).
2. 因白名單不收點路徑,GridFS 檔案文件之 `metadata.*` 巢狀欄不可作為 `delAllGfs` 條件;庫內僅用 `{ filename: id }`.
3. `delGfs`:`id` 含 NUL/孤立代理字元之檔案(舊版可由 `insertGfs` 寫入),`delGfs` 逐筆回 `ok:0`(見規則句 7);仍可用 `delAllGfs()` 全刪.第 66 項起 `insertGfs` 同樣拒收此類 `id`,不再有新增.
4. `cvOrmFind` 之 `invalid opt` 屬程式設定錯誤,本套件不傳 `opt`,故不會出現.
5. **`_bsontype` 欄名**:符合系列欄名文法(底線開頭),白名單收;但 BSON 以自有欄 `_bsontype` 辨識型別,driver 序列化含此欄之條件會拋 `Unsupported BSON version…`(`select({_bsontype:'ObjectId'})` 另會被 `FindOperation` 改寫為 `{_id: …}`),故此欄名實務上不可查詢,結果為 reject 或無命中,不會命中或刪除任何數據(測試釘住此安全性,不釘住訊息).屬 MongoDB 後端專屬限制,留在本套件文件,不回頭要求 wsemi 修改共用文法;若日後要 `invalid find:` 格式之錯誤,可於 `cvOrmFind` 之後加後端專屬欄名檢查(只收緊,不放寬).
7. **主鍵參數之孤立代理字元**:已於第 66 項(R-ORMSTR-01)處理——主鍵入口以 wsemi `chkOrmStr` 拒收孤立代理字元與 NUL(使用者裁示 D1、D2).本條原為「另案」,現留作歷史.
8. `delGfs` 與 `insertGfs`/`selectByPkGfs` 對 NUL id 之不對稱:已於第 66 項(R-ORMSTR-01)消除(主鍵一律拒收 NUL,使用者裁示 D2),舊版寫入之 NUL id 檔案仍可由 `delAllGfs()` 或帶白名單內條件(如 `{length:…}`)刪除.
9. 外審(sol)指出 `_findGfs` 之「檢核後仍用原物件」與「檢核移到 `bucket.find` 之後」兩種變異無法以公開介面觀測:前者為等價變異(見變異節),後者因 `bucket.find` 只建立惰性游標、`toArray` 前不連伺服器,檢核仍先於任何 I/O,輸出無差別;不另抽 helper 以求可觀測.
