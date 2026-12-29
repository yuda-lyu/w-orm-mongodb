import assert from 'assert/strict'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'
import { mkOps, mkRand, toText } from './tools/randOps.mjs'


//rulebook R-SNAPSHOT-01: 條件、主鍵、選項與資料皆於呼叫當下取成複本, 呼叫後之改動不影響本次操作
//rulebook R-EVSEND-01: 訂閱函數拋錯或拒絕不影響結果與寫入之內容
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker; 主鍵為字串之selectByPk、selectByPkGfs無可改動之處, 只含於隨機操作


let N = 'worm.t'


describe('unit-interfere', function() {
    let fs = []

    let mk = async () => {
        let f = await fakeMongod()
        fs.push(f)
        return { f, w: WOrm({ url: f.url, db: 'worm', cl: 't', funLog: () => {} }) }
    }

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('changed right after the call', function() {

        for (let op of ['select', 'delAll']) {
            it(`control: ${op}: the condition: changed values, added and removed keys have no effect`, async function() {
                let { f, w } = await mk()
                f.seed(N, { _id: 1, id: 'a', v: 1 }, { _id: 2, id: 'b', v: 1 }, { _id: 3, id: 'c', v: 2 })
                let find = { id: { $in: ['a'] }, v: 1 }
                let p = w[op](find)
                find.id.$in.push('b')
                find.v = 2
                find.other = 1
                delete find.id
                let r = await p
                let cmd = op === 'select' ? f.cmds.find((c) => c.find).filter : f.cmds.find((c) => c.delete).deletes[0].q
                assert.deepEqual(cmd, { id: { $in: ['a'] }, v: 1 })
                assert.deepEqual(op === 'select' ? r : r.nDeleted, op === 'select' ? [{ id: 'a', v: 1 }] : 1)
            })
        }

        it('control: delAllGfs: the condition', async function() {
            let { f, w } = await mk()
            await w.insertGfs(['a', 'b'].map((id) => ({ id, u8a: new Uint8Array([1]) })))
            let find = { filename: { $in: ['a'] } }
            let p = w.delAllGfs(find)
            find.filename.$in[0] = 'b'
            find.length = 5
            delete find.filename
            assert.equal((await p).nDeleted, 1)
            assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['b'])
        })

        for (let [op, ns] of [['del', N], ['delGfs', `${N}.files`]]) {
            it(`control: ${op}: the rows and the array`, async function() {
                let { f, w } = await mk()
                f.seed(ns, ...['a', 'b', 'c', 'd'].map((id, k) => ({ _id: k + 1, id, filename: id })))
                let data = [{ id: 'a' }, { id: 'b' }, { id: 'zz' }]
                let p = w[op](data)
                data[0].id = 'c'
                delete data[1].id
                data[2].id = 'd'
                data.push({ id: 'd' })
                data.reverse()
                assert.deepEqual((await p).map((v) => v.nDeleted), [1, 1, 0])
                assert.deepEqual(f.docs(ns).map((v) => v.id), ['c', 'd'])
            })
        }

        it('control: insertGfs: the rows and the array', async function() {
            let { f, w } = await mk()
            let data = [{ id: 'a', u8a: new Uint8Array([1]) }, { id: 'b', u8a: new Uint8Array([2, 3]) }]
            let p = w.insertGfs(data)
            data[0].id = 'c'
            delete data[1].u8a
            data[0].u8a = new Uint8Array(9)
            data.push({ id: 'd' })
            assert.deepEqual(await p, { n: 2, nInserted: 2, ok: 1 })
            assert.deepEqual(f.docs(`${N}.files`).map((v) => [v.filename, v.length]), [['a', 1], ['b', 2]])
        })

        it('control: the options of insert and save', async function() {
            let { f, w } = await mk()
            let a = { returnList: true }
            let p = w.insert({ id: 'a' }, a)
            a.returnList = false
            assert.deepEqual(await p, [{ n: 1, nInserted: 1, ok: 1 }])
            let b = { autoInsert: false }
            p = w.save({ id: 'b' }, b)
            delete b.autoInsert
            assert.equal((await p)[0].n, 0)
            b = {}
            p = w.save({ id: 'c' }, b)
            b.autoInsert = false
            assert.equal((await p)[0].nInserted, 1)
            assert.deepEqual(f.rows(N), [{ id: 'a' }, { id: 'c' }])
        })

    })


    //spoil, 就地改動引數之各層: 改值、刪鍵、加鍵; insertGfs之u8a內容不得於完成前改動(文件所載), 故只改其欄位
    let spoil = (rd, args) => {
        let seen = new Set()
        let walk = (v) => {
            if (v === null || typeof v !== 'object' || seen.has(v) || Object.isFrozen(v)) {
                return
            }
            seen.add(v)
            if (v instanceof Date) {
                v.setTime(rd() < 0.5 ? NaN : 7)
                return
            }
            if (ArrayBuffer.isView(v)) {
                v.fill(255)
                return
            }
            if (v instanceof Map) {
                v.forEach(walk)
                v.set('k', 'spoiled')
                v.delete('m')
                return
            }
            let ks = Object.keys(v)
            ks.forEach((k) => walk(v[k]))
            for (let k of ks) {
                let r = rd()
                if (r < 0.4) {
                    v[k] = 'spoiled'
                }
                else if (r < 0.7) {
                    delete v[k]
                }
            }
            v[Array.isArray(v) ? v.length : 'added'] = { id: 'spoiled' }
        }
        args.forEach(walk)
    }

    //spoilFile, 只改檔案列之欄位
    let spoilFile = (rd, args) => {
        args[0].forEach((v) => {
            v.id = 'spoiled'
            delete v.u8a
        })
        args[0].push({ id: 'spoiled' })
    }

    let stateOf = (f) => toText([f.rows(N), f.docs(`${N}.files`).map((v) => [v.filename, v.length]), f.docs(`${N}.chunks`).map((v) => [v.n, v.data])])

    for (let seed of [1, 2, 3]) {
        it(`seed ${seed}: 120 random operations with the input changed right after the call and listeners that fail: results and stored content are the same as without`, async function() {
            this.timeout(120000)
            let rd = mkRand(seed + 1000)
            let [t0, t1] = [await mk(), await mk()]
            let nFail = 0
            for (let name of ['change', 'error']) {
                for (let i = 0; i < 3; i++) {
                    t1.w.on(name, (mode, data, res) => {
                        nFail++
                        if (rd() < 0.3) {
                            throw new Error('listener threw')
                        }
                        return rd() < 0.5 ? Promise.reject(new Error('listener rejected')) : undefined
                    })
                }
            }
            for (let [k, { fn, make }] of mkOps(seed, 120).entries()) {
                let exec = (w, args) => w[fn](...args).then((r) => ({ r }), (err) => ({ err: err.message }))
                let r0 = await exec(t0.w, make())
                let args = make()
                let p = exec(t1.w, args)
                fn === 'insertGfs' ? spoilFile(rd, args) : spoil(rd, args)
                assert.equal(toText(await p), toText(r0), `${k} ${fn}`)
                assert.equal(stateOf(t1.f), stateOf(t0.f), `${k} ${fn}`)
            }
            assert.ok(nFail > 100)
        })
    }

})
