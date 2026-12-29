# 規則帳本:輸入之列(列之單位、未給之欄、空列、空批、同批同主鍵)

本檔為規則帳本之分冊,索引見 `sgud/rule/rulebook.md`.五條規則皆於 2026-12-26 建立(晚於 1.2.88),依 w-orm 系列統一規格之「2026-12-26 增訂」,w-orm 各套件一致.

各節之盤點指令以 Grep 對 `src/WOrmMongodb.mjs` 執行,命中數為 2026-12-26 實跑,含註解者另註明.

## 入口對照(站點全集)

| 入口 | R-ROWUNIT-01 | R-UNDEF-01 | R-EMPTYROW-01 | R-EMPTYOPT-01 | R-SAMEPK-01 |
|---|---|---|---|---|---|
| `insert` | 套(`cloneData`) | 套(`insertMany` 之 `ignoreUndefined`,交易與補償兩站點;只有一筆者走補償站點) | 套 | 套(`option.returnList`) | 不套,只略過後者(R-ATOMIC-01 第 3 點) |
| `insertBulk` | 套(`cloneData`) | 套(同上,交易與補償兩站點) | 套 | 沒有選項 | 不套,整批 `reject` |
| `save` | 套(`cloneData`) | 套(`updateOne` 之 `ignoreUndefined`) | 套 | 套(`option.autoInsert`) | 套(逐筆依序) |
| `del` | 不補主鍵,無此問題 | 不寫入 | 套 | 沒有選項 | 不寫入 |
| `insertGfs` | 套(每筆 `{ ...v }` 展開) | 只寫 `id` 與 `u8a`;`u8a` 為 `undefined` 者拒收 | 套 | 沒有選項 | 不套,只略過後者 |
| `delGfs` | 不補主鍵,無此問題 | 不寫入 | 套 | 沒有選項 | 不寫入 |

`select`、`selectByPk`、`selectByPkGfs`、`delAll`、`delAllGfs` 不收列,不在此表.

## R-ROWUNIT-01 列以陣列之元素為單位

**規則句**

1. 同一物件於一批內出現多次而未帶主鍵者(`[row, row]`),各自補主鍵,為多列.帶主鍵者即同批同主鍵,依各函數既有之處置.
2. 同一物件既為某列、又為他列之欄值者,欄值不得被補上 `id`、`_id`.
3. 作法為逐元素各自深拷貝(`cloneData` → `src/copyRows.mjs` → `src/cloneRows.mjs`):對整個陣列只複製一次時,重複出現之物件於複本內仍為同一物件,`procPk`、`setRids` 寫入其一即改到其他.
4. 各元素以 `[v]` 複製後取 `[0]`,不直接複製 `v`:lodash 對頂層之函數與 `Error` 回傳空物件,會使不是物件之元素被當成一列(R-ROWSHAPE-01).
5. 是否逐元素只看 `Array.isArray`;不在陣列內之一列先放入陣列.`cloneData` 一律回傳陣列.
6. **寫入者為呼叫當下之位元組**:`Buffer`、型別陣列、`ArrayBuffer`、`SharedArrayBuffer` 以內部槽判定,一律由 wsemi `cloneData` 複製(`src/cloneRows.mjs`),緩衝區已分離者整批拒絕(R-OWNDATA-01).不得只靠 `cloneDeep`:打包後之 `dist` 內,lodash 得見 `exports` 與 `module` 而改以 `buffer.slice()` 複製 `Buffer`,與原值共用記憶體;呼叫後才改動者會存入改後之值(2026-12-27 修正,晚於 1.2.89).直接使用 `src` 時不共用,故測試須於子行程造出打包後之條件(`test/unit-bufcopy.test.mjs`).`insertGfs` 之 `u8a` 刻意不複製(大量數據之成本),README 載明完成前不得改動.

**盤點指令**:`cloneDeep\(` 於 `src/WOrmMongodb.mjs` 1(`emitChange`);`copyRows\(` 1(`cloneData`);`cloneData\(data, true\)` 3(`insert`、`insertBulk`、`save`,R-BADDATE-01)與 `cloneData\(data\)` 1(`del`).新增會寫入呼叫端之列之入口,須經 `cloneData` 或逐筆展開.

**變異**:`cloneData` 改回整個複製,32 案轉紅;四個入口逐一改回,`insert` 13、`insertBulk` 12、`save` 8 案轉紅,`del` 為等價(不補主鍵,不改列);`cloneDeep(v)` 1 案轉紅.

## R-UNDEF-01 寫入之值為 `undefined` 之欄視為未給

**規則句**

1. `insert`、`insertBulk`、`save` 所新增之列不存入該鍵,不寫成 `null`;`save` 既有之列保留庫內之值,且不參與「內容相同」之比對.須清空者由呼叫端給 `null`.
2. 作法為 `updateOne` 與 4 處 `insertMany` 皆明定 `ignoreUndefined: true`.驅動預設為 `false` 而把 `undefined` 序列化為 `null`;連線字串亦可帶此選項,操作之選項優先,故須明定而不依賴預設.
3. 不自行去除鍵:驅動之選項涵蓋各層,自行去除最外層者涵蓋不到巢狀物件.
4. 巢狀物件與 `Map` 內,值為 `undefined` 之鍵不存入.`$set` 以頂層之欄為單位整個取代,故庫內同名之巢狀鍵不保留,與沒有給該鍵之結果相同.本套件不做巢狀合併.
5. 陣列內之 `undefined` 與空位須保留位置,存為 `null`.
6. `$set` 恆含 `id`,故其餘欄皆為 `undefined` 時亦不為空:命中者 `nModified` 為 0,不中者依 `autoInsert` 新增只有 `id` 之列或回 `n: 0`.
7. 舊版已存成 `null` 之欄不遷移,讀回仍為 `null`.條件 `{ 欄: null }` 對值為 `null` 與沒有該欄之列皆命中(真伺服器案釘住).
8. `insertGfs` 只寫 `id` 與 `u8a`,不套.

**盤點指令**:`ignoreUndefined: true` 5,即 `insertMany\(` 4 與 `updateOne\(` 1 各一;`insertOne\(|updateMany|replaceOne|bulkWrite|findOneAnd` 0.新增寫入呼叫端之列之處,須明定 `ignoreUndefined: true`.

**變異**:`save` 去除該選項或改為 `false`,各 10 案轉紅;改為只去除最外層之 `undefined`,2 案轉紅.`insertMany` 四站點逐一去除:`insert` 交易 2、`insert` 補償 7、`insertBulk` 交易 4、`insertBulk` 補償 5 案轉紅,真伺服器案亦各自轉紅.

## R-EMPTYROW-01 `[{}]` 為一列沒有主鍵之資料

**規則句**

1. 陣列之唯一元素為沒有自有可列舉欄位之物件者,處置與較長陣列內之同一元素相同,不視為無數據:
   - `insert`、`insertBulk`、`save`:`autoGenPk` 為 `true` 補主鍵後寫入,為 `false` 整批 `reject`(`invalid data[0].id, autoGenPk is false`).
   - `insertGfs`:整批 `reject`,`autoGenPk` 為 `true` 者為 `invalid data[0].u8a`,為 `false` 者先因沒有主鍵.
   - `del`、`delGfs`:該筆 `ok: 0`,`invalid id: not a string at [data[0].id]`.
2. 其餘「無數據」之形態不變:不在陣列內之 `{}`、`[]`、`[null]`、`[undefined]`、`['']`、`[NaN]`、`[[]]`、只有一個空位之陣列、不是物件亦不是陣列者.
3. 判定集中於 `src/hasRows.mjs`:是否為陣列只看 `Array.isArray`,是否為一列看 `isRow`(R-ROWSHAPE-01).不得於六個入口各自判定.
4. `hasRows` 讀取時拋錯者回 `false`,由其後之 `isUnreadable` 分辨(R-READABLE-01);`hasRows` 內不放探針.

**盤點指令**:`hasRows\(` 6(六個入口各 1;定義於 `src/hasRows.mjs`);`iseobj\(data\)|isearr\(data\)` 0.

**變異**:六入口逐一改回原判斷,各 7 至 14 案轉紅;放寬為「陣列長度 1 即是」「不在陣列內之 `{}` 亦是」,各 6 案轉紅;去除 `hasRows` 之 `catch`,1 案轉紅.

## R-EMPTYOPT-01 無數據時仍檢核選項

**規則句**

1. `insert`、`save` 之 `option`(含 `option.returnList`、`option.autoInsert`)為讀取即拋錯者,不論有無數據一律整批 `reject`,訊息與事件同有數據時.
2. `save` 之讀取順序為先 `data` 後 `option`,`insert` 相反,兩者皆不可讀時各報先讀者;本規則不改此順序.
3. `save` 之作法:以 `bRows` 記下有無數據,無數據者略過複製,檢核 `option` 之後才回傳空陣列.

**盤點指令**:`if \(!bRows\)` 1,位於 `option.autoInsert` 之檢核之後.新增有選項之入口,無數據之回傳須在選項檢核之後.

**變異**:回傳移到 `option` 讀取之前,15 案轉紅;移到 `option.autoInsert` 之檢核之前,5 案轉紅.

## R-SAMEPK-01 `save` 同批同主鍵者以最後一筆為準

**規則句**:依輸入次序逐筆套用(`pmSeries`),最終內容以最後一筆為準,較後者未給之欄保留較前者所寫之值;逐筆結果各自回報,較後者與較前者寫入後之內容相同時 `nModified` 為 0.不得改為並行,亦不得先合併或去除重複.

**盤點指令**:`res = await pmSeries\(data` 之後呼叫 `saveOne` 者 1.

**變異**:改為倒序,5 案轉紅;改為先者為準,2 案轉紅.

## 對應測試

| 檔 | 內容 |
|---|---|
| `test/unit-rowinput.test.mjs` | 真驅動連假伺服器,不需 docker,186 案(修改前 145 紅、41 綠):五條規則 × 各入口、送往伺服器之內容、事件、不連線、連線字串之 `ignoreUndefined=false`、重複鍵後重試、無數據之其餘形態 |
| `test/lib/api-rowinput.mjs`(由 `api-basic`、`api-insertbulk-rs` 掛上) | 同一組案於真實之 standalone 與 replica set,各 29 案(修改前各 24 紅);`nModified` 以真伺服器為準 |
| `test/api-readable.test.mjs`、`test/unit-diagwire.test.mjs` | 掃描原始碼:`hasRows` 與探針之位置、`cloneDeep` 之站點數 |

案名以 `red:` 開頭者於修改前為紅,以 `control:` 開頭者修改前後皆同.

## 已知限制

1. 欄值(非整列)帶 `toBSON` 而回傳 `undefined` 者,驅動視同 `undefined`,不存該鍵.
