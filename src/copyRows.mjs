import { types } from 'util'
import map from 'lodash-es/map.js'
import isobj from 'wsemi/src/isobj.mjs'
import cloneRows from './cloneRows.mjs'
import { isRow } from './hasRows.mjs'


//keysRead, 複製之後會自原型鏈讀取之鍵: 型別標籤, 與驅動序列化所讀者
//  驅動另讀_bsontype與其版本之Symbol, 惟ObjectId、Decimal128等即以不可列舉之存取器提供此二者, 遮蔽則失去型別, 故不列入
let keysRead = new Set(['constructor', 'toBSON', Symbol.toStringTag])


let isData = (d) => Object.hasOwn(d, 'value')


//findData, 自p起沿原型鏈取k之第一個資料屬性之值, 只看描述子而不執行存取器; 遇Proxy即停
let findData = (p, k) => {
    for (; p !== null && !types.isProxy(p); p = Object.getPrototypeOf(p)) {
        let d = Object.getOwnPropertyDescriptor(p, k)
        if (d !== undefined && isData(d)) {
            return d.value
        }
    }
    return undefined
}


//peek, 取物件v之k而不執行存取器: 自有者只取資料屬性之值, 沒有自有者取原型鏈上第一個資料屬性之值
export let peek = (v, k) => {
    let d = Object.getOwnPropertyDescriptor(v, k)
    return d === undefined ? findData(Object.getPrototypeOf(v), k) : d.value
}


//getHidden, 原型鏈上須遮蔽之存取器, 回傳[鍵, 值, 是否可列舉]之陣列: 可列舉者(chkOrmData讀取之)、keysRead所列者與id;
//值為略過存取器後, 原型鏈上之第一個資料屬性, 無者為undefined; 原型鏈上有Proxy者無從遮蔽, 回傳null
let getHidden = (proto) => {
    let r = []
    let seen = new Set()
    for (let p = proto; p !== null; p = Object.getPrototypeOf(p)) {
        if (types.isProxy(p)) {
            return null
        }
        for (let k of Reflect.ownKeys(p)) {
            let d = Object.getOwnPropertyDescriptor(p, k)
            if (!seen.has(k) && !isData(d) && (d.enumerable || keysRead.has(k) || k === 'id')) {
                r.push([k, findData(p, k), d.enumerable])
            }
            seen.add(k)
        }
    }
    return r
}


//KINDS, 其後之處理以instanceof或建構函數辨認之內建型別
let KINDS = [[types.isDate, Date], [types.isMap, Map], [types.isSet, Set], [types.isArrayBuffer, ArrayBuffer], [types.isSharedArrayBuffer, SharedArrayBuffer]]


//getViewName, 取型別陣列之類別名稱(由內部槽, 他領域者亦同), DataView為undefined
let getViewName = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag).get


//classOf, 內建值之本領域同類建構函數, 不屬KINDS與型別陣列、DataView者為undefined
let classOf = (v) => ArrayBuffer.isView(v) ? globalThis[getViewName.call(v) ?? 'DataView'] : KINDS.find(([fit]) => fit(v))?.[1]


//toLocal, 複本內來自他領域(如vm、jest)之內建值, 原型改為本領域之同類, 令其結果與本領域者相同; Buffer於各領域為同一類別, 不改
let toLocal = (v) => {
    let C = classOf(v)
    if (C !== undefined && !(v instanceof C) && !Buffer.isBuffer(v)) {
        Object.setPrototypeOf(v, C.prototype)
    }
}


let isBadDate = (v) => types.isDate(v) && Number.isNaN(Date.prototype.getTime.call(v))


//hideAccessors, 於複本之各層物件遮蔽繼承之存取器(帳本R-OWNDATA-01), 令其後之檢核與寫入皆不執行呼叫端之程式, 檢核所見即寫入之值
//以自有不可列舉之資料屬性遮蔽, 不改變自有可列舉之欄位與原型; 惟一般物件之原型鏈上有Proxy者, 原型改為Object.prototype
//不可列舉之id只於列(rows之元素)遮蔽: 巢狀值之id無人讀取, 而ObjectId等即以此種存取器提供其內容
//origins, 呼叫端之原物件(見cloneRows), 仍為原物件者不得改動, 亦不再讀取其標籤
//bNullDate, 是否將無效之Date改為null(帳本R-BADDATE-01), 含陣列之元素與Map之值: BSON不能表示無效之時刻, 驅動會存成1970-01-01T00:00:00.000Z
export let hideAccessors = (rows, origins = new WeakSet(), bNullDate = false) => {
    let memo = new Map()
    let seen = new Set()
    let tops = new Set(rows)
    let stack = [rows]

    //next, 排入成員e; 須改為null者以set改寫其所在
    let next = (e, set) => {
        if (bNullDate && isBadDate(e)) {
            set(null)
            return
        }
        stack.push(e)
    }

    while (stack.length > 0) {
        let v = stack.pop()
        if (v === null || typeof v !== 'object' || seen.has(v) || origins.has(v)) {
            continue
        }
        seen.add(v)
        toLocal(v)

        //位元組值沒有須走訪之成員
        if (ArrayBuffer.isView(v)) {
            continue
        }

        let proto = Object.getPrototypeOf(v)
        if (!memo.has(proto)) {
            memo.set(proto, getHidden(proto))
        }
        let hidden = memo.get(proto)
        if (hidden === null && !Array.isArray(v) && !types.isMap(v) && !types.isSet(v) && !types.isDate(v)) {
            Object.setPrototypeOf(v, Object.prototype)
        }
        for (let [k, value, enumerable] of hidden ?? []) {
            if (!Object.hasOwn(v, k) && (k !== 'id' || enumerable || tops.has(v))) {
                Object.defineProperty(v, k, { value, writable: true, enumerable: false, configurable: true })
            }
        }

        //Map之鍵不複製, 仍為呼叫端之物件, 故只走訪其值; Set之元素不寫入(驅動存為空物件), 惟檢核時讀取之
        if (types.isMap(v)) {
            Map.prototype.forEach.call(v, (e, k) => next(e, (r) => Map.prototype.set.call(v, k, r)))
        }
        if (types.isSet(v)) {
            Set.prototype.forEach.call(v, (e) => stack.push(e))
        }
        for (let k of Object.keys(v)) {

            //列之id不改為null: 給了而不合格之主鍵須拒絕(R-PKGIVEN-01), 改為null則成為未帶而補新主鍵
            if (k === 'id' && tops.has(v)) {
                stack.push(v[k])
                continue
            }

            next(v[k], (r) => {
                v[k] = r
            })
        }
    }
    return rows
}


//toPlain, 自訂標籤之列(cloneRows不複製者)改為只含其自有欄位之一般物件; arguments物件不是一列, 惟其複本為一般物件而無從分辨, 故先轉為陣列; 其餘原樣
let toPlain = (v) => {
    if (types.isArgumentsObject(v)) {
        return Array.from(v)
    }
    return isobj(v) || !isRow(v) ? v : Object.fromEntries(Object.entries(v))
}


//copyRows, 複製寫入入口之data(hasRows已判定為有列者), 一律回傳陣列; bNullDate見hideAccessors
//讀取成員而拋錯者不攔截, 由呼叫端轉為其既有之錯誤
let copyRows = (data, bNullDate = false) => {
    let origins = new WeakSet()
    return hideAccessors(cloneRows(map(Array.isArray(data) ? data : [data], toPlain), origins), origins, bNullDate)
}


//chkRows, 檢核整批之各元素皆為一列(帳本R-ROWSHAPE-01), 回傳null或錯誤訊息
export let chkRows = (rows) => {
    let k = rows.findIndex((v) => !isRow(v))
    return k < 0 ? null : `invalid data[${k}]: must be an object`
}


export default copyRows
