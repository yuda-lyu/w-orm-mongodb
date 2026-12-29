import { types } from 'util'
import map from 'lodash-es/map.js'
import cloneDeepWith from 'lodash-es/cloneDeepWith.js'
import cloneData from 'wsemi/src/cloneData.mjs'


//isDetached, 位元組值之緩衝區是否已分離(內容已轉移至他處): 已分離者不能於其上建立型別陣列
export let isDetached = (v) => {
    try {
        new Uint8Array(ArrayBuffer.isView(v) ? v.buffer : v) // eslint-disable-line no-new
        return false
    }
    catch (err) {
        return true
    }
}


//copyBytes, 位元組值(以內部槽判定, 他領域者亦同)以wsemi之cloneData複製, 其餘回傳undefined, 由cloneDeepWith處理
//緩衝區已分離者拋錯而整批拒絕: cloneData將其複製為長度0, 會存成空值而沒有提示
let copyBytes = (v) => {
    if (!ArrayBuffer.isView(v) && !types.isAnyArrayBuffer(v)) {
        return undefined
    }
    if (isDetached(v)) {
        throw new Error('detached')
    }
    return cloneData(v)
}


//cloneRows, 複製寫入入口之data(帳本R-ROWUNIT-01): 陣列者逐元素各自複製, 令同一物件於一批內出現多次者各為獨立之列, 補主鍵時互不影響;
//整個陣列一次複製則保留共用參照, 同一物件之各次出現會成為同一列
//以[v]複製後取[0]: 函數、Error等無法複製者, cloneDeepWith於頂層回傳空物件而於陣列內保留原值, 須保留原值才能由其後之檢核認出其不是列
//origins給予WeakSet者, 記入所走訪之各個原物件, 供呼叫端辨認結果內何者未複製而仍為原物件(Error、自訂標籤者等)
//讀取成員而拋錯者不攔截, 由呼叫端轉為其既有之錯誤
let cloneRows = (data, origins = new WeakSet()) => {
    return map(data, (v) => cloneDeepWith([v], (e) => {
        if (e !== null && typeof e === 'object') {
            origins.add(e)
        }
        return copyBytes(e)
    })[0])
}


export default cloneRows
