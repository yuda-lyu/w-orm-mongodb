import net from 'net'
import mongodb from 'mongodb'


//watch, 供unit-storeopt於子行程使用(會改動驅動與net而不還原): 驅動之MongoClient換為建立即拋錯之假類別, net之connect亦攔下, 皆只記錄而不連線
//回傳{ W, conns }: W(opt)建構一個實例, 其close()執行一次select, 令建構成功者連到所採用之目標; conns為各次W之紀錄(建構拋錯者亦佔一項), 沒有連線者為[]
export let watch = (WOrm) => {
    let conns = []
    let stop = (s) => {
        conns.at(-1).push(s)
        throw new Error('no connection in this test')
    }
    net.Socket.prototype.connect = () => stop('socket')
    class Fake {
        constructor(url) {
            stop(String(url))
        }
    }
    Object.defineProperty(mongodb, 'MongoClient', { configurable: true, enumerable: true, get: () => Fake })
    let W = (opt) => {
        conns.push([])
        let wo = WOrm(opt)
        return { close: () => wo.select().catch(() => {}) }
    }
    return { W, conns }
}
