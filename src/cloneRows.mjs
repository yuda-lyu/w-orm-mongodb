import { types } from 'util'
import map from 'lodash-es/map.js'
import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import copyBytes from './copyBytes.mjs'


//isBadDate, 是否為無效之Date: 以內部槽判定與讀取
let isBadDate = (v) => {
    return types.isDate(v) && Number.isNaN(Date.prototype.getTime.call(v))
}


//cloneRows, 複製寫入入口之data(帳本R-ROWUNIT-01): 陣列者逐元素各自複製, 令同一物件於一批內出現多次者各為獨立之列, 補主鍵時互不影響;
//整個陣列一次複製則保留共用參照, 同一物件之各次出現會成為同一列
//以[v]複製後取[0]: 函數、Error等無法複製者, cloneDeepWith於頂層回傳空物件而於陣列內保留原值
//origins給予WeakSet者, 記入所走訪之各個原物件, 供呼叫端辨認結果內何者未複製而仍為原物件(Error、自訂標籤者等)
//bNullDate, 是否將無效之Date改為null(帳本R-BADDATE-01), 含陣列之元素與Map之值: BSON不能表示無效之時刻, 驅動會存成1970-01-01T00:00:00.000Z;
//  Set之元素與Symbol鍵不存入而不改; 列之id亦不改: 給了而不合格之主鍵須拒絕(R-PKGIVEN-01), 改為null則成為未帶而補新主鍵
//讀取成員而拋錯者、位元組值不能讀取者(見copyBytes)不攔截, 由呼叫端轉為其既有之錯誤
let cloneRows = (data, origins = new WeakSet(), bNullDate = false) => {
    return map(data, (v) => cloneDeepWith([v], (e, k, parent) => {
        if (e !== null && typeof e === 'object') {
            origins.add(e)
        }
        if (bNullDate && isBadDate(e) && typeof k !== 'symbol' && !types.isSet(parent) && !(parent === v && k === 'id')) {
            return null
        }
        return copyBytes(e)
    })[0])
}


export default cloneRows
