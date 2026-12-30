import mongodb from 'mongodb'
import stream from 'stream'
import chunk from 'lodash-es/chunk.js'
import cloneDeep from 'lodash-es/cloneDeep.js'
import each from 'lodash-es/each.js'
import every from 'lodash-es/every.js'
import filter from 'lodash-es/filter.js'
import find from 'lodash-es/find.js'
import get from 'lodash-es/get.js'
import map from 'lodash-es/map.js'
import omit from 'lodash-es/omit.js'
import size from 'lodash-es/size.js'
import sumBy from 'lodash-es/sumBy.js'
import chkOrmData from 'wsemi/src/chkOrmData.mjs'
import chkOrmStr from 'wsemi/src/chkOrmStr.mjs'
import chkReadable from 'wsemi/src/chkReadable.mjs'
import cvOrmFind from 'wsemi/src/cvOrmFind.mjs'
import evEmit from 'wsemi/src/evEmit.mjs'
import evem from 'wsemi/src/evem.mjs'
import genPm from 'wsemi/src/genPm.mjs'
import genIDSeq from 'wsemi/src/genIDSeq.mjs'
import getDiag from 'wsemi/src/getDiag.mjs'
import getDiagSecrets from 'wsemi/src/getDiagSecrets.mjs'
import getErrorMessage from 'wsemi/src/getErrorMessage.mjs'
import isbol from 'wsemi/src/isbol.mjs'
import isestr from 'wsemi/src/isestr.mjs'
import isearr from 'wsemi/src/isearr.mjs'
import iseint from 'wsemi/src/iseint.mjs'
import iseobj from 'wsemi/src/iseobj.mjs'
import isobj from 'wsemi/src/isobj.mjs'
import isProxy from 'wsemi/src/isProxy.mjs'
import isstr from 'wsemi/src/isstr.mjs'
import isu8arr from 'wsemi/src/isu8arr.mjs'
import pmSeries from 'wsemi/src/pmSeries.mjs'
import { isUnreadable as isUnreadableBytes } from './copyBytes.mjs'
import copyRows, { chkRows, peek } from './copyRows.mjs'
import hasRows, { isRow } from './hasRows.mjs'
import { chkOpt, getLoc } from './chkStoreOpt.mjs'


/**
 * 操作資料庫(MongoDB)
 *
 * 本套件之主鍵欄位固定為id，尚未支援由呼叫端指定。id為無業務語義之識別碼。
 * opt.autoGenPk預設為true，insert、insertBulk、save與insertGfs於輸入未帶id(id為undefined、null或空字串)時自動產生；del於任一設定下皆不補值。
 * 呼叫端給了id而不合格者(非字串，如數字、布林、物件、陣列、String包裝物件、Symbol、BigInt；或含NUL、孤立代理字元)一律拒絕而不補值、不替換(訊息invalid id: 原因 at [data[k].id])，
 * 因主鍵為資料之身分，給了錯值而換成新id寫入，事後無從對應；此拒絕不隨opt.autoGenPk改變。
 * 主鍵只認自有可列舉之資料屬性(R-PKOWN-01，w-orm系列一致)：列之id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶：
 * insert、insertBulk、save、insertGfs於opt.autoGenPk為true時補新主鍵(以Object.defineProperty定義為自有可列舉之資料屬性，遮蔽原型上之值)，為false時照既有之未帶處置(整批reject)；
 * del、delGfs視為未給主鍵(該筆ok為0，invalid id: not a string at [data[k].id])，不得以原型上之值刪除庫內同值之列。判定時不執行原型上之存取器。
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
 * 資料之形狀(R-ROWSHAPE-01，w-orm系列一致)：是否為陣列只看Array.isArray；insert、insertBulk、save之陣列內有不是物件之元素(null、數字、字串、陣列、函數、Date、Map等)者整批reject且不連線，
 * 訊息為invalid data[k]: must be an object(k為索引最小者)，先於主鍵之檢核，與opt.autoGenPk無關；del與delGfs為該筆ok為0。類別實例與帶自訂Symbol.toStringTag之物件，有自有可列舉之欄位者即為一列；Date、Map、Blob、URL等內建型別與其子類別之實例，不論有無欄位皆不是一列。
 * 陣列只有1筆而該筆為null、undefined、空字串、NaN或空陣列者視為無數據，不在此列。
 * 帶可呼叫之toBSON者(自有或繼承)不收(R-ROWOBJ-01)，因其寫入之內容為toBSON之回傳值而不是本套件所檢核之欄位；insert與insertBulk整批reject且不連線，save該筆ok為0，訊息為invalid data: not an object at [data[k]]。
 *
 * 只存自有可列舉之欄位(R-OWNDATA-01，w-orm系列一致)：原型上之存取器不執行亦不寫入，檢核通過之值即寫入之值；自有之存取器存入其回傳之值。
 *
 * 無效之Date(R-BADDATE-01)：insert、insertBulk、save之資料內(含巢狀物件與陣列元素)之無效Date存為null；條件(find)內之無效Date照舊整批reject。
 *
 * 函數返回後即可改動所傳入之物件(R-SNAPSHOT-01)：資料、條件、主鍵與選項皆於返回前複製或取值完畢，其後之改動不影響該次操作；惟insertGfs之u8a不另行複製，須待操作結束後才可改動。
 *
 * 事件(R-EVSEND-01)：change於操作整批成功後發出(含0筆異動；實際筆數看res)，error於操作失敗時發出；事件之data不含資料庫內部欄位_id，可原樣再交給save、insert(R-EVRES-01)。
 * 每個訂閱函數皆會被呼叫；訂閱函數拋錯，或其回傳之原生promise被reject者，各輸出一次診斷，不影響操作之結果與其他訂閱函數。
 *
 * 輸入之列(w-orm系列一致)：陣列之每個元素各為一列，同一物件於一批內出現多次而未帶id者各自補主鍵(R-ROWUNIT-01)；
 * 陣列只有1筆而該筆為沒有自有可列舉欄位之物件者([{}])為一列沒有主鍵之資料，處置同較長陣列內之同一元素，不視為無數據，不在陣列內之單一{}仍為無數據(R-EMPTYROW-01)。
 *
 * insert、insertBulk、save之值為undefined之欄視為未給(R-UNDEF-01)：不存入該鍵，亦不寫成null，巢狀物件與Map內者同；陣列內之undefined須保留位置，存為null。
 * save對既有之列則保留庫內之值，惟巢狀物件一律整個取代，故庫內同名之巢狀鍵不保留。
 * 作法為每次寫入明定驅動之ignoreUndefined為true(驅動預設為false而序列化為null，且連線字串亦可設定)，新增寫入呼叫端之列之處須一併給予。
 *
 * 資料頂層之鍵名(R-KEYNAME-01)：insert、insertBulk、save之資料頂層不得有_id(資料庫內部欄位，含繼承、不可列舉者)、含點號或以$開頭之鍵，insert與insertBulk整批reject且不連線，save該筆ok為0；
 * 訊息為固定詞彙，不寫出鍵名。巢狀物件內之鍵不限。
 *
 * 決定儲存位置之設定(R-STOREOPT-01，w-orm系列一致)：opt.url、opt.db、opt.cl給了而不是有內容之字串者(空字串、數字、包裝物件等)，建構時同步throw invalid opt.<名>: must be a non-empty string，
 * opt給了而不是物件者(字串、陣列、Map、函數等)為invalid opt: must be an object，不改用預設，否則資料會寫進沒有人指定之資料庫；undefined與null為未給，取預設。皆先於建立MongoClient，不回顯輸入值。
 *
 * 建構子不改寫呼叫端傳入之opt(R-OPTPURE-01)：opt.url、opt.db、opt.cl未給時之預設值只存於實例內部，不寫回opt；凍結、不可擴充或屬性不可寫之opt亦可建構，建構失敗(throw)時opt亦維持原狀。
 *
 * 讀取即拋錯之輸入(R-READABLE-01，w-orm系列一致)：呼叫端給的資料容器(data)、選項(option、opt)、主鍵(selectByPk、selectByPkGfs之pk)若讀取即拋錯(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯之物件、陣列length或[0]之讀取拋錯、拋錯之存取器)，
 * 與[可讀而型別不符]分開處理(由wsemi之chkReadable辨識，且僅於判斷函數回false之分支內才探針，有效輸入不多讀)：
 * insert、insertBulk、save、del、insertGfs、delGfs之data不可讀者整批reject(error事件於reject前恰發一次，不連線、不寫入、不刪除)，訊息為固定詞彙invalid data: must be a readable value，
 * 不含原例外文字、不回顯值；insert之option與option.returnList、save之option與option.autoInsert不可讀者亦同(invalid option: must be a readable value、invalid option.returnList: …、invalid option.autoInsert: …)；
 * selectByPk、selectByPkGfs之pk不可讀者整批reject(invalid pk: must be a readable value，error事件於reject前恰發一次，不連線)；
 * insertGfs之u8a不可讀者(含緩衝區已分離，或縮小至容不下該值者)訊息為invalid data[k].u8a: must be a readable value；建構時opt、opt.autoGenPk、opt.url、opt.db、opt.cl不可讀者同步throw(invalid opt: …、invalid opt.<名>: must be a readable value)。
 * 容器可讀而其成員為拋錯之存取器者(opt.url、opt.db、opt.cl、opt.autoGenPk、option.returnList、option.autoInsert、長度為1之陣列data而[0]為存取器)於讀取處之try內捕捉，同樣轉為上列固定詞彙，不含存取器所拋之原例外文字(該文字由呼叫端之物件決定，可能含機敏字串)；
 * 容器本身不可讀者(option、opt為已撤銷之Proxy等)以容器名(invalid option: …、invalid opt: …)。
 * 資料內部之巢狀不可讀值(如id、欄位、陣列其後之元素、u8a為已撤銷之Proxy或拋錯之存取器，於複製處拋錯者)與頂層不可讀走同一通道：整批reject固定詞彙invalid data: must be a readable value，error事件恰一次(數據參數null)，不補值、不連線、不寫入、不刪除；
 * 複製處(insert、insertBulk、save、del為深拷貝；insertGfs為陣列元素之讀取與展開，展開會執行元素自有可列舉之存取器，其餘只讀id與u8a之值；delGfs為陣列元素與其id之讀取，只讀id，其餘欄位不讀取)不分辨拋錯之原因，可讀而無法複製者(內容不能讀取之位元組值、原型為null之Date、過深之巢狀)亦同，原例外文字不轉出；
 * insertGfs、delGfs之id為不可讀之值者(非自有存取器，如已撤銷之Proxy)亦同(不再為invalid id: not a string)。
 * 入口階段之不可讀拒絕之error事件，數據參數一律為null；其後之整批拒絕與逐筆失敗之數據參數不變。
 * 可讀而型別不符者維持既有處理：data為5、字串、null、{}、[]等視為無數據之正常結果，selectByPk、selectByPkGfs之pk為5、String包裝物件等回傳null，option.returnList與opt.autoGenPk非布林值取預設；opt、opt.url、opt.db、opt.cl者見上方決定儲存位置之設定。
 * select、delAll、delAllGfs之find不可讀者依條件(find)白名單以invalid find整批reject。
 * 詳見README之破壞性變更。
 *
 * 診斷輸出(R-DIAG-01)：本套件只於不影響操作結果之失敗時自行輸出：change與error事件之訂閱函數拋錯(含其回傳之原生promise被reject)、關閉連線失敗，以及清除部分寫入失敗(操作以固定詞彙reject，此處補記清除之錯誤)。遮罩與輸出由wsemi之getDiag單一擁有，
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
 * 時限(R-TIMEOUT-01)：opt.connectTimeoutMs為等到可用伺服器之上限(預設30000毫秒)，opt.queryTimeoutMs為單一指令等待回應之上限(預設300000毫秒)。
 * 每次建立新連線另受驅動之connectTimeoutMS限制(預設30000毫秒，只能由連線字串設定)，上列兩選項不影響它；伺服器不回應時操作於此三項時限所合計之上限內落定，整機不回應時一次操作可能多出兩次以上之建立新連線。
 * 有效值為1~2147483647之整數(含整數字串)，建構時讀一次；可讀而無效者(0、負數、小數、非數字等)取預設，不可讀者同步throw invalid opt.<名>: must be a readable value；
 * 優先序為選項 > 連線字串之serverSelectionTimeoutMS、socketTimeoutMS > 預設(驅動已停用連線字串之timeoutMS)。
 * 逾時之錯誤為驅動之錯誤物件，code為'TIMEOUT'，整機不回應而由驅動之監控先行中斷者亦同；一般斷線與其他錯誤不帶此代碼。
 * 補償或清除亦失敗者(can not undo partial insert, some data may remain)最外層沒有code，逾時與否看err.cause.code。
 * 時限為每個指令各自計算而非整個操作，且逾時後伺服器可能仍會完成該指令，故寫入之結果為不明；單筆寫入遇斷線者亦為不明，處置同逾時。
 * opt.connectTimeoutMs不宜低於1000：斷線後驅動至少隔500毫秒才重新探測伺服器，過低者補償之刪除等不到可用伺服器而失敗，留下本批已寫入者。詳見README之時限。
 *
 * 關閉連線失敗不改變操作之結果(R-CLOSE-01)：已成功者照常resolve，已失敗者以原錯誤reject；關閉之錯誤只交診斷輸出(標籤client end failed)。
 *
 * @class
 * @param {Object} [opt={}] 輸入設定物件，undefined與null為未給，給了而不是物件者建構時同步throw invalid opt: must be an object，預設{}
 * @param {String} [opt.url='mongodb://127.0.0.1:27017'] 輸入連接資料庫字串，undefined與null為未給，給了而不是有內容之字串者建構時同步throw invalid opt.url: must be a non-empty string，預設'mongodb://127.0.0.1:27017'
 * @param {String} [opt.db='worm'] 輸入使用資料庫名稱字串，undefined與null為未給，給了而不是有內容之字串者建構時同步throw invalid opt.db: must be a non-empty string，預設'worm'
 * @param {String} [opt.cl='test'] 輸入使用資料表名稱字串，undefined與null為未給，給了而不是有內容之字串者建構時同步throw invalid opt.cl: must be a non-empty string。GridFS函數之檔案存於<cl>.files與<cl>.chunks兩個資料表，故同一資料庫內不可同時使用cl為'a'之檔案儲存與cl為'a.files'、'a.chunks'之一般資料表。預設'test'
 * @param {Boolean} [opt.autoGenPk=true] 輸入是否於輸入未帶主鍵(id為undefined、null、鍵不存在或空字串)時自動產生主鍵值，預設true；給了而不合格之id(如非字串)不論本設定一律拒絕而不補值。可讀而非布林值忽略並用預設，讀取即拋錯(已撤銷之Proxy、拋錯之存取器等)者建構時同步throw invalid opt.autoGenPk: must be a readable value。為false時主鍵須由呼叫端自備，屬依賴注入之定位，主鍵之唯一性、格式與是否與既有資料衝突皆由呼叫端自負。本設定為建構層設定，不得於insert與save之option逐次覆寫
 * @param {Integer} [opt.connectTimeoutMs=30000] 輸入等到可用伺服器之上限毫秒數，預設30000，不宜低於1000；未給時沿用連線字串之serverSelectionTimeoutMS。可讀而無效者忽略並視為未給，讀取即拋錯者建構時同步throw
 * @param {Integer} [opt.queryTimeoutMs=300000] 輸入單一指令等待伺服器回應之上限毫秒數，預設300000；未給時沿用連線字串之socketTimeoutMS。建索引或刪除大量數據會超過者須調大。可讀而無效者忽略並視為未給，讀取即拋錯者建構時同步throw
 * @param {Boolean} [opt.logDetail=false] 輸入是否於console輸出遮罩後之細節，預設false。僅true生效(其他值忽略並用預設，同opt.autoGenPk)；true時change與error訂閱函數拋錯會輸出標籤與該錯誤之遮罩拷貝(含訊息與堆疊，連線憑證以***取代)，可能含資料值與id，僅供除錯
 * @param {Function} [opt.funLog] 輸入診斷輸出函數(label, safe, detail)，預設無。僅函數生效(其他值忽略)；給予時診斷輸出只交給它、不寫console，label為固定標籤，safe為不含個資之摘要，detail為完整細節之遮罩拷貝(連線憑證以***取代，不改動原物件)，供使用端自行遮罩或轉送；其拋錯與回傳之原生promise之reject皆被吞下，不影響操作
 * @returns {Object} 回傳操作資料庫物件，各事件功能詳見說明
 */
function WOrmMongodb(opt = {}) {


    //throwUnreadable, 建構之失敗通道為同步拋錯, 讀取即拋錯(不可讀)之輸入以固定詞彙拋出(不含原例外文字、不回顯值), 先於任何MongoClient之建立
    function throwUnreadable(name) {
        throw new Error(`invalid ${name}: must be a readable value`)
    }


    //opt本身給了而不是物件者拒絕(R-STOREOPT-01), 先於讀取其任何鍵; null同undefined, 為未給
    chkOpt(opt)
    if (opt === null) {
        opt = {}
    }


    //readKey, 讀取opt之鍵: opt為已撤銷之Proxy、陷阱拋錯者(opt本身不可讀)或該鍵為拋錯之存取器(該鍵不可讀)依throwUnreadable拋錯
    function readKey(key) {
        try {
            return opt[key]
        }
        catch (err) {
            if (chkReadable(opt) !== '') {
                throwUnreadable('opt')
            }
            throwUnreadable(`opt.${key}`)
        }
    }


    //url, db, cl, 建構時取值(各鍵只讀一次), 其檢核與預設值於下方, 其後一律使用此處之值(檢查之值即使用之值), 建構後改動opt不影響本實例;
    //預設值只存於此區域變數, 不寫回呼叫端之opt(opt為呼叫端所有, 可為凍結、不可擴充或屬性不可寫之物件, 且建構失敗時亦不得留下預設值, R-OPTPURE-01)
    let url = readKey('url')
    let db = readKey('db')
    let cl = readKey('cl')


    //autoGenPk, 預設開啟, 為false時主鍵一律由呼叫端自備, 套件不產生亦不補救
    let autoGenPk = readKey('autoGenPk')
    if (!isbol(autoGenPk)) {

        //check, 判斷函數回false之分支內才探針(有效輸入不多讀): 不可讀者(已撤銷之Proxy、Symbol.toStringTag拋錯等)同步拋錯, 可讀而非布林值(含Boolean包裝物件)依K3取預設
        if (chkReadable(autoGenPk) !== '') {
            throwUnreadable('opt.autoGenPk')
        }

        autoGenPk = true
    }


    //readMs, 讀取時限選項(毫秒): 有效值(1~2147483647之整數, 含整數字串)轉為數字, 可讀而無效者依K3視為未給而回傳null, 不可讀者同步拋錯(同autoGenPk)
    function readMs(key) {
        let v = readKey(key)
        if (iseint(v, { use: 'timer', min: 1 })) {
            return Number(v)
        }
        if (chkReadable(v) !== '') {
            throwUnreadable(`opt.${key}`)
        }
        return null
    }


    //connectTimeoutMs, queryTimeoutMs, 建構時取值(各鍵只讀一次), 其後改動opt不影響本實例
    let connectTimeoutMs = readMs('connectTimeoutMs')
    let queryTimeoutMs = readMs('queryTimeoutMs')


    //check url, db, cl, 檢核上列已取得之值(不再讀opt), 未給者(undefined、null)取預設值; 給了而不是有內容之字串者拒絕, 不改用預設(R-STOREOPT-01)
    //孤立代理字元於BSON會被改寫為U+FFFD, 使兩個不同名稱共用同一資料表, 故不合格者於建構時往外拋; 三者皆不組成路徑, 不套以點結尾之檢核
    url = getLoc('url', url, 'mongodb://127.0.0.1:27017', () => null)
    db = getLoc('db', db, 'worm', () => null)
    cl = getLoc('cl', cl, 'test', () => null)


    //optClient, 交給驅動之時限(R-TIMEOUT-01), 驅動以選項蓋過連線字串之同名參數, 故優先序為: 選項之有效值 > 連線字串之參數 > 預設;
    //serverSelectionTimeoutMS, 等到可用伺服器之上限, 未給選項時不傳, 由連線字串或驅動預設(30000)決定;
    //socketTimeoutMS, 單一指令等待回應之上限, 驅動預設0為不限時, 連線正常而伺服器不回應時操作永不落定, 故未給選項且連線字串亦未給者傳300000
    let optClient = {}
    if (connectTimeoutMs !== null) {
        optClient.serverSelectionTimeoutMS = connectTimeoutMs
    }
    if (queryTimeoutMs !== null) {
        optClient.socketTimeoutMS = queryTimeoutMs
    }
    else if (!/[?&]socketTimeoutMS=/i.test(url)) {
        optClient.socketTimeoutMS = 300000
    }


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
    //cause, 有給才設, 為引發本錯誤之原錯誤, 須由呼叫處先經outErr遮除憑證(其訊息可能含資料值, 外層訊息不得引用其文字)
    let ours = new WeakSet()
    function ownErr(msg, cause) {
        let e = new Error(msg, cause === undefined ? undefined : { cause })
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


    //isTimeout, 是否為驅動之逾時錯誤: 等不到可用伺服器(含伺服器未啟動), 或單一指令逾時不回應;
    //整機不回應時監控連線先逾時, 驅動即中斷執行中之指令而拋MongoNetworkError之子類, 逾時錯誤在其cause; 一般斷線之cause不是逾時錯誤, 不在此列
    function isTimeout(err) {
        return err instanceof mongodb.MongoServerSelectionError || err instanceof mongodb.MongoNetworkTimeoutError ||
            (err instanceof mongodb.MongoNetworkError && err.cause instanceof mongodb.MongoNetworkTimeoutError)
    }


    //markTimeout, 逾時之驅動錯誤無code, 補code為TIMEOUT供呼叫端判別(R-TIMEOUT-01), name與message不動, 已有code者不改;
    //insertMany逾時者為MongoBulkWriteError而逾時錯誤在其errorResponse; 只以類別判定、只讀驅動錯誤之欄位(不讀他種外來值之欄位, 以免執行其存取器),
    //已撤銷之Proxy等連類別都不可判定者視為非逾時
    function markTimeout(err) {
        try {
            if ((isTimeout(err) || (err instanceof mongodb.MongoBulkWriteError && isTimeout(err.errorResponse))) && err.code === undefined) {
                err.code = 'TIMEOUT'
            }
        }
        catch (e) {}
        return err
    }


    //outErr, catch站點之值交給對外(reject、error事件)前之處理: 本套件自身之錯誤原樣, 外來值補逾時代碼後經diag.err(無憑證者為原物件, 有則為同類別之副本)
    function outErr(err) {
        return ours.has(err) ? err : diag.err(markTimeout(err))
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


    //nChunk, 以主鍵或_id清單($in)查詢或刪除時每段之個數, 單一指令上限為16MB, 清單過長者須分段
    let nChunk = 10000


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
        return new MongoClient(url, optClient)
    }


    /**
     * 關閉MongoClient，關閉失敗不改變操作之結果(R-CLOSE-01)：執行至此時結果已定案，已成功者不得變為reject，已失敗者不得以關閉之錯誤取代原錯誤，故只交診斷輸出
     *
     * @ignore
     * @param {Object} client 輸入MongoClient物件
     * @param {String} mode 輸入操作別字串
     * @returns {Promise} 回傳Promise，resolve回傳undefined，不reject
     */
    async function closeClient(client, mode) {
        try {
            await client.close()
        }
        catch (err) {
            diag('client end failed', { mode, ...diag.brief(err) }, () => err, 'log')
        }
    }


    /**
     * 深拷貝使用端輸入之數據，與外部使用數據脫勾，一律回傳陣列
     * 註: 陣列逐元素各自複製(R-ROWUNIT-01)：整個陣列一次複製時，同一物件於陣列內出現多次者其複本仍為同一物件，補上主鍵與_id即改到他列，或改到以該物件為巢狀值之列
     * 註: 複本內繼承之存取器皆已遮蔽(R-OWNDATA-01)，故其後之檢核、補主鍵與序列化不執行使用端之程式，檢核所見即寫入之值；自有之存取器於複製時讀取一次
     * 註: 位元組值亦為獨立之複本，內容不能讀取者(緩衝區已分離，或縮小至容不下該檢視)拋錯(見copyBytes.mjs)
     * 註: 使用端物件之存取器與Proxy陷阱於複製時執行(資料內之id、欄位、巢狀值、陣列其後之元素為已撤銷之Proxy或拋錯之存取器等)，
     * 複製處不分辨拋錯之原因(含可讀而無法複製者，如原型為null之Date、過深之巢狀、不能讀取之位元組值)，一律視為不可讀而回傳null，由呼叫端以rejectUnreadable(固定詞彙invalid data: must be a readable value)
     * 走與頂層不可讀相同之通道(error事件恰一次、數據參數為null後reject、不連線、不寫入、不刪除)；拋出之原例外為外來值，其文字不轉出
     *
     * @ignore
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Boolean} [bNullDate=false] 輸入是否將無效之Date改為null布林值(R-BADDATE-01)，供寫入之函數使用
     * @returns {Array|null} 回傳各列複本之陣列，複製失敗回傳null
     */
    function cloneData(data, bNullDate = false) {
        try {
            return copyRows(data, bNullDate)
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
     * 發出change事件，操作整批成功後發出(含0筆異動，實際筆數看res)
     * 註: 經wsemi之evEmit派發(R-EVSEND-01)：每個訂閱函數皆會被呼叫，其同步拋錯與回傳之Promise被拒絕者各輸出診斷一次，不影響本次操作之結果
     * 註: res傳複本，訂閱函數改寫之不影響操作之回傳值；無訂閱者時不發出亦不複製
     *
     * @ignore
     * @param {String} mode 輸入操作模式字串
     * @param {Array|null} data 輸入本次操作之數據
     * @param {Object|Array} res 輸入本次操作之結果
     * @returns {undefined} 無回傳值
     */
    function emitChange(mode, data, res) {
        if (ee.listenerCount('change') > 0) {
            evEmit(ee, 'change', [mode, data, cloneDeep(res)], {
                funError: (err) => {
                    diag('change handler threw', { mode, ...diag.brief(err) }, () => err, 'log')
                },
            })
        }
    }


    /**
     * 發出error事件，操作發生錯誤時發出，錯誤訊息一律轉為字串
     * 註: 事件僅為附加通知，所送出之資訊必另有正規管道——整批性錯誤經Promise.reject，逐筆失敗經該筆之err欄位
     * 註: 派發方式同emitChange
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
        evEmit(ee, 'error', [mode, readErrs.has(err) ? null : data, getErrMsg(err)], {
            funError: (errEmit) => {
                diag('error handler threw', { mode, ...diag.brief(errEmit) }, () => errEmit, 'log')
            },
        })
    }


    /**
     * 判定輸入之值是否不可讀(讀取即拋錯)：已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯之物件、陣列length或[0]讀取拋錯者
     * 註: 自有鍵僅對標籤為[object Object]者讀取(Buffer、型別陣列、String包裝物件等讀自有鍵須展開全部索引鍵，數據量大時成本高且判斷函數本即不讀)
     * 註: 陣列長度為1者，chkReadable直接讀取[0](存取器會被呼叫一次，同hasRows之讀取條件)，[0]為拋錯之存取器者即判為不可讀
     * 註: 用於insertGfs、delGfs之id值之探針(無深拷貝階段，id給了而非字串者於判定失敗之分支內才探針，不可讀者與頂層不可讀同一通道)，與isUnreadableData
     *
     * @ignore
     * @param {*} v 輸入任意值
     * @returns {Boolean} 回傳是否不可讀布林值
     */
    function isUnreadable(v) {
        return chkReadable(v, { ownKeys: isobj(v), elements: 'first' }) !== ''
    }


    /**
     * 判定輸入容器(data)是否不可讀
     * 註: 僅於判斷函數(hasRows)回false之分支內呼叫(探針置於判斷函數之後，有效輸入不經本函數而不多讀)，
     * 以分辨[不可讀]與[可讀而型別不符(5、字串、null、{}、[]等，視為無數據)]；讀取範圍為hasRows之超集：hasRows另讀帶自訂標籤之物件(或唯一元素)之鍵，故以isRow再讀一次
     *
     * @ignore
     * @param {*} v 輸入呼叫端給的資料容器
     * @returns {Boolean} 回傳是否不可讀布林值
     */
    function isUnreadableData(v) {
        try {
            if (isUnreadable(v)) {
                return true
            }
            isRow(Array.isArray(v) && v.length === 1 ? v[0] : v)
            return false
        }
        catch (err) {
            return true
        }
    }


    /**
     * 判定唯一之列(data本身，或其唯一元素)之型別標籤是否讀取即拋錯，供不複製整列之insertGfs、delGfs使用
     *
     * @ignore
     * @param {*} v 輸入呼叫端給的資料容器，須為hasRows判定為有列者
     * @returns {Boolean} 回傳是否不可讀布林值
     */
    function isUnreadableTag(v) {
        try {
            Object.prototype.toString.call(Array.isArray(v) && v.length === 1 ? v[0] : v)
            return false
        }
        catch (err) {
            return true
        }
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
     * 複本保留原型，故v.id會讀得原型上之資料屬性而判為已帶，但BSON序列化只存自有可列舉之屬性，結果為寫入無id欄之列(insert、insertBulk)，
     * 或以繼承值當查詢條件覆寫、upsert、刪除庫內同值之列(save、del、delGfs)；
     * 複本上之自有不可列舉者為遮蔽繼承之存取器所加(R-OWNDATA-01)，亦視為未帶；delGfs未複製故以本函數兼判之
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
     * 註: 一律以defineProperty定義自有可列舉之資料屬性，遮蔽原型上之值，不得以賦值(v.id = id)：
     * 原型上之id為唯讀(frozen)或僅有getter者，嚴格模式下賦值會拋TypeError，賦值亦會觸發原型上之setter而不產生自有屬性；
     * 呼叫端已判定id為未帶(含值為未帶者)，故此處不查描述子(值為未帶者不查描述子)；
     * 複本上之自有id(值為undefined、null、空字串，或遮蔽用之不可列舉者)為可設定之資料屬性，重新定義即覆寫其值；
     * 不是物件之元素於此之前已拒收(assertRows)，或已由insertGfs展開為物件
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @param {String} id 輸入主鍵值字串
     * @returns {undefined} 無回傳
     */
    function setPk(v, id) {
        Object.defineProperty(v, 'id', { value: id, writable: true, enumerable: true, configurable: true })
    }


    /**
     * 取單筆數據供刪除用之主鍵值(del、delGfs)
     * 註: 自有可列舉者讀其值(delGfs未複製，自有之存取器於此讀取)；其餘(繼承、自有不可列舉)不執行存取器而只取資料屬性之值(peek)，
     * 其值為有效字串者視為未給主鍵而回傳undefined，使其後chkPk以既有之固定詞彙invalid id: not a string拒絕，該筆ok為0，不得以原型上之值刪除庫內同值之列(R-PKOWN-01)；
     * 已為無效者(繼承之空字串、數字等)原樣回傳，沿用原訊息；
     * Proxy(僅delGfs)之任何讀取皆執行其陷阱，且只有讀取其值才知是否可讀(拋錯者整批拒絕)，故先讀值一次，值有效者才查描述子
     *
     * @ignore
     * @param {*} v 輸入單筆數據，del為複本，delGfs為呼叫端之物件
     * @returns {*} 回傳主鍵值，未給者回傳undefined
     */
    function getDelPk(v) {
        if (v === undefined || v === null) {
            return undefined
        }
        if (isProxy(v)) {
            let id = v.id
            return chkPk(id, 0) === null && !isOwnPk(v) ? undefined : id
        }
        if (isOwnPk(v)) {
            return v.id
        }
        let id = peek(v, 'id')
        return chkPk(id, 0) === null ? undefined : id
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
     * 檢核整批之各元素皆為一列(R-ROWSHAPE-01)，不合者拋出為整批性錯誤，供insert、insertBulk與save共用
     * 註: 須先於補主鍵與其他檢核，令其結果與autoGenPk無關
     *
     * @ignore
     * @param {Array} data 輸入已複製之數據陣列
     * @returns {undefined} 無回傳
     */
    function assertRows(data) {
        let msg = chkRows(data)
        if (msg !== null) {
            throw ownErr(msg)
        }
    }


    /**
     * 於複製前之輸入上逐筆判定是否帶可呼叫之toBSON(bCv)與是否帶_id(bRid，自有、不可列舉或繼承皆算)，供procDoc拒收
     * 註: 須於複製前判定，因深拷貝只取可列舉者：不可列舉之_id與toBSON，與帶自訂標籤之列(複製為一般物件)之原型上者，於複本上看不出；複本另由procDoc再判定一次(檢查之值即使用之值)
     * 註: toBSON只取資料屬性之值，不執行存取器(R-OWNDATA-01)；_id只查有無、不讀值；查詢時拋錯者視為未帶，由其後之複製(不可讀)或複本上之判定處置，且只影響該筆
     * 註: 逐一讀取元素時拋錯者(輸入為不可讀)回傳空陣列，由其後之複製依不可讀處置
     *
     * @ignore
     * @param {Object|Array} data 輸入尚未複製之數據物件或陣列
     * @returns {Array} 回傳各筆之{ bCv, bRid }陣列
     */
    function getPres(data) {
        let ask = (fun) => {
            try {
                return fun()
            }
            catch (err) {
                return false
            }
        }
        try {
            return map(Array.isArray(data) ? data : [data], function(v) {
                return {
                    bCv: ask(() => typeof peek(v, 'toBSON') === 'function'),
                    bRid: ask(() => '_id' in v),
                }
            })
        }
        catch (err) {
            return []
        }
    }


    //getMsgRid, 第k筆帶_id而拒收之固定詞彙
    function getMsgRid(k) {
        return `invalid data: key is reserved at [data[${k}]._id]`
    }


    /**
     * 檢核單筆寫入數據，依序檢核主鍵值、整份數據之字串值與鍵名(含巢狀物件與陣列元素，不得含孤立代理字元)、資料頂層之鍵名(R-KEYNAME-01)
     * 註: 須作用於已複製且已補齊主鍵之數據，且其後只使用該份數據(檢查之值即使用之值)
     * 註: 頂層之鍵不得為_id：該欄為資料庫內部欄位，select等會去除，寫入與讀回即不一致；且standalone之補償動作以_id刪除本批已寫入者，由呼叫端給予時會刪到庫內既有之列。
     * 繼承者亦拒收，因只有自有之鍵會送出，讀得之值與寫入之值不同
     * 註: 頂層之鍵不得含點號或以$開頭：save之$set視點號為巢狀路徑而改寫他欄，insert則存成同名之欄；巢狀物件內之鍵為字面鍵，不在此限
     *
     * @ignore
     * @param {Object} v 輸入數據物件
     * @param {Number} k 輸入數據於陣列內之索引
     * @param {Boolean} bRid 輸入該筆於複製前是否帶_id布林值
     * @returns {String|null} 回傳null(合格)或錯誤訊息字串
     */
    function chkDoc(v, k, bRid) {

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

        //check, _id為資料庫內部欄位
        if (bRid === true || '_id' in v) {
            return getMsgRid(k)
        }

        //check, 頂層鍵名, 訊息為固定詞彙, 不寫出呼叫端之鍵名
        let keyBad = find(Object.keys(v), function(key) {
            return key.includes('.') || key.startsWith('$')
        })
        if (keyBad !== undefined) {
            let reason = keyBad.includes('.') ? 'key contains "."' : 'key starts with "$"'
            return `invalid data: ${reason} at [data[${k}].<invalid key>]`
        }

        return null
    }


    /**
     * 補齊主鍵並檢核單筆寫入數據，依序為是否帶可呼叫之toBSON(R-ROWOBJ-01)、補齊主鍵(procPk)、內容(chkDoc)
     * 註: 帶可呼叫之toBSON者(自有或繼承)，驅動存其回傳值，非本套件所檢核與補上id、_id之自有欄位，寫入之內容即未經檢核，失敗時亦無法以_id刪除本批已寫入者；沒有toBSON之類別實例照收
     *
     * @ignore
     * @param {Object} v 輸入已複製之單筆數據，須已確認為一列(assertRows)，補上主鍵時就地改寫
     * @param {Number} k 輸入數據於陣列內之索引
     * @param {Object} [pre={}] 輸入該筆於複製前之判定結果{ bCv, bRid }，由getPres產生，元素只於首次讀取時拋錯者沒有此結果
     * @returns {String|null} 回傳null(合格)或錯誤訊息字串
     */
    function procDoc(v, k, pre = {}) {

        //check, 複製前與複本皆不得帶可呼叫之toBSON
        if (pre.bCv || typeof v.toBSON === 'function') {
            return `invalid data: not an object at [data[${k}]]`
        }

        procPk(v, k)
        return chkDoc(v, k, pre.bRid)
    }


    /**
     * 補齊並檢核整批寫入數據，任一筆不合格即往外拋，以索引最小之不合格筆為準
     * 註: 須於建立MongoClient與任何寫入之前一次完成，令整批性錯誤時同批之有效筆數亦不會被寫入；各元素須先皆為一列(assertRows)
     *
     * @ignore
     * @param {Array} data 輸入已複製之數據陣列，補上主鍵時就地改寫
     * @param {Array} pres 輸入各筆於複製前之判定結果陣列，由getPres產生
     * @returns {undefined} 無回傳
     */
    function procDocs(data, pres) {
        assertRows(data)
        each(data, function(v, k) {
            let msg = procDoc(v, k, pres[k])
            if (msg !== null) {
                throw ownErr(msg)
            }
        })
    }


    /**
     * 於送出前為各筆補上_id(資料庫內部欄位，呼叫端不得給予，R-KEYNAME-01)，供insert與insertBulk共用
     * 註: 不得交由驅動補上：連線字串帶forceServerObjectId=true時驅動不補而由伺服器產生，本套件即無從得知本批之_id，失敗後不能刪除已寫入者(R-ATOMIC-01)；
     * 驅動於送出前即失敗者(如單筆過大)亦可能只補了一部分
     * 註: 寫入(含補償刪除)結束後須以delRids移除，令事件內之數據不含內部欄位
     * 註: 以defineProperty定義而不以賦值，理由同setPk：原型上有setter或原型為Proxy者，賦值可能不報錯而未寫入
     *
     * @ignore
     * @param {Array} data 輸入已檢核之數據陣列，就地改寫
     * @returns {undefined} 無回傳
     */
    function setRids(data) {
        each(data, function(v) {
            Object.defineProperty(v, '_id', { value: new mongodb.ObjectId(), writable: true, enumerable: true, configurable: true })
        })
    }


    //delRids, 移除setRids所加之_id: 事件之data不含資料庫內部欄位, 可原樣交給save、insert(R-EVRES-01); 成功與失敗皆須執行, 且須於補償刪除之後
    function delRids(data) {
        each(data, function(v) {
            delete v._id
        })
    }


    /**
     * 將驅動錯誤內各逐筆錯誤之索引由送出位置換回輸入陣列之位置(R-ATOMIC-01)，因同批重複id與已存在者不送出而兩者不同
     * 註: 驅動之逐筆錯誤(WriteError)之index為其err.index之存取器，故改寫err.index；索引無效或無對應者不動。改寫失敗(外來錯誤為凍結等)不影響其後之清除與拋出
     *
     * @ignore
     * @param {*} err 輸入寫入時之錯誤，就地改寫
     * @param {Array} pos 輸入各筆送出者於輸入陣列內之位置
     * @returns {undefined} 無回傳
     */
    function setErrIdx(err, pos) {
        try {
            each(get(err, 'writeErrors', []), function(v) {
                let o = iseobj(get(v, 'err')) ? v.err : v
                if (iseint(o.index, { use: 'index' }) && pos[o.index] !== undefined) {
                    o.index = pos[o.index]
                }
            })
        }
        catch (e) {}
    }


    /**
     * 判定錯誤是否為指定唯一索引之重複鍵錯誤(11000)
     * 註: 伺服器之逐筆寫入錯誤經驅動後不帶索引之鍵，只能由訊息判定；訊息之資料表名稱與索引名稱在使用者資料之前，故只比對開頭，不受資料內容影響
     *
     * @ignore
     * @param {Object} err 輸入逐筆寫入錯誤，或驅動之錯誤物件(伺服器之訊息在errorResponse內)
     * @param {String} ns 輸入資料庫與資料表名稱字串，如worm.test
     * @param {String} idx 輸入索引名稱字串，如id_1
     * @returns {Boolean} 回傳是否為該索引之重複鍵錯誤布林值
     */
    function isDupIdx(err, ns, idx) {
        let msg = get(err, 'errmsg', get(err, 'err.errmsg', get(err, 'errorResponse.errmsg')))
        return isDupCode(err) && isstr(msg) && msg.startsWith(`E11000 duplicate key error collection: ${ns} index: ${idx} `)
    }


    //isDupCode, 單一錯誤是否為重複鍵錯誤, 不分辨索引
    function isDupCode(err) {
        return get(err, 'code', get(err, 'err.code')) === 11000
    }


    /**
     * 判定是否為唯一索引重複鍵錯誤(11000)而不分辨索引，僅供save決定是否重試
     * 註: 不得改為只認主鍵索引，併發upsert時兩個唯一索引可能同時衝突而伺服器只回報其一，不重試會誤報失敗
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
     * 註: 索引名稱恆為id_1(MongoDB之預設名稱)，isDupIdx以此分辨主鍵與其他唯一欄位之衝突；既有同鍵而異名之索引者，建立即失敗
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
     * 依主鍵清單查詢已存在者，供insert分辨已存在而略過者
     * 註: 明定讀取primary：次要節點可能尚未複製到最新資料，且交易內不得讀取其他節點(連線字串帶readPreference時驅動即拋錯)
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @param {Array} ids 輸入主鍵值字串陣列
     * @param {Object} [opt={}] 輸入另加之查詢設定物件，如交易之session
     * @returns {Promise} 回傳Promise，resolve回傳已存在主鍵值之Set，reject回傳錯誤訊息
     */
    async function getExistIds(collection, ids, opt = {}) {
        let r = new Set()
        for (let c of chunk(ids, nChunk)) {
            let ltdt = await collection.find({ id: { $in: c } }, { projection: { _id: 0, id: 1 }, readPreference: 'primary', ...opt }).toArray()
            each(ltdt, function(v) {
                r.add(v.id)
            })
        }
        return r
    }


    /**
     * 無交易可用時清除本批已寫入者，再拋出原錯誤(R-ATOMIC-01)
     * 註: 清除失敗者本批可能有殘留，改拋固定詞彙can not undo partial insert, some data may remain，原錯誤(已遮除憑證)置於cause，清除之錯誤交診斷輸出；
     * cause為驅動之原錯誤，其訊息可能含資料值，不得原樣回給遠端
     * 註: 伺服器於清除之後才完成先前逾時或斷線之寫入者仍會殘留，行程中途終止者亦同，皆為無交易可用之固有限制
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {*} errIns 輸入寫入時之原錯誤
     * @param {Function} undo 輸入清除函數，回傳Promise
     * @returns {Promise} 回傳Promise，恆為reject
     */
    async function undoAndThrow(mode, errIns, undo) {
        try {
            await undo()
        }
        catch (err) {
            diag('undo partial insert failed', { mode, ...diag.brief(err) }, () => err, 'log')
            throw ownErr('can not undo partial insert, some data may remain', outErr(errIns))
        }
        throw errIns
    }


    /**
     * 刪除本批已寫入之列後拋出原錯誤，供insert與insertBulk於無交易可用之standalone使用
     * 註: 以_id刪除，其於送出前在用戶端產生(呼叫端不得給予，R-KEYNAME-01)，與既有數據之_id必不相同，故縱使該筆之id已存在亦不會誤刪既有數據；
     * 刪除未寫入者為無操作，故不須精確得知哪幾筆已寫入
     * 註: 無_id之列須先濾除，因undefined會被序列化成null而誤刪_id為null之列；各列之_id已由setRids補上，此處為防護
     *
     * @ignore
     * @param {String} mode 輸入操作別字串
     * @param {Object} collection 輸入資料表物件
     * @param {Array} rows 輸入本批數據陣列
     * @param {*} errIns 輸入寫入時之原錯誤
     * @returns {Promise} 回傳Promise，恆為reject
     */
    function undoRows(mode, collection, rows, errIns) {
        let ids = filter(map(rows, '_id'), function(v) {
            return v !== undefined && v !== null
        })
        return undoAndThrow(mode, errIns, async function() {
            for (let c of chunk(ids, nChunk)) {
                await collection.deleteMany({ _id: { $in: c } })
            }
        })
    }


    /**
     * 使用GridFS，依files_id刪除檔案，先files後chunks(與驅動之bucket.delete同序，中途失敗者檔案已不可見，只餘不影響讀取之chunks)
     * 註: 他方已先刪除者視為未命中，不視為錯誤
     *
     * @ignore
     * @param {Object} database 輸入資料庫物件
     * @param {Array} fids 輸入files_id陣列
     * @returns {Promise} 回傳Promise，resolve回傳實際刪除之檔案筆數，reject回傳錯誤訊息
     */
    async function delFiles(database, fids) {
        let nDeleted = 0
        for (let c of chunk(fids, nChunk)) {
            let r = await database.collection(`${cl}.files`).deleteMany({ _id: { $in: c } })
            await database.collection(`${cl}.chunks`).deleteMany({ files_id: { $in: c } })
            nDeleted += get(r, 'deletedCount', 0)
        }
        return nDeleted
    }


    /**
     * 使用GridFS，寫入單一檔案
     * 註: 每次只交給驅動一塊(大小同chunkSizeBytes)，令同時送出之chunk至多一個：一次交付整個檔案時驅動會同時送出全部chunk，
     * 其一失敗而拋錯時其餘仍在寫入，隨後之清除即可能漏掉較晚寫入者
     * 註: buf為u8a同一塊記憶體之檢視，不另複製整份(R-GFSBYTES-01)，故完成前不得改動其內容
     *
     * @ignore
     * @param {Object} bucket 輸入GridFSBucket物件
     * @param {Number} chunkSizeBytes 輸入每塊位元組數
     * @param {Object} fid 輸入files_id
     * @param {String} id 輸入id字串
     * @param {Uint8Array} u8a 輸入數據Uint8Array
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    function _writeGfs(bucket, chunkSizeBytes, fid, id, u8a) {

        //pm
        let pm = genPm()

        //ws
        let ws = bucket.openUploadStreamWithId(fid, id)

        //stream
        let sm = new stream.Readable()
        sm._read = () => {}
        let buf = Buffer.from(u8a.buffer, u8a.byteOffset, u8a.byteLength)
        for (let i = 0; i < buf.length; i += chunkSizeBytes) {
            sm.push(buf.subarray(i, i + chunkSizeBytes))
        }
        sm.push(null)
        sm.pipe(ws) //pipe是接bucket的Writable, 所以會監聽finish
            .on('error', function(err) {
                pm.reject(err)
            })
            .on('finish', function() {
                pm.resolve()
            })

        return pm
    }


    /**
     * 使用GridFS，上傳單筆數據
     * 註: 已存在同一id時MongoDB以重複鍵錯誤拒絕，惟chunks於files文件之前即已寫入，
     * 故須以files_id清除該次所遺留之chunks，避免累積孤兒數據
     *
     * @ignore
     * @param {Object} database 輸入資料庫物件
     * @param {Object} bucket 輸入GridFSBucket物件
     * @param {Number} chunkSizeBytes 輸入每塊位元組數
     * @param {Object} fid 輸入files_id
     * @param {String} id 輸入id字串
     * @param {Uint8Array} u8a 輸入數據Uint8Array
     * @returns {Promise} 回傳Promise，resolve回傳本次是否已插入布林值，reject回傳錯誤訊息
     */
    async function _uploadGfs(database, bucket, chunkSizeBytes, fid, id, u8a) {
        try {
            await _writeGfs(bucket, chunkSizeBytes, fid, id, u8a)
            return true
        }
        catch (err) {

            //bExist, 已存在同一id而跳過者屬正常結果; 其他唯一索引之衝突者以id查證, 查證失敗者視為不存在(從嚴)
            let bExist = isDupIdx(err, `${db}.${cl}.files`, 'filename_1')
            if (!bExist && isDupCode(err)) {
                bExist = await database.collection(`${cl}.files`).findOne({ filename: id }, { projection: { _id: 1 }, readPreference: 'primary' })
                    .then((v) => iseobj(v))
                    .catch(() => false)
            }
            if (!bExist) {
                throw err
            }

        }

        //清除本次所遺留之孤兒chunks
        await delFiles(database, [fid])

        return false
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
                await closeClient(client, 'select')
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
                await closeClient(client, 'selectByPk')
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
     * 以交易達成insert之全有全無，供replica set或分片叢集使用
     * 註: 交易內撞鍵會使整個交易作廢，故先查出已存在者，只送不存在者
     * 註: 查詢後才被他方插入同一id者，伺服器回可重試之衝突而由withTransaction重跑；若回重複鍵錯誤則以新交易整段再跑1次，
     * 仍為重複鍵錯誤者即為其他唯一欄位之衝突而拋出，不須分辨索引
     *
     * @ignore
     * @param {Object} client 輸入MongoClient物件
     * @param {Object} collection 輸入資料表物件
     * @param {Array} rows 輸入數據陣列，主鍵不重複
     * @param {Array} ks 輸入各筆於輸入陣列內之位置
     * @returns {Promise} 回傳Promise，resolve回傳{ oks, nInserted }，oks為各筆是否已插入之布林值陣列，reject回傳錯誤訊息
     */
    async function _insertByTx(client, collection, rows, ks) {
        for (let i = 0; ; i++) {

            //session
            let session = client.startSession()

            try {
                return await session.withTransaction(async () => {
                    let ids = await getExistIds(collection, map(rows, 'id'), { session })
                    let oks = map(rows, (v) => !ids.has(v.id))
                    let news = filter(rows, (v, k) => oks[k])
                    if (size(news) > 0) {
                        try {
                            await collection.insertMany(news, { session, ordered: true, ignoreUndefined: true })
                        }
                        catch (err) {
                            setErrIdx(err, filter(ks, (v, k) => oks[k]))
                            throw err
                        }
                    }
                    return { oks, nInserted: size(news) }
                })
            }
            catch (err) {
                if (i === 0 && isDupCode(err)) {
                    continue
                }
                throw err
            }
            finally {
                await session.endSession()
            }

        }
    }


    /**
     * 以補償動作達成insert之全有全無，供standalone使用；單筆者寫入本即全有全無，不論部署皆走此路且不做補償
     * 註: 逐筆錯誤全屬[主鍵已存在]者為略過，其餘為失敗：清除本批已寫入者後拋出
     * 註: 重送同一列時主鍵與其他唯一欄位皆衝突，伺服器只回報先檢查到之索引，故其他唯一欄位之衝突須再以主鍵查證，
     * 已存在即略過，不存在才是失敗；查證失敗者視為不存在(從嚴)
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @param {Array} rows 輸入數據陣列，主鍵不重複
     * @param {Array} ks 輸入各筆於輸入陣列內之位置
     * @returns {Promise} 回傳Promise，resolve回傳{ oks, nInserted }，oks為各筆是否已插入之布林值陣列，reject回傳錯誤訊息
     */
    async function _insertByUndo(collection, rows, ks) {

        //insertMany, ordered:false令已存在id者跳過而不中斷整批插入
        let errIns = null
        try {
            let r = await collection.insertMany(rows, { ordered: false, ignoreUndefined: true })

            //acknowledged, 為false者(連線字串帶w=0)伺服器不回覆而不知寫入與否, 各筆與合計皆記為未插入
            return { oks: map(rows, () => r.acknowledged !== false), nInserted: r.insertedCount }
        }
        catch (err) {
            errIns = err
        }

        //errs, 逐筆錯誤, k為該筆於rows內之索引: 須為有效陣列索引(wsemi之iseint, use為index, 即0~4294967294之整數, 0有效; 小數、負數、Infinity、超出範圍者為null),
        //用轉換後之整數值(整數字串形式如' 1 '、'1.0'依其整數值, R-INSERTIDX-01)
        let errs = map(get(errIns, 'writeErrors', []), function(v) {
            let k = get(v, 'index', get(v, 'err.index'))
            return {
                err: v,
                k: iseint(k, { use: 'index' }) ? Number(k) : null,
                bExist: isDupIdx(v, `${db}.${cl}`, 'id_1'),
            }
        })

        //以主鍵查證其他唯一欄位之衝突, 索引無效者無從查證而依失敗處理
        let chks = filter(errs, (v) => !v.bExist && isDupCode(v.err) && iseobj(rows[v.k]))
        if (size(chks) > 0) {
            let ids = await getExistIds(collection, map(chks, (v) => rows[v.k].id)).catch(() => new Set())
            each(chks, function(v) {
                v.bExist = ids.has(rows[v.k].id)
            })
        }

        //errBad, 第1筆真正失敗者
        let errBad = find(errs, (v) => !v.bExist)

        //check, 逐筆錯誤全屬主鍵已存在者為略過; 逐筆錯誤為空(網路中斷、逾時等)者不知寫入與否, 一律視為失敗
        if (size(errs) > 0 && errBad === undefined) {
            let kpSkip = {}
            each(errs, function(v) {
                if (v.k !== null) {
                    kpSkip[v.k] = true
                }
            })
            return { oks: map(rows, (v, k) => kpSkip[k] !== true), nInserted: get(errIns, 'result.insertedCount', 0) }
        }

        //message, code, 驅動取第1筆逐筆錯誤者, 若其為略過者則換成真正失敗者; 伺服器未給文字者用驅動之同一固定文字
        if (errBad !== undefined && errBad !== errs[0]) {
            let msg = get(errBad.err, 'errmsg', get(errBad.err, 'err.errmsg'))
            errIns.message = isestr(msg) ? msg : 'write operation failed'
            errIns.code = get(errBad.err, 'code', get(errBad.err, 'err.code'))
        }

        //setErrIdx, 以上皆以送出位置取列, 故於此才換回輸入位置
        setErrIdx(errIns, ks)

        //check, 單筆之寫入本即全有全無(斷線或逾時者寫入與否不明), 不做補償
        if (size(rows) === 1) {
            throw errIns
        }

        return undoRows('insert', collection, rows, errIns)
    }


    /**
     * 插入數據，僅於id不存在時寫入，已存在者跳過且不覆寫
     * 由MongoDB於唯一索引上原子完成[檢查id未存在]與[寫入]，併發時同一id僅有一次成功
     * 註: 全有全無(R-ATOMIC-01)：可略過者只有主鍵已存在者，其餘任何失敗(其他唯一欄位衝突、驗證失敗、斷線、逾時等)皆整批reject且本批不寫入任何一筆，錯誤為第1筆真正失敗者之訊息與code，writeErrors內各筆之err.index為輸入陣列之位置；
     * 2筆以上於replica set或分片叢集以交易達成，於standalone以補償動作(刪除本批已寫入者)達成；補償亦失敗者reject之訊息為can not undo partial insert, some data may remain，
     * 原錯誤置於cause，其訊息可能含資料值，不得原樣回給遠端；此錯誤沒有code，逾時與否看cause.code。斷線或逾時者之限制詳見README
     * 註: 陣列內有不是物件之元素(null、數字、字串、陣列、函數、Date、Map等)者，於連線與寫入之前整批reject，訊息為invalid data[k]: must be an object(R-ROWSHAPE-01)；
     * 該筆帶可呼叫之toBSON(自有或繼承)者亦整批reject，訊息為invalid data: not an object at [data[k]](R-ROWOBJ-01)
     * 註: 只存自有可列舉之欄位，原型上之存取器不執行(R-OWNDATA-01)；無效之Date(含巢狀物件與陣列元素內者)存為null(R-BADDATE-01)
     * 註: 資料頂層之鍵為_id(含繼承、不可列舉者)、含點號、以$開頭者(R-KEYNAME-01)，於連線與寫入之前整批reject，
     * 訊息為invalid data: key is reserved at [data[k]._id]、invalid data: key contains "." at [data[k].<invalid key>]或invalid data: key starts with "$" at [data[k].<invalid key>]；巢狀物件內之鍵不限
     * 註: 陣列之每個元素各為一列：同一物件於一批內出現多次而未帶id者各自補主鍵(R-ROWUNIT-01)；[{}]為一列沒有主鍵之資料，autoGenPk為true補主鍵後寫入，為false整批reject(R-EMPTYROW-01)
     * 註: 值為undefined之欄視為未給，不存入該鍵(R-UNDEF-01)，讀回之列沒有該鍵；巢狀物件與Map內者同，陣列內之undefined存為null以保留位置；須存null者給null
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
     * @param {Boolean} [option.returnList=false] 輸入是否改回逐筆結果陣列，預設為false，可讀而非布林值(含Boolean包裝物件)忽略並用預設，讀取即拋錯者整批reject。為true時回傳與輸入等長且保序之陣列，各元素為{ n, nInserted, ok }，已插入者nInserted為1、已存在而跳過者為0；連線字串帶w=0者不知寫入與否，恆為0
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
        if (!hasRows(data)) {

            //check, 判斷函數回false之分支內才探針: 不可讀者(已撤銷之Proxy、Symbol.toStringTag或陷阱拋錯等)整批reject, 可讀而型別不符者視為無數據(既有)
            if (isUnreadableData(data)) {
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
        let pres = getPres(data)
        data = cloneData(data, true)
        if (data === null) {
            return rejectUnreadable('insert', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成, 令整批性錯誤時同批之有效筆數亦不會被寫入
            procDocs(data, pres)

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

            //_id
            setRids(data)

            //rows, 同批重複id者只送首筆, ks為各筆於輸入內之位置
            let ids = new Set()
            let rows = []
            let ks = []
            each(data, function(v, k) {
                if (!ids.has(v.id)) {
                    ids.add(v.id)
                    rows.push(v)
                    ks.push(k)
                }
            })

            //r, 2筆以上且有交易可用者一律採用交易
            let r = null
            try {
                if (size(rows) > 1 && await canUseTx(client)) {
                    r = await _insertByTx(client, collection, rows, ks)
                }
                else {
                    r = await _insertByUndo(collection, rows, ks)
                }
            }
            finally {
                delRids(data)
            }

            //res
            if (returnList) {

                //kpIns, 已插入者於輸入內之位置
                let kpIns = {}
                each(r.oks, function(b, j) {
                    kpIns[ks[j]] = b
                })

                //res, 與輸入等長且保序, 各元素之n恆為1、ok恆為1,
                //因insert之任何錯誤皆屬整批性錯誤而reject, 逐筆元素不出現ok為0與err
                res = map(data, function(v, k) {
                    return {
                        n: 1,
                        nInserted: kpIns[k] === true ? 1 : 0,
                        ok: 1,
                    }
                })

            }
            else {

                //res, 全數已存在而nInserted為0屬正常結果, 不視為錯誤
                res = {
                    n: nAll,
                    nInserted: r.nInserted,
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
                await closeClient(client, 'insert')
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
                await collection.insertMany(data, { session, ordered: true, ignoreUndefined: true })
            })

        }
        finally {
            await session.endSession()
        }

    }


    /**
     * 以補償動作達成insertBulk之全有全無，供無交易可用之standalone使用
     * 註: 行程若於補償途中中止(斷電、強制終止)，已寫入之部份可能殘留，此為無交易可用之固有限制，餘見undoRows
     *
     * @ignore
     * @param {Object} collection 輸入資料表物件
     * @param {Array} data 輸入數據陣列
     * @returns {Promise} 回傳Promise，resolve回傳undefined，reject回傳錯誤訊息
     */
    async function _insertBulkByCompensate(collection, data) {
        try {
            await collection.insertMany(data, { ordered: false, ignoreUndefined: true })
        }
        catch (err) {
            return undoRows('insertBulk', collection, data, err)
        }
    }


    /**
     * 批次插入數據，全批視為一個單位：全部插入成功，或一筆都不寫入
     * 任一筆之id已存在(含同批含重複id)即以reject拋出整批性錯誤，且不寫入任何一筆
     * 註: 本函數非insert之加速版，兩者衝突政策不同——insert跳過已存在者而整批ok為1，
     * 本函數則整批reject；需要逐筆處置者改用insert
     * 註: n為輸入筆數，nInserted於成功時恆等於n；不提供逐筆結果，故不出現ok為0與err
     * 註: 同一物件於一批內出現多次、[{}]、值為undefined之欄，處置皆同insert；同一物件帶有id而出現多次者為同批重複主鍵，整批reject
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶，
     * autoGenPk為true補新主鍵(自有可列舉之資料屬性，遮蔽原型上之值)，為false照既有之未帶處置(invalid data[k].id, autoGenPk is false)；不得以繼承值寫入無id欄之列、跳過或撞鍵
     * 註: 主鍵id含孤立代理字元或NUL，或資料之字串值、鍵名(含巢狀)含孤立代理字元者，於連線與寫入之前整批reject且同批皆不寫入，訊息格式同insert
     * 註: data為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次)，可讀而型別不符者視為無數據(同insert)；
     * 資料內部之巢狀不可讀值(深拷貝處拋錯者)走同一通道(同insert)
     * 註: 全有全無之達成方式依部署而異——具replica set或分片叢集者以交易包覆，
     * standalone無交易可用而以補償動作達成，補償亦失敗者reject之訊息為can not undo partial insert, some data may remain，原錯誤置於cause(其訊息可能含資料值，不得原樣回給遠端)，此錯誤沒有code，逾時與否看cause.code，限制詳見README
     * 註: 陣列內有不是物件之元素、該筆帶可呼叫之toBSON，或資料頂層之鍵為_id、含點號、以$開頭者，整批reject且不連線(同insert)
     * 註: 只存自有可列舉之欄位，無效之Date存為null(同insert)
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @returns {Promise} 回傳Promise，resolve回傳插入結果，reject回傳錯誤訊息
     */
    async function insertBulk(data) {
        let isErr = false

        //check
        if (!hasRows(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadableData(data)) {
                return rejectUnreadable('insertBulk', 'data')
            }

            return {
                n: 0,
                nInserted: 0,
                ok: 1,
            }
        }

        //cloneDeep, 複製階段失敗者與頂層不可讀同一通道(同insert)
        let pres = getPres(data)
        data = cloneData(data, true)
        if (data === null) {
            return rejectUnreadable('insertBulk', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成
            procDocs(data, pres)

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

            //_id
            setRids(data)

            //check, 有交易可用者一律優先採用交易, 其回滾即為全有全無之保證
            try {
                if (await canUseTx(client)) {
                    await _insertBulkByTx(client, collection, data)
                }
                else {
                    await _insertBulkByCompensate(collection, data)
                }
            }
            finally {
                delRids(data)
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
                await closeClient(client, 'insertBulk')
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
                //併發時不會有兩方各自讀到查無數據再各自插入而產生重複id, 亦不會有讀改寫之遺失更新;
                //ignoreUndefined, 值為undefined之鍵(含巢狀物件內者)不送出而視為未給(R-UNDEF-01), 驅動預設為false而序列化為null, 會把庫內之值改寫為null;
                //須於此明定, 因連線字串亦可設定; $set恆含id, 故其餘欄皆未給時亦不為空
                let r = await collection.updateOne({ id: v.id }, { $set: v }, {
                    upsert: autoInsert,
                    ignoreUndefined: true,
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
     * 註: 值為undefined之欄視為未給(R-UNDEF-01)：保留庫內之值，不寫成null、不參與比對，新增之列亦沒有該鍵；須清空欄位者給null。
     * 巢狀物件內值為undefined之鍵不存入，惟巢狀物件一律整個取代，故庫內同名之巢狀鍵不保留；陣列內之undefined存為null以保留位置
     * 註: 同批內同一id出現多次者依輸入次序逐筆套用，以最後一筆為準，較後者未給之欄保留較前者所寫之值，較後者與較前者寫入後之內容相同時nModified為0
     * 註: 同一物件於一批內出現多次而未帶id者，各自補主鍵而為多列(同insert)
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(該筆以ok為0並附err: invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未帶，autoGenPk為true補新主鍵(自有可列舉之資料屬性)，為false整批reject(invalid data[k].id, autoGenPk is false)；
     * 不得以繼承值為查詢條件覆寫或新增同值之列
     * 註: 主鍵id含孤立代理字元或NUL，或資料之字串值、鍵名(含巢狀)含孤立代理字元者，該筆以ok為0並附err(invalid id: …或invalid data: …，不回顯值)回報，
     * 不送往伺服器，每筆一次error事件，同批其他筆照常；同批皆不合格時不連線
     * 註: 陣列內有不是物件之元素(null、數字、字串、陣列、函數、Date、Map等)者整批reject且不寫入任何一筆，訊息為invalid data[k]: must be an object(R-ROWSHAPE-01)
     * 註: 只存自有可列舉之欄位，無效之Date存為null(同insert)
     * 註: 該筆帶可呼叫之toBSON，或資料頂層之鍵為_id(含繼承、不可列舉者)、含點號、以$開頭者亦以該筆ok為0回報(訊息同insert)；更新巢狀欄位須給整個物件，不得以點號鍵指定路徑
     * 註: 逾時者該筆ok為0而寫入與否不明，伺服器可能仍會完成；以同一輸入重試結果相同
     * 註: data(資料容器)、option與option.autoInsert為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value、invalid option: must be a readable value、invalid option.autoInsert: must be a readable value)，
     * error事件於reject前恰發一次(數據參數為null)；可讀而型別不符之data視為無數據(回傳空陣列)，可讀而非布林值之option.autoInsert忽略並用預設true；
     * 無數據者(含空陣列)仍檢核option與option.autoInsert，不可讀者同樣整批reject(R-EMPTYOPT-01)；
     * 資料內部之巢狀不可讀值(深拷貝處拋錯者)走同一通道，訊息為invalid data: must be a readable value(讀取順序同修改前：save先複製data再讀option，與insert先讀option再複製data相反)
     *
     * @memberOf WOrmMongodb
     * @param {Object|Array} data 輸入數據物件或陣列
     * @param {Object} [option={}] 輸入設定物件，預設為{}
     * @param {boolean} [option.autoInsert=true] 輸入是否於儲存時發現原本無數據，則自動改以插入處理，預設為true；只有false關閉，可讀而非布林值者(null、0、空字串、'false'等)忽略並用預設，讀取即拋錯者整批reject
     * @returns {Promise} 回傳Promise，resolve回傳與輸入等長之儲存結果陣列，reject回傳錯誤訊息
     */
    async function save(data, option = {}) {
        let isErr = false

        //bRows, 無數據者須待option檢核後才回傳, 令空批與有數據時對option之檢核相同(R-EMPTYOPT-01)
        let bRows = hasRows(data)

        //check, 判斷函數回false之分支內才探針(同insert)
        if (!bRows && isUnreadableData(data)) {
            return rejectUnreadable('save', 'data')
        }

        //cloneDeep, 複製階段失敗者與頂層不可讀同一通道(同insert); 無數據者不使用data, 不須複製
        let pres = []
        if (bRows) {
            pres = getPres(data)
            data = cloneData(data, true)
            if (data === null) {
                return rejectUnreadable('save', 'data')
            }
        }

        //autoInsert, option或option.autoInsert讀取即拋錯(已撤銷之Proxy、陷阱或存取器拋錯)者整批reject固定詞彙, 先於連線與任何寫入
        let autoInsert = true
        try {
            autoInsert = get(option, 'autoInsert', true)
        }
        catch (err) {
            return rejectUnreadable('save', chkReadable(option) !== '' ? 'option' : 'option.autoInsert')
        }

        if (!isbol(autoInsert)) {

            //check, 判斷函數回false之分支內才探針: 不可讀者reject, 可讀而非布林值(含null、Boolean包裝物件)依K3取預設(同insert之returnList)
            if (chkReadable(autoInsert) !== '') {
                return rejectUnreadable('save', 'option.autoInsert')
            }

            autoInsert = true
        }

        //check
        if (!bRows) {
            return []
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check id與data, 須先於建立client與任何寫入且於已複製之數據上一次完成;
            //有不是物件之元素與未帶id(autoGenPk為false)屬整批性錯誤而往外拋, 給了而不合格(含非字串)之主鍵或資料不合格者僅該筆失敗(msgBads[k]), 同批其他筆照常
            assertRows(data)
            let msgBads = {}
            each(data, function(v, k) {
                let msg = procDoc(v, k, pres[k])
                if (msg !== null) {
                    msgBads[k] = msg
                }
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
                await closeClient(client, 'save')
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
     * 判斷本筆是否真的被刪除一律以nDeleted為準；[{}]為一筆未帶id之資料，亦依此回報(R-EMPTYROW-01)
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
        if (!hasRows(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadableData(data)) {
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

            //ids與msgBads, del不補值, 於已複製之數據上僅取一次id並檢核, 須先於建立client與任何刪除, 其後一律使用此處之id(檢查之值即使用之值);
            //未帶有效id者視為本筆無法處理; 主鍵只認自有可列舉之屬性(R-PKOWN-01): 繼承者視為未給(getDelPk回undefined), 不得以原型上之值刪除庫內同值之列;
            //不是物件之元素亦為未給, 其上另掛之id不採用(R-ROWSHAPE-01)
            let ids = map(data, function(v) {
                return isRow(v) ? getDelPk(v) : undefined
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
                await closeClient(client, 'del')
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
                await closeClient(client, 'delAll')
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
     * 註: [{}]為一筆沒有主鍵之資料，不視為無數據，因沒有u8a(autoGenPk為false時先因沒有id)而整批reject(R-EMPTYROW-01)
     * 註: 任一檔失敗(id已存在除外)即整批reject，並刪除本批先前已寫入之檔案與chunks(R-ATOMIC-01；驅動之GridFS寫入不支援交易，故不論部署皆以刪除達成)；
     * 刪除亦失敗者reject之訊息為can not undo partial insert, some data may remain，原錯誤置於cause(其訊息可能含資料值，不得原樣回給遠端)，此錯誤沒有code，逾時與否看cause.code
     * 註: opt.autoGenPk為true(預設)時未帶id(undefined、null或空字串)者自動產生，為false時未帶id即reject且同批皆不寫入；
     * 給了id而非字串(數字、布林、物件、陣列、String包裝物件、Symbol、BigInt等)者不補值、不替換，依主鍵檢核拒絕(invalid id: not a string at [data[k].id]，不回顯值)，不隨autoGenPk改變
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，如Object.create({ id })、類別原型上之getter、frozen原型，不論繼承值之型別)或自有不可列舉者視為未帶，
     * autoGenPk為true補新主鍵(自有可列舉之資料屬性，遮蔽原型上之值)，為false照既有之未帶處置(invalid data[k].id, autoGenPk is false)；不得以繼承值寫入無id欄之列、跳過或撞鍵
     * 註: 主鍵id含孤立代理字元或NUL者於連線與寫入之前整批reject且同批皆不寫入(訊息invalid id: 原因 at [data[k].id]，不回顯值)；
     * 本函數僅寫入id(檔名)與u8a(位元組)，其餘欄位不寫入故不檢核
     * 註: data(資料容器)為讀取即拋錯(不可讀)者於連線之前整批reject(invalid data: must be a readable value，error事件恰一次)，可讀而型別不符者視為無數據；
     * u8a不可讀者(值為已撤銷之Proxy、內容不能讀取之Uint8Array等)訊息為invalid data[k].u8a: must be a readable value，可讀而非Uint8Array者為invalid data[k].u8a；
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
        if (!hasRows(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadableData(data)) {
                return rejectUnreadable('insertGfs', 'data')
            }

            return {
                n: 0,
                nInserted: 0,
                ok: 1,
            }
        }

        //check, 有欄位之列hasRows不讀其標籤, 另行判定(insert等於複製時判定)
        if (isUnreadableTag(data)) {
            return rejectUnreadable('insertGfs', 'data')
        }

        //client
        let client = null

        //res
        let res = null
        try {

            //check
            if (!Array.isArray(data)) {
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
            //探針置於判斷失敗之分支內才執行(有效輸入不多讀): id僅探針給了而非字串者(未帶id者由procPk處理), u8a僅探針非Uint8Array者; Uint8Array而內容不能讀取者(緩衝區已分離, 或縮小至容不下該檢視)亦為不可讀, 不得存成空檔;
            //isu8arr之判定結果記於u8aOks, 其後逐筆檢核沿用(不重判; wsemi 1.9.79起isu8arr以內部槽判定, 不讀u8a之Symbol.toStringTag)
            let u8aOks = []
            each(rows, function(v, k) {
                let id = v.id
                if (id !== undefined && id !== null && !isstr(id) && isUnreadable(id)) {
                    throw mkReadErr('data')
                }
                u8aOks[k] = isu8arr(v.u8a)
                if (u8aOks[k] ? isUnreadableBytes(v.u8a) : chkReadable(v.u8a) !== '') {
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
            let chunkSizeBytes = 10 * 1024 * 1024 //10mb
            let bucket = new mongodb.GridFSBucket(database, {
                chunkSizeBytes,
                bucketName: cl
            })

            //ensureIndexGfs
            await ensureIndexGfs(database)

            //nAll, n之基準為輸入筆數
            let nAll = size(data)

            //上傳, 逐筆序列處理以免大量二進位數據同時佔用記憶體;
            //fids, 各檔之files_id須於上傳前記下, 任一檔失敗時據以刪除本批全部(含失敗該檔已寫入之chunks); 皆為本次產生, 不會刪到既有之檔案
            let nInserted = 0
            let fids = []
            try {
                await pmSeries(data, async(v) => {
                    let fid = new mongodb.ObjectId()
                    fids.push(fid)
                    let inserted = await _uploadGfs(database, bucket, chunkSizeBytes, fid, v.id, v.u8a)
                    if (inserted) {
                        nInserted++
                    }
                })
            }
            catch (err) {
                await undoAndThrow('insertGfs', err, () => delFiles(database, fids))
            }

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
                await closeClient(client, 'insertGfs')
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

            //chunks, 收集各塊, 結束時才合併一次, 令複製量與檔案大小成正比(R-GFSBYTES-01)
            let chunks = []

            //stream
            let sm = bucket.openDownloadStreamByName(id)
            sm.on('data', function (c) {
                chunks.push(c)
            })
            sm.on('error', function (err) {

                //reject
                pm.reject(err)

            })
            sm.on('end', function () {

                //u8a
                let u8a = new Uint8Array(sumBy(chunks, 'length'))
                let i = 0
                each(chunks, function(c) {
                    u8a.set(c, i)
                    i += c.length
                })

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
                await closeClient(client, 'selectByPkGfs')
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
     * 判斷本筆是否真的被刪除一律以nDeleted為準；[{}]為一筆未帶id之資料，亦依此回報(R-EMPTYROW-01)；他方已先刪除同一檔案者為未命中(n與nDeleted為0、ok為1)，與del一致
     * 註: 主鍵只認自有可列舉之資料屬性(R-PKOWN-01)：id為繼承(原型鏈上，不論繼承值之型別)或自有不可列舉者視為未給主鍵(該筆ok為0，invalid id: not a string at [data[k].id])，
     * 不得以原型上之值刪除庫內同值之檔案；判定時不執行原型上之存取器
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
        if (!hasRows(data)) {

            //check, 判斷函數回false之分支內才探針(同insert)
            if (isUnreadableData(data)) {
                return rejectUnreadable('delGfs', 'data')
            }

            return []
        }

        //check, 有欄位之列hasRows不讀其標籤, 另行判定(insert等於複製時判定)
        if (isUnreadableTag(data)) {
            return rejectUnreadable('delGfs', 'data')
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
                data = map(Array.isArray(data) ? data : [data], function(v) {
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

            //database, bucket, 同批皆不合格時無須連線, 逐筆直接回報失敗而不會用到
            let database = null
            let bucket = null
            if (size(msgBads) < size(data)) {

                //client
                client = genClient()

                //connect, 令連線失敗於刪除前即拋出, 屬影響全部數據之整批性錯誤
                await client.connect()

                //database
                database = client.db(db)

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

                        //delFiles, 建立唯一索引後同一id至多一筆,
                        //既有數據若尚存重複id則一併刪除並如實回報nDeleted; 查得後他方先刪者不計入, 視為未命中(同del)
                        let nDeleted = await delFiles(database, map(ltdt, '_id'))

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
                await closeClient(client, 'delGfs')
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
     * 註: 他方先刪除其中部分檔案者不視為錯誤，n與nDeleted只計本次實際刪除者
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

            //nDeleted, 依序分段刪除, 任一段失敗即往外拋且不再刪除其後各段, 屬整批性錯誤; 查得後他方先刪者不計入
            let nDeleted = await delFiles(database, map(ltdt, '_id'))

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
                await closeClient(client, 'delAllGfs')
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
