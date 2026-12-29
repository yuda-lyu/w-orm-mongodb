import assert from 'assert/strict'
import { fork } from 'child_process'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-EVSEND-01: change、error經wsemi之evEmit派發: 每個訂閱函數皆被呼叫, 同步拋錯與回傳之Promise被拒絕者各輸出一則診斷, 不影響操作之結果, 不成為未處理之拒絕
//rulebook R-EVRES-01: change於操作整批成功後發出(含0筆異動), res為複本, data不含資料庫內部欄位_id
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let N = 'worm.t'

//run, 於子行程執行情境, 回傳其回報與輸出; 子行程未回報(如因未處理之拒絕而結束)者視為失敗
let run = (event, fns) => new Promise((resolve, reject) => {
    let p = fork('./test/tools/eventSendScenario.mjs', [JSON.stringify({ event, fns })], { silent: true, windowsHide: true, timeout: 30000 })
    let out = ''
    let err = ''
    let msg = null
    p.stdout.on('data', (v) => {
        out += v
    })
    p.stderr.on('data', (v) => {
        err += v
    })
    p.on('message', (v) => {
        msg = v
    })
    p.on('close', (code) => {
        if (msg === null || code !== 0) {
            reject(new Error(`exit ${code}: ${err.slice(0, 500)}`))
            return
        }
        resolve({ ...msg, out: out.split('\n').filter((v) => v !== ''), err })
    })
})

//MODES, 依序各次事件之操作別: save新增一列時另有一次insert
let MODES = {
    change: ['insert', 'insertBulk', 'insert', 'save', 'del', 'delAll', 'insertGfs', 'delGfs', 'delAllGfs'],
    error: ['select', 'selectByPk', 'insert', 'insertBulk', 'save', 'del', 'delAll', 'selectByPkGfs', 'insertGfs', 'delGfs', 'delAllGfs'],
}


describe('unit-eventsend', function() {
    this.timeout(60000)

    for (let event of ['change', 'error']) {
        describe(`${event}: listeners that fail`, function() {

            //base, 訂閱函數正常者之結果與各次事件之引數, 供比對
            let base = null
            before(async function() {
                base = await run(event, [['on', 'ok']])
                assert.deepEqual(base.calls.map((v) => v[1]), MODES[event])
                assert.deepEqual([base.nUnhandled, base.out, base.err], [0, [], ''])
            })

            let line = (mode) => `${event} handler threw { mode: '${mode}', errType: 'TypeError' }`

            //callsOf, 編號is之訂閱函數依序收到同一次事件
            let callsOf = (is) => base.calls.flatMap((v) => is.map((i) => [i, ...v.slice(1)]))

            for (let act of ['throw', 'reject']) {

                it(`one listener, ${act}: the results stay the same, one diagnostic line each time, no unhandled rejection`, async function() {
                    let r = await run(event, [['on', act]])
                    assert.deepEqual([r.results, r.ids, r.calls], [base.results, base.ids, base.calls])
                    assert.deepEqual([r.nUnhandled, r.out, r.err], [0, MODES[event].map(line), ''])
                })

                it(`the first listener, ${act}: the ones after it still receive the same arguments`, async function() {
                    let r = await run(event, [['on', act], ['on', 'ok'], ['on', act], ['on', 'ok']])
                    assert.deepEqual([r.results, r.ids], [base.results, base.ids])
                    assert.deepEqual(r.calls, callsOf([0, 1, 2, 3]))
                    assert.deepEqual([r.nUnhandled, r.out, r.err], [0, MODES[event].flatMap((m) => [line(m), line(m)]), ''])
                })

                it(`a once listener, ${act}: called once, the other listener is not affected`, async function() {
                    let r = await run(event, [['once', act], ['on', 'ok']])
                    assert.deepEqual([r.results, r.ids], [base.results, base.ids])
                    assert.deepEqual(r.calls, [base.calls[0], ...callsOf([1])])
                    assert.deepEqual([r.nUnhandled, r.out, r.err], [0, [line(MODES[event][0])], ''])
                })

            }

            it('control: no listener: the same results, nothing is printed', async function() {
                let r = await run(event, [])
                assert.deepEqual([r.results, r.ids, r.calls], [base.results, base.ids, []])
                assert.deepEqual([r.nUnhandled, r.out, r.err], [0, [], ''])
            })

        })
    }


    describe('what the events carry', function() {
        let fs = []

        let mk = async (cfg = {}) => {
            let f = await fakeMongod(cfg)
            fs.push(f)
            let w = WOrm({ url: f.url, db: 'worm', cl: 't' })
            let evs = []
            w.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
            w.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
            return { f, w, evs }
        }

        afterEach(async function() {
            for (let f of fs.splice(0)) {
                await f.stop()
            }
        })

        it('change is also emitted when nothing was changed, res tells how many', async function() {
            let { f, w, evs } = await mk()
            f.seed(N, { _id: 1, id: 'a', v: 1 })
            await w.insert({ id: 'a', v: 2 })
            await w.save({ id: 'b', v: 1 }, { autoInsert: false })
            await w.save([{ id: 5 }])
            await w.del({ id: 'b' })
            await w.delAll({ v: 9 })
            await w.delGfs({ id: 'b' })
            await w.delAllGfs({ filename: 'b' })
            let bad = 'invalid id: not a string at [data[0].id]'
            assert.deepEqual(evs, [
                ['change', 'insert', [{ id: 'a', v: 2 }], { n: 1, nInserted: 0, ok: 1 }],
                ['change', 'save', [{ id: 'b', v: 1 }], [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }]],
                ['error', 'save', [{ id: 5 }], bad],
                ['change', 'save', [{ id: 5 }], [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: bad }]],
                ['change', 'del', [{ id: 'b' }], [{ n: 0, nDeleted: 0, ok: 1 }]],
                ['change', 'delAll', null, { n: 0, nDeleted: 0, ok: 1 }],
                ['change', 'delGfs', [{ id: 'b' }], [{ n: 0, nDeleted: 0, ok: 1 }]],
                ['change', 'delAllGfs', null, { n: 0, nDeleted: 0, ok: 1 }],
            ])
        })

        for (let op of ['insert', 'insertBulk']) {
            for (let rs of [false, true]) {

                it(`${op} (${rs ? 'replica set' : 'standalone'}): data has no _id after success, and can be given to save, insert and ${op} as it is`, async function() {
                    let { f, w, evs } = await mk({ rs })
                    await w[op]([{ id: 'a', v: 1 }, { id: 'b', v: 2 }])
                    let data = evs[0][2]
                    assert.deepEqual(evs, [['change', op, [{ id: 'a', v: 1 }, { id: 'b', v: 2 }], { n: 2, nInserted: 2, ok: 1 }]])
                    assert.equal(data.some((v) => '_id' in v), false)
                    assert.equal(new Set(f.docs(N).map((v) => String(v._id))).size, 2)
                    assert.deepEqual((await w.save(data)).map((v) => v.ok), [1, 1])
                    assert.deepEqual(await w.insert(data), { n: 2, nInserted: 0, ok: 1 })
                    let t = await mk({ rs })
                    assert.deepEqual(await t.w[op](data), { n: 2, nInserted: 2, ok: 1 })
                })

                it(`${op} (${rs ? 'replica set' : 'standalone'}): data has no _id after a failed write, and what was written is removed`, async function() {
                    let { f, w, evs } = await mk({ rs, validate: (n, d) => d.bad !== true })
                    let rows = [{ id: 'a' }, { id: 'b', bad: true }]
                    let err = await w[op](rows).then(() => null, (err) => err)
                    assert.equal(err.message, 'Document failed validation')
                    assert.deepEqual(evs, [['error', op, rows, err.message]])
                    assert.equal(evs[0][2].some((v) => '_id' in v), false)
                    assert.deepEqual(f.rows(N), [])
                })

            }

            it(`${op}: rows that repeat a key or are already there also have no _id in data`, async function() {
                let { f, w, evs } = await mk()
                f.seed(N, { _id: 1, id: 'x' })
                await w[op]([{ id: 'x' }, { id: 'a' }, { id: 'a' }]).catch(() => {})
                assert.deepEqual(evs[0][2], [{ id: 'x' }, { id: 'a' }, { id: 'a' }])
            })
        }

    })

})
