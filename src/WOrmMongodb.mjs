import mongodb from 'mongodb'
import stream from 'stream'
import cloneDeep from 'lodash-es/cloneDeep.js'
import each from 'lodash-es/each.js'
import every from 'lodash-es/every.js'
import filter from 'lodash-es/filter.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import omit from 'lodash-es/omit.js'
import size from 'lodash-es/size.js'
import chkOrmData from 'wsemi/src/chkOrmData.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import cvOrmFind from 'wsemi/src/cvOrmFind.mjs'
import evem from 'wsemi/src/evem.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import genIDSeq from 'wsemi/src/genIDSeq.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isarr from 'wsemi/src/isarr.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isu8arr from 'wsemi/src/isu8arr.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'


/**
 * 操作資料庫(MongoDB)
 *
 * 本套件之主鍵欄位固定為id，尚未支援由呼叫端指定。id為無業務語義之識別碼。
 * opt.autoGenPk預設為true，insert、insertBulk、save與insertGfs於輸入未帶id(id為undefined、null或空字串)時自動產生；del於任一設定下皆不補值。
 * 呼叫端給了id而不合格者(非字串，如數字、布林、物件、陣列、String包裝物件、Symbol、BigInt；或含NUL、孤立代理字元)一律拒絕而不補值、不替換(訊息invalid id: 原因 at [data[k].id])，
 * 因主鍵為資料之身分，給了錯值而換成新id寫入，事後無從對應；此拒絕不隨opt.autoGenPk改變。
 * 主鍵只認自有可列舉之資料屬性(R-PKOWN-01，w-orm系列一致)：列之id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶：
 * insert、insertBulk、save、insertGfs於opt.autoGenPk為true時補新主鍵(以Object.defineProperty定義為自有可列舉之資料屬性，遮蔽原型上之值)，為false時照既有之未帶處置(整批reject)；
 * del、delGfs視為未給主鍵(該筆ok為0，invalid id: not a string at [data[k].id])，不得以原型上之值刪除庫內同值之列。判定先以既有路徑取值，值為未帶即短路，只有值為給了才查描述子(不呼叫存取器)。
 * selectByPk、selectByPkGfs收純量，不適用；非主鍵欄之繼承欄位之處置不變(BSON只存自有可列舉屬性，不在本規則範圍)。
 * opt.autoGenPk為false時套件一律不產生id，未帶id者以reject拋出，且id之唯一性與格式皆由呼叫端自負。
 *
 * 字串良構檢核(w-orm系列一致，不隨opt.autoGenPk改變)：BSON會把孤立代理字元(String.prototype.isWellFormed()為false者)無聲改寫為U+FFFD，
 * 使不同id寫成同一id、鍵名撞鍵、寫入值與讀回值不同，故於到達MongoDB之前檢核並拒收：
 * 主鍵id不得為空字串或含孤立代理字元、NUL；寫入資料(insert、insertBulk、save)之字串值與鍵名(含巢狀物件與陣列元素)不得含孤立代理字元(值之NUL不檢查)；
 * opt.url、opt.db、opt.cl含孤立代理字元者於建構時throw(訊息invalid opt.<名>: string contains lone surrogate)，建構時即取值，其後改動opt不影響本實例。
 * insert、insertBulk、insertGfs整批reject且不寫入任何一筆；save、del、delGfs該筆ok為0並附err，同批其他筆照常；selectByPk、selectByPkGfs回傳null。
 * 錯誤訊息為固定詞彙、不回顯值，如invalid id: string contains lone surrogate at [data[1].id]、invalid data: string contains lone surrogate at [data[1].meta.tags[0]]。
 * 詳見README之字串良構檢核。
 *
 * 建構子不改寫呼叫端傳入之opt(R-OPTPURE-01)：opt.url、opt.db、opt.cl未給或為假值時之預設值只存於實例內部，不寫回opt；凍結、不可擴充或屬性不可寫之opt亦可建構，建構失敗(throw)時opt亦維持原狀。
 *
 * 讀取即拋錯之輸入(R-READABLE-01，w-orm系列一致)：呼叫端給的資料容器(data)、選項(option、opt)、主鍵(selectByPk、selectByPkGfs之pk)若讀取即拋錯(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯之物件、陣列length或[0]之讀取拋錯、拋錯之存取器)，
 * 與[可讀而型別不符]分開處理(由wsemi之chkReadable辨識，且僅於判斷函數回false之分支內才探針，有效輸入不多讀)：
 * insert、insertBulk、save、del、insertGfs、delGfs之data不可讀者整批reject(error事件於reject前恰發一次，不連線、不寫入、不刪除)，訊息為固定詞彙invalid data: must be a readable value，
 * 不含原例外文字、不回顯值；insert之option與option.returnList、save之option與option.autoInsert不可讀者亦同(invalid option: must be a readable value、invalid option.returnList: …、invalid option.autoInsert: …)；
 * selectByPk、selectByPkGfs之pk不可讀者整批reject(invalid pk: must be a readable value，error事件於reject前恰發一次，不連線)；
 * insertGfs之u8a不可讀者訊息為invalid data[k].u8a: must be a readable value；建構時opt、opt.autoGenPk、opt.url、opt.db、opt.cl不可讀者同步throw(invalid opt: …、invalid opt.<名>: must be a readable value)。
 * 容器可讀而其成員為拋錯之存取器者(opt.url、opt.db、opt.cl、opt.autoGenPk、option.returnList、option.autoInsert、長度為1之陣列data而[0]為存取器)於讀取處之try內捕捉，同樣轉為上列固定詞彙，不含存取器所拋之原例外文字(該文字由呼叫端之物件決定，可能含機敏字串)；
 * 容器本身不可讀者(option、opt為已撤銷之Proxy等)以容器名(invalid option: …、invalid opt: …)。
 * 資料內部之巢狀不可讀值(如id、欄位、陣列其後之元素、u8a為已撤銷之Proxy或拋錯之存取器，於複製處拋錯者)與頂層不可讀走同一通道：整批reject固定詞彙invalid data: must be a readable value，error事件恰一次(數據參數null)，不補值、不連線、不寫入、不刪除；
 * 複製處(insert、insertBulk、save、del為深拷貝；insertGfs為陣列元素之讀取與展開，展開會執行元素自有可列舉之存取器，其餘只讀id與u8a之值；delGfs為陣列元素與其id之讀取，只讀id，其餘欄位不讀取)不分辨拋錯之原因，可讀而無法複製者(原型為null之Date、過深之巢狀)亦同，原例外文字不轉出；
 * insertGfs、delGfs之id為不可讀之值者(非自有存取器，如已撤銷之Proxy)亦同(不再為invalid id: not a string)。範圍只到複製處為止：複製之後讀取原型上之存取器、繼承之存取器等所拋者仍為外來錯誤(經outErr遮除憑證)，不在此列。
 * 入口階段之不可讀拒絕之error事件，數據參數一律為null；其後之整批拒絕與逐筆失敗之數據參數不變。
 * 可讀而型別不符者維持既有處理：data為5、字串、null、{}、[]等視為無數據之正常結果，selectByPk、selectByPkGfs之pk為5、String包裝物件等回傳null，option.returnList與opt.autoGenPk非布林值取預設，opt.url、opt.db、opt.cl非字串不檢核；
 * opt為null等原始值仍原樣拋出原生TypeError。select、delAll、delAllGfs之find不可讀者依條件(find)白名單以invalid find整批reject。
 * 詳見README之破壞性變更。
 *
 * 診斷輸出(R-DIAG-01)：本套件唯一會自行輸出者，為change與error事件之訂閱函數拋錯時(該錯誤不影響操作結果，故僅吞下並輸出)。遮罩與輸出由wsemi之getDiag單一擁有，
 * 預設只輸出固定標籤與不含個資之摘要(操作別、錯誤類別與機器代碼)，不輸出訂閱函數所拋錯誤之訊息、堆疊與其中的資料值、id等。
 * opt.logDetail為true時改輸出標籤與遮罩後之細節(訂閱函數所拋之錯誤)，opt.funLog為函數時改交給它(label, safe, detail)、不寫console；
 * 細節中之連線字串與帳密(opt.url內之帳號、密碼、查詢參數中名稱含pass/pwd/secret/token/credential/user者之值等)一律以***取代，規則見wsemi之getDiag、getDiagSecrets。
 * 對外之錯誤值(各操作之reject、error事件之訊息、逐筆結果之err)：驅動、後端與使用端程式拋出之值，若含連線憑證(連線字串、密碼、帳密並列形式、查詢參數內之秘密值等)則以***取代，
 * 不含憑證者原樣(身分不變)，單獨之帳號不遮；本套件自身以固定詞彙組成之錯誤不經遮罩。
 * 各操作之resolve內容與事件payload不受診斷輸出影響。詳見README之Diagnostic output。
 *
 * 逐筆結果之err與error事件之訊息(R-ERRMSG-01)：取自被拋出之值(wsemi之getErrorMessage，對任何值皆不拋錯，含無原型物件、已撤銷之Proxy、message存取器拋錯者)，非空之message原樣；
 * 取不到任何內容(空訊息，如new Error('')、undefined、null、空字串)者為固定詞彙unknown error，故ok為0之逐筆結果其err恆為非空字串。
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，預設{}
 * @param {String} [opt.url='mongodb://127.0.0.1:27017'] 輸入連接資料庫字串，預設'mongodb://127.0.0.1:27017'
 * @param {String} [opt.db='worm'] 輸入使用資料庫名稱字串，預設'worm'
 * @param {String} [opt.cl='test'] 輸入使用資料表名稱字串，預設'test'
 * @param {Boolean} [opt.autoGenPk=true] 輸入是否於輸入未帶主鍵(id為undefined、null、鍵不存在或空字串)時自動產生主鍵值，預設true；給了而不合格之id(如非字串)不論本設定一律拒絕而不補值。可讀而非布林值忽略並用預設，讀取即拋錯(已撤銷之Proxy、拋錯之存取器等)者建構時同步throw invalid opt.autoGenPk: must be a readable value。為false時主鍵須由呼叫端自備，屬依賴注入之定位，主鍵之唯一性、格式與是否與既有資料衝突皆由呼叫端自負。本設定為建構層設定，不得於insert與save之option逐次覆寫
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節，預設false。僅true生效(其他值忽略並用預設，同opt.autoGenPk)；true時change與error訂閱函數拋錯會輸出標籤與該錯誤之遮罩拷貝(含訊息與堆疊，連線憑證以***取代)，可能含資料值與id，僅供除錯
 * @param {Function} [opt.funLog] 輸入診斷輸出函數(label, safe, detail)，預設無。僅函數生效(其他值忽略)；給予時診斷輸出只交給它、不寫console，label為固定標籤，safe為不含個資之摘要，detail為完整細節之遮罩拷貝(連線憑證以***取代，不改動原物件)，供使用端自行遮罩或轉送；其拋錯與回傳之原生promise之reject皆被吞下，不影響操作
 * @returns {Object} 回傳操作資料庫物件，各事件功能詳見說明
 */
function WOrmMongodb(opt = {}) {


    //throwUnreadable, 建構之失敗通道為同步拋錯, 讀取即拋錯(不可讀)之輸入以固定詞彙拋出(不含原例外文字、不回顯值), 先於任何MongoClient之建立
    function throwUnreadable(name) {
        throw new Error(`invalid ${name}: must be a readable value`)
    }


    //readKey, 讀取opt之鍵: opt為已撤銷之Proxy、陷阱拋錯者(opt本身不可讀)或該鍵為拋錯之存取器(該鍵不可讀)依throwUnreadable拋錯;
    //opt為null等原始值屬可讀而型別不符, 維持既有行為(原樣拋出原生錯誤, 不改寫);
    //以Reflect.get取值(對物件與opt[key]相同, 含存取器與Proxy之get陷阱), 對原始值(null、數字、字串等)於此即拋原生TypeError,
    //不再依賴[寫回預設值時才拋](建構子不寫回呼叫端之opt, R-OPTPURE-01)
    function readKey(key) {
        try {
            return Reflect.get(opt, key)
        }
        catch (err) {
            if (opt === null || (typeof opt !== 'object' && typeof opt !== 'function')) {
                throw err
            }
            if (chkReadable(opt) !== '') {
                throwUnreadable('opt')
            }
            throwUnreadable(`opt.${key}`)
        }
    }


    //url, db, cl, 建構時取值(各鍵只讀一次), 未給或為假值(undefined、null、空字串、0、false等)者取預設值;
    //預設值只存於此區域變數, 不寫回呼叫端之opt(opt為呼叫端所有, 可為凍結、不可擴充或屬性不可寫之物件, 且建構失敗時亦不得留下預設值, R-OPTPURE-01),
    //其後一律使用此處之值(檢查之值即使用之值), 建構後改動opt不影響本實例
    let url = readKey('url') || 'mongodb://127.0.0.1:27017'
    let db = readKey('db') || 'worm'
    let cl = readKey('cl') || 'test'


    //autoGenPk, 預設開啟, 為false時主鍵一律由呼叫端自備, 套件不產生亦不補救
    let autoGenPk = readKey('autoGenPk')
    if (!isbol(autoGenPk)) {

        //check, 判斷函數回false之分支內才探針(有效輸入不多讀): 不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯等)同步拋錯, 可讀而非布林值(含Boolean包裝物件)依K3取預設
        if (chkReadable(autoGenPk) !== '') {
            throwUnreadable('opt.autoGenPk')
        }

        autoGenPk = true
    }


    //check url, db, cl, 檢核上列已取得之值(不再讀opt)
    //孤立代理字元於BSON會被改寫為U+FFFD, 使兩個不同名稱共用同一資料表, 故不合格者於建構時往外拋; 僅檢核原始字串(wsemi之isstr, 包裝物件不收), 其餘型別維持既有行為(不可讀者除外, 依throwUnreadable拋錯)
    each({ url, db, cl }, function(v, name) {
        if (isstr(v)) {
            let r = chkOrmStr(v, { nul: false })
            if (r !== null) {
                throw new Error(`invalid opt.${name}: ${r}`)
            }
        }
        else if (chkReadable(v) !== '') {
            throwUnreadable(`opt.${name}`)
        }
    })


    //diag, 診斷輸出與對外錯誤值遮罩之單一出口(R-DIAG-01, 規格依dspec〈診斷輸出與遮罩〉, 由wsemi之getDiag擁有), 本檔不得直接呼叫console, 不得自寫遮罩;
    //建構時固定取得opt.logDetail與opt.funLog(其後改動opt不影響本實例), 連線憑證由url導出(含連線字串、帳密段、密碼、查詢參數之秘密值、驅動可能回顯之各形式);
    //diag.err遮除外來值(驅動、後端之錯誤、使用端存取器與Proxy陷阱拋出之值)之憑證, 對外之reject、error事件之訊息與逐筆err前必經; 本套件自身以固定詞彙組成之錯誤不經;
    //codes宣告mongoServer(MongoDB伺服端錯誤碼與codeName), patterns宣告mongoHostEcho(驅動解析主機位址失敗時回顯之 帳號:密碼), safe只放mode(本套件固定操作別)與diag.brief之errType、errCode
    let diag = getDiag(opt, {
        secrets: getDiagSecrets({ urls: [url] }),
        codes: ['mongoServer'],
        patterns: ['mongoHostEcho'],
        safeKeys: ['mode'],
    })


    //msgUnknown, 錯誤值取不到任何訊息(空訊息)時之固定詞彙(R-ERRMSG-01), 與w-orm-*系列同詞彙; 本套件自身之詞彙, 不經遮罩
    let msgUnknown = 'unknown error'


    //ours, ownErr, 本套件自身以固定詞彙組成之錯誤(含wsemi之cvOrmFind): 不經diag.err(對固定字串挖空會讓缺口反推短密碼);
    //catch站點得到之值若不在此登記一律視為外來值(驅動與後端之錯誤、使用端存取器或Proxy陷阱拋出之值), 經outErr遮除憑證
    let ours = new WeakSet()
    function ownErr(msg) {
        let e = new Error(msg)
        ours.add(e)
        return e
    }


    //readErrs, mkReadErr, 呼叫端給的值不可讀(讀取即拋錯, 含複製階段之巢狀不可讀值)而拒絕之錯誤: 固定詞彙invalid 名稱: must be a readable value, 不含原例外文字、不回顯值, 為本套件自身之錯誤(登記於ours);
    //另登記於readErrs, 令emitError對其一律以null為數據參數(入口階段之拒絕不把不可讀之值交給訂閱函數), 不論由何處(try內外)拋出或回傳
    let readErrs = new WeakSet()
    function mkReadErr(name) {
        let e = ownErr(`invalid ${name}: must be a readable value`)
        readErrs.add(e)
        return e
    }


    //cvFind, cvOrmFind之接縫: 其拋出之Error為固定詞彙(invalid find: 原因 at [路徑], 使用端存取器拋錯亦被其轉為固定詞彙, 不回顯值), 登記為本套件自身之錯誤
    function cvFind(find) {
        try {
            return cvOrmFind(find)
        }
        catch (err) {
            if (err !== null && typeof err === 'object') {
                ours.add(err)
            }
            throw err
        }
    }


    //outErr, catch站點之值交給對外(reject、error事件)前之處理: 本套件自身之錯誤原樣, 外來值經diag.err(無憑證者為原物件, 有則為同類別之副本)
    function outErr(err) {
        return ours.has(err) ? err : diag.err(err)
    }


    //outMsg, 逐筆結果err欄位之字串(save、del、delGfs之逐筆失敗): 逐筆失敗皆來自驅動呼叫(updateOne、deleteOne、delGfs之查找與刪除)之外來值, 其訊息經diag.mask;
    //本套件自身以固定詞彙組成之逐筆err(err: msgBad類)不經此函數(delGfs逐筆之cvFind對已經chkPk檢核之id不會失敗, 故此處不會收到ours登記之錯誤);
    //訊息為空而補上之固定詞彙unknown error亦屬本套件自身之詞彙, 不經diag.mask(對固定字串挖空會讓缺口反推短密碼, 如密碼恰為error時變成unknown ***, 且與整批error事件不經遮罩者不一致)
    function outMsg(err) {
        let msg = getErrorMessage(err)
        if (msg === '') {
            return msgUnknown
        }
        return diag.mask(msg)
    }


    //_indexReady, 唯一索引只須建立一次, 以旗標記錄避免每次操作皆多一次round-trip
    let _indexReady = false


    //_indexGfsReady, GridFS之唯一索引亦只須建立一次
    let _indexGfsReady = false


    //_canUseTx, 拓樸判定只須一次, 以旗標記錄避免每次操作皆多一次round-trip
    let _canUseTx = null


    //ee, 採wsemi之evem(即eventemitter3), 其於'error'無監聽者時僅回傳false而不拋出,
    //故本套件之操作行為不因呼叫端有無註冊監聽而改變; Node內建之EventEmitter具該拋出語義, 不可用
    let ee = evem()


    //MongoClient
    let MongoClient = mongodb.MongoClient


    /**
     * 建立MongoClient，連線字串無法解析時驅動所拋之錯誤可能回顯帳密(如缺少@主機之mongodb://帳號:密碼會被當成host:port，
     * 訊息為Unable to parse 帳號:密碼 with URL，其cause的input亦含該字串)
     * 註: 本函數不遮罩，各呼叫點皆於try內，其catch經outErr遮除憑證後才成為reject與error事件所收到之值(R-ORMSTR-01、R-DIAG-01)
     *
     * @ignore
     * @returns {Object} 回傳MongoClient物件
     */
    function genClient() {
        return new MongoClient(url)
    }


    /**
     * 關閉MongoClient，驅動關閉時之錯誤為外來值，遮除憑證後再往外拋
     *
     * @ignore
     * @param {Object} client 輸入MongoClient物件
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳已遮罩之錯誤
     */
    async function closeClient(client) {
        try {
            await client.close()
        }
        catch (err) {
            throw diag.err(err)
        }
    }


    /**
     * 深拷貝使用端輸入之數據，與外部使用數據脫勾
     * 註: 使用端物件之存取器與Proxy陷阱於複製時執行(資料內之id、欄位、巢狀值、陣列其後之元素為已撤銷之Proxy或拋錯之存取器等)，
     * 複製處不分辨拋錯之原因(含可讀而無法複製者，如原型為null之Date、過深之巢狀)，一律視為不可讀而回傳null，由呼叫端以rejectUnreadable(固定詞彙invalid data: must be a readable value)
     * 走與頂層不可讀相同之通道(error事件恰一次、數據參數為null後reject、不連線、不寫入、不刪除)；拋出之原例外為外來值，其文字不轉出
     * 註: 範圍只到複製處為止；複製之後讀取原型上之存取器、繼承之存取器等所拋者，屬外來錯誤診斷出口(經outErr遮除憑證)，不在此列(見規則帳本R-READABLE-01之已知限制)
     *
     * @ignore
     * @param {Object|Array} data 輸入數據物件或陣列
     * @returns {Object|Array|null} 回傳複本，複製失敗回傳null
     */
    function cloneData(data) {
        try {
            return cloneDeep(data)
        }
        catch (err) {
            return null
        }
    }


    /**
     * 取錯誤訊息字串，供逐筆結果之err欄位與error事件使用
     * 註: 訊息由wsemi之getErrorMessage取得(對任何輸入永不拋錯，含無原型物件、已撤銷之Proxy、message存取器拋錯者；非空之message原樣)，
     * 取不到任何內容(空訊息，如new Error('')、undefined、null、空字串)者補固定詞彙unknown error，令ok為0之逐筆結果其err恆為非空字串(R-ERRMSG-01)
     *
     * @ignore
     * @param {*} err 輸入錯誤物件、字串或任意被拋出之值
     * @returns {String} 回傳錯誤訊息字串，恆為非空字串
     */
    function getErrMsg(err) {
        let msg = getErrorMessage(err)
        if (msg === '') {
            return msgUnknown
        }
        return msg
    }


    /**
     * 發出change事件，訂閱函數拋錯不得影響本次操作之結果，故另包try並自行吞掉
     *
     * @ignore
     * @param {String} mode 輸入操作模式字串
     * @param {Array|null} data 輸入本次操作之數據
     * @param {Object|Array} res 輸入本次操作之結果
     * @returns {undefined} 無回傳值
     */
    function emitChange(mode, data, res) {
        try {
            ee.emit('change', mode, data, res)
        }
        catch (err) {
            diag('change handler threw', { mode, ...diag.brief(err) }, () => err, 'log')
        }
    }


    /**
     * 發出error事件，操作發生錯誤時發出，錯誤訊息一律轉為字串
     * 註: 事件僅為附加通知，所送出之資訊必另有正規管道——整批性錯誤經Promise.reject，逐筆失敗經該筆之err欄位
     * 註: 訂閱函數拋錯不得影響本次操作之結果，故另包try並自行吞掉
     * 註: err為各站點交來之值，外來值(驅動、後端、使用端程式拋出者)已於站點經outErr或outMsg遮除憑證，本套件自身之固定詞彙錯誤原樣；本函數不再遮罩
     * (其同時收自身之固定詞彙錯誤，一律遮罩會把固定字串挖空而讓缺口反推短密碼)；data為呼叫端輸入，屬回傳契約
     * 註: err為mkReadErr建立者(呼叫端給的值不可讀而於入口階段拒絕)時，數據參數一律為null(不把不可讀之值交給訂閱函數)；入口階段之後之整批拒絕與逐筆失敗之數據參數不變
     * 註: 正常結果不得發出本事件，如insert全數已存在、save合併後內容相同、del主鍵未命中、selectByPk查無數據
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {Array|null} data 輸入本次操作之數據
     * @param {Error|String} err 輸入錯誤物件或字串
     * @returns {undefined} 無回傳值
     */
    function emitError(mode, data, err) {
        try {
            ee.emit('error', mode, readErrs.has(err) ? null : data, getErrMsg(err))
        }
        catch (errEmit) {
            diag('error handler threw', { mode, ...diag.brief(errEmit) }, () => errEmit, 'log')
        }
    }


    /**
     * 判定輸入容器(data)是否不可讀(讀取即拋錯)：已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯之物件、陣列length或[0]讀取拋錯者
     * 註: 僅於判斷函數(iseobj、isearr)回false之分支內呼叫(探針置於判斷函數之後，有效輸入不經本函數而不多讀)，
     * 以分辨[不可讀]與[可讀而型別不符(5、字串、null、{}、[]等，視為無數據)]；讀取範圍為iseobj(標籤為[object Object]者之自有鍵與原型鏈)與isearr(標籤、length與[0])之超集(wsemi之chkReadable)
     * 註: 自有鍵僅對標籤為[object Object]者讀取(iseobj對其餘標籤不讀鍵；Buffer、型別陣列、String包裝物件等讀自有鍵須展開全部索引鍵，數據量大時成本高且判斷函數本即不讀)
     * 註: chkReadable不呼叫存取器，陣列[0]為拋錯之存取器者(isearr以v[0]讀取而回false)於此自讀(同isearr之讀取條件)
     * 註: 亦用於insertGfs、delGfs之id值之探針(無深拷貝階段，id給了而非字串者於判定失敗之分支內才探針，不可讀者與頂層不可讀同一通道)
     *
     * @ignore
     * @param {*} data 輸入呼叫端給的資料容器
     * @returns {Boolean} 回傳是否不可讀布林值
     */
    function isUnreadable(data) {

        //chkReadable
        if (chkReadable(data, { ownKeys: isobj(data), elements: 'first' }) !== '') {
            return true
        }

        //陣列[0]之存取器
        try {
            if (isarr(data) && data.length === 1) {
                Reflect.get(data, '0')
            }
        }
        catch (err) {
            return true
        }

        return false
    }


    /**
     * 輸入不可讀(讀取即拋錯)之整批性失敗：error事件於reject前恰發一次後reject固定詞彙(invalid 名稱: must be a readable value)
     * 註: 本函數須於連線與任何寫入或刪除之前呼叫(無殘留；複製階段失敗者於複製之後、連線之前呼叫，其餘於複製之前)；訊息為固定詞彙，不含原例外文字、不回顯值；
     * 事件之數據一律給null(不把不可讀之輸入交給訂閱函數)，錯誤為本套件自身之錯誤故登記於ownErr而不經遮罩
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {String} name 輸入不可讀之參數名稱字串，如data、option、option.returnList、pk
     * @returns {Promise} 回傳已reject之Promise
     */
    function rejectUnreadable(mode, name) {
        let err = mkReadErr(name)
        emitError(mode, null, err)
        return Promise.reject(err)
    }


    /**
     * 判定單筆數據(已複製之複本)之id是否為自有可列舉之屬性(規則帳本R-PKOWN-01)
     * 註: 主鍵只認自有可列舉之資料屬性；繼承(原型鏈上，如Object.create({ id })或類別原型上之getter、資料屬性，不論繼承值之型別)者視為未帶：
     * cloneDeep保留原型，故v.id會讀得原型上之值而判為已帶，但BSON序列化只存自有可列舉之屬性，結果為寫入無id欄之列(insert、insertBulk)，
     * 或以繼承值當查詢條件覆寫、upsert、刪除庫內同值之列(save、del、delGfs)；
     * 自有不可列舉者於複製時已不被複製(cloneDeep只取自有可列舉鍵)，故於複本上不會出現，delGfs未複製故以本函數兼判之
     * 註: 只在需要分辨時才呼叫(先以既有路徑取值，值為未帶者免查)，且propertyIsEnumerable不呼叫getter、不讀值，不致多讀有效輸入
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @returns {Boolean} 回傳id是否為自有可列舉之屬性布林值
     */
    function isOwnPk(v) {
        return Object.prototype.propertyIsEnumerable.call(v, 'id')
    }


    /**
     * 於單筆數據(已複製之複本)補上主鍵值
     * 註: 物件(含函式)之列一律以defineProperty定義自有可列舉之資料屬性，遮蔽原型上之值，不得以賦值(v.id = id)：
     * 原型上之id為唯讀(frozen)或僅有getter者，嚴格模式下賦值會拋TypeError，賦值亦會觸發原型上之setter而不產生自有屬性；
     * 呼叫端已判定id為未帶(含值為未帶者)，故此處不查描述子(值為未帶者不查描述子)；
     * 複本上之自有id(值為undefined、null、空字串)為可設定之資料屬性(cloneDeep與展開所產生)，重新定義即覆寫其值；
     * 非物件之列(賦值照既有行為拋原生錯誤，如insert([5]))維持賦值
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @param {String} id 輸入主鍵值字串
     * @returns {undefined} 無回傳
     */
    function setPk(v, id) {
        if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
            Object.defineProperty(v, 'id', { value: id, writable: true, enumerable: true, configurable: true })
            return
        }
        v.id = id
    }


    /**
     * 取單筆數據供刪除用之主鍵值(del、delGfs)
     * 註: 先以既有路徑取值(get)，值為有效字串者才查是否為自有可列舉之屬性；繼承者(含自有不可列舉者)視為未給主鍵，回傳undefined，
     * 使其後chkPk以既有之固定詞彙invalid id: not a string拒絕，該筆ok為0，不得以原型上之值刪除庫內同值之列(R-PKOWN-01)；
     * 已為無效者(繼承之空字串、數字等)原樣回傳，沿用原訊息(不多查描述子)
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @returns {*} 回傳主鍵值，繼承者回傳undefined
     */
    function getDelPk(v) {
        let id = get(v, 'id')
        if (chkPk(id, 0) === null && !isOwnPk(v)) {
            return undefined
        }
        return id
    }


    /**
     * 檢查並補齊單筆數據之主鍵
     * autoGenPk為true時未帶id者自動產生，為false時往外拋
     * 註: 僅undefined、null與空字串視為未帶id(空字串為既有文件化之行為，見README)；呼叫端給了其他值(數字、布林、物件、陣列、
     * String包裝物件、Symbol、BigInt等非字串，或含NUL、孤立代理字元之字串)者為給了而不合格，本函數不補值亦不替換，原樣留給後續chkPk依固定詞彙拒絕，
     * 因主鍵為資料之身分，呼叫端給了錯值卻換成新id寫入，事後無從對應
     * 註: 判定不得改用isestr等語意可隨wsemi版本改變之判斷函數(wsemi 1.9.69起isestr不收String包裝物件，原寫法即因此把包裝物件靜默換成新id)，
     * 一律以===比對，且不呼叫被檢測值之任何方法或陷阱
     * 註: id非自有可列舉之屬性(繼承，規則帳本R-PKOWN-01，不論繼承值為何)者亦視為未帶id：先以既有路徑v.id取值，值為未帶者短路不查描述子，
     * 只有值為給了才查isOwnPk(不呼叫getter)；補值以setPk(defineProperty)
     * 註: 未帶id屬呼叫端未履行契約而非某一筆資料本身之問題，故為整批性錯誤而不降級為該筆ok為0，
     * 若降級為逐筆結果，呼叫端易於整批resolve之下漏看，使[忘了給id]靜默變成[少寫了幾筆]
     * 註: 本函數須於任何寫入之前一次對全部數據完成，令拋錯時同批之有效筆數亦不會被寫入
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @param {Number} k 輸入數據於陣列內之索引
     * @returns {Object} 回傳補齊主鍵之數據物件
     */
    function procPk(v, k) {

        //id, 僅取一次
        let id = v.id

        //check, 僅undefined、null與空字串為未帶id, 或id為繼承者(給了而非自有可列舉)
        if (id === undefined || id === null || id === '' || !isOwnPk(v)) {

            //check, autoGenPk為false時主鍵須由呼叫端自備
            if (!autoGenPk) {
                throw ownErr(`invalid data[${k}].id, autoGenPk is false`)
            }

            //genIDSeq
            setPk(v, genIDSeq())

        }

        return v
    }


    /**
     * 檢核單筆數據之主鍵值，須為字串且不得為空字串、含NUL或孤立代理字元
     * 註: 孤立代理字元於BSON會被改寫為U+FFFD而命中或覆寫他筆，NUL則與系列條件(find)同標準一併拒收；
     * String包裝物件亦視為非字串(BSON會以字元索引存成子文件)；
     * 訊息為固定詞彙，不回顯值
     *
     * @ignore
     * @param {*} id 輸入主鍵值
     * @param {Number} k 輸入數據於陣列內之索引
     * @returns {String|null} 回傳null(合格)或錯誤訊息字串
     */
    function chkPk(id, k) {

        //chkOrmStr
        let r = chkOrmStr(id)

        //check, 空字串為字串但不是有效主鍵
        if (r === null && id === '') {
            r = 'string is empty'
        }

        if (r !== null) {
            return `invalid id: ${r} at [data[${k}].id]`
        }
        return null
    }


    /**
     * 檢核單筆寫入數據，先檢核主鍵值，再檢核整份數據之字串值與鍵名(含巢狀物件與陣列元素)，不得含孤立代理字元
     * 註: 須作用於已複製且已補齊主鍵之數據，且其後只使用該份數據(檢查之值即使用之值)
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @param {Number} k 輸入數據於陣列內之索引
     * @returns {String|null} 回傳null(合格)或錯誤訊息字串
     */
    function chkDoc(v, k) {

        //chkPk
        let msg = chkPk(v.id, k)
        if (msg !== null) {
            return msg
        }

        //chkOrmData, 值之NUL不檢查
        let r = chkOrmData(v, { root: `data[${k}]` })
        if (r !== null) {
            return `invalid data: ${r.reason} at [${r.path}]`
        }

        return null
    }


    /**
     * 補齊並檢核整批寫入數據，任一筆不合格即往外拋，以索引最小之不合格筆為準
     * 註: 須於建立MongoClient與任何寫入之前一次完成，令整批性錯誤時同批之有效筆數亦不會被寫入
     *
     * @ignore
     * @param {Array} data 輸入已複製之數據陣列
     * @returns {Array} 回傳補齊主鍵之數據陣列
     */
    function procDocs(data) {
        return map(data, function(v, k) {
            v = procPk(v, k)
            let msg = chkDoc(v, k)
            if (msg !== null) {
                throw ownErr(msg)
            }
            return v
        })
    }


    /**
     * 判定是否為唯一索引重複鍵錯誤(11000)，批次插入時須全部寫入錯誤皆為重複鍵才算
     *
     * @ignore
     * @param {Error} err 輸入錯誤物件
     * @returns {Boolean} 回傳是否為重複鍵錯誤布林值
     */
    function isDupKeyError(err) {

        //writeErrors, 批次寫入時各筆錯誤置於writeErrors內
        let writeErrors = get(err, 'writeErrors')
        if (isearr(writeErrors)) {
            return every(writeErrors, function(v) {
                return get(v, 'code') === 11000 || get(v, 'err.code') === 11000
            })
        }

        return get(err, 'code') === 11000
    }


    /**
     * 於id欄位建立唯一索引，令[檢查id是否存在]與[寫入]得由MongoDB於單一文件操作內原子完成
     * 註: 若既有資料表內已存在重複id，建立索引會失敗並將錯誤往外拋，須先自行清除重複數據，
     * 此錯誤影響本次操作之全部數據，屬整批性錯誤，故不轉為逐筆之ok為0
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    async function ensureIndex(collection) {

        //check
        if (_indexReady) {
            return
        }

        //createIndex, 已存在同樣索引時MongoDB不會重建亦不報錯
        await collection.createIndex({ id: 1 }, { unique: true })

        //_indexReady
        _indexReady = true

    }


    /**
     * 使用GridFS，於filename欄位建立唯一索引，令[檢查id是否存在]與[寫入]由MongoDB判定而非由本套件先讀後寫
     * 註: GridFS以files資料表之filename存放id，其本身不具唯一性，須另建唯一索引方能達成[已存在則跳過]；
     * 若既有資料表內已存在重複id，建立索引會失敗並將錯誤往外拋，須先自行清除重複數據
     *
     * @ignore
     * @param {Object} database 輸入資料庫物件
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    async function ensureIndexGfs(database) {

        //check
        if (_indexGfsReady) {
            return
        }

        //createIndex, 已存在同樣索引時MongoDB不會重建亦不報錯
        await database.collection(`${cl}.files`).createIndex({ filename: 1 }, { unique: true })

        //_indexGfsReady
        _indexGfsReady = true

    }


    /**
     * 使用GridFS，上傳單筆數據
     * 註: 已存在同一id時MongoDB以重複鍵錯誤拒絕，惟chunks於files文件之前即已寫入，
     * 故須以files_id清除該次所遺留之chunks，避免累積孤兒數據
     *
     * @ignore
     * @param {Object} bucket 輸入GridFSBucket物件
     * @param {Object} clChunks 輸入GridFS之chunks資料表物件
     * @param {String} id 輸入id字串
     * @param {Uint8Array} u8a 輸入數據Uint8Array
     * @returns {Promise} 回傳Promise，resolve回傳本次是否已插入布林值，reject回傳錯誤訊息
     */
    function _uploadGfs(bucket, clChunks, id, u8a) {

        //pm
        let pm = genPm()

        //ws, files_id於finish前即可取得, 供清除孤兒chunks用
        let ws = bucket.openUploadStream(id)
        let fid = ws.id

        //stream
        let sm = new stream.Readable()
        sm._read = () => {}
        sm.push(Buffer.from(u8a))
        sm.push(null)
        sm.pipe(ws) //pipe是接bucket的Writable, 所以會監聽finish
            .on('error', function(err) {

                //check, 重複鍵錯誤表示已存在同一id而跳過, 屬正常結果而非錯誤
                if (!isDupKeyError(err)) {
                    pm.reject(err)
                    return
                }

                //清除本次所遺留之孤兒chunks
                clChunks.deleteMany({ files_id: fid })
                    .then(function() {
                        pm.resolve(false)
                    })
                    .catch(function(err) {
                        pm.reject(err)
                    })

            })
            .on('finish', function() {

                //resolve
                pm.resolve(true)

            })

        return pm
    }


    /**
     * 查詢數據
     *
     * 條件(find)僅支援系列白名單，規則同delAll之第1-3點，詳見README之條件(find)白名單：
     * 欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與$in $nin(值為純量陣列)、
     * 文件層$and $or(值為條件物件之非空陣列)；未給、undefined或{}回傳全部數據；
     * 非條件物件或白名單外之輸入(如$regex $where $exists $not $nor、點路徑、undefined值、函數值)整批reject，
     * 訊息為invalid find: 原因 at [路徑]，且不連線、不讀取。
     * 語意差異(MongoDB式)：$ne(比較值非null)與$nin會命中欄位為null或缺欄之數據，$ne:null則僅命中欄位存在且非null者，需明確表達時可用可攜寫法，
     * 排除null為{$and:[{f:{$ne:null}},{f:{$ne:x}}]}，含null為{$or:[{f:null},{f:{$ne:x}}]}。
     *
     * @memberOf WOrmMongodb
     * @param {Object} [find={}] 輸入查詢條件物件(系列白名單，規則同delAll之第1-3點)，未給、undefined或{}回傳全部數據，非條件物件或白名單外運算子整批reject
     * @returns {Promise} 回傳Promise，resolve回傳數據陣列，無符合數據回傳空陣列，reject回傳錯誤訊息
     */
    async function select(find = {}) {
        let isErr = false

        //client
        let client = null

        //res
        let res = null
        try {

            //cvOrmFind, 須先於建立client與任何讀取, 不合白名單者往外拋(整批性錯誤), 其後一律只用檢核後之複本(檢查之值即使用之值)
            find = cvFind(find)

            //client
            client = genClient()

            //database, collection
            let database = client.db(db)
            let collection = database.collection(cl)

            //find
            let cursor = collection.find(find)

            //toArray
            res = await cursor.toArray()

            //omit, 去除資料庫內部欄位_id, 令回傳欄位與寫入時所給者一致
            res = map(res, function(v) {
                v = omit(v, '_id')
                return v
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 條件檢核失敗時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('select', null, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 由主鍵查詢單筆數據，因由MongoDB查找且僅回傳單筆，不需如select提取全部符合數據再處理，故數據量大時效能較佳
     * 註: 本套件之主鍵欄位固定為id，尚未支援由呼叫端指定
     * 註: 本函數不得有副作用，故不建立唯一索引
     * 註: 主鍵值含NUL或孤立代理字元者視為無效(BSON會把孤立代理字元改寫為U+FFFD而命中他筆)，不連線並回傳null；
     * 可讀而非字串者(數字、String包裝物件、物件等)亦為無效而回傳null(不連線、不發事件)；
     * 讀取即拋錯之pk(已撤銷之Proxy、Symbol.toStringTag拋錯者等；探針僅於isestr回false之分支內執行，有效輸入不多讀)不視為無效主鍵，改為整批reject(invalid pk: must be a readable value，
     * 不含原例外文字、不回顯值)，error事件於reject前恰發一次(數據參數為null)，不連線
     *
     * @memberOf WOrmMongodb
     * @param {String} pk 輸入主鍵值字串，即數據之id
     * @returns {Promise} 回傳Promise，resolve回傳數據物件，若無此主鍵或主鍵值無效(可讀而非字串、空字串、含NUL或孤立代理字元)則回傳null，reject回傳錯誤訊息(含pk不可讀)
     */
    async function selectByPk(pk) {
        let isErr = false

        //check, 判定基準與insert、save、del內對id之認定一致
        if (!isestr(pk)) {

            //check, 判斷函數回false之分支內才探針(有效輸入不多讀): 讀取即拋錯(已撤銷之Proxy、Symbol.toStringTag拋錯等)者reject固定詞彙(error事件恰一次, 不連線),
            //不被判為無效主鍵而回null; 可讀而非字串者(數字、String包裝物件、物件等)視為查無數據
            if (chkReadable(pk) !== '') {
                return rejectUnreadable('selectByPk', 'pk')
            }

            //未給有效主鍵值視為查無數據
            return null
        }
        if (chkOrmStr(pk) !== null) {
            //主鍵值含NUL或孤立代理字元視為查無數據
            return null
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //client
            client = genClient()

            //database, collection
            let database = client.db(db)
            let collection = database.collection(cl)

            //findOne, 以投影去除_id, 令回傳形狀與select一致
            let v = await collection.findOne({ id: pk }, { projection: { _id: 0 } })

            //check, 判定基準與insert、save、del內對既有數據之認定一致
            if (iseobj(v)) {
                res = v
            }
            else {
                //不存在id, 回傳null
                res = null
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('selectByPk', null, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 插入數據，僅於id不存在時寫入，已存在者跳過且不覆寫
     * 由MongoDB於唯一索引上原子完成[檢查id未存在]與[寫入]，併發時同一id僅有一次成功
     * 註: 預設回傳單一聚合物件，n為輸入筆數，nInserted為實際插入筆數，全數已存在而nInserted為0屬正常結果
     * 註: option.returnList為true時改回與輸入等長且保序之逐筆陣列，供呼叫端得知[是哪幾筆]為新數據，
     * 聚合計數僅能回答[有幾筆]，而去重類呼叫端須知何者為新方能對其執行下游動作
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶，
     * autoGenPk為true補新主鍵(自有可列舉之資料屬性，遮蔽原型上之值)，為false照既有之未帶處置(invalid data[k].id, autoGenPk is false)；不得以繼承值寫入無id欄之列、跳過或撞鍵
     * 註: 主鍵id含孤立代理字元或NUL，或資料之字串值、鍵名(含巢狀)含孤立代理字元者，於連線與寫入之前整批reject且同批皆不寫入，
     * 訊息為invalid id: 原因 at [data[k].id]或invalid data: 原因 at [data[k].路徑]，以索引最小之不合格筆為準，不回顯值，error事件於reject前發出一次
     * 註: data(資料容器)、option與option.returnList為讀取即拋錯(不可讀)者(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯之物件、陣列length或[0]讀取拋錯等)，
     * 與[可讀而型別不符(data為5、字串、null、{}、[]等視為無數據之正常結果；returnList非布林值取預設)]分開：不可讀者於連線與複製之前整批reject，error事件於reject前恰發一次(數據參數為null)，
     * 訊息為固定詞彙invalid data: must be a readable value、invalid option: must be a readable value或invalid option.returnList: must be a readable value，不含原例外文字、不回顯值；
     * 資料內部之巢狀不可讀值(id、欄位、陣列其後之元素為已撤銷之Proxy或拋錯之存取器等，於深拷貝處拋錯者，含可讀而無法複製者如原型為null之Date、過深之巢狀)走同一通道，訊息為invalid data: must be a readable value(error事件恰一次，數據參數null，不連線、不寫入)
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {Boolean} [option.returnList=false] 輸入是否改回逐筆結果陣列，預設為false，可讀而非布林值(含Boolean包裝物件)忽略並用預設，讀取即拋錯者整批reject。為true時回傳與輸入等長且保序之陣列，各元素為{ n, nInserted, ok }，已插入者nInserted為1、已存在而跳過者為0
     * @returns {Promise} 回傳Promise，resolve回傳插入結果，returnList為true時回傳逐筆結果陣列，reject回傳錯誤訊息
     */
    async function insert(data, option = {}) {
        let isErr = false

        //returnList, option或option.returnList讀取即拋錯(已撤銷之Proxy、陷阱或存取器拋錯)者整批reject固定詞彙, 先於複製與連線
        let returnList = null
        try {
            returnList = get(option, 'returnList')
        }
        catch (err) {
            return rejectUnreadable('insert', chkReadable(option) !== '' ? 'option' : 'option.returnList')
        }
        if (!isbol(returnList)) {

            //check, 判斷函數回false之分支內才探針: 不可讀者reject, 可讀而非布林值(含Boolean包裝物件)依K3取預設
            if (chkReadable(returnList) !== '') {
                return rejectUnreadable('insert', 'option.returnList')
            }

            returnList = false
        }

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針: 不可讀者(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯等)整批reject, 可讀而型別不符者視為無數據(既有)
            if (isUnreadable(data)) {
                return rejectUnreadable('insert', 'data')
            }

            if (returnList) {
                return []
            }
            return {
                n: 0,
                nInserted: 0,
                ok: 1,
            }
        }

        //cloneDeep, 複製階段失敗(資料內之巢狀不可讀值等)者與頂層不可讀同一通道: 固定詞彙reject, error事件恰一次(數據參數null), 不連線
        data = cloneData(data)
        if (data === null) {
            return rejectUnreadable('insert', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!isarr(data)) {
                data = [data]
            }

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成, 令整批性錯誤時同批之有效筆數亦不會被寫入
            data = procDocs(data)

            //client
            client = genClient()

            //connect, 令連線失敗於寫入前即拋出, 屬影響全部數據之整批性錯誤
            await client.connect()

            //database, collection
            let database = client.db(db)
            let collection = database.collection(cl)

            //ensureIndex
            await ensureIndex(collection)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //insertMany, ordered:false令已存在id者跳過而不中斷整批插入,
            //同批含重複id時亦僅首筆成功, 故不須逐筆插入即可取得實際插入筆數
            //ordered:false時writeErrors之index即為未插入者於輸入內之位置, 其餘即為已插入者,
            //故逐筆判定亦由本次同一往返取得, 不須額外查詢
            let nInserted = 0
            let kpSkip = {}
            try {
                let r = await collection.insertMany(data, { ordered: false })
                nInserted = r.insertedCount
            }
            catch (err) {

                //僅重複鍵錯誤可視為[已存在id而跳過], 其餘錯誤影響全部數據, 須往外拋
                if (!isDupKeyError(err)) {
                    throw err
                }

                //重複鍵錯誤時仍可由result取得實際插入筆數
                nInserted = get(err, 'result.insertedCount', 0)

                //kpSkip, 記錄未插入者於輸入內之位置: index須為有效陣列索引(wsemi之iseint, use為index, 即0~4294967294之整數, 0有效; 小數、負數、Infinity、超出範圍者不記),
                //記錄時用轉換後之整數值(整數字串形式如' 1 '、'1.0'依其整數值, R-INSERTIDX-01)
                each(get(err, 'writeErrors', []), function(v) {
                    let k = get(v, 'index', get(v, 'err.index'))
                    if (iseint(k, { use: 'index' })) {
                        kpSkip[Number(k)] = true
                    }
                })

            }

            //res
            if (returnList) {

                //res, 與輸入等長且保序, 各元素之n恆為1、ok恆為1,
                //因insert之任何錯誤皆屬整批性錯誤而reject, 逐筆元素不出現ok為0與err
                res = map(data, function(v, k) {
                    return {
                        n: 1,
                        nInserted: kpSkip[k] === true ? 0 : 1,
                        ok: 1,
                    }
                })

            }
            else {

                //res, 全數已存在而nInserted為0屬正常結果, 不視為錯誤
                res = {
                    n: nAll,
                    nInserted,
                    ok: 1,
                }

            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 檢核失敗或url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('insert', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('insert', data, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 判定本次部署是否支援交易
     * 註: MongoDB之交易須replica set或分片叢集，standalone不支援
     * 判定依據為hello回應：replica set帶setName，連至mongos者msg為isdbgrid，standalone兩者皆無
     *
     * @ignore
     * @param {Object} client 輸入MongoClient物件
     * @returns {Promise} 回傳Promise，resolve回傳是否支援交易布林值，reject回傳錯誤訊息
     */
    async function canUseTx(client) {

        //check
        if (isbol(_canUseTx)) {
            return _canUseTx
        }

        //hello
        let hello = await client.db(db).admin().command({ hello: 1 })

        //_canUseTx
        _canUseTx = isestr(get(hello, 'setName')) || get(hello, 'msg') === 'isdbgrid'

        return _canUseTx
    }


    /**
     * 以交易達成insertBulk之全有全無
     * 交易內任一筆失敗即整批回滾，故不會寫入任何一筆，無須補償動作
     *
     * @ignore
     * @param {Object} client 輸入MongoClient物件
     * @param {Object} collection 輸入資料表物件
     * @param {Array} data 輸入數據陣列
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    async function _insertBulkByTx(client, collection, data) {

        //session
        let session = client.startSession()

        try {

            //withTransaction, ordered:true令首筆衝突即停止, 由交易回滾保證未寫入任何一筆
            await session.withTransaction(async () => {
                await collection.insertMany(data, { session, ordered: true })
            })

        }
        finally {
            await session.endSession()
        }

    }


    /**
     * 以補償動作達成insertBulk之全有全無，供無交易可用之standalone使用
     * 註: 補償係刪除本次呼叫已寫入者，其_id由驅動於送出前在用戶端產生，
     * 與呼叫前既有數據之_id必不相同，故縱使該筆之id已存在亦不會誤刪既有數據；
     * 刪除未寫入者為無操作，故不須精確得知哪幾筆已寫入
     * 註: 行程若於補償途中中止(斷電、強制終止)，已寫入之部份可能殘留，此為無交易可用之固有限制
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @param {Array} data 輸入數據陣列
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    async function _insertBulkByCompensate(collection, data) {

        //errIns
        let errIns = null

        try {
            await collection.insertMany(data, { ordered: false })
        }
        catch (err) {
            errIns = err
        }

        //check, 全數插入成功即無須補償
        if (errIns === null) {
            return
        }

        //idDels, 取本次由驅動所產生之全部_id
        let idDels = map(data, function(v) {
            return v._id
        })
        idDels = filter(idDels, function(v) {
            return v !== undefined && v !== null
        })

        //補償, 刪除本次已寫入者
        if (size(idDels) > 0) {
            await collection.deleteMany({ _id: { $in: idDels } })
        }

        throw errIns
    }


    /**
     * 批次插入數據，全批視為一個單位：全部插入成功，或一筆都不寫入
     * 任一筆之id已存在(含同批含重複id)即以reject拋出整批性錯誤，且不寫入任何一筆
     * 註: 本函數非insert之加速版，兩者衝突政策不同——insert跳過已存在者而整批ok為1，
     * 本函數則整批reject；需要逐筆處置者改用insert
     * 註: n為輸入筆數，nInserted於成功時恆等於n；不提供逐筆結果，故不出現ok為0與err
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶，
     * autoGenPk為true補新主鍵(自有可列舉之資料屬性，遮蔽原型上之值)，為false照既有之未帶處置(invalid data[k].id, autoGenPk is false)；不得以繼承值寫入無id欄之列、跳過或撞鍵
     * 註: 主鍵id含孤立代理字元或NUL，或資料之字串值、鍵名(含巢狀)含孤立代理字元者，於連線與寫入之前整批reject且同批皆不寫入，訊息格式同insert
     * 註: data為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次)，可讀而型別不符者視為無數據(同insert)；
     * 資料內部之巢狀不可讀值(深拷貝處拋錯者)走同一通道(同insert)
     * 註: 全有全無之達成方式依部署而異——具replica set或分片叢集者以交易包覆，
     * standalone無交易可用而以補償動作達成，其限制詳見_insertBulkByCompensate
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @returns {Promise} 回傳Promise，resolve回傳插入結果，reject回傳錯誤訊息
     */
    async function insertBulk(data) {
        let isErr = false

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadable(data)) {
                return rejectUnreadable('insertBulk', 'data')
            }

            return {
                n: 0,
                nInserted: 0,
                ok: 1,
            }
        }

        //cloneDeep, 複製階段失敗者與頂層不可讀同一通道(同insert)
        data = cloneData(data)
        if (data === null) {
            return rejectUnreadable('insertBulk', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!isarr(data)) {
                data = [data]
            }

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成
            data = procDocs(data)

            //client
            client = genClient()

            //connect, 令連線失敗於寫入前即拋出, 屬影響全部數據之整批性錯誤
            await client.connect()

            //database, collection
            let database = client.db(db)
            let collection = database.collection(cl)

            //ensureIndex
            await ensureIndex(collection)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //check, 有交易可用者一律優先採用交易, 其回滾即為全有全無之保證
            let bTx = await canUseTx(client)
            if (bTx) {
                await _insertBulkByTx(client, collection, data)
            }
            else {
                await _insertBulkByCompensate(collection, data)
            }

            //res, 執行至此表全數插入成功, 故nInserted恆等於n
            res = {
                n: nAll,
                nInserted: nAll,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 檢核失敗或url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('insertBulk', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('insertBulk', data, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 儲存單筆數據，由MongoDB於單一updateOne內原子完成[查找id]與[更新或插入]
     * 註: MongoDB單一文件操作本即為原子，故不須開啟transaction(transaction另須replica set，standalone不支援)
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @param {Object} v 輸入數據物件
     * @param {Boolean} autoInsert 輸入是否於查無數據時自動改以插入處理布林值
     * @param {String|null} msgBad 輸入本筆主鍵或資料不合格之錯誤訊息，為字串時不送往伺服器，直接以ok為0回報
     * @returns {Promise} 回傳Promise，resolve回傳本筆儲存結果，本筆失敗時亦resolve並以ok為0回報
     */
    async function saveOne(collection, v, autoInsert, msgBad) {

        //check, 本筆不合格(孤立代理字元、NUL)者不得進入查詢與寫入, 以ok為0回報且每筆一次error事件
        if (isestr(msgBad)) {
            let restBad = {
                n: 1,
                nInserted: 0,
                nModified: 0,
                ok: 0,
                err: msgBad,
            }
            emitError('save', [v], restBad.err)
            return restBad
        }

        //nTry, 併發upsert可能因他方同時插入同一id而拋重複鍵錯誤,
        //此時該id已存在, 重試即會走更新路徑, 故給予有限次數重試令其收斂
        let nTry = 3

        //rest
        let rest = null

        //inserted, 供結果定案後發出insert事件用
        let inserted = false

        for (let i = 0; i < nTry; i++) {

            try {

                //updateOne, upsert僅於autoInsert時開啟, 未開啟時查無數據即不寫入以免無中生有,
                //由MongoDB於單一操作內原子完成[查找id]與[更新或插入],
                //併發時不會有兩方各自讀到查無數據再各自插入而產生重複id, 亦不會有讀改寫之遺失更新
                let r = await collection.updateOne({ id: v.id }, { $set: v }, {
                    upsert: autoInsert,
                })

                //matchedCount, modifiedCount, upsertedCount
                let matchedCount = get(r, 'matchedCount', 0)
                let modifiedCount = get(r, 'modifiedCount', 0)
                let upsertedCount = get(r, 'upsertedCount', 0)

                if (upsertedCount > 0) {
                    //原不存在而插入

                    //rest
                    rest = {
                        n: 1,
                        nInserted: 1,
                        nModified: 0,
                        ok: 1,
                    }

                    //inserted
                    inserted = true

                }
                else if (matchedCount > 0) {
                    //原已存在, 合併後內容有變更方為更新
                    //由MongoDB於伺服器端將待寫入物件合併進現值後與現值比對, 結果相同者不寫入而回modifiedCount為0,
                    //故僅給部份欄位且該些欄位值皆與現值相同時, 合併結果等於現值, nModified亦為0,
                    //係於同一原子操作內完成比對與寫入, 故不須另行預讀, 亦無預讀值過期之疑慮

                    //rest
                    rest = {
                        n: 1,
                        nInserted: 0,
                        nModified: modifiedCount > 0 ? 1 : 0,
                        ok: 1,
                    }

                }
                else {
                    //查無數據且未開啟autoInsert

                    //rest
                    rest = {
                        n: 0,
                        nInserted: 0,
                        nModified: 0,
                        ok: 1,
                    }

                }

                break
            }
            catch (err) {

                //重複鍵錯誤且未達重試上限則重試
                if (isDupKeyError(err) && i < nTry - 1) {
                    continue
                }

                //其餘視為本筆失敗, 不中斷整批, 由呼叫端以ok與err判讀

                //rest
                rest = {
                    n: 1,
                    nInserted: 0,
                    nModified: 0,
                    ok: 0,
                    err: outMsg(err),
                }

                break
            }

        }

        //emit, 須於結果定案後發出, 避免訂閱函數拋錯影響本筆結果
        if (inserted) {
            emitChange('insert', [v], rest)
        }

        //emit, 逐筆失敗須於該筆結果定案後發出, 每筆一次
        if (rest.ok === 0) {
            emitError('save', [v], rest.err)
        }

        return rest
    }


    /**
     * 儲存數據，以id為準更新既有數據，未給之欄位會保留；id不存在且option.autoInsert為true時改為插入
     * 註: n為id命中筆數，命中或經插入而產生皆為1；[內容相同]之判定基準為將待儲存物件合併進現值後結果與現值相同，
     * 相同者不寫入而nModified為0；本筆失敗不中斷整批，該筆以ok為0並附err回報
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(該筆以ok為0並附err: invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未帶，autoGenPk為true補新主鍵(自有可列舉之資料屬性)，為false整批reject(invalid data[k].id, autoGenPk is false)；
     * 不得以繼承值為查詢條件覆寫或新增同值之列
     * 註: 主鍵id含孤立代理字元或NUL，或資料之字串值、鍵名(含巢狀)含孤立代理字元者，該筆以ok為0並附err(invalid id: …或invalid data: …，不回顯值)回報，
     * 不送往伺服器，每筆一次error事件，同批其他筆照常；同批皆不合格時不連線
     * 註: data(資料容器)、option與option.autoInsert為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value、invalid option: must be a readable value、invalid option.autoInsert: must be a readable value)，
     * error事件於reject前恰發一次(數據參數為null)；可讀而型別不符之data視為無數據(回傳空陣列)，可讀而非布林值之option.autoInsert之處理不變；
     * 資料內部之巢狀不可讀值(深拷貝處拋錯者)走同一通道，訊息為invalid data: must be a readable value(讀取順序同修改前：save先複製data再讀option，與insert先讀option再複製data相反)
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {boolean} [option.autoInsert=true] 輸入是否於儲存時發現原本無數據，則自動改以插入處理，預設為true；讀取即拋錯者整批reject
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之儲存結果陣列，reject回傳錯誤訊息
     */
    async function save(data, option = {}) {
        let isErr = false

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadable(data)) {
                return rejectUnreadable('save', 'data')
            }

            return []
        }

        //cloneDeep, 複製階段失敗者與頂層不可讀同一通道(同insert)
        data = cloneData(data)
        if (data === null) {
            return rejectUnreadable('save', 'data')
        }

        //autoInsert, option或option.autoInsert讀取即拋錯(已撤銷之Proxy、陷阱或存取器拋錯)者整批reject固定詞彙, 先於連線與任何寫入
        let autoInsert = true
        try {
            autoInsert = get(option, 'autoInsert', true)
        }
        catch (err) {
            return rejectUnreadable('save', chkReadable(option) !== '' ? 'option' : 'option.autoInsert')
        }

        //check, 判斷函數回false之分支內才探針: 不可讀者reject; 可讀而非布林值之處理不變(原值交給updateOne)
        if (!isbol(autoInsert) && chkReadable(autoInsert) !== '') {
            return rejectUnreadable('save', 'option.autoInsert')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!isarr(data)) {
                data = [data]
            }

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成;
            //未帶id(autoGenPk為false)屬整批性錯誤而往外拋, 給了而不合格(含非字串)之主鍵或資料不合格者僅該筆失敗(msgBads[k]), 同批其他筆照常
            let msgBads = {}
            data = map(data, function(v, k) {
                v = procPk(v, k)
                let msg = chkDoc(v, k)
                if (msg !== null) {
                    msgBads[k] = msg
                }
                return v
            })

            //collection, 同批皆不合格時無須連線, 逐筆直接回報失敗而不會用到
            let collection = null
            if (size(msgBads) < size(data)) {

                //client
                client = genClient()

                //connect, 令連線失敗於寫入前即拋出, 屬影響全部數據之整批性錯誤
                await client.connect()

                //database, collection
                let database = client.db(db)
                collection = database.collection(cl)

                //ensureIndex
                await ensureIndex(collection)

            }

            //pmSeries
            res = await pmSeries(data, async(v, k) => {
                return saveOne(collection, v, autoInsert, msgBads[k])
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 檢核失敗或url無效或同批皆不合格時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('save', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('save', data, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 刪除數據
     * 註: n為id命中筆數；未帶有效id(非字串、空字串、含NUL或孤立代理字元)者視為本筆無法處理，不送查詢條件且以ok為0、n為0並附err(invalid id: 原因 at [data[k].id]，不回顯值)回報，
     * 每筆一次error事件，同批其他筆照常，同批皆不合格時不連線；
     * 判斷本筆是否真的被刪除一律以nDeleted為準
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未給主鍵，該筆以ok為0並附err(invalid id: not a string at [data[k].id])，
     * 不得以原型上之值刪除庫內同值之列；繼承之空字串等已為無效者沿用原訊息
     * 註: data(資料容器)為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次，不刪除任何數據)，可讀而型別不符者視為無數據(回傳空陣列)；
     * 資料內部之巢狀不可讀值(id、欄位、陣列其後之元素等，於深拷貝處拋錯者)走同一通道(同insert)
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之刪除結果陣列，reject回傳錯誤訊息
     */
    async function del(data) {
        let isErr = false

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadable(data)) {
                return rejectUnreadable('del', 'data')
            }

            return []
        }

        //cloneDeep, 複製階段失敗者與頂層不可讀同一通道(同insert)
        data = cloneData(data)
        if (data === null) {
            return rejectUnreadable('del', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!isarr(data)) {
                data = [data]
            }

            //ids與msgBads, del不補值, 於已複製之數據上僅取一次id並檢核, 須先於建立client與任何刪除, 其後一律使用此處之id(檢查之值即使用之值);
            //未帶有效id者視為本筆無法處理; 主鍵只認自有可列舉之屬性(R-PKOWN-01): 繼承者視為未給(getDelPk回undefined), 不得以原型上之值刪除庫內同值之列
            let ids = map(data, function(v) {
                return getDelPk(v)
            })
            let msgBads = {}
            each(ids, function(id, k) {
                let msg = chkPk(id, k)
                if (msg !== null) {
                    msgBads[k] = msg
                }
            })

            //collection, 同批皆不合格時無須連線, 逐筆直接回報失敗而不會用到
            let collection = null
            if (size(msgBads) < size(data)) {

                //client
                client = genClient()

                //connect, 令連線失敗於刪除前即拋出, 屬影響全部數據之整批性錯誤
                await client.connect()

                //database, collection
                let database = client.db(db)
                collection = database.collection(cl)

            }

            //pmSeries
            res = await pmSeries(data, async(v, k) => {

                //id
                let id = ids[k]

                //rest
                let rest = null

                //check, 不得將無效id送進查詢條件, 因undefined經序列化為null會誤中id為null之數據, 孤立代理字元會被改寫為U+FFFD而誤中他筆
                if (isestr(msgBads[k])) {

                    //rest
                    rest = {
                        n: 0,
                        nDeleted: 0,
                        ok: 0,
                        err: msgBads[k],
                    }

                }
                else {

                    try {

                        //deleteOne
                        let r = await collection.deleteOne({ id })

                        //nDeleted
                        let nDeleted = get(r, 'deletedCount', 0)

                        //rest, 未命中時nDeleted為0, 屬正常結果
                        rest = {
                            n: nDeleted,
                            nDeleted,
                            ok: 1,
                        }

                    }
                    catch (err) {

                        //本筆失敗不中斷整批

                        //rest
                        rest = {
                            n: 1,
                            nDeleted: 0,
                            ok: 0,
                            err: outMsg(err),
                        }

                    }

                }

                //emit, 逐筆失敗須於該筆結果定案後發出, 每筆一次
                if (rest.ok === 0) {
                    emitError('del', [v], rest.err)
                }

                return rest
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 同批皆不合格或url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('del', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('del', data, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 依條件刪除多筆數據(破壞性操作，須審慎使用，非必要不用；刪除單筆請用del)，需與del分開，避免未傳數據導致直接刪除全表
     *
     * 使用須知：
     * 1. 不給條件即刪除全部數據：find未給、為undefined或為{}時，刪除資料表內全部數據，不另行確認。給了條件才是部分刪除。
     * 2. 傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)，
     *    一律整批reject，不視為{}，不刪除任何數據。
     * 3. 條件僅支援系列白名單：欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與
     *    $in $nin(值為純量陣列)、文件層$and $or(值為條件物件之非空陣列，最多1000項)。純量為字串、有限數字、布林、有效Date；
     *    null僅可用於欄位等值、$eq、$ne。白名單外之運算子($not $nor $regex $options $exists $where $expr $text等)、
     *    欄位層$and/$or、點路徑、函數值、Symbol鍵、undefined值、空的$nin/$and/$or等一律整批reject，
     *    訊息為invalid find: 原因 at [路徑]，且不連線、不刪除任何數據。
     * 4. 與select共用同一檢核與同一條件，select(find)命中之數據即本函數刪除之數據；
     *    建議先以select(find)確認命中範圍再刪除。
     * 5. 條件值若來自可能為undefined、null或空陣列之變數，呼叫端須先自行判斷；undefined值會reject而非被忽略，
     *    空的$nin會reject，$in:[]則為恆假(刪除0筆)。
     * 6. 語意差異(MongoDB式，依伺服器原生行為，見README)：$ne(比較值非null)與$nin會命中欄位為null或缺欄之數據，$ne:null則僅命中欄位存在且非null者。
     *    需明確表達時可用可攜寫法：排除null為{$and:[{f:{$ne:null}},{f:{$ne:x}}]}，含null為{$or:[{f:null},{f:{$ne:x}}]}。
     *
     * 註: n為實際刪除筆數，恆等於nDeleted；條件無命中時回傳0亦屬正常結果
     *
     * @memberOf WOrmMongodb
     * @param {Object} [find={}] 輸入刪除條件物件(系列白名單，規則見使用須知)，不給予find則代表刪除全部數據
     * @returns {Promise} 回傳Promise，resolve回傳刪除結果，reject回傳錯誤訊息
     */
    async function delAll(find = {}) {
        let isErr = false

        //client
        let client = null

        //res
        let res = null
        try {

            //cvOrmFind, 須先於建立client與任何刪除, 不合白名單者往外拋(整批性錯誤), 其後一律只用檢核後之複本(檢查之值即使用之值), 複本無自有鍵代表全部
            find = cvFind(find)

            //client
            client = genClient()

            //database, collection
            let database = client.db(db)
            let collection = database.collection(cl)

            //deleteMany
            let r = await collection.deleteMany(find)

            //nDeleted
            let nDeleted = get(r, 'deletedCount', 0)

            //res
            res = {
                n: nDeleted,
                nDeleted,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 條件檢核失敗時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('delAll', null, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('delAll', null, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 使用GridFS，插入數據，僅於id不存在時寫入，已存在者跳過且不覆寫
     * 數據物件形狀為{ id, u8a }，u8a須為Uint8Array
     * 註: n為輸入筆數，nInserted為實際插入筆數，全數已存在而nInserted為0屬正常結果
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶，
     * autoGenPk為true補新主鍵(自有可列舉之資料屬性，遮蔽原型上之值)，為false照既有之未帶處置(invalid data[k].id, autoGenPk is false)；不得以繼承值寫入無id欄之列、跳過或撞鍵
     * 註: 主鍵id含孤立代理字元或NUL者於連線與寫入之前整批reject且同批皆不寫入(訊息invalid id: 原因 at [data[k].id]，不回顯值)；
     * 本函數僅寫入id(檔名)與u8a(位元組)，其餘欄位不寫入故不檢核
     * 註: data(資料容器)為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次)，可讀而型別不符者視為無數據；
     * u8a不可讀者(值為已撤銷之Proxy等)訊息為invalid data[k].u8a: must be a readable value，可讀而非Uint8Array者為invalid data[k].u8a；
     * 本函數不深拷貝，複製處為陣列元素之讀取與展開(展開會執行元素自有可列舉之存取器，含id、u8a以外之欄位；其餘只讀id與u8a之值，其餘欄位之值不讀取不檢核)：元素或id、u8a欄於此拋錯者(已撤銷之Proxy元素、ownKeys陷阱拋錯之元素、拋錯之存取器等)，
     * 以及id之值為不可讀者(非自有存取器，如已撤銷之Proxy)，皆整批reject固定詞彙invalid data: must be a readable value(error事件恰一次，數據參數null，不連線、不寫入，先於逐筆檢核)；
     * 不可讀拒絕之error事件數據參數一律為null，其後之拒絕(invalid id、invalid data[k].u8a)之數據參數不變
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列，各數據物件形狀為{ id, u8a }
     * @returns {Promise} 回傳Promise，resolve回傳插入結果，reject回傳錯誤訊息
     */
    async function insertGfs(data) {
        let isErr = false

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadable(data)) {
                return rejectUnreadable('insertGfs', 'data')
            }

            return {
                n: 0,
                nInserted: 0,
                ok: 1,
            }
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!isarr(data)) {
                data = [data]
            }

            //copy, 僅淺拷貝數據物件而不深拷貝u8a, 因u8a僅供讀取, 深拷貝大量二進位數據成本過高;
            //本函數之複製處為陣列元素之讀取與展開(展開會執行元素自有可列舉之存取器, 含id、u8a以外之欄位; 欄位之值本身不被讀取): 使用端物件之存取器與Proxy陷阱於此執行, 拋錯者(元素為已撤銷之Proxy或其陷阱拋錯、任一自有欄位為拋錯之存取器等)
            //與頂層不可讀同一通道(固定詞彙invalid data: must be a readable value, error事件恰一次且數據參數為null, 不連線、不寫入), 不分辨拋錯之原因, 其原例外文字不轉出;
            //須先於逐筆檢核(與insert等複製先於檢核一致)
            let rows = null
            try {
                rows = map(data, function(v) {
                    return { ...v }
                })
            }
            catch (err) {
                throw mkReadErr('data')
            }

            //check, id與u8a之值為不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯之物件等)亦與頂層不可讀同一通道, 且先於逐筆檢核;
            //探針置於判斷失敗之分支內才執行(有效輸入不多讀): id僅探針給了而非字串者(未帶id者由procPk處理), u8a僅探針非Uint8Array者;
            //isu8arr之判定結果記於u8aOks, 其後逐筆檢核沿用(不重判; wsemi 1.9.79起isu8arr以內部槽判定, 不讀u8a之Symbol.toStringTag)
            let u8aOks = []
            each(rows, function(v, k) {
                let id = v.id
                if (id !== undefined && id !== null && !isstr(id) && isUnreadable(id)) {
                    throw mkReadErr('data')
                }
                u8aOks[k] = isu8arr(v.u8a)
                if (!u8aOks[k] && chkReadable(v.u8a) !== '') {
                    throw mkReadErr(`data[${k}].u8a`)
                }
            })

            //check id與u8a, u8a無效屬呼叫端給值錯誤且整批函數無從逐筆回報, 故往外拋;
            //須先於建立client與任何寫入, 且id於已淺拷貝之數據上檢核(檢查之值即使用之值); 本函數僅寫入id(檔名)與u8a(位元組), 其餘欄位不寫入故不檢核
            data = map(rows, function(v, k) {
                v = procPk(v, k)
                let msg = chkPk(v.id, k)
                if (msg !== null) {
                    throw ownErr(msg)
                }
                if (!u8aOks[k]) {
                    throw ownErr(`invalid data[${k}].u8a`)
                }
                return v
            })

            //client
            client = genClient()

            //connect, 令連線失敗於寫入前即拋出, 屬影響全部數據之整批性錯誤
            await client.connect()

            //database
            let database = client.db(db)

            //bucket
            let bucket = new mongodb.GridFSBucket(database, {
                chunkSizeBytes: 10 * 1024 * 1024, //10mb
                bucketName: cl
            })

            //clChunks
            let clChunks = database.collection(`${cl}.chunks`)

            //ensureIndexGfs
            await ensureIndexGfs(database)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //上傳, 逐筆序列處理以免大量二進位數據同時佔用記憶體
            let nInserted = 0
            await pmSeries(data, async(v) => {
                let inserted = await _uploadGfs(bucket, clChunks, v.id, v.u8a)
                if (inserted) {
                    nInserted++
                }
            })

            //res, 全數已存在而nInserted為0屬正常結果, 不視為錯誤
            res = {
                n: nAll,
                nInserted,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 檢核失敗或url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('insertGfs', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('insertGfs', data, res)

            return Promise.reject(res)
        }
        return res
    }


    /**
     * 使用GridFS，由主鍵查詢單筆數據
     * 註: 查無數據或主鍵值無效(可讀而非字串、空字串、含NUL或孤立代理字元)時回傳null，不連線，判定基準與selectByPk一致；
     * 讀取即拋錯之pk(已撤銷之Proxy、Symbol.toStringTag拋錯者等)改為reject(invalid pk: must be a readable value)，error事件於reject前恰發一次(數據參數為null)，不連線
     * 註: 本套件之主鍵欄位固定為id，尚未支援由呼叫端指定
     * 本函數不得有副作用，故不建立唯一索引
     *
     * @memberOf WOrmMongodb
     * @param {String} pk 輸入主鍵值字串，即數據之id
     * @returns {Promise} 回傳Promise，resolve回傳數據物件{ id, u8a }，若無此主鍵或主鍵值無效則回傳null，reject回傳錯誤訊息(含pk不可讀)
     */
    async function selectByPkGfs(pk) {
        let isErr = false

        //check, 判定基準與selectByPk一致, 主鍵值含NUL或孤立代理字元者視為無效, 不連線
        if (!isestr(pk)) {

            //check, 判斷函數回false之分支內才探針(同selectByPk): 讀取即拋錯者reject固定詞彙(error事件恰一次, 不連線), 可讀而非字串者視為查無數據
            if (chkReadable(pk) !== '') {
                return rejectUnreadable('selectByPkGfs', 'pk')
            }

            //未給有效主鍵值視為查無數據
            return null
        }
        if (chkOrmStr(pk) !== null) {
            //主鍵值含NUL或孤立代理字元視為查無數據
            return null
        }

        //client
        let client = null

        //core
        let core = async (id) => {

            //pm
            let pm = genPm()

            //database
            let database = client.db(db)

            //bucket
            let bucket = new mongodb.GridFSBucket(database, {
                chunkSizeBytes: 10 * 1024 * 1024, //10mb
                bucketName: cl
            })

            //buf
            let buf = Buffer.from('')

            //stream
            let sm = bucket.openDownloadStreamByName(id)
            sm.on('data', function (chunk) {
                buf = Buffer.concat([buf, chunk])
            })
            sm.on('error', function (err) {

                //reject
                pm.reject(err)

            })
            sm.on('end', function () {

                //u8a
                let u8a = new Uint8Array(buf)

                //clean memory
                buf = null

                //resolve
                pm.resolve(u8a)

            })

            return pm
        }

        //res
        let res = null
        try {

            //client
            client = genClient()

            //core
            let u8a = await core(pk)

            //res, 形狀與insertGfs所收之數據物件一致
            res = {
                id: pk,
                u8a,
            }

        }
        catch (err) {

            //check, GridFS查無檔案時驅動以code為ENOENT之錯誤回報, 屬正常結果故回傳null
            if (get(err, 'code') === 'ENOENT') {
                res = null
            }
            else {
                isErr = true
                res = outErr(err)
            }

        }
        finally {

            //client, url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //check, 查無檔案已於catch內判定為正常結果而未設isErr, 故不會誤發error事件
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('selectByPkGfs', null, res)

            return Promise.reject(res)
        }
        return res
    }


    //_findGfs, 內部查找函數, 其reject由delGfs與delAllGfs之catch接住並於該處發出error事件, 故本函數不自行發出;
    //reject之值原樣(驅動之錯誤或登記為本套件自身之cvOrmFind錯誤), 由接住處之catch經outMsg(delGfs逐筆)或outErr(delAllGfs整批)遮除憑證後才對外
    //註: bucket.find之唯一入口, 條件(find)須符合系列白名單, 故於查找前再經cvOrmFind(對delAllGfs已檢核之複本為冪等), delGfs逐筆之{ filename: id }亦經此
    async function _findGfs(find = {}, bucket) {
        let isErr = false

        //res
        let res = null
        try {

            //cvOrmFind, 不合白名單者往外拋, 其後只用檢核後之複本
            find = cvFind(find)

            //find
            let cursor = bucket.find(find)

            //toArray
            res = await cursor.toArray()

        }
        catch (err) {
            isErr = true
            res = err
        }

        if (isErr) {
            return Promise.reject(res)
        }
        return res
    }


    /**
     * 使用GridFS，刪除數據
     * 註: n為id命中筆數；未帶有效id(非字串、空字串、含NUL或孤立代理字元)者視為本筆無法處理，尚未查找即以ok為0、n為0並附err(invalid id: ...，不回顯值)回報，不影響同批其他筆；
     * 判斷本筆是否真的被刪除一律以nDeleted為準
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未給主鍵(該筆ok為0，invalid id: not a string at [data[k].id])，
     * 不得以原型上之值刪除庫內同值之檔案；本函數不複製data，先以既有路徑取值，值為有效字串者才查描述子(propertyIsEnumerable，不呼叫存取器)
     * 註: data(資料容器)為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次，不刪除任何數據)，可讀而型別不符者視為無數據(回傳空陣列)；
     * 本函數不深拷貝，複製處為陣列元素與其id之讀取(僅讀id，其餘欄位不讀取不檢核)：元素或id於此拋錯者(已撤銷之Proxy元素、拋錯之存取器等)，以及id之值為不可讀者(非自有存取器，如已撤銷之Proxy)，
     * 皆整批reject固定詞彙invalid data: must be a readable value(error事件恰一次，數據參數null，不連線、不刪除任何數據，先於逐筆處置)，不再為該筆ok為0
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列，各數據物件須帶id
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之刪除結果陣列，reject回傳錯誤訊息
     */
    async function delGfs(data) {
        let isErr = false

        //check
        if (!iseobj(data) && !isearr(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadable(data)) {
                return rejectUnreadable('delGfs', 'data')
            }

            return []
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //data與ids, 複製為普通陣列(元素不深拷貝, 僅取其id), 使其後ids、msgBads與逐筆處理之索引一致, 不受呼叫端改動陣列影響, 僅取一次id, 其後一律使用此處之id(檢查之值即使用之值);
            //本函數之複製處為陣列元素與其id之讀取: 使用端物件之存取器與Proxy陷阱於此執行, 拋錯者(元素為已撤銷之Proxy或其陷阱拋錯、id為拋錯之存取器等)
            //與頂層不可讀同一通道(固定詞彙invalid data: must be a readable value, error事件恰一次且數據參數為null, 不連線、不刪除), 不分辨拋錯之原因, 其原例外文字不轉出;
            //本函數只讀id, 故其餘欄位(含其不可讀者)不讀不檢核
            let ids = null
            try {
                data = map(isarr(data) ? data : [data], function(v) {
                    return v
                })
                //主鍵只認自有可列舉之屬性(R-PKOWN-01): 本函數不複製data, 元素之id為繼承者或自有不可列舉者視為未給(getDelPk回undefined),
                //不得以其值刪除庫內同值之檔案; 查描述子亦屬讀取元素, 拋錯者(Proxy之getOwnPropertyDescriptor陷阱等)走同一通道
                ids = map(data, function(v) {
                    return getDelPk(v)
                })
            }
            catch (err) {
                throw mkReadErr('data')
            }

            //msgBads, delGfs不補值, 須先於建立client與任何刪除; 未帶有效id者視為本筆無法處理;
            //id之值為不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯之物件等)與頂層不可讀同一通道, 先於逐筆處置(整批reject、不刪除任何數據),
            //探針置於chkPk回非null之分支內才執行(有效輸入不多讀), 且僅探針給了而非字串者
            let msgBads = {}
            each(ids, function(id, k) {
                let msg = chkPk(id, k)
                if (msg !== null) {
                    if (id !== undefined && id !== null && !isstr(id) && isUnreadable(id)) {
                        throw mkReadErr('data')
                    }
                    msgBads[k] = msg
                }
            })

            //bucket, 同批皆不合格時無須連線, 逐筆直接回報失敗而不會用到
            let bucket = null
            if (size(msgBads) < size(data)) {

                //client
                client = genClient()

                //connect, 令連線失敗於刪除前即拋出, 屬影響全部數據之整批性錯誤
                await client.connect()

                //database
                let database = client.db(db)

                //bucket
                bucket = new mongodb.GridFSBucket(database, {
                    chunkSizeBytes: 10 * 1024 * 1024, //10mb
                    bucketName: cl
                })

            }

            //pmSeries
            res = await pmSeries(data, async(v, k) => {

                //id
                let id = ids[k]

                //rest
                let rest = null

                //check, 判定基準與del一致
                if (isestr(msgBads[k])) {

                    //rest
                    rest = {
                        n: 0,
                        nDeleted: 0,
                        ok: 0,
                        err: msgBads[k],
                    }

                }
                else {

                    try {

                        //_findGfs
                        let ltdt = await _findGfs({ filename: id }, bucket)

                        //delete, 建立唯一索引後同一id至多一筆,
                        //既有數據若尚存重複id則一併刪除並如實回報nDeleted
                        let nDeleted = 0
                        for (let vv of ltdt) {
                            await bucket.delete(vv._id)
                            nDeleted++
                        }

                        //rest, n為命中與否, 未命中時兩者皆為0且屬正常結果
                        rest = {
                            n: nDeleted > 0 ? 1 : 0,
                            nDeleted,
                            ok: 1,
                        }

                    }
                    catch (err) {

                        //本筆失敗不中斷整批

                        //rest, 查找或刪除途中失敗, 本筆已嘗試而n為1
                        rest = {
                            n: 1,
                            nDeleted: 0,
                            ok: 0,
                            err: outMsg(err),
                        }

                    }

                }

                //emit, 逐筆失敗須於該筆結果定案後發出, 每筆一次
                if (rest.ok === 0) {
                    emitError('delGfs', [v], rest.err)
                }

                return rest
            })

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 同批皆不合格或url無效時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('delGfs', data, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('delGfs', data, res)

            return Promise.reject(res)
        }
        return res
    }


    async function _delGfs(bid, bucket) {

        //delete, 連同chunks一併刪除
        await bucket.delete(bid)

    }


    /**
     * 使用GridFS，依條件刪除多筆數據(破壞性操作，須審慎使用，非必要不用；刪除單筆請用delGfs)，需與delGfs分開，避免未傳數據導致直接刪除全部
     *
     * 使用須知：
     * 1. 不給條件即刪除全部數據：find未給、為undefined或為{}時，刪除全部檔案，不另行確認。給了條件才是部分刪除。
     * 2. 傳了值卻不是條件物件(null、陣列含[]與[{...}]、字串、數值、布林、函數、Date、RegExp、Map、Set、類別實例等)，
     *    一律整批reject，不視為{}，不刪除任何數據。
     * 3. 條件僅支援系列白名單，規則與delAll相同，條件作用於GridFS之<cl>.files文件(欄位如filename、length、uploadDate)：
     *    欄位等值{欄:純量}(多欄為AND)、欄位運算子$eq $ne $gt $gte $lt $lte(值為純量)與$in $nin(值為純量陣列)、
     *    文件層$and $or(值為條件物件之非空陣列，最多1000項)。白名單外之運算子($not $nor $regex $options $exists $where $expr $text等)、
     *    欄位層$and/$or、點路徑(如metadata.*)、函數值、Symbol鍵、undefined值、空的$nin/$and/$or等一律整批reject，
     *    訊息為invalid find: 原因 at [路徑]，且不連線、不刪除任何數據。
     * 4. 條件值若來自可能為undefined、null或空陣列之變數，呼叫端須先自行判斷；undefined值會reject而非被忽略，
     *    空的$nin會reject，$in:[]則為恆假(刪除0筆)。
     * 5. 語意差異(MongoDB式，依伺服器原生行為)：$ne(比較值非null)與$nin會命中欄位為null或缺欄之數據，$ne:null則僅命中欄位存在且非null者。
     *
     * 註: n為實際刪除筆數，恆等於nDeleted；條件無命中時回傳0亦屬正常結果
     * 本函數不建立唯一索引，以免既有數據尚存重複id時無法清除
     *
     * @memberOf WOrmMongodb
     * @param {Object} [find={}] 輸入刪除條件物件(系列白名單，規則見使用須知)，不給予find則代表刪除全部數據
     * @returns {Promise} 回傳Promise，resolve回傳刪除結果，reject回傳錯誤訊息
     */
    async function delAllGfs(find = {}) {
        let isErr = false

        //client
        let client = null

        //res
        let res = null
        try {

            //cvOrmFind, 須先於建立client與任何刪除, 不合白名單者往外拋(整批性錯誤), 其後一律只用檢核後之複本(檢查之值即使用之值), 複本無自有鍵代表全部
            find = cvFind(find)

            //client
            client = genClient()

            //database
            let database = client.db(db)

            //bucket
            let bucket = new mongodb.GridFSBucket(database, {
                chunkSizeBytes: 10 * 1024 * 1024, //10mb
                bucketName: cl
            })

            //_findGfs
            let ltdt = await _findGfs(find, bucket)

            //ps
            let ps = map(ltdt, function(v) {
                let bid = v._id
                return _delGfs(bid, bucket)
            })

            //all, 任一刪除失敗即往外拋, 屬整批性錯誤
            await Promise.all(ps)

            //nDeleted, 全數刪除成功方會執行至此, 故實際刪除筆數即為符合條件筆數
            let nDeleted = size(ltdt)

            //res
            res = {
                n: nDeleted,
                nDeleted,
                ok: 1,
            }

        }
        catch (err) {
            isErr = true
            res = outErr(err)
        }
        finally {

            //client, 條件檢核失敗時尚未建立
            if (client !== null) {
                await closeClient(client)
                client = null
            }

        }

        //emit
        if (!isErr) {
            emitChange('delAllGfs', null, res)
        }

        //check
        if (isErr) {

            //emit, 整批性錯誤須於reject之前發出
            emitError('delAllGfs', null, res)

            return Promise.reject(res)
        }
        return res
    }


    //bind
    ee.select = select
    ee.selectByPk = selectByPk
    ee.insert = insert
    ee.insertBulk = insertBulk
    ee.save = save
    ee.del = del
    ee.delAll = delAll
    ee.selectByPkGfs = selectByPkGfs
    ee.insertGfs = insertGfs
    ee.delGfs = delGfs
    ee.delAllGfs = delAllGfs


    return ee
}


export default WOrmMongodb
