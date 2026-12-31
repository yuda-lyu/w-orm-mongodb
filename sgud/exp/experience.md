# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.

較早之章節於 2026-12-26 抽出至下列各檔(只搬移,標題與內容不變;檔名之日期為所含最後一則之日期),需要時以項次或代號 Grep:

| 檔 | 內容 |
|---|---|
| `experience_20261120.md` | 2026-10-17 至 2026-11-20:條件;字串良構檢核;診斷輸出遷移至 wsemi 共用模組;診斷輸出;連線於操作空檔被中斷;2026-11-19 主鍵「未帶」與「給了而不合格」;2026-11-20 讀取即拋錯 |

## 驅動 7.9.1 調適(2026-11-27,第 679 項,規則 R-DIAG-01):外部驅動升版使「驅動確實回顯」之前提消失時,測試之改寫作法與陷阱

**結論先行**:`mongodb` 7.9.0 → 7.9.1 把連線字串解析失敗之訊息與 `cause.input` 之回顯拿掉(35 種形態全不含憑證),僅整數值仍回顯;`src` 不動、防護不拆,只改 `test/unit-urlerr.test.mjs`(三組)與新增 `test/tools/urlerrLegacy.mjs`。形態對照表見帳本 `sgud/rule/rulebook_diag.md`〈驅動版本與回顯〉;此處只記作法與陷阱。

### 作法(可重跑)

- **先以兩版驅動逐形態實跑**,不憑讀碼:`npm pack mongodb@<舊版> --pack-destination ./tmp/<名>`、`tar -x -C` 解包(不覆蓋 `node_modules`),腳本以 `pathToFileURL` 動態匯入舊版 `lib/index.js` 與新版各跑 `new MongoClient(url)`,逐形態印 `constructor.name`、`message`、`cause.message`、`cause.input` 與「哪些憑證標記出現在 `util.inspect(err, {showHidden:true})` + `stack` + cause 鏈」。解包夾位於 repo 之下,其相依(`bson`、`mongodb-connection-string-url`)由上層 `node_modules` 解析,不需連結。
- **找「新版仍回顯」之形態**:`Grep "Error\(\`" node_modules/mongodb/lib/connection_string.js` 列出所有帶樣板字串之訊息站點,逐個構造 URL 實測(20 種選項值形態);結果僅 `getIntFromOptions`/`getUIntFromOptions`(`can only be a positive int value, got: <整數>`)與 `family`(`must be 4 or 6 got <整數>.`)仍帶值。**帶值者為剖析後之整數**,故憑證為整數(或負整數)才會被回顯;7.9.0 之 `got:` 是原字串。
- **三組測試之分工**(各自證明什麼,見 `unit-urlerr` 檔頭):①真驅動不回顯形態只守「輸出與驅動原錯誤逐字相同、不過度遮罩」,對「拿掉遮罩」之變異**無鑑別力**(驅動不回顯,拿掉遮罩輸出仍相同),不可拿它當遮罩有效之證據;②真驅動整數回顯形態證明遮罩對**真驅動**之回顯有作用;③替身驅動(`urlerrLegacy.mjs` 經 `fakeMongo` 之 `ctor` 接縫)證明非整數之回顯形態(含 `Unable to parse 帳號:密碼 with URL`、`cause.input`、`CORP/帳號`)仍被遮,並使 `urlerrWorker.mjs` 之子行程 stderr 案能重現 7.9.0 之輸出。
- **替身之忠實度**:錯誤類別取自驅動匯出(`mongodb[type]`,原型與 `instanceof` 皆為真類別)、訊息逐字取自對 7.9.0 解包之驅動實跑、`cause` 為 `TypeError('Invalid URL')` 含 `code`/`input`;基準案斷言替身確實回顯(訊息與 `cause.input` 含帳密)。
- **「驅動原錯誤不含憑證」之基準案**放在真驅動不回顯組每個形態內:驅動日後再度回顯該形態時該案轉紅,訊息提示改列整數回顯組並補期望,不致於靜默失去鑑別力。
- **舊測試 + 舊版驅動之鏡像根**:`git archive HEAD test/unit-urlerr.test.mjs test/tools | tar -x -C ./tmp/<名>/old`、複製現行 `src/WOrmMongodb.mjs`、解包之 7.9.0 複製為 `old/node_modules/mongodb`(複製,不建連結);以 `quiet-run --cwd ./tmp/<名>/old` 於該夾執行(舊測試 471 passing,證明鏡像為忠實之舊環境;同一舊測試於 7.9.1 為 288 failing)。複本內之 `diagMutRun.mjs` 只改 `TESTS`(只留 `unit-urlerr`)與 `MOCHA`(指向 repo 之 mocha)。

### 驗證結果(變異)

- **新測試(7.9.1) 與舊測試(7.9.0 鏡像)對全部 53 個既有變異之殺死名單逐項相同**:各殺死 13(漏包批次 catch 11 個、`secrets-empty`、`own-mask-in-outErr`),其餘 40 個(固定詞彙、`closeClient`/`cloneData`、`level`/摘要等)由 `unit-diagwire`、`unit-diaglog` 殺死(本檔不負責);無一項只有舊版殺得到。**`no-patterns`(拿掉 `mongoHostEcho`)於新舊兩版皆存活**:URL 導出之秘密已涵蓋主機位址項(無 `@` 時整段、`db.local:abc` 等),樣式為備援;非本輪新增之缺口。
- **「拿掉本庫遮罩」之分組變異**(複本,`outErr` 恆回原錯誤):922 案中 334 紅——整數回顯組 55、替身組 253、子行程 stderr 26(真驅動 5、替身 21);真驅動不回顯組 0(設計如此,見上)。`secrets-empty` 203 紅(整數回顯組 55、替身 132、stderr 16);`secrets` 與 `patterns` 同拿掉為 334 紅。**過度遮罩**:把 `Expected` 列為秘密 → 316 紅(真驅動不回顯組 154、替身組 154、stderr 8);單獨帳號亦遮(違反 D3)→ 90 紅(不回顯組 22、整數回顯組 11、替身 55、stderr 2)。

### 陷阱(本輪實際踩到)

1. **`getDiagSecrets` 回傳凍結物件**(`Object.isFrozen` 為 `true`,連 `reject` 陣列):變異腳本就地 `push` 會令全部案崩潰(844 紅且兩個變異數字相同),不是變異被殺死;須組新物件 `{ detail, reject: [...] }`。**兩個不同變異之失敗數完全相同時先查是否為構造期崩潰。**
2. **選項值形態之回顯與「訊息是否帶值」要分開看**:7.9.1 之 `Expected maxPoolSize to be stringified int value` 不帶值,但 `maxPoolSize=-123` 之 `got: -123` 帶值;只測非整數之憑證值會得出「驅動已全數不回顯」之錯誤結論。
3. **`DIAGMUT_TESTS`**:`diagMutRun.mjs` 新增環境變數(逗號分隔測試檔名)只跑所列之檔,用以判定某變異是否被該檔(而非另兩檔)殺死;於 Bash 以環境變數前綴傳給 `quiet-run`(其子行程繼承)。
4. **`diagMutRun.mjs` 既有 4 個 eslint `no-template-curly-in-string` 錯誤(needle 字串,HEAD 即有)**非本輪所致,未改。

## 2026-11-20 主鍵只認自有可列舉之資料屬性(R-PKOWN-01,omg569,排程第 569 項全族)

- **先實測修前,讀碼判定與實測有出入**:主控之核對表以讀碼推論本庫「insert/insertBulk:id 欄遺失;save:以繼承值更新/upsert;del:刪除同值列」。真 MongoDB(standalone `mongo:8`)288 格探針之實測:`insert`/`insertBulk` 寫入**無 `id` 欄**之列且 `resolve` 成功(未與庫內同值之列衝突,因 BSON 只存自有鍵,文件之 `id` 欄根本不存在);`save` 以繼承值為 `updateOne` 之查詢條件,有同值列則覆寫(`nModified:1`),無則 **upsert 新增而 `id` 由查詢條件之等值帶入**(故新增之列有 `id: 'a9'`,不是無 `id` 欄);`del`/`delGfs` 刪除同值列/檔案;`insertGfs` 因 `{ ...v }` 只展開自有可列舉屬性而**修前即合規**(繼承 id 視為未帶;`procPk` 之 `isOwnPk` 為縱深,對 `insertGfs` 之矩陣為對照案)。繼承數字、物件修前即被 `chkPk` 拒絕(`not a string`)。
- **查描述子之時機決定可否被測到**:`insert` 系與 `del` 作用於 `cloneDeep` 之複本(普通物件,複本之描述子無從以使用端陷阱觀察),只有 `delGfs`(不複製 `data`)之列可用 `Proxy` 之 `getOwnPropertyDescriptor` 陷阱觀察。計數須以**首次 `get(id)` 之後**之描述子查詢次數為準:入口判斷函數(`isearr`/`iseobj`)對首筆元素會先列舉自有鍵(`Object.keys` 經陷阱查各鍵描述子,含 `id`),且列**無自有鍵**時入口視為無數據而根本不處理(陷阱計數恆 0,案例假綠)——每個替身列都要帶自有欄 `name`。`insert` 系之「取值先於查描述子」改以 `insert([{ name: 'n' }, null])` 之原生錯誤訊息(`Cannot read properties of null (reading 'id')`)釘住:改成先查描述子則變為 `Cannot convert undefined or null to object`。`insert([null])` 因 `isearr` 判無數據而 no-op(`{ n: 0, … }`),須讓 `null` 排在有效列之後。
- **`setPk` 補值**:物件(含函式)之列一律 `Object.defineProperty`(`writable`/`enumerable`/`configurable` 皆真,同賦值所建;`setPk` 內不再查描述子,因呼叫端已判定未帶,獨立複審指出原寫法在「值為未帶」時多查一次);原型之 `id` 為 frozen 或僅有 getter 時賦值於嚴格模式拋 `TypeError`,以類別 getter、frozen 原型之案抓(變異:改賦值,26 案紅)。非物件之列維持賦值,`insert([5])` 之原生 `Cannot create property 'id' on number '5'` 不變。
- **規則外之既有缺陷(修前即有,已記帳本 R-PKOWN-01 已知限制 4)**:自有可列舉 `id` 而原型上有 frozen 或僅 getter 之同名 `id`,`cloneDeep` 以賦值複製而拋 `TypeError`,`insert`/`insertBulk`/`save`/`del` 整批 reject `invalid data: must be a readable value`(`insertGfs`、`delGfs` 正常)。lodash `cloneDeep` 之 `assignValue` 對「自有屬性值與原型同名屬性值不等」時以賦值寫入複本,與判斷「已帶」無關。
- **逐項殺死變異之工具**:`tmp/omg569/mutrun.mjs`(一次性):讀 `src/WOrmMongodb.mjs` 於記憶體,以 `needle`(可指定第 n 個出現)文字取代,寫入 `tmp/omg569/mut/<名>/src/`,複製測試檔與 `test/lib/` 到該夾,`mocha --reporter json` 並行 3、各取不同容器名(環境變數 `WORM_PKOWN_CT`)。**統計須判 `passes === 0`**(`before` 鉤子失敗時 `failures` 為 1 而被誤判為殺死;該變異須重跑)。**跑到一半修改 `src` 或測試檔須全部重跑**(執行器於啟動時讀 `src`、每個變異啟動時才複製測試檔)。單檔 408 案約 2 分鐘(含起容器),同機他人起 docker 時 `before` 鉤子曾逾時 180 秒(重跑即過)。
- **修前紅**:複本目錄 `tmp/omg569/red/{src,test,test/lib}`(`git archive --format=tar HEAD src | tar -x -C tmp/omg569/head`,相對路徑避免 Git Bash 之 `tar` 不吃磁碟機代號),以 `WORM_PKOWN_CT` 換容器名。依 describe 分組統計紅數:`insert` 28、`insertBulk` 28、`save` 28、`del` 16、`delGfs` 20、`insertGfs` 0(修前即合規)、批次 9、S1 事件資料 9、S2 之 `delGfs` 描述子 3、單一物件 1,共 142 紅/266 綠。

## 2026-11-26 wsemi 1.9.79 型別判斷改內部槽判定之下游連動(omg492k,排程第 492 項批 10)

- **跟跑紅 1 案**:wsemi 1.9.79 起 `isu8arr` 以內部槽判定(載入時取得 `%TypedArray%.prototype[@@toStringTag]` 之存取器,不讀物件之 `Symbol.toStringTag`、不觸發 `Proxy` 陷阱、對任何輸入不拋錯),`api-readable` S5 原案(覆寫標籤之 `Uint8Array` 子類計數,斷言標籤讀 1 次)讀到 0 次而紅,全庫其餘 5592 案綠。`src` 不需改:有效 `Uint8Array` 照常寫入,結果合帳本。
- **原意有二,只有一個仍可觀察**:①有效 `Uint8Array` 照常寫入——改寫後仍釘住(並加 `selectByPkGfs` 取回位元組);②「`isu8arr` 只判一次」(第 557 項 A3 重構曾使其判兩次)——標籤讀取次數是舊行為下唯一之觀察量。內部槽判定為純函數(不讀標籤、無陷阱、結果不隨呼叫次數而變),`rows` 為已展開之資料屬性、使用端無從於兩次判定之間改其值,故「判一次或兩次」已無可觀察之差異:鏡像根植入「逐筆檢核重判」之變異,對 `api-readable`、`api-gfs`、`api-wellformed`、`api-pk-given` 3638 案全綠(等價變異)。不以替身取代 wsemi 計數呼叫(接縫不得用替身),不留無鑑別力之斷言,帳本規則句 10 改記「已不可觀察」及理由。
- **鑑別力用鏡像根證明**:`./tmp/` 下鏡像根(只複製檔案、不建目錄連結:`package.json`、`src/`、`test/`、`node_modules/wsemi/{package.json,src,node_modules}` 之副本;其餘相依向上解析到本庫之 `node_modules`),於副本內把 `isu8arr` 改回 `Object.prototype.toString` 判定(包 `try`)。以 `git show HEAD:test/api-readable.test.mjs` 取舊測試與新測試各跑:舊測試+舊行為綠(讀 1 次,證明鏡像之 wsemi 確實被載入)、舊測試+舊行為+「重判」讀 2 次紅;新測試+舊行為 3 案全紅(讀 1 次、拒收覆寫標籤之真 `Uint8Array`、收下偽造標籤之物件)、新測試+新行為綠。跑法:以 cwd 為本庫根、mocha 指定鏡像內之測試檔(測試檔之相對匯入與 `wsemi` 之解析皆落鏡像內),`--grep` 縮短(根層 `before` 照常起容器)。
- **新增之對照(行為變化,非本庫改碼)**:標籤被覆寫為他值之真 `Uint8Array` 現被收下(標籤判定之舊版拒收);偽造標籤為 `Uint8Array` 之一般物件現被拒 `invalid data[<k>].u8a`(標籤判定之舊版會收下並寫入)。
- **通用教訓**:以「上游函數讀取某屬性之次數」當下游之觀察量,上游改實作(標籤改內部槽)即紅而下游行為並未改變;此類斷言只在「該讀取本身即下游規則」(如 `chkReadable` 探針只放在判斷函數回 `false` 之分支內)時才寫。若原意只是「不多做一次工作」,先查該工作對上游有無可觀察之副作用;無則於帳本寫明「不可觀察」及理由,不硬留斷言。

## 2026-12-17 建構子不改寫 `opt`、`isstr`/`getErrorMessage`/`iseint` 改用 wsemi(mg1207,2026-12-15 全庫審計 MG1、MG3、MG4、MG5;規則 R-OPTPURE-01、R-ISSTR-01、R-ERRMSG-01、R-INSERTIDX-01)

- **移除寫回會連帶移除一個「意外之保證」**:建構子對 `opt` 為 `null`/`5`/`''` 時拋原生 `TypeError`,實際來源是預設值寫回之賦值(`opt.url = …`),不是 `readKey` 之讀取(`null` 於 `opt[key]` 即拋,但數字與字串之 `opt[key]` 不拋)。只改成區域變數會使 `5`、`''` 不再拋,而 JSDoc 與 `api-readable` S3 皆釘住「原始值 `opt` 拋原生 `TypeError`」。解:`readKey` 改 `Reflect.get(opt, key)`(對原始值第一次讀即拋 `TypeError`,對物件與 `opt[key]` 相同,含存取器與 `Proxy` 之 `get` 陷阱)。類別不變,僅訊息文字由 `Cannot create property …` 變 `Reflect.get called on non-object`,已記破壞性變更。
- **各鍵只讀一次**(dspec 輸入參數之檢測機制 V11):原寫法 `url`/`db`/`cl` 各讀兩次(判斷預設一次、取值一次),改為 `readKey('url') || 預設` 讀一次;測試以 `Proxy` 之 `get` 計數釘住。**讀取順序維持 `url`、`db`、`cl`、`autoGenPk`**,不要為了整齊而調整(錯誤訊息之先後取決於此)。
- **MG5 之「小數、負數」無法由輸出觀察**:`kpSkip` 是只以整數索引(`map(data)` 之 `k`)讀取之普通物件,無效鍵只是寫入而不讀之髒資料,回傳值與事件皆不變。可觀察之紅燈只有兩種:①`iseint` 收而 `isnum` 另行處理之數字字串(`' 1 '`、`'1.0'`、`'01'`),修前被記成不同之鍵而遺漏該筆之標記,改 `Number(k)` 後與 `1` 等價;②於 `Object.prototype` 上對無效鍵(`'1.5'`、`'-1'`、`'Infinity'`、`'4294967295'`)暫設 setter 當哨兵,賦值即命中 setter(`finally` 必須移除,否則污染同一 worker 之其他檔;eslint `no-extend-native` 須就該行加停用註解)。不要為「看起來完整」而編造不存在之回傳差異。`iseint` 通過者以 `Number(v)` 與 wsemi `cint` 逐值相同(0、1、2、`'0'`、`'1'`、`' 1 '`、`'1.0'`、`'01'`、`'+1'`、`'1e0'`、`'4294967294'` 皆同,實測),故不引入 `cint`。
- **MG3 無修前紅**:`isstr` 即 `typeof v === 'string'`(wsemi 1.9.116 原始碼),逐值相同,對照案修前修後皆綠為設計;以盤點指令(`typeof … 'string'` 0 處)釘住「不再手寫」,不硬湊紅燈。
- **MG4 之詞彙決定**:空訊息補 `unknown error`(同級套件同詞彙),`getErrMsg` 名稱保留為薄包裝,因 `unit-diagwire` 之原始碼掃描(`err: outMsg(err)` ×3、`err: getErrMsg(` ×0)、`diagMutRun` 之變異字串、`api-readable` 之 `chkReadable(` 盤點皆以名稱或呼叫形狀為錨。**先 Grep 測試目錄再動手**(全域規範 Step 2 第 6 點),否則首跑全套才紅。
- **修前版之取得**:`git archive HEAD src test/tools test/unit-diagwire.test.mjs`(相對路徑解到 `./tmp/mg1207/pre/`,Git Bash 之 `tar` 不吃磁碟機代號),再把新增之 2 個測試檔與新 `fakeMongo.mjs` 複製進去;Node 向上解析 `node_modules` 到本庫,不需目錄連結。修前紅數(終版,含外審後新增之案):`unit-ctoropt` 68 案 22 紅/46 綠、`unit-faultvalue` 94 案 56 紅/38 綠(MG4 52、MG5 4),合計 162 案 78 紅/84 綠;綠者全為設計(MG3 對照、原始值 `opt` 之 `TypeError`、非空訊息原樣、非空訊息之密碼遮罩)。**`git archive` 取出之 `src` 為 CRLF**(本機 `core.autocrlf`),與 HEAD 之 LF blob 逐字相同僅換行不同;紅燈數不受影響,但要逐字比對時以 `git show HEAD:<檔> > 複本` 取 LF 版再 `cmp`(先 `tr -d '\r'` 比對確認僅換行之差)。
- **偽驅動之 `opt` 須原樣傳入**:`fakeMongo.build` 會把預設值展開進 `opt`,凍結之 `{}` 與 `Proxy` 因而無法測。新增 `buildRaw(spec, opt)` 原樣傳入並於 `finally` 還原 `mongodb.MongoClient`;`build` 委派之,預設值不變,既有案不受影響。`db()` 改 `db(name)` 並記入 `rec.dbs`,使測試能斷言「預設資料庫名確為 `worm`」而不必起容器。
- **mutcheck 執行中不可複製或盤點 `src`**:mutcheck 直接在本庫之 `src/WOrmMongodb.mjs` 上逐個套用變異(原檔存於其輸出夾 `orig/`),執行期間複製出去之審查複本、以 Grep 盤點之行號與命中數,都可能是帶變異之版本(本輪實際發生:審查複本之 `db` 預設被改成 `''`,已刪除重做)。凡要複製、盤點、量測 `src` 者,等 mutcheck 結束並確認 `git diff` 只剩預期之改動後再做。
- **`state.md` 為 CRLF、其餘 sgud 為 LF**(`git ls-files --eol` 之 `w/crlf`):Edit 工具會保留該檔之換行(改後以 `tr -cd '\r' | wc -c` 與 `tr -cd '\n' | wc -c` 比對相等),不必另寫腳本轉換;勿用 grep 判斷。
- **外審抓到「固定詞彙被遮罩」(外審 mg1207 第 1 則,已修)**:`outMsg(err) = diag.mask(getErrMsg(err))` 先補固定詞彙 `unknown error`、再整串遮罩,密碼恰為 `error`/`unknown`/`unknown error` 時逐筆 `err` 變成 `unknown ***`/`***`,且與整批 `error` 事件(不經遮罩)不一致,也違反 README 「遮罩固定字串會讓缺口反推密碼」之原則。**我先前在帳本寫「`diag.mask` 對此詞彙無影響」,從未以「密碼與詞彙重疊」之輸入實測**,屬未驗證之斷言。教訓:①凡新增「由本套件自己補上之固定字串」,先問它之後會不會經過遮罩/清洗/截斷之步驟,**順序須為先處理外來文字、再補固定詞彙**;②帳本寫「X 對 Y 無影響」前,以對抗輸入(令 X 之憑證與 Y 之字面重疊)實測;③修法為 `outMsg` 自行取 `getErrorMessage`,空者直接回 `msgUnknown`,非空才 `diag.mask`(`getErrMsg` 只留給不遮罩之 `emitError`)。改 `outMsg` 本體須同步 `diagMutRun` 之變異錨(`return diag.mask(msg)`),該工具非 `npm test` 所跑,漏改不會紅。
- **「案數」與「紅燈數」不可混寫**:帳本曾寫「R-OPTPURE-01(22 案)」,22 實為修前紅燈數,真實案數為 32(另 10 案為設計上修前即綠之對照),R-ISSTR-01 為 36 而非 46。數字一律以 `mocha --grep "<describe 標題>"` 之 passing 實測,寫入前不憑記憶;外審以逐案閱讀計得 32/36 而抓到。

## 2026-12-24 寫入之全有全無、頂層鍵名、時限、關閉連線、事件之結果(規則 R-ATOMIC-01、R-ROWOBJ-01、R-KEYNAME-01、R-TIMEOUT-01、R-CLOSE-01、R-EVRES-01)

### 驅動與伺服器之行為(皆為 `mongodb` 7.10.1 實跑)

- **重複鍵錯誤只能由訊息分辨索引**:伺服器之逐筆寫入錯誤有 `keyPattern`,經驅動轉成 `WriteError` 後不見.訊息之 `collection: <db>.<cl> index: <索引名> ` 在使用者資料之前,故只比對開頭;用「含 `index: id_1`」判定者,資料值恰含該字樣即誤判(測試以此值為案).
- **主鍵與其他唯一欄位同時衝突時,伺服器只回報先建立之索引**.重送同一列而 `email` 索引先於 `id_1` 建立者,得到的是 `email` 衝突,須以主鍵再查一次.
- **`ordered: false` 之 `insertMany` 失敗,`message` 與 `code` 取第 1 筆逐筆錯誤**,該筆可能是被略過者;不換掉時呼叫端看到的是無關之 `E11000`.
- **`insertMany` 逾時者之類別為 `MongoBulkWriteError`**,逾時錯誤在其 `errorResponse`;只看最外層類別會漏補 `code: 'TIMEOUT'`.
- **`withTransaction` 於伺服器不回應時在 120 秒內反覆重試**.交易路徑之逾時測試不得要求「數秒內落定」;單元檔以 standalone 之假伺服器驗時限,交易路徑列為限制.
- **驅動以讀取 `doc._id` 決定要不要產生 `_id`,BSON 只送自有可列舉之鍵**.繼承或不可列舉之 `_id` 使「讀得之值」與「庫內之值」不同,以讀得之值補償會刪到別人的列.
- **單筆過大時驅動於送出前拋錯,其後之列尚未取得 `_id`**.`undefined` 於 `$in` 內被序列化成 `null`,會刪到 `_id` 為 `null` 之列,補償前須濾除.
- **連線字串帶 `forceServerObjectId=true` 時驅動完全不補 `_id`**,濾除後補償即什麼都不刪而整批殘留,測試仍會看到「有呼叫刪除」以外之一切皆正常.`_id` 由本套件自行補上才成立.
- **驅動以列之 `toBSON` 回傳值、`Map` 之項目為寫入內容**,與本套件檢核、補 `id` 與 `_id` 之自有欄位不同;`cloneDeep` 對不可列舉之 `toBSON` 會遺失,故複製前與複本上皆須判定.
- **`writeErrors` 之 `index` 為送出位置**,且 `WriteError` 之 `index` 為 `err.index` 之存取器,改寫須對 `err`.對外之錯誤值經 wsemi 複製後(巢狀逾 5 層者)`writeErrors` 之首筆可能只剩 `{ err }` 而沒有存取器,文件與測試一律讀 `err.index`.
- **整機不回應時先落定者是驅動之監控,不是 `socketTimeoutMS`**:執行中之指令得 `MongoNetworkError`(`MongoPoolClearedError` 等子類別),其 `cause` 才是 `MongoNetworkTimeoutError`;只看最外層類別會漏補 `code`.預設值時約 40 秒中斷(心跳 10 秒加 `connectTimeoutMS` 30 秒,以十分之一之比例實測).
- **`serverSelectionTimeoutMS` 小於 500 毫秒時補償必失敗**:斷線後驅動至少隔 500 毫秒才重新探測;實測 400 毫秒留下已寫入者,600 毫秒清除乾淨.
- **GridFS 之上傳串流一次收到整個檔案時,會同時送出全部 chunk**.其一失敗而拋錯時其餘仍在途,清除之後才寫入者殘留.改為每次只交一塊後,同時在途者至多一塊.

### 測試手法

- **真驅動連自寫之假伺服器(`test/tools/fakeMongod.mjs`)**:以驅動匯出之 `BSON` 解析與回應,可逐指令指定「不回應、回錯誤、於處理前插入他方之動作」,並記錄收到之指令,適合驗「送了哪些指令」「刪除之範圍」「逾時」.交易與撞鍵之真實行為仍須 docker 案證實.
- **假伺服器須具備之細節**(缺一即出現假紅):`find` 之 `projection`(含 `_id: 0`)、複合唯一索引(chunks 之 `files_id_1_n_1`)、中止交易後只移除該交易自己寫入者(還原成交易前之整份資料者,他方於期間寫入之列一併消失,「忘了帶 session」之缺陷即測不出)、以 `Set` 比對條件(1 萬筆逐筆線性比對會逾時).
- **替身之 `insertMany` 須比照驅動替每列補上 `_id`**:本套件於補償前濾除沒有 `_id` 之列,替身不補則補償什麼都不刪,案例失去意義.
- **假伺服器一次回覆逾 17 MB 時須自行指定緩衝**:`BSON.serialize` 之內部緩衝預設約 17 MB,超出即拋錯;該例外若未接住,連線不回應而用戶端懸置至時限.以 `BSON.calculateObjectSize` 算出後給 `minInternalBufferSize`,且處理函數之拒絕一律接住、印出並切斷連線,使錯誤立即現形.
- **「應 `reject` 而實際 `resolve`」之輔助函數**,組訊息時須容忍 `undefined`(`JSON.stringify(undefined)` 不是字串);寫成 `JSON.stringify(v).slice(…)` 者於 `reject` 當下反而拋 `TypeError`.
- **已存在而又不合驗證條件之列**:伺服器先檢查驗證條件,單筆與 standalone 多筆得 121;交易路徑先查而不送,故為略過.假伺服器若先檢查唯一索引,會得出相反之結果,此類先後只能以真伺服器為準.
- **`w=0` 時 `deletedCount` 為 `undefined`**,取計數須給預設 0.
- **摘要之 `errType` 對驅動錯誤恆為 `Error`**(只列內建類別名),期望值不要寫 `MongoServerError`.
- **連線池取用位置多一次**:多筆 `insert` 現在先送 `hello` 再送寫入;以「第 n 個指令」注入故障之既有案須重數.

## 2026-12-26 輸入之列(規則 R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-EMPTYOPT-01、R-SAMEPK-01)

- **驅動之 `ignoreUndefined` 涵蓋物件與 `Map` 之任何深度,不涵蓋陣列元素**(仍為 `null`);優先序為操作之選項、連線字串、預設 `false`.只驗預設連線字串者測不出「未明定而被連線字串蓋過」,須另有 `?ignoreUndefined=false` 之案.
- **`cloneDeep` 保留陣列內之共用參照**:複本內同一物件仍為同一物件.「已深拷貝」不等於「各列互相獨立」,凡複製後還要就地補值者須逐元素複製.
- **`cloneDeep` 對頂層之函數與 `Error` 回傳空物件,對巢狀者保留原值**:逐元素複製時包一層陣列再取回,否則 `error` 事件所收之資料會變.
- **`isearr([{}])` 為 `false`**:只看「陣列是否有效」之判斷函數會把一列空物件當成無數據;較長陣列內之 `{}` 則照常逐筆處理,兩者不一致即由此而來.
- **假伺服器對更新恆回 `nModified: 1`**,「內容相同為 0」只能以真伺服器驗.
- **改前改後對拍不必建目錄連結**:以 `node --import <hook>` 用 `module.registerHooks` 把複本之裸匯入改自套件根解析,兩版共用同一份驅動與 wsemi,差異只來自 `src`;收尾亦無連結可誤刪.
- **大量建表與刪表之探測,容器資料置於 `--tmpfs /data/db`**:寫盤時約 13 分鐘後 mongod 停頓,驅動之監控逾時而以未捕捉之 `PoolClearedOnNetworkError` 中斷,同時執行之測試亦受波及;改置記憶體後 6474 組約 4 分鐘完成.此錯誤於測試中出現時先看是否另有程式大量寫盤,再單跑該檔確認.

## 2026-12-27 決定儲存位置之設定(R-STOREOPT-01;ob1681)

- **釘住舊行為之案會藏在形態表裡**:`unit-urlerr` 之網址形態含 4 種 `String` 包裝物件,以鍵名 `opt.url` 搜不到;改無效值之處置前,另以值之寫法(`new String(`、`Object(`)搜整個 `test/`.
- **原始碼盤點之數字隨共用檔改變**:固定詞彙之錯誤移至 `src/chkStoreOpt.mjs` 後,`new Error(` 之計數與 `src` 檔案清單皆須更新(`unit-diagwire`).
- **對拍須自備記錄引數之替身**:`test/tools/fakeMongo.mjs` 只記資料表與方法名,看不出文件內容、選項與 `new MongoClient` 之引數有無改變;套件自產之 `_id` 與主鍵依出現次序換名後才可逐字比較.
- **釘住建構行為之案也在需容器之檔**:只跑 `unit-` 檔時全綠,跑全套才見 `api-readable` 之 S5 案轉紅(原釘住有效 `opt` 之標籤不被讀取,`chkOpt` 則讀一次).改建構段後,`api-` 檔中直接驗建構者須一併先跑.
- **不並行跑全套時容器會同時存在**:mocha 先執行各檔根層之 `before` 才跑第一案,根層起容器之檔有幾個就同時有幾個容器.要一次一個者逐檔執行.
- **GridFS 使用之資料表為 `<cl>.files` 與 `<cl>.chunks`**:`cl: 'a'` 之 GridFS 與 `cl: 'a.files'` 之一般資料表為同一處(替身實測),後者之 `delAll` 會刪掉前者之檔案紀錄.

## 2026-12-29 事件之派發、列之形狀、輸入之複製(kc1775;規則 R-EVSEND-01、R-ROWSHAPE-01、R-OWNDATA-01、R-BADDATE-01、R-SNAPSHOT-01、R-GFSBYTES-01)

- **驅動之型別以不可列舉之存取器提供**:`ObjectId` 之 `id`、`_bsontype` 與版本 Symbol 皆在原型上.遮蔽原型存取器時不加區別,`ObjectId` 欄即存成一般物件;故只遮蔽可列舉者與少數會被讀取之鍵,`id` 只於列之最外層遮蔽.
- **把不合格之值改為 `null` 時,主鍵欄須除外**:無效 `Date` 之 `id` 改成 `null` 後即成為「未帶主鍵」而補新主鍵寫入,原應拒收.欄位之處置套到整列前,先看該欄之空值有沒有別的意思.
- **BSON 把無效 `Date` 存成 1970-01-01**:`setTime` 之 `NaN` 轉成 64 位元整數即為 0,驅動不報錯.
- **`Proxy` 只有讀取才知是否可讀**:`delGfs` 不複製資料,改為先查描述子後,只有 `get` 陷阱拋錯之 `Proxy` 便由「整批拒絕」變成「該筆未帶主鍵」而同批其他檔案照刪.不讀存取器之改寫須另留 `Proxy` 之原次序.
- **量「`reject` 當下連線是否已關閉」以假伺服器端之 socket 計數**:回錯誤而不關線者皆為 0;收下連線而不回應握手者仍有 1 條,是驅動之監控連線,由 `connectTimeoutMS` 關閉,操作端無從中止.
- **訂閱函數被拒絕之案須於子行程驗**:mocha 自行接手未處理之拒絕,同一行程內看不出;子行程掛 `unhandledRejection` 計數最直接.
- **事件之固定預期值含內部欄位**:`test/tools/diagGolden.json` 之事件資料原含 `_id`,移除該欄時改固定值而不重產,其餘各處之比對才仍以原版為準.
- **對拍工具之植入差異須植在隨機操作走得到之處**:植於 `insertBulk` 之寫入時兩度沒有報出,原因是隨機之主鍵幾乎都撞到既有列而整批拒絕,並非工具失效.自驗前先計各函數成功之次數.
- **逐項變異之測試含大量子行程者,改用單一行程模式較快**:被殺之項由約 8 秒降至約 2 秒;起子行程之測試檔由工具自行退回逐行程執行.
- **Git Bash 之 `grep -c $'\r'` 恆得 0**(CR 於讀入時即去除),判斷換行須以 node 讀檔計數;本庫各檔換行不一,改檔腳本須先記下原換行再寫回.

## 2026-12-30 內建型別之判定、不能讀取之位元組值、共用檔(or1923;規則 R-ROWSHAPE-01、R-OWNDATA-01、R-STOREOPT-01)

- **以 `globalThis` 辨認內建類別時不走訪其全部成員**: 部分成員於讀取時才載入模組或印出警告(如 `localStorage`、`crypto`).只以類別自己之 `name` 查一個鍵,先看描述子之 `enumerable`: 執行環境所給者皆不可列舉,使用端自行加上者可列舉.
- **長度為 0 之位元組值分不出「沒有內容」與「不能讀取」**: 緩衝區縮小至容不下該檢視後,`length`、`byteLength` 皆回 0 而不拋錯.`TypedArray.prototype.keys` 對不能讀取者拋錯、對長度為 0 者不拋錯,且不走訪內容,以之判定.
- **沿原型鏈之判定依類別快取**: 每列都重查類別是否內建,十萬列之入口處理即明顯變慢;以建構函數為鍵之 `WeakMap` 快取後回到改前水準.
- **斷言內之 `實際值 ?? 期望值` 恆真**: 實際值為 `undefined` 時即以期望值自比.以腳本盤點 `??` 右側與期望值相同者,逐處改為先斷言存在.
- **共用之遮蔽函數以引數容納本套件之差異**:`id` 只於列之最外層遮蔽(`keysRow`),巢狀之 `ObjectId` 等驅動型別不受影響.
- **換用共用檔前先以既有測試跑過**:`insertGfs`、`delGfs` 不走 `copyRows`,原以 `hasRows` 讀標籤而拒絕之「標籤讀取拋錯」者因共用檔不再讀標籤而漏過,由 `api-readable` 轉紅才發現,另加 `isUnreadableTag` 保留.
- 共用檔之作法與比對指令見 w-orm-lmdb 之經驗〈or1923(2026-12-30)〉與統一規格 T15.

## 2026-12-31 GridFS 之列與位元組(hz2055;規則 R-READABLE-01、R-OWNDATA-01 規則 8、R-GFSBYTES-01)

- **為保留既有結果而補之判定,要一併看同一輸入之其他批次長度**:共用檔不再讀標籤後,為使唯一之列照舊被拒而另加只看唯一一列之判定,批次內之同一列即漏過.改於取得各列之當下讀一次標籤,每列恰讀一次,檢查之值即使用之值,也不必另走一次陣列.
- **「不讀呼叫端可覆寫之屬性」與「不複製整份」可以並存**:以內建存取器取得緩衝區與範圍後另建檢視,其後只讀該檢視;不必為避開同名屬性而複製.另以 `Buffer.from(緩衝區, 起點, 長度)` 建檢視者會讀緩衝區之 `byteLength`,該緩衝區自帶同名屬性時仍會失敗,故用 `new Uint8Array`.
