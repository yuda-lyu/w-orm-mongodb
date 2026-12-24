import assert from 'assert/strict'
import mongodb from 'mongodb'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'
import { build, run } from './tools/fakeMongo.mjs'


//rulebook R-TIMEOUT-01: opt.connectTimeoutMs(等到可用伺服器之上限)、opt.queryTimeoutMs(單一指令等待回應之上限); 伺服器不回應時操作於時限內失敗, 逾時之錯誤code為TIMEOUT
//  以真實驅動連假mongod(不回應指定指令), 不需docker; 選項之優先序以驅動實際解析之options核對


let u8a = new Uint8Array([1, 2, 3])
let MSG_UNDO = 'can not undo partial insert, some data may remain'


//ops, 11個公開函數與令其不回應之指令; item為true者逾時為該筆ok為0
let ops = {
    select: { fn: (w) => w.select(), cmd: 'find' },
    selectByPk: { fn: (w) => w.selectByPk('s'), cmd: 'find' },
    insert: { fn: (w) => w.insert({ id: 'a' }), cmd: 'insert' },
    insertBulk: { fn: (w) => w.insertBulk({ id: 'a' }), cmd: 'insert' },
    save: { fn: (w) => w.save({ id: 'a' }), cmd: 'update', item: true },
    del: { fn: (w) => w.del({ id: 's' }), cmd: 'delete', item: true },
    delAll: { fn: (w) => w.delAll(), cmd: 'delete' },
    selectByPkGfs: { fn: (w) => w.selectByPkGfs('g'), cmd: 'find' },
    insertGfs: { fn: (w) => w.insertGfs({ id: 'a', u8a }), cmd: 'insert' },
    delGfs: { fn: (w) => w.delGfs({ id: 'g' }), cmd: 'find', item: true },
    delAllGfs: { fn: (w) => w.delAllGfs(), cmd: 'find' },
}


describe('unit-timeout', function() {
    let fs = []

    let mk = async (cfg = {}, opt = {}, qs = '') => {
        let f = await fakeMongod(cfg)
        fs.push(f)
        let logs = []
        let w = WOrm({ url: `${f.url}/${qs}`, db: 'worm', cl: 't', funLog: (label, safe) => logs.push([label, safe]), ...opt })
        let seq = []
        w.on('error', (mode, data, err) => seq.push(['error', mode, err]))
        return { f, w, seq, logs }
    }

    //settle, 於msMax內落定, 回傳{ v }或{ err }; 落定後於seq加一筆, 供核對error事件先於落定
    let settle = async (p, seq, msMax = 3000) => {
        let tm = null
        let late = new Promise((resolve) => {
            tm = setTimeout(resolve, msMax, { late: true })
        })
        let r = await Promise.race([p.then((v) => ({ v }), (err) => ({ err })), late])
        clearTimeout(tm)
        assert.equal(r.late, undefined, `${msMax}毫秒內未落定`)
        seq.push(['settled'])
        return r
    }

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('red: the server does not answer a command', function() {

        for (let op of Object.keys(ops)) {
            it(`${op}: settles within the limit with code TIMEOUT, the error event comes first`, async function() {
                this.timeout(10000)
                let o = ops[op]
                let { w, seq } = await mk({ hook: (name) => (name === o.cmd ? 'hang' : undefined) }, { queryTimeoutMs: 300 })
                let r = await settle(o.fn(w), seq)
                if (o.item) {
                    assert.equal(r.v.length, 1)
                    assert.equal(r.v[0].ok, 0)
                    assert.match(r.v[0].err, /timed out/)
                    assert.deepEqual(seq, [['error', op, r.v[0].err], ['settled']])
                    return
                }
                assert.equal(r.err.code, 'TIMEOUT')
                assert.match(r.err.message, /timed out/)
                assert.ok(r.err instanceof mongodb.MongoError)
                assert.equal(r.err.name, ['insert', 'insertBulk'].includes(op) ? 'MongoBulkWriteError' : 'MongoNetworkTimeoutError')
                assert.deepEqual(seq, [['error', op, r.err.message], ['settled']])
            })
        }

        for (let op of ['insert', 'insertBulk', 'save', 'insertGfs']) {
            it(`${op}: no answer to building the index: rejects within the limit`, async function() {
                this.timeout(10000)
                let { w, seq } = await mk({ hook: (name) => (name === 'createIndexes' ? 'hang' : undefined) }, { queryTimeoutMs: 300 })
                let r = await settle(ops[op].fn(w), seq)
                assert.equal(r.err.code, 'TIMEOUT')
                assert.equal(r.err.name, 'MongoNetworkTimeoutError')
                assert.equal(seq.length, 2)
            })
        }

        it('insert of two rows on a standalone server: the insert and the removal each have their own limit; the cause keeps code TIMEOUT', async function() {
            this.timeout(10000)
            let { w, seq, logs } = await mk({ hook: (name) => (/^(insert|delete)$/.test(name) ? 'hang' : undefined) }, { queryTimeoutMs: 300 })
            let r = await settle(w.insert([{ id: 'a' }, { id: 'b' }]), seq)
            assert.equal(r.err.message, MSG_UNDO)
            assert.equal(r.err.code, undefined)
            assert.equal(r.err.cause.code, 'TIMEOUT')
            assert.equal(logs.length, 1)
        })

        it('insert of two rows on a standalone server: only the insert is not answered: rejects with code TIMEOUT and what was written is removed', async function() {
            this.timeout(10000)
            let { f, w, seq } = await mk({
                hook: (name, c, x) => {
                    if (name === 'insert') {
                        x.run(c)
                        return 'hang'
                    }
                },
            }, { queryTimeoutMs: 300 })
            let r = await settle(w.insert([{ id: 'a' }, { id: 'b' }]), seq)
            assert.equal(r.err.code, 'TIMEOUT')
            assert.deepEqual(f.rows('worm.t'), [])
        })

        it('closing the connection is not answered either (endSessions): still settles', async function() {
            this.timeout(10000)
            let { w, seq } = await mk({ hook: (name) => (/^(find|endSessions)$/.test(name) ? 'hang' : undefined) }, { queryTimeoutMs: 300 })
            let r = await settle(w.select(), seq)
            assert.equal(r.err.code, 'TIMEOUT')
            let r2 = await settle(w.insert({ id: 'a' }), seq)
            assert.deepEqual(r2.v, { n: 1, nInserted: 1, ok: 1 })
        })

        //整機不回應: 操作之指令送達後, 新舊連線皆不再回覆; 監控連線先逾時而中斷執行中之指令, 所拋為MongoNetworkError之子類, 逾時錯誤在其cause
        for (let [op, fn, cmd, kind] of [
            ['insert', (w) => w.insert({ id: 'a' }), 'insert', 'outer'],
            ['delAll', (w) => w.delAll(), 'delete', 'outer'],
            ['insertBulk', (w) => w.insertBulk([{ id: 'a' }, { id: 'b' }]), 'insert', 'cause'],
        ]) {
            it(`${op}: the whole server stops answering before the limit of the command is reached: code TIMEOUT${kind === 'cause' ? ' in the cause' : ''}`, async function() {
                this.timeout(20000)
                let stop = false
                let { w, seq } = await mk({
                    hook: (name) => {
                        stop = stop || name === cmd
                        return stop ? 'hang' : undefined
                    },
                }, { connectTimeoutMs: 700, queryTimeoutMs: 60000 }, '?heartbeatFrequencyMS=500&connectTimeoutMS=1500')
                let r = await settle(fn(w), seq, 15000)
                let err = kind === 'cause' ? r.err.cause : r.err
                assert.equal(err.code, 'TIMEOUT')
                assert.match(err.message, /interrupted due to server monitor timeout/)
                if (kind === 'cause') {
                    assert.deepEqual([r.err.code, r.err.message], [undefined, MSG_UNDO])
                }
                assert.deepEqual(seq, [['error', op, r.err.message], ['settled']])
            })
        }

        it('no answer to hello, connectTimeoutMs 500: rejects with code TIMEOUT', async function() {
            this.timeout(10000)
            for (let op of ['select', 'insert', 'delAllGfs']) {
                let { w, seq } = await mk({ hook: () => 'hang' }, { connectTimeoutMs: 500 })
                let r = await settle(ops[op].fn(w), seq)
                assert.equal(r.err.name, 'MongoServerSelectionError')
                assert.equal(r.err.code, 'TIMEOUT')
                assert.deepEqual(seq, [['error', op, r.err.message], ['settled']])
            }
        })

    })


    describe('control: errors that are not a time limit are not marked', function() {

        it('the connection is cut: code stays undefined', async function() {
            let { w, seq } = await mk({ hook: (name) => (/^(insert|find)$/.test(name) ? 'close' : undefined) }, { queryTimeoutMs: 300 })
            for (let op of ['insert', 'insertBulk', 'select']) {
                let r = await settle(ops[op].fn(w), seq)
                assert.equal(r.err.code, undefined, op)
            }
        })

        it('a network error counts as a time limit only when its cause is the time limit of the driver', async function() {
            let tmo = new mongodb.MongoNetworkTimeoutError('t timed out')
            for (let [nm, err, code] of [
                ['network error, cause is a time limit', new mongodb.MongoNetworkError('m', { cause: tmo }), 'TIMEOUT'],
                ['network error, cause is another network error', new mongodb.MongoNetworkError('m', { cause: new mongodb.MongoNetworkError('reset') }), undefined],
                ['network error without cause', new mongodb.MongoNetworkError('m'), undefined],
                ['error of another class, cause is a time limit', new Error('m', { cause: tmo }), undefined],
            ]) {
                let r = await run(build({ col: { find: () => err } }).w, (w) => w.select())
                assert.equal(r.rej.code, code, nm)
            }
        })

        it('a duplicate primary key: code stays 11000', async function() {
            let { f, w, seq } = await mk({}, { queryTimeoutMs: 300 })
            f.seed('worm.t', { _id: 'x', id: 'a' })
            let r = await settle(w.insertBulk({ id: 'a' }), seq)
            assert.equal(r.err.code, 11000)
        })

        it('a foreign value of any shape is passed through: an existing code is kept, a revoked Proxy does not break the operation', async function() {
            let timeout = Object.assign(new mongodb.MongoNetworkTimeoutError('t1 timed out'), { code: 'OWN' })
            let r = await run(build({ col: { find: () => timeout } }).w, (w) => w.select())
            assert.equal(r.rej, timeout)
            assert.equal(r.rej.code, 'OWN')

            let px = Proxy.revocable({}, {})
            px.revoke()
            r = await run(build({ col: { find: () => px.proxy } }).w, (w) => w.select())
            assert.equal(r.has, true)
            assert.equal(r.evs.length, 1)
            assert.equal(typeof r.evs[0][1], 'string')
        })

        it('an accessor of a foreign value is not executed for judging a time limit', async function() {
            let n = 0
            let err = Object.defineProperty(new Error('plain'), 'errorResponse', {
                enumerable: false,
                get() {
                    n++
                    return new mongodb.MongoNetworkTimeoutError('nested')
                },
            })
            let r = await run(build({ col: { find: () => err } }).w, (w) => w.select())
            assert.equal(r.rej.code, undefined)
            assert.equal(n, 0)
        })

        it('a value that cannot be changed is passed through as is', async function() {
            let err = Object.freeze(new mongodb.MongoNetworkTimeoutError('frozen timed out'))
            let r = await run(build({ col: { find: () => err } }).w, (w) => w.select())
            assert.equal(r.rej.message, 'frozen timed out')
        })

    })


    describe('red: values of the two options', function() {

        //real, 本實例交給驅動之選項, 經真實驅動解析後之實際值
        let real = async (opt) => {
            let { w, rec } = build({}, opt)
            await w.select()
            let client = new mongodb.MongoClient(rec.urls[0], rec.options[0])
            let { serverSelectionTimeoutMS, socketTimeoutMS } = client.options
            await client.close()
            return [serverSelectionTimeoutMS, socketTimeoutMS]
        }
        let U = 'mongodb://127.0.0.1:1'

        it('defaults: 30000 and 300000', async function() {
            assert.deepEqual(await real({}), [30000, 300000])
        })

        for (let [nm, v, want] of [['1', 1, 1], ['"500"', '500', 500], ['2147483647', 2147483647, 2147483647]]) {
            it(`valid value ${nm} is used`, async function() {
                assert.deepEqual(await real({ connectTimeoutMs: v }), [want, 300000])
                assert.deepEqual(await real({ queryTimeoutMs: v }), [30000, want])
            })
        }

        for (let [nm, v] of [['0', 0], ['-1', -1], ['1.5', 1.5], ['"abc"', 'abc'], ['""', ''], ['NaN', NaN], ['Infinity', Infinity], ['2147483648', 2147483648], ['null', null], ['true', true], ['{}', {}], ['[5]', [5]]]) {
            it(`readable but invalid value ${nm} falls back to the default`, async function() {
                assert.deepEqual(await real({ connectTimeoutMs: v, queryTimeoutMs: v }), [30000, 300000])
            })
        }

        it('order: option, then the parameter in the connection string (any letter case), then the default', async function() {
            assert.deepEqual(await real({ url: `${U}/?socketTimeoutMS=700` }), [30000, 700])
            assert.deepEqual(await real({ url: `${U}/?w=1&sockettimeoutms=700` }), [30000, 700])
            assert.deepEqual(await real({ url: `${U}/?socketTimeoutMS=700`, queryTimeoutMs: 900 }), [30000, 900])
            assert.deepEqual(await real({ url: `${U}/?socketTimeoutMS=700`, queryTimeoutMs: 0 }), [30000, 700])
            assert.deepEqual(await real({ url: `${U}/?serverSelectionTimeoutMS=800` }), [800, 300000])
            assert.deepEqual(await real({ url: `${U}/?serverSelectionTimeoutMS=800`, connectTimeoutMs: 900 }), [900, 300000])
            //名稱只是相似者不算
            assert.deepEqual(await real({ url: `${U}/?appName=socketTimeoutMS` }), [30000, 300000])
        })

        it('read once at construction: later changes to opt have no effect', async function() {
            let n = 0
            let opt = {
                url: U,
                get queryTimeoutMs() {
                    n++
                    return 700
                },
                connectTimeoutMs: 800,
            }
            let { w, rec } = build({}, opt)
            opt.connectTimeoutMs = 1
            await w.select()
            await w.select()
            assert.deepEqual(rec.options.map((v) => v), [{ serverSelectionTimeoutMS: 800, socketTimeoutMS: 700 }, { serverSelectionTimeoutMS: 800, socketTimeoutMS: 700 }])
            assert.equal(n, 1)
        })

        for (let key of ['connectTimeoutMs', 'queryTimeoutMs']) {
            it(`${key} that throws while being read: the constructor throws a fixed message`, function() {
                let px = Proxy.revocable({}, {})
                px.revoke()
                assert.throws(() => WOrm({ [key]: px.proxy }), { message: `invalid opt.${key}: must be a readable value` })
                assert.throws(() => WOrm(Object.defineProperty({}, key, {
                    get() {
                        throw new Error('getter TRAP')
                    },
                })), { message: `invalid opt.${key}: must be a readable value` })
            })
        }

        it('a very short connectTimeoutMs against a server that is not started: code TIMEOUT', async function() {
            let f = await fakeMongod()
            await f.stop()
            let seq = []
            let r = await settle(WOrm({ url: f.url, db: 'worm', cl: 't', connectTimeoutMs: 200 }).select(), seq)
            assert.equal(r.err.code, 'TIMEOUT')
            assert.equal(r.err.name, 'MongoServerSelectionError')
        })

    })

})
