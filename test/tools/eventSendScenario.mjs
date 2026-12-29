import WOrm from '../../src/WOrmMongodb.mjs'
import fakeMongod from './fakeMongod.mjs'


//供unit-eventsend.test.mjs以子行程執行: 依引數註冊訂閱函數後, 依序執行會發出該事件之各公開函數, 以process.send回報結果、呼叫紀錄與未處理之拒絕數
//  引數為{ event, fns }: event為change或error; fns為[註冊方式, 行為]之陣列


let { event, fns } = JSON.parse(process.argv[2])

let nUnhandled = 0
process.on('unhandledRejection', () => {
    nUnhandled++
})

let acts = {
    ok: () => 'ignored',
    throw: () => {
        throw new TypeError('secret of a@b.c')
    },
    reject: async () => {
        await null
        throw new TypeError('secret of a@b.c')
    },
}

let revoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}

let f = await fakeMongod()
let wo = WOrm({ url: f.url, db: 'worm', cl: 't' })
await wo.insert({ id: 'k0' })

let calls = []
fns.forEach(([way, act], i) => {
    wo[way](event, (mode, data, r) => {
        calls.push([i, mode, data, r])
        return acts[act]()
    })
})

let u8a = new Uint8Array([1])
let runs = {
    change: [
        () => wo.insert({ id: 'a1' }),
        () => wo.insertBulk([{ id: 'a2' }, { id: 'a3' }]),
        () => wo.save([{ id: 'a4' }, { id: 'a1', v: 1 }]),
        () => wo.del({ id: 'a2' }),
        () => wo.delAll({ id: 'a3' }),
        () => wo.insertGfs({ id: 'f1', u8a }),
        () => wo.delGfs({ id: 'f2' }),
        () => wo.delAllGfs({ filename: 'f3' }),
    ],
    error: [
        () => wo.select({ a: undefined }),
        () => wo.selectByPk(revoked()),
        () => wo.insert({ id: 5 }),
        () => wo.insertBulk({ id: 5 }),
        () => wo.save([{ id: 5 }]),
        () => wo.del([{ id: 5 }]),
        () => wo.delAll({ a: undefined }),
        () => wo.selectByPkGfs(revoked()),
        () => wo.insertGfs({ id: 5, u8a }),
        () => wo.delGfs([{ id: 5 }]),
        () => wo.delAllGfs({ a: undefined }),
    ],
}[event]

let results = []
for (let run of runs) {
    results.push(await run().then((r) => ({ r }), (err) => ({ err: err.message })))
}

//等候已拒絕之Promise經事件迴圈後才計數
await new Promise((resolve) => setTimeout(resolve, 20))
let ids = f.rows('worm.t').map((v) => v.id)
await f.stop()
process.send({ results, calls, nUnhandled, ids })
