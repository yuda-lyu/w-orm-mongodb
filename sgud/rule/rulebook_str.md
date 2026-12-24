# 規則帳本:字串良構

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.

## R-ORMSTR-01 字串良構(孤立代理字元、NUL)之接線(2026-10-20,第 66 項批 1d)

規格:主控規格〈w-orm系列條件語法支援盤點〉(dspec)〈一之三〉9.(使用者裁示 D1、D2、D4,主控裁示 D3、D5–D8);共通要求(主控任務 `20261020172106` 之 `review/批1共通要求.md`).

**成因**:BSON 以 UTF-8 存字串,孤立代理碼元(`String.prototype.isWellFormed()` 為 false)被無聲改寫為 U+FFFD,使不同主鍵寫成同一鍵(`insert` 誤判已存在、`save` 覆寫他筆、`del` 誤刪、`selectByPk` 命中他筆)、文件內不同鍵名撞鍵(值被覆蓋)、寫入值與讀回值不同;`opt.cl` 兩個不同名稱共用同一資料表.

**單一擁有者**:規則本體在 wsemi 之 `chkOrmStr`(字串)、`chkOrmData`(資料之鍵名與字串值,含巢狀物件、陣列元素、Map/Set 等),契約案例表 `wsemi/src/_cvOrmStrCases.mjs`(1553 案;wsemi 帳本 R-ORMSTR-01).本套件只負責**接線**:於正確位置呼叫、其後只用被檢核之值;**不得**自行寫孤立代理判斷(正規式、`isWellFormed`、`charCodeAt` 等)、不得自行放寬或加嚴.本套件唯一在 wsemi 詞彙之外自訂之原因為 `string is empty`(主控 2026-10-21 統一為與 lmdb/level/lowdb 相同之詞彙,原為 `empty string`)(`isestr('')` 為 false 之空字串主鍵;wsemi 的 `chkOrmStr('')` 回合格).

**規則句**

1. **主鍵**(`chkPk`):須為原始字串,不得為空字串、含 NUL 或孤立代理字元;`String` 包裝物件視為非字串(wsemi 1.9.69 前 `isestr` 認為它是字串,但 BSON 會把它以字元索引存成子文件;**「未帶」與「給了而不合格」之分界見 R-PKGIVEN-01**)——訊息 `invalid id: <原因> at [data[<k>].id]`,原因 ∈ {`not a string`、`string is empty`、`string contains NUL`、`string contains lone surrogate`}.
2. **寫入資料**(`chkDoc`:先 `chkPk` 再 `chkOrmData(v, { root: 'data[<k>]' })`):字串值與鍵名(含巢狀、陣列元素、Map/Set、RegExp.source、Error.message 等 `chkOrmData` 走訪者)不得含孤立代理字元,值之 NUL 不檢查(`chkOrmData` 預設)——訊息 `invalid data: <原因> at [data[<k>].<路徑>]`.同一文件主鍵先於資料;同一物件鍵名先於值;同批以索引最小者為準.
3. **位址**:`opt.url`、`opt.db`、`opt.cl` 為字串且含孤立代理字元者建構時 throw `invalid opt.<名>: string contains lone surrogate`(不檢查 NUL;非字串維持既有行為).**建構時即取值為區域變數 `url`/`db`/`cl`**(未給或為假值者取預設值,預設值亦只存於區域變數、不寫回呼叫端之 `opt`,見 R-OPTPURE-01),其後一律使用該值(檢查之值即使用之值),建構後改動 `opt` 不影響本實例(行為變更,README 載明).「為字串」之判定為 wsemi `isstr`(只收原始字串,包裝物件與偽造標籤之物件不收;與原 `typeof` 逐值相同,見 R-ISSTR-01).
4. **處置(與既有「無效主鍵」同形)**:`insert`/`insertBulk`/`insertGfs` 於建立 `MongoClient` 與任何寫入**之前**整批檢核,任一筆不合格即整批 reject(`emitError` 於 reject 前恰一次、`change` 不發、不連線、不寫任何一筆);`save`/`del`/`delGfs` 該筆 `{ok:0, err}`(`save` 為 `n:1`、`nInserted:0`、`nModified:0`,`del`/`delGfs` 為 `n:0`、`nDeleted:0`——沿用規格與既有形狀),同批其他筆照常,每個失敗筆各發一次 `error`(`data` 為 `[v]`),整批仍發一次 `change`;**同批皆不合格時不建立 `MongoClient`**;`selectByPk`/`selectByPkGfs` 回 `null`(不連線、不發事件;`pk` 讀取即拋錯者自 2026-11-20 oro557d3 起例外,整批 reject `invalid pk: must be a readable value`,見 R-READABLE-01);`select`/`delAll`/`delAllGfs` 之條件依 R-FIND-01(`invalid find`).
5. **檢查之值即使用之值**:`insert`/`insertBulk`/`save`/`del` 於 `cloneDeep` 複本上檢核與使用;`insertGfs` 於淺拷貝 `{ ...v }` 上檢核與使用(只寫入 `id` 與 `u8a`,不深拷貝大型位元組);`delGfs` 先複製為普通陣列再僅取一次 `id`(`ids[k]`);`del` 同樣只取一次 `ids[k]`;`selectByPk`/`selectByPkGfs` 之 `pk` 為原始字串.以上皆在第一個 `await` 之前同步完成(呼叫後立即改動原輸入不影響).
6. **訊息**:固定詞彙、不回顯值;`save`/`del`/`delGfs` 逐筆迴圈取批次索引(`pmSeries` 回呼第二參數 `k`);原 `invalid id[<回顯值>]` 一併去回顯(主控裁示 D6).`autoGenPk:false` 而**未帶** `id`(定義見 R-PKGIVEN-01:`undefined`、`null`、空字串)之既有訊息 `invalid data[<k>].id, autoGenPk is false` 不變(整批 reject,先於同一筆之良構檢核);**給了而不合格**(非字串等)者不再歸此訊息,一律 `invalid id: … at [data[<k>].id]`.
7. **不隨 `autoGenPk` 改變**:`autoGenPk:false` 時同樣檢核.
8. **`client = genClient()`(原 `new MongoClient(url)`,R-DIAG-01-5 起經 `genClient`;連線設定錯誤由各函數批次 `catch` 之 `outErr`〔`diag.err`〕遮罩)一律在 `try` 內**(11 個函數):`url` 解析失敗(`Invalid scheme`、`Protocol and host list are required`)時同步拋錯,須走 `catch → emitError → reject`,`error` 事件於 reject 前恰一次(審計 §3.9;修前 8 函數於 `try` 外,reject 而不發 `error`).`finally` 以 `client !== null` 防護 `close()`.

**站點全集與判準**(行號為 2026-10-20 實作後;日後以函數名為準,行號請以盤點指令重算)

| 站點 | 檔案:行 | 檢核 | 判準 |
|---|---|---|---|
| 建構 `url/db/cl` | `src/WOrmMongodb.mjs:70-82`(`chkOrmStr` :79) | `chkOrmStr(v, { nul: false })` → throw;取值為區域變數 | 已套 |
| `insert` | :563(`procDocs` :600,`new MongoClient` :603) | `procDocs` = `procPk` + `chkDoc`,先於連線 | 已套 |
| `insertBulk` | :822(`procDocs` :850,`new MongoClient` :853) | 同上 | 已套 |
| `save` | :1064(`chkDoc` :1095,條件連線 :1104,`saveOne` :927) | 逐筆 `msgBads[k]`;不合格筆 `saveOne` 直接回報 | 已套 |
| `del` | :1168(`chkPk` :1198,條件連線 :1206) | `ids[k]` 一次取值;逐筆 `msgBads[k]` | 已套 |
| `insertGfs` | :1417(`chkPk` :1448,`new MongoClient` :1459) | 淺拷貝後 `chkPk`;**不套 `chkDoc`**(只寫 `id`、`u8a`,其餘欄位不寫入) | 已套 / 資料檢核刻意不套 |
| `selectByPk` | :485(檢核 :489) | `!isestr(pk)` → 可讀者 `null`、不可讀者 reject `invalid pk: must be a readable value`(2026-11-20 oro557d3,R-READABLE-01);其後 `chkOrmStr(pk) !== null` → `null` | 已套 |
| `selectByPkGfs` | :1540(檢核 :1544) | 同上 | 已套 |
| `delGfs` | :1688(`chkPk` :1715,條件連線 :1723) | `ids[k]` 一次取值;逐筆 `msgBads[k]`;不再以訊息前綴判別 `n` | 已套 |
| `select`/`delAll`/`_findGfs`/`delAllGfs` | :416/:1340/:1650/:1873 | `cvOrmFind`(R-FIND-01) | 已套(既有) |
| `deleteMany({ _id: { $in } })`、`deleteMany({ files_id: { $in } })`、`createIndex`、`hello` | — | 內部自建,不含呼叫端字串 | 刻意不套 |
| `find({ id: { $in } })`、`findOne({ filename: id })`、`findOne({ id: pk })`、`updateOne({ id: v.id }, { $set: v })`、`deleteOne({ id })`、`openUploadStreamWithId(fid, id)`、`openDownloadStreamByName(pk)` | — | 其值皆為上列已檢核之值;`$set` 之頂層鍵名另受 R-KEYNAME-01 檢核(`chkDoc` 內,於字串良構之後) | 刻意不套(已受上游檢核) |

**盤點指令**(重跑;結果須與上表一致)

- 接線點:`Grep "chkOrmStr\(|chkOrmData\(|chkPk\(|chkDoc\(|procDocs\(" src/WOrmMongodb.mjs`;每個公開函數之呼叫端字串/資料入口須有一處(`insert`/`insertBulk` 經 `procDocs`、`save` 經 `chkDoc`、`del`/`delGfs`/`insertGfs` 經 `chkPk`、`selectByPk`/`selectByPkGfs` 經 `chkOrmStr`、建構經 `chkOrmStr`).
- `new MongoClient`:R-DIAG-01-5 起 `Grep "client = genClient\(\)" src/WOrmMongodb.mjs` → 恆為 11 處且皆形如 `client = genClient()`(賦值,在 `try` 內),`new MongoClient(url)` 只在 `genClient` 內 1 處;出現 `let client = genClient(` 或 `let client = new MongoClient(` 即退回修前缺陷.
- 運行期不得讀 `opt.url|db|cl`:`Grep "opt\.(url|db|cl)\b" src/WOrmMongodb.mjs` 只可命中 JSDoc 與註解(2026-12-17 起建構段以 `readKey('url')` 取值,可執行程式碼 0 處;2026-12-17 實跑 8 處,皆為 JSDoc `@param`/說明與註解).建構子不得寫 `opt`:`Grep "^[^*/]*\bopt(\.\w+|\[[^\]]+\])\s*=[^=]" src/WOrmMongodb.mjs` → 0 處(R-OPTPURE-01;修前 3 處).
- 不得自寫孤立代理判斷:`Grep "isWellFormed|charCodeAt" src/WOrmMongodb.mjs` 只可命中類別 JSDoc 之說明文字(約第 34 行),不得出現於可執行程式碼.

**對應測試**(`npm test` 即全跑;單檔:`npx mocha test/api-wellformed.test.mjs --timeout 180000`,約 6 分鐘〔機器負載高時更久〕;只跑本套件專屬案:加 `--grep "contract cases" --invert`,約 40 秒)

| 測試檔 | 內容 |
|---|---|
| `test/api-wellformed.test.mjs` | ①契約案例表 API 層 1305 案逐案對公開 API 執行(排除單元層 `str` 74 案、`data` 174 案,由 wsemi 自測;`need` 之 `doc`、`gfs` 皆支援故略過 0 案),另以 `autoGenPk:false` 重跑 `id`/`single`/`val`/`order`/`gfs` 組 1128 案;每案全新資料表,種子、快照與驗證一律由驅動直接讀寫(GridFS 預存除外);除案例表斷言外加:`error` 事件次數與 `err` 訊息/`data` 形狀、`change` 次數、`MongoClient` 建立次數(rejectAll、`null`、同批皆不合格者須為 0).②`opt.url` 無效(`bad_scheme`、`not_url`、`empty_host`、不可達)× 11 函數:reject 且 `error` 恰一次、`change` 不發.③良構名稱(emoji、U+FFFD、CJK 擴充 B)可建構;建構後改動 `opt` 不影響實例(11 個函數皆走一遍,含 GridFS 重複 id 清孤兒 chunks).④同批皆不合格不建立 `MongoClient`(`save`/`del`/`delGfs`)與對照.⑤去回顯(非字串、空字串、Symbol、BigInt、物件、陣列、`String` 包裝物件)與 `autoGenPk:false` 之索引最小優先.⑥檢查之值即使用之值(`id` 存取器第一次/其後翻轉 × `insert`/`insertBulk`/`save`/`del`/`delGfs`/`insertGfs`;`delGfs` 輸入陣列於呼叫後清空).⑦良構值原樣往返、BSON 型別值(ObjectId、Long、Decimal128、Binary、Date、RegExp、Int32、Double)不受影響、值之 NUL 可寫入.⑧舊列(U+FFFD、NUL id)不被孤立代理/NUL id 路徑命中、仍可由他欄條件或 `delAll` 清除.⑨容器收尾 `docker rm -f -v` 後其匿名 volume 不得殘留(第 88 項). |
| `test/lib/api-setup.mjs` | `docker rm -f -v`(第 88 項) |
| `test/api-basic.test.mjs`、`test/api-gfs.test.mjs`、`test/api-find-whitelist-gfs.test.mjs`(既有,已改) | `invalid id[<回顯值>]` → `invalid id: … at [data[k].id]`;`delGfs` 含 NUL/孤立代理 id 之預存改以驅動直接寫入(`insertGfs` 已拒收) |

**變異**(須轉紅;於 `./tmp/mut/<名>/` 之複本執行,不動 `src/`;執行器 `tmp/mut/run.mjs`,tmp 被 `.gitignore`,重建法見 `sgud/exp/experience.md`):拿掉/退化各接線點——建構檢核(throw、只檢 url、不檢 db、不檢 cl)、`chkPk`(不檢 NUL、不分空字串、恆合格、索引固定為 0)、`chkDoc`(不檢資料、根路徑索引固定為 0、資料 NUL、資料先於主鍵)、`procDocs`(不 throw、`autoGenPk:false` 時略過)、`insert`/`insertBulk`(退回 `procPk`、檢核移到連線後)、`insert` 不 `cloneDeep`、`finally` 不防護 `client === null`、`save`(忽略 `msgBads`、恆連線、不檢核、`saveOne` 不早退/不發事件/事件 `data` 為 null)、`del`(忽略 `msgBads`、恆連線、不檢核、回顯)、`selectByPk`/`selectByPkGfs`(不檢核、放寬 NUL)、`insertGfs`(不檢核、u8a 先於 id、不淺拷貝)、`delGfs`(忽略 `msgBads`、重讀 `id`、恆連線、`n:1`、不複製輸入陣列、不檢核)、8 函數 `new MongoClient` 移出 `try`、運行期重讀 `opt.url|db|cl`(11 函數 × 3,逐站點)、測試基礎設施 `docker rm -f` 不帶 `-v`.結果見實作報告與 `sgud/exp/experience.md`.

**已知限制**

1. `String` 包裝物件含成對代理(作為資料值):`chkOrmData` 只檢其字串值;BSON 以字元索引存成子文件會把成對代理拆成孤立碼元——本批不解包、不改存放形式(主控裁示 ②),實務上資料不會使用 `String` 包裝物件.作為主鍵則一律拒收.
2. 自訂 `toJSON`/序列化函式之輸出不在檢核範圍.
3. `insertGfs` 只檢核 `id`;其餘欄位不寫入故不檢核;`u8a` 內容為位元組,不屬字串.
4. 資料鍵名含 NUL 不由本套件檢核(D2),由驅動拒收,驅動訊息會含鍵名片段;值之 NUL 可寫入.
5. 既有資料不遷移(D8):舊版寫入之孤立代理字元**已被 BSON 改寫為 U+FFFD**,無法還原亦無法以 `isWellFormed()` 檢出;README 載明以「含 U+FFFD」為候選列出,再以良構同形 id 或他欄條件清除.舊版寫入之 NUL id 列/檔案,id 路徑一律拒收(`selectByPk` 回 `null`、`del`/`delGfs` `ok:0`),可由他欄條件、`delAll`/`delAllGfs` 清除(測試釘住).
6. 繼承自原型之可列舉存取器:`cloneDeep` 保留原型,`chkOrmData` 對它呼叫 getter 一次;BSON 序列化(`insertMany`、`updateOne` 之 `$set`)只寫自有鍵、不再讀它(2026-10-20 以 `mongodb.BSON.serialize` 實測:getter 讀取次數維持 1、寫出之文件不含該鍵),故本套件無「檢查之值≠寫入之值」之缺口,不另將存取器固定為資料屬性(帳本規則 15 建議非強制).
7. 排序規則弱相等(mssql/Jet)與本套件無關(MongoDB 以 BSON 位元組比對,D4 只文件化).
8. 建構後改動 `opt` 不再影響實例(行為變更,檢查之值即使用之值);須改位址請重新建構.
