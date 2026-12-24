import assert from 'assert/strict'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-EVRES-01: change事件之res為複本, 訂閱函數改寫之不影響回傳值
//rulebook R-READABLE-01第3點: save之option.autoInsert只有false關閉插入, 其餘非布林值取預設true
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let u8a = new Uint8Array([1, 2, 3])


describe('unit-resopt', function() {
    let f = null
    let w = null

    beforeEach(async function() {
        f = await fakeMongod()
        w = WOrm({ url: f.url, db: 'worm', cl: 't' })
    })

    afterEach(async function() {
        await f.stop()
    })


    describe('red: the result given to a change listener is a copy', function() {

        //spoil, 改寫res本身與其元素
        let spoil = (mode, data, res) => {
            if (Array.isArray(res)) {
                res.forEach((v) => {
                    v.ok = 9
                })
                res.push('more')
                return
            }
            res.ok = 9
            res.more = 1
        }

        let ops = {
            'insert': [() => w.insert([{ id: 'a' }, { id: 's' }]), { n: 2, nInserted: 1, ok: 1 }],
            'insert returnList': [() => w.insert([{ id: 'a' }, { id: 's' }], { returnList: true }), [{ n: 1, nInserted: 1, ok: 1 }, { n: 1, nInserted: 0, ok: 1 }]],
            'insertBulk': [() => w.insertBulk([{ id: 'a' }, { id: 'b' }]), { n: 2, nInserted: 2, ok: 1 }],
            'save (also the insert event of each row)': [() => w.save([{ id: 'a' }, { id: 's' }]), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }, { n: 1, nInserted: 0, nModified: 1, ok: 1 }]],
            'del': [() => w.del([{ id: 's' }, { id: 'x' }]), [{ n: 1, nDeleted: 1, ok: 1 }, { n: 0, nDeleted: 0, ok: 1 }]],
            'delAll': [() => w.delAll(), { n: 1, nDeleted: 1, ok: 1 }],
            'insertGfs': [() => w.insertGfs({ id: 'a', u8a }), { n: 1, nInserted: 1, ok: 1 }],
            'delGfs': [() => w.delGfs([{ id: 'g' }]), [{ n: 1, nDeleted: 1, ok: 1 }]],
            'delAllGfs': [() => w.delAllGfs(), { n: 1, nDeleted: 1, ok: 1 }],
        }

        it('without a listener nothing is emitted, with one it is emitted once', async function() {
            let n = 0
            let org = w.emit
            w.emit = (...a) => {
                n++
                return org.apply(w, a)
            }
            await w.insert({ id: 'a' })
            assert.equal(n, 0)
            w.on('change', () => {})
            await w.insert({ id: 'b' })
            assert.equal(n, 1)
        })

        for (let [nm, [fn, want]] of Object.entries(ops)) {
            it(`${nm}: rewriting it does not change what the caller gets`, async function() {
                await w.insert({ id: 's' })
                await w.insertGfs({ id: 'g', u8a })
                let got = []
                w.on('change', (mode, data, res) => {
                    got.push(JSON.stringify(res))
                    spoil(mode, data, res)
                })
                assert.deepEqual(await fn(), want)
                assert.equal(got.at(-1), JSON.stringify(want))
            })
        }

    })


    describe('control: the change event itself', function() {

        it('save: one insert event per inserted row, then one save event', async function() {
            let evs = []
            w.on('change', (mode, data, res) => evs.push([mode, data.map((v) => v.id), res]))
            await w.save([{ id: 'a' }, { id: 'b' }])
            let one = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
            assert.deepEqual(evs, [['insert', ['a'], one], ['insert', ['b'], one], ['save', ['a', 'b'], [one, one]]])
        })

        it('a listener that throws does not affect the result', async function() {
            let logs = []
            w = WOrm({ url: f.url, db: 'worm', cl: 't', funLog: (label) => logs.push(label) })
            w.on('change', () => {
                throw new Error('handler')
            })
            assert.deepEqual(await w.insert({ id: 'a' }), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(logs, ['change handler threw'])
        })

    })


    describe('save option.autoInsert: only false turns insertion off', function() {

        //one, 對不存在之id呼叫save, 回傳nInserted與送往驅動之upsert
        let one = async (option) => {
            let r = await w.save({ id: 'a', v: 1 }, option)
            let u = f.cmds.filter((c) => c.update).at(-1).updates[0]
            return [r[0].ok, r[0].nInserted, u.upsert === true, f.docs('worm.t').length]
        }

        for (let [nm, v] of [['null', null], ['0', 0], ['\'\'', ''], ['\'false\'', 'false'], ['1', 1], ['{}', {}], ['new Boolean(false)', Object(false)], ['NaN', NaN], ['[]', []]]) {
            it(`red: ${nm} is not a boolean: the default (true) is used and the row is inserted`, async function() {
                assert.deepEqual(await one({ autoInsert: v }), [1, 1, true, 1])
            })
        }

        for (let [nm, option] of [['no option', undefined], ['{}', {}], ['undefined', { autoInsert: undefined }], ['true', { autoInsert: true }], ['option null', null]]) {
            it(`control: ${nm}: inserted`, async function() {
                assert.deepEqual(await one(option), [1, 1, true, 1])
            })
        }

        it('control: a value that throws while being read: the whole batch rejects before connecting', async function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            let bad = {
                get autoInsert() {
                    throw new Error('getter')
                },
            }
            for (let option of [{ autoInsert: proxy }, bad]) {
                let evs = []
                let w1 = WOrm({ url: f.url, db: 'worm', cl: 't' })
                w1.on('error', (mode, data, err) => evs.push([mode, data, err]))
                let msg = 'invalid option.autoInsert: must be a readable value'
                await assert.rejects(w1.save({ id: 'a' }, option), { message: msg })
                assert.deepEqual(evs, [['save', null, msg]])
            }
            assert.equal(f.nConn(), 0)
        })

        it('control: false: not inserted, and an existing row is still updated', async function() {
            assert.deepEqual(await one({ autoInsert: false }), [1, 0, false, 0])
            f.seed('worm.t', { _id: 'x', id: 'a', v: 0 })
            assert.deepEqual(await w.save({ id: 'a', v: 1 }, { autoInsert: false }), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
        })

    })

})
