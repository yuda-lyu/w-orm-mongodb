import map from 'lodash-es/map.js'
import cloneRows from './cloneRows.mjs'
import copyBytes from './copyBytes.mjs'
import { isRow } from './hasRows.mjs'
import hideAccessors, { findData } from './hideAccessors.mjs'


//keys, 複製之後會自原型鏈讀取之鍵: 型別標籤, 與驅動序列化所讀者
//  驅動另讀_bsontype與其版本之Symbol, 惟ObjectId、Decimal128等即以不可列舉之存取器提供此二者, 遮蔽則失去型別, 故不列入
let keys = ['constructor', 'toBSON', Symbol.toStringTag]


//keysRow, 只於列遮蔽之鍵: 巢狀值之id無人讀取, 而ObjectId等即以此種存取器提供其內容
let keysRow = ['id']


//peek, 取物件v之k而不執行存取器: 自有者只取資料屬性之值, 沒有自有者取原型鏈上第一個資料屬性之值
export let peek = (v, k) => {
    let d = Object.getOwnPropertyDescriptor(v, k)
    return d === undefined ? findData(Object.getPrototypeOf(v), k) : d.value
}


//toPlain, 自訂標籤之列(cloneRows不複製者)改為只含其自有欄位之一般物件, 其餘原樣; 標籤讀取拋錯者不攔截, 為不可讀之列
let toPlain = (v) => {
    return Object.prototype.toString.call(v) === '[object Object]' ? v : Object.fromEntries(Object.entries(v))
}


//copyRows, 複製寫入入口之data(hasRows已判定為有列者), 一律回傳陣列; bNullDate見cloneRows; 讀取成員而拋錯者不攔截, 由呼叫端轉為其既有之錯誤
//不是一列之元素為原物件, 不複製亦不讀取其成員(帳本R-ROWSHAPE-01), 供其後之拒絕與error事件之data交回; 惟位元組值仍複製, 不能讀取者整批拒絕
let copyRows = (data, bNullDate = false) => {
    let origins = new WeakSet()
    let rows = []
    let rs = map(Array.isArray(data) ? data : [data], (v) => {
        if (!isRow(v)) {
            return copyBytes(v) ?? v
        }
        let r = cloneRows([toPlain(v)], origins, bNullDate)[0]
        rows.push(r)
        return r
    })
    hideAccessors(rows, { keys, keysRow, origins })
    return rs
}


//chkRows, 檢核整批之各元素皆為一列(帳本R-ROWSHAPE-01), 回傳null或錯誤訊息
export let chkRows = (rows) => {
    let k = rows.findIndex((v) => !isRow(v))
    return k < 0 ? null : `invalid data[${k}]: must be an object`
}


export default copyRows
