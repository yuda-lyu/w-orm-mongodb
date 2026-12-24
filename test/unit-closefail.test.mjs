import assert from 'assert/strict'
import mongodb from 'mongodb'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-CLOSE-01: 關閉連線失敗不改變操作之結果, 只交診斷輸出(標籤client end failed, 摘要含操作別)
//  以真實驅動連假mongod, 並令client.close於實際關閉後拋錯


let u8a = new Uint8Array([1, 2, 3])

//ops, 11個公開函數: 呼叫、成功時之結果、令其失敗之指令、失敗時是否為逐筆(該筆ok為0)
let ops = {
    select: { fn: (w) => w.select(), res: [{ id: 's' }], cmd: 'find' },
    selectByPk: { fn: (w) => w.selectByPk('s'), res: { id: 's' }, cmd: 'find' },
    insert: { fn: (w) => w.insert({ id: 'a' }), res: { n: 1, nInserted: 1, ok: 1 }, cmd: 'insert' },
    insertBulk: { fn: (w) => w.insertBulk([{ id: 'a' }, { id: 'b' }]), res: { n: 2, nInserted: 2, ok: 1 }, cmd: 'insert' },
    save: { fn: (w) => w.save({ id: 'a' }), res: [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }], cmd: 'update', item: true },
    del: { fn: (w) => w.del({ id: 's' }), res: [{ n: 1, nDeleted: 1, ok: 1 }], cmd: 'delete', item: true },
    delAll: { fn: (w) => w.delAll({ id: 's' }), res: { n: 1, nDeleted: 1, ok: 1 }, cmd: 'delete' },
    selectByPkGfs: { fn: (w) => w.selectByPkGfs('g'), res: { id: 'g', u8a }, cmd: 'find' },
    insertGfs: { fn: (w) => w.insertGfs({ id: 'a', u8a }), res: { n: 1, nInserted: 1, ok: 1 }, cmd: 'insert' },
    delGfs: { fn: (w) => w.delGfs({ id: 'g' }), res: [{ n: 1, nDeleted: 1, ok: 1 }], cmd: 'find', item: true },
    delAllGfs: { fn: (w) => w.delAllGfs({ filename: 'g' }), res: { n: 1, nDeleted: 1, ok: 1 }, cmd: 'find' },
}


//buildCloseFail, 建構時換上關閉即拋錯之MongoClient, 取得後還原驅動
let buildCloseFail = (opt) => {
    let Real = mongodb.MongoClient
    let desc = Object.getOwnPropertyDescriptor(mongodb, 'MongoClient')
    class CloseFail extends Real {
        async close(...a) {
            await super.close(...a)
            throw new Error('close boom')
        }
    }
    Object.defineProperty(mongodb, 'MongoClient', { configurable: true, enumerable: true, get: () => CloseFail })
    try {
        return WOrm(opt)
    }
    finally {
        Object.defineProperty(mongodb, 'MongoClient', desc)
    }
}


describe('unit-closefail', function() {
    let f = null

    afterEach(async function() {
        await f.stop()
    })

    //go, 執行一個操作; bFail為true時令其指令回覆錯誤
    let go = async (op, bFail) => {
        let bOn = false
        f = await fakeMongod({ hook: (name) => (bOn && name === ops[op].cmd ? { ok: 0, code: 8000, codeName: 'AtlasError', errmsg: 'real cause' } : undefined) })
        f.seed('worm.t', { _id: 'x', id: 's' })
        await WOrm({ url: f.url, db: 'worm', cl: 't' }).insertGfs({ id: 'g', u8a })
        bOn = bFail

        let logs = []
        let w = buildCloseFail({ url: f.url, db: 'worm', cl: 't', funLog: (label, safe, detail) => logs.push([label, safe, detail.message]) })
        let evs = []
        let chs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        w.on('change', (mode) => chs.push(mode))
        let r = await ops[op].fn(w).then((v) => ({ v }), (err) => ({ err }))
        return { r, evs, chs, logs }
    }

    for (let op of Object.keys(ops)) {
        let log = [['client end failed', { mode: op, errType: 'Error' }, 'close boom']]

        describe(`red: ${op}`, function() {

            it('the operation succeeded: resolves with its own result, no error event, one diagnostic output', async function() {
                let { r, evs, chs, logs } = await go(op, false)
                assert.deepEqual(r, { v: ops[op].res })
                assert.deepEqual(evs, [])
                assert.deepEqual(chs.filter((v) => v === op), op.startsWith('select') ? [] : [op])
                assert.deepEqual(logs, log)
            })

            it('the operation failed: its own error is kept, one error event, one diagnostic output', async function() {
                let { r, evs, chs, logs } = await go(op, true)
                if (ops[op].item) {
                    assert.deepEqual(r.v.map((v) => [v.ok, v.err]), [[0, 'real cause']])
                    assert.deepEqual(chs, [op])
                }
                else {
                    assert.equal(r.err.message, 'real cause')
                    assert.equal(r.err.code, 8000)
                    assert.deepEqual(chs, [])
                }
                assert.deepEqual(evs, [[op, 'real cause']])
                assert.deepEqual(logs, log)
            })

        })
    }

})
