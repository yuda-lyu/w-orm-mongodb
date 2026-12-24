import assert from 'assert/strict'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-ATOMIC-01: insert只略過主鍵已存在者, 其餘任何失敗皆整批reject且本批不寫入; insertBulk於standalone之補償亦同
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 核對送出之指令與庫內結果, 不需docker; 真實伺服器之交易與撞鍵行為另見api-basic、api-insertbulk-rs


let N = 'worm.t'
let DUP = 'E11000 duplicate key error collection: worm.t index: '
let MSG_UNDO = 'can not undo partial insert, some data may remain'


describe('unit-insertatomic', function() {
    let fs = []

    //mk, 起假mongod與實例, 收集error、change事件與診斷輸出
    let mk = async (cfg = {}, opt = {}) => {
        let f = await fakeMongod(cfg)
        fs.push(f)
        let logs = []
        let w = WOrm({ url: f.url, db: 'worm', cl: 't', funLog: (label, safe, detail) => logs.push({ label, safe, detail }), ...opt })
        let evs = []
        let chs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        w.on('change', (mode, data, res) => chs.push([mode, res]))
        return { f, w, evs, chs, logs }
    }

    //rej, 取reject之值, 未reject者拋錯
    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        return r.err
    }

    //cut, 取某指令之全部紀錄
    let cut = (f, name) => f.cmds.filter((c) => Object.keys(c)[0] === name)

    //txOf, 指令所屬之交易: 工作階段、交易序號、autocommit(交易內者恆為false)
    let txOf = (c) => [c.lsid && c.lsid.id.toString('hex'), String(c.txnNumber), c.autocommit]

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    for (let rs of [false, true]) {
        let kind = rs ? 'replica set' : 'standalone'

        describe(`red: only an existing primary key is skipped, any other failure rejects the whole batch (${kind})`, function() {

            it('single row, only another unique field conflicts: rejects with the server error, one error event, nothing written', async function() {
                let { f, w, evs, chs } = await mk({ rs })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email: 'a' })
                let err = await rej(w.insert({ id: '2', email: 'a' }))
                assert.equal(err.code, 11000)
                assert.equal(err.message, `${DUP}email_1 dup key: { email: "a" }`)
                assert.deepEqual(evs, [['insert', err.message]])
                assert.deepEqual(chs, [])
                assert.deepEqual(f.rows(N), [{ id: '1', email: 'a' }])
            })

            it('three new rows, the second conflicts on another unique field: rejects and none of the batch remains', async function() {
                let { f, w, evs } = await mk({ rs })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email: 'a' })
                let err = await rej(w.insert([{ id: '2', email: 'b' }, { id: '3', email: 'a' }, { id: '4', email: 'c' }]))
                assert.equal(err.code, 11000)
                assert.equal(err.message, `${DUP}email_1 dup key: { email: "a" }`)
                assert.equal(evs.length, 1)
                assert.deepEqual(f.rows(N), [{ id: '1', email: 'a' }])
            })

            it('existing, valid, failing validation, valid: rejects with the validation error (not the skipped duplicate) and none of the batch remains', async function() {
                let { f, w, evs } = await mk({ rs, validate: (n, d) => d.bad !== true })
                f.seed(N, { _id: 'x', id: '1' })
                let err = await rej(w.insert([{ id: '1' }, { id: '2' }, { id: '3', bad: true }, { id: '4' }]))
                assert.equal(err.code, 121)
                assert.equal(err.message, 'Document failed validation')
                assert.deepEqual(evs, [['insert', 'Document failed validation']])
                assert.deepEqual(f.rows(N), [{ id: '1' }])
            })

            it('existing, conflict on another unique field, failing validation: the error is that of the first real failure', async function() {
                let { f, w, evs } = await mk({ rs, validate: (n, d) => d.bad !== true })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email: 'a' })
                let m = `${DUP}email_1 dup key: { email: "a" }`
                let err = await rej(w.insert([{ id: '1' }, { id: '2', email: 'a' }, { id: '3', bad: true }]))
                assert.deepEqual([err.code, err.message], [11000, m])
                assert.deepEqual(evs, [['insert', m]])

                //後兩筆對調
                err = await rej(w.insert([{ id: '1' }, { id: '3', bad: true }, { id: '2', email: 'a' }]))
                assert.deepEqual([err.code, err.message], [121, 'Document failed validation'])
                assert.deepEqual(f.rows(N), [{ id: '1', email: 'a' }])
            })

            it('writeErrors: every index is the position in the input, not the position among the rows sent', async function() {
                let { f, w } = await mk({ rs, validate: (n, d) => d.bad !== true })
                f.seed(N, { _id: 'x', id: 'e' })
                let err = await rej(w.insert([{ id: 'e' }, { id: 'n1' }, { id: 'n1' }, { id: 'n2' }, { id: 'n3', bad: true }]))
                assert.equal(err.code, 121)

                //standalone送出已存在者, 故其逐筆錯誤亦在內
                assert.deepEqual(err.writeErrors.map((v) => [v.err.index, v.err.code]), rs ? [[4, 121]] : [[0, 11000], [4, 121]])
                assert.deepEqual(f.rows(N), [{ id: 'e' }])
            })

            it('writeErrors: a conflict on another unique field: its index is the position in the input too (replica set: raised by the second attempt)', async function() {
                let { f, w } = await mk({ rs })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: 'e', email: 'a' })
                let err = await rej(w.insert([{ id: 'e', email: 'e' }, { id: 'n1', email: 'b' }, { id: 'n1', email: 'c' }, { id: 'n2', email: 'a' }]))
                assert.equal(err.message, `${DUP}email_1 dup key: { email: "a" }`)
                assert.deepEqual(err.writeErrors.map((v) => v.err.index), rs ? [3] : [0, 3])
                assert.deepEqual(f.rows(N), [{ id: 'e', email: 'a' }])
            })

            it('a row whose prototype swallows assignments: _id is still set, so nothing of the batch remains', async function() {
                let { f, w } = await mk({ rs, validate: (n, d) => d.bad !== true })
                let mkRow = () => Object.defineProperty(Object.create(new Proxy({}, { set: () => true })), 'id', { value: 'p', writable: true, enumerable: true, configurable: true })
                for (let op of ['insert', 'insertBulk']) {
                    let err = await rej(w[op]([mkRow(), { id: 'z', bad: true }]))
                    assert.equal(err.message, 'Document failed validation')
                    assert.deepEqual(f.rows(N), [])
                }
            })

            it('the conflicting value itself contains "index: id_1 dup key": still judged by the index name', async function() {
                let { f, w } = await mk({ rs })
                let email = 'x index: id_1 dup key'
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email })
                let err = await rej(w.insert({ id: '2', email }))
                assert.equal(err.code, 11000)
                assert.deepEqual(f.rows(N), [{ id: '1', email }])
            })

        })

        describe(`control: unchanged results of insert (${kind})`, function() {

            it('the same row sent again while another unique index is checked first: skipped, no error event', async function() {
                let { f, w, evs } = await mk({ rs })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email: 'a' })
                assert.deepEqual(await w.insert({ id: '1', email: 'a' }), { n: 1, nInserted: 0, ok: 1 })
                assert.deepEqual(await w.insert([{ id: '1', email: 'a' }, { id: '2', email: 'b' }], { returnList: true }), [{ n: 1, nInserted: 0, ok: 1 }, { n: 1, nInserted: 1, ok: 1 }])
                assert.deepEqual(evs, [])
                assert.deepEqual(f.rows(N), [{ id: '1', email: 'a' }, { id: '2', email: 'b' }])
            })

            it('returnList: the second of three rows exists', async function() {
                let { f, w } = await mk({ rs })
                f.seed(N, { _id: 'x', id: 'b', v: 'keep' })
                assert.deepEqual((await w.insert([{ id: 'a' }, { id: 'b', v: 'new' }, { id: 'c' }], { returnList: true })).map((v) => v.nInserted), [1, 0, 1])
                assert.deepEqual(f.rows(N), [{ id: 'b', v: 'keep' }, { id: 'a' }, { id: 'c' }])
            })

            it('ids 2, 2, 3 in one batch: the first one is written, positions follow the input', async function() {
                let { f, w, chs } = await mk({ rs })
                let rows = [{ id: '2', v: 'first' }, { id: '2', v: 'second' }, { id: '3', v: 'third' }]
                assert.deepEqual((await w.insert(rows, { returnList: true })).map((v) => v.nInserted), [1, 0, 1])
                assert.deepEqual(f.rows(N), [{ id: '2', v: 'first' }, { id: '3', v: 'third' }])
                assert.deepEqual(await w.insert(rows), { n: 3, nInserted: 0, ok: 1 })
                assert.equal(chs.length, 2)
                assert.deepEqual(rows, [{ id: '2', v: 'first' }, { id: '2', v: 'second' }, { id: '3', v: 'third' }])
            })

            it('all rows exist, and all rows are new', async function() {
                let { f, w } = await mk({ rs })
                assert.deepEqual(await w.insert([{ id: 'a' }, { id: 'b' }]), { n: 2, nInserted: 2, ok: 1 })
                assert.deepEqual(await w.insert([{ id: 'a' }, { id: 'b' }]), { n: 2, nInserted: 0, ok: 1 })
                assert.equal(f.rows(N).length, 2)
            })

            it('the data argument of the change event keeps every input row with _id and its own fields', async function() {
                let { w } = await mk({ rs })
                let got = null
                w.on('change', (mode, data) => {
                    got = data
                })
                await w.insert([{ id: 'a', v: 1 }, { id: 'a', v: 2 }, { id: 'b', v: 3 }])
                assert.deepEqual(got.map((v) => [Object.keys(v).sort().join(), v.id, v.v]), [['_id,id,v', 'a', 1], ['_id,id,v', 'a', 2], ['_id,id,v', 'b', 3]])
                assert.equal(new Set(got.map((v) => String(v._id))).size, 3)
            })

        })
    }


    for (let rs of [false, true]) {
        for (let op of ['insert', 'insertBulk']) {
            it(`red: ${op}, forceServerObjectId=true in the connection string (${rs ? 'replica set' : 'standalone'}): every row is sent with an _id, and none of a failed batch remains`, async function() {
                let f = await fakeMongod({ rs, validate: (n, d) => d.bad !== true })
                fs.push(f)
                let w = WOrm({ url: `${f.url}/?forceServerObjectId=true`, db: 'worm', cl: 't' })
                f.seed(N, { _id: 'x', id: 'old' })
                let err = await rej(w[op]([{ id: 'a' }, { id: 'b' }, { id: 'c', bad: true }]))
                assert.deepEqual([err.code, err.message], [121, 'Document failed validation'])
                assert.deepEqual(f.rows(N), [{ id: 'old' }])
                let rids = cut(f, 'insert')[0].documents.map((v) => String(v._id))
                assert.equal(new Set(rids).size, 3)
                assert.ok(rids.every((v) => /^[0-9a-f]{24}$/.test(v)), rids.join())
            })
        }
    }


    describe('control: which path is taken', function() {

        it('one row (also after removing repeated ids): no hello for topology, no transaction, no delete', async function() {
            for (let rs of [false, true]) {
                let nHello = 0
                let { f, w } = await mk({
                    rs,
                    hook: (name, c) => {
                        //驅動之握手帶有helloOk或client, 監控帶有topologyVersion與maxAwaitTimeMS; 本套件之判定為單純之{ hello: 1 }
                        if (name === 'hello' && ['helloOk', 'client', 'topologyVersion', 'maxAwaitTimeMS'].every((k) => c[k] === undefined)) {
                            nHello++
                        }
                    },
                })
                await w.insert({ id: '1' })
                await w.insert([{ id: '2' }, { id: '2' }])
                await w.insert({ id: '1' })
                assert.equal(nHello, 0)
                assert.deepEqual(f.names(), ['createIndexes', 'insert', 'insert', 'insert'])
                assert.ok(f.cmds.every((c) => c.startTransaction === undefined))

                //對照: 2筆者確會判定拓樸, 且只判定一次
                await w.insert([{ id: '4' }, { id: '5' }])
                await w.insert([{ id: '6' }, { id: '7' }])
                assert.equal(nHello, 1)
            }
        })

        it('one row, the id exists but the server reports another failure: rejects with that failure, no lookup, no delete', async function() {
            let { f, w } = await mk({ hook: (name) => (name === 'insert' ? { n: 0, writeErrors: [{ index: 0, code: 121, errmsg: 'Document failed validation' }], ok: 1 } : undefined) })
            f.seed(N, { _id: 'x', id: '1' })
            assert.equal((await rej(w.insert({ id: '1', bad: true }))).code, 121)
            assert.deepEqual(f.names(), ['createIndexes', 'insert'])
        })

        it('the server gives no text for the failure: the message of the driver is kept', async function() {
            let { w } = await mk({ hook: (name) => (name === 'insert' ? { n: 0, writeErrors: [{ index: 0, code: 121 }], ok: 1 } : undefined) })
            let err = await rej(w.insert({ id: '1' }))
            assert.deepEqual([err.code, err.message], [121, 'write operation failed'])
        })

        for (let [nm, e] of [['an empty text', { errmsg: '' }], ['no text', {}]]) {
            it(`a skipped row first, then a real failure with ${nm}: the fixed message of the driver`, async function() {
                let { f, w, evs } = await mk({
                    hook: (name) => (name === 'insert' ? { n: 0, writeErrors: [{ index: 0, code: 11000, errmsg: `${DUP}id_1 dup key: { id: "1" }` }, { index: 1, code: 121, ...e }], ok: 1 } : undefined),
                })
                let err = await rej(w.insert([{ id: '1' }, { id: '2' }]))
                assert.deepEqual([err.code, err.message], [121, 'write operation failed'])
                assert.deepEqual(evs, [['insert', 'write operation failed']])
                assert.equal(cut(f, 'delete').length, 1)
            })
        }

        it('two rows on a replica set: looked up, inserted and committed in one transaction', async function() {
            let { f, w } = await mk({ rs: true })
            await w.insert([{ id: '1' }, { id: '2' }])
            assert.deepEqual(f.names(), ['createIndexes', 'find', 'insert', 'commitTransaction'])
            assert.equal(cut(f, 'find')[0].startTransaction, true)
            assert.deepEqual(f.cmds.slice(1).map(txOf), Array(3).fill(txOf(cut(f, 'find')[0])))
            assert.equal(txOf(cut(f, 'find')[0])[2], false)
            assert.deepEqual(cut(f, 'find')[0].filter, { id: { $in: ['1', '2'] } })
            assert.deepEqual(cut(f, 'find')[0].projection, { _id: 0, id: 1 })
        })

        it('two existing rows on a replica set: nothing is sent for insertion', async function() {
            let { f, w } = await mk({ rs: true })
            f.seed(N, { _id: 'x', id: '1' }, { _id: 'y', id: '2' })
            assert.deepEqual(await w.insert([{ id: '1' }, { id: '2' }]), { n: 2, nInserted: 0, ok: 1 })
            assert.equal(cut(f, 'insert').length, 0)
        })

        it('two rows through the router of a sharded cluster: in one transaction as well', async function() {
            let { f, w } = await mk({ mongos: true })
            await w.insert([{ id: '1' }, { id: '2' }])
            assert.deepEqual(f.names(), ['createIndexes', 'find', 'insert', 'commitTransaction'])
        })

        it('two rows on a standalone server: a single unordered insert, no lookup, no delete', async function() {
            let { f, w } = await mk()
            await w.insert([{ id: '1' }, { id: '2' }])
            assert.deepEqual(f.names(), ['createIndexes', 'insert'])
            assert.equal(cut(f, 'insert')[0].ordered, false)
        })

        it('readPreference=secondaryPreferred in the connection string: the lookups still ask for the primary', async function() {
            let { f, w } = await mk({ rs: true })
            let w2 = WOrm({ url: `${f.url}/?readPreference=secondaryPreferred`, db: 'worm', cl: 't' })
            assert.deepEqual(await w2.insert([{ id: '1' }, { id: '2' }]), { n: 2, nInserted: 2, ok: 1 })
            assert.deepEqual(await w.insert([{ id: '1' }, { id: '3' }]), { n: 2, nInserted: 1, ok: 1 })
            assert.ok(cut(f, 'find').every((c) => c.$readPreference === undefined || c.$readPreference.mode === 'primary'))
        })

    })


    describe('red: replica set, another writer inserts the same id after the lookup', function() {

        it('duplicate key inside the transaction: the whole transaction runs once more and the row is skipped', async function() {
            let k = 0
            let { f, w, evs } = await mk({
                rs: true,
                hook: (name, c, x) => {
                    //首次交易之insert到達前由他方寫入同id; 他方之列不隨交易中止而消失
                    if (name === 'insert' && k++ === 0) {
                        x.store[N].docs.push({ _id: 'z', id: '3', by: 'other' })
                    }
                },
            })
            assert.deepEqual((await w.insert([{ id: '2' }, { id: '3' }], { returnList: true })).map((v) => v.nInserted), [1, 0])
            assert.deepEqual(f.rows(N), [{ id: '3', by: 'other' }, { id: '2' }])
            assert.deepEqual(f.names(), ['createIndexes', 'find', 'insert', 'abortTransaction', 'find', 'insert', 'commitTransaction'])
            assert.deepEqual(evs, [])

            //兩次各為一個交易, 同一次之各指令屬同一交易
            let ts = f.cmds.slice(1).map((c) => txOf(c).join())
            assert.deepEqual(ts, [ts[0], ts[0], ts[0], ts[3], ts[3], ts[3]])
            assert.notEqual(ts[0], ts[3])
        })

        it('still a duplicate key at the second run: rejects, two transactions in total', async function() {
            let { f, w } = await mk({ rs: true })
            f.addIdx(N, 'email')
            f.seed(N, { _id: 'x', id: '1', email: 'a' })
            let err = await rej(w.insert([{ id: '2', email: 'b' }, { id: '3', email: 'a' }]))
            assert.equal(err.code, 11000)
            assert.equal(cut(f, 'abortTransaction').length, 2)
            assert.equal(cut(f, 'commitTransaction').length, 0)
        })

        it('the session of the first run is returned before the second one starts, so it is used again', async function() {
            let { f, w } = await mk({ rs: true })
            f.addIdx(N, 'email')
            f.seed(N, { _id: 'x', id: '1', email: 'a' })
            await rej(w.insert([{ id: '2', email: 'b' }, { id: '3', email: 'a' }]))
            let sids = cut(f, 'insert').map((c) => JSON.stringify(c.lsid))
            assert.equal(sids.length, 2)
            assert.equal(sids[0], sids[1])
        })

        it('a failure other than a duplicate key is not run again', async function() {
            let { f, w } = await mk({ rs: true, validate: () => false })
            let err = await rej(w.insert([{ id: '2' }, { id: '3' }]))
            assert.equal(err.code, 121)
            assert.equal(cut(f, 'abortTransaction').length, 1)
        })

    })


    describe('red: standalone, how a duplicate key on another unique field is told apart', function() {

        it('the lookup of the primary key fails: treated as not existing, rejects with the original duplicate key error', async function() {
            let { f, w } = await mk({ hook: (name) => (name === 'find' ? { ok: 0, code: 13, codeName: 'Unauthorized', errmsg: 'not authorized' } : undefined) })
            f.addIdx(N, 'email')
            f.seed(N, { _id: 'x', id: '1', email: 'a' })
            let err = await rej(w.insert({ id: '1', email: 'a' }))
            assert.equal(err.code, 11000)
            assert.equal(err.message, `${DUP}email_1 dup key: { email: "a" }`)
        })

        it('only the conflicting rows are looked up, and only once', async function() {
            let { f, w } = await mk()
            f.addIdx(N, 'email')
            f.seed(N, { _id: 'x', id: '1', email: 'a' }, { _id: 'y', id: '2' })
            assert.deepEqual((await w.insert([{ id: '2' }, { id: '1', email: 'a' }, { id: '3' }], { returnList: true })).map((v) => v.nInserted), [0, 0, 1])
            assert.deepEqual(cut(f, 'find').map((c) => c.filter), [{ id: { $in: ['1'] } }])
            assert.equal(cut(f, 'delete').length, 0)
        })

        it('one existing row and one real conflict, both on the other unique field: rejects with the message of the real one', async function() {
            let { f, w } = await mk()
            f.addIdx(N, 'email')
            f.seed(N, { _id: 'x', id: '1', email: 'a' }, { _id: 'y', id: '2', email: 'b' })
            let err = await rej(w.insert([{ id: '1', email: 'a' }, { id: '3', email: 'b' }, { id: '4', email: 'c' }]))
            assert.equal(err.code, 11000)
            assert.equal(err.message, `${DUP}email_1 dup key: { email: "b" }`)
            assert.deepEqual(f.rows(N), [{ id: '1', email: 'a' }, { id: '2', email: 'b' }])
        })

        it('the connection is cut during the insert: rejects, and the rows already written are removed', async function() {
            let k = 0
            let { f, w, evs } = await mk({
                hook: (name, c, x) => {
                    if (name === 'insert' && k++ === 0) {
                        x.run(c)
                        return 'close'
                    }
                },
            })
            let err = await rej(w.insert([{ id: '1' }, { id: '2' }]))
            assert.equal(err.code, undefined)
            assert.equal(evs.length, 1)
            assert.deepEqual(f.rows(N), [])
        })

    })


    describe('red: standalone, removing what was already written', function() {

        let unauth = { ok: 0, code: 13, codeName: 'Unauthorized', errmsg: 'not authorized to remove' }

        for (let op of ['insert', 'insertBulk']) {

            it(`${op}: the removal fails: fixed message, the original error as cause, one diagnostic output`, async function() {
                let { f, w, evs, logs } = await mk({ hook: (name) => (name === 'delete' ? unauth : undefined) })
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: '1', email: 'a' })
                let err = await rej(w[op]([{ id: '2', email: 'b' }, { id: '3', email: 'a' }]))
                assert.equal(err.message, MSG_UNDO)
                assert.equal(err.cause.code, 11000)
                assert.equal(err.cause.message, `${DUP}email_1 dup key: { email: "a" }`)
                assert.deepEqual(evs, [[op, MSG_UNDO]])
                assert.deepEqual(logs.map((v) => [v.label, v.safe]), [['undo partial insert failed', { mode: op, errType: 'Error', errCode: 13 }]])
                assert.equal(logs[0].detail.message, 'not authorized to remove')
                assert.deepEqual(err.cause.writeErrors.map((v) => v.err.index), [1])
            })

            it(`${op}: the removal fails: the indexes in the cause are positions in the input as well`, async function() {
                let { f, w } = await mk({ hook: (name) => (name === 'delete' ? unauth : undefined), validate: (n, d) => d.bad !== true })

                //insertBulk不去除同批重複者而全數送出, 第3筆即為衝突
                let err = await rej(w[op]([{ id: '1' }, { id: '2' }, { id: '1' }, { id: '3', bad: true }]))
                assert.equal(err.message, MSG_UNDO)
                assert.deepEqual(err.cause.writeErrors.map((v) => v.err.index), op === 'insert' ? [3] : [2, 3])
                assert.equal(cut(f, 'delete').length, 1)
            })

            it(`${op}: 10001 rows are removed in two parts, only by the _id of this batch`, async function() {
                this.timeout(60000)
                let { f, w } = await mk()
                f.addIdx(N, 'email')
                f.seed(N, { _id: 'x', id: 'old', email: 'a' })
                let rows = Array.from({ length: 10001 }, (v, k) => (k === 10000 ? { id: `r${k}`, email: 'a' } : { id: `r${k}` }))
                let err = await rej(w[op](rows))
                assert.equal(err.code, 11000)
                assert.deepEqual(cut(f, 'delete').map((c) => c.deletes[0].q._id.$in.length), [10000, 1])
                assert.deepEqual(f.rows(N), [{ id: 'old', email: 'a' }])
            })

        }

        it('insert: the removal of the first part fails: no further part is sent', async function() {
            this.timeout(60000)
            let { f, w } = await mk({ hook: (name) => (name === 'delete' ? unauth : undefined), validate: (n, d) => d.bad !== true })
            let rows = Array.from({ length: 10001 }, (v, k) => ({ id: `r${k}`, bad: k === 5 }))
            assert.equal((await rej(w.insert(rows))).message, MSG_UNDO)
            assert.equal(cut(f, 'delete').length, 1)
        })

        it('insert: 10001 rows on a replica set are looked up in two parts', async function() {
            this.timeout(60000)
            let { f, w } = await mk({ rs: true })
            f.seed(N, { _id: 'x', id: 'r10000' })
            let rows = Array.from({ length: 10001 }, (v, k) => ({ id: `r${k}` }))
            assert.deepEqual(await w.insert(rows), { n: 10001, nInserted: 10000, ok: 1 })
            assert.deepEqual(cut(f, 'find').map((c) => c.filter.id.$in.length), [10000, 1])
        })

    })


    describe('control: standalone, removing what was already written', function() {

        it('insertBulk: a duplicate primary key rejects with the driver error and removes the batch', async function() {
            let { f, w, logs } = await mk()
            f.seed(N, { _id: 'x', id: '2', v: 'keep' })
            let err = await rej(w.insertBulk([{ id: '1' }, { id: '2' }, { id: '3' }]))
            assert.equal(err.code, 11000)
            assert.equal(err.message, `${DUP}id_1 dup key: { id: "2" }`)
            assert.deepEqual(f.rows(N), [{ id: '2', v: 'keep' }])
            assert.deepEqual(logs, [])
        })

        for (let op of ['insert', 'insertBulk']) {
            it(`${op}: a row over 16 MB is refused by the driver before sending: an existing row whose _id is null is not touched`, async function() {
                this.timeout(60000)
                let { f, w } = await mk()
                f.seed(N, { _id: null, id: 'keep' })
                await rej(w[op]([{ id: 'a' }, { id: 'b', big: 'x'.repeat(17 * 1024 * 1024) }, { id: 'c' }]))
                assert.deepEqual(f.rows(N), [{ id: 'keep' }])
                assert.ok(cut(f, 'delete').every((c) => c.deletes.every((d) => d.q._id.$in.every((v) => v !== null && v !== undefined))))
            })
        }

        it('w=0: counts are unknown and stay 0', async function() {
            let f = await fakeMongod()
            fs.push(f)
            let w = WOrm({ url: `${f.url}/?w=0`, db: 'worm', cl: 't' })
            assert.deepEqual(await w.insert([{ id: '1' }, { id: '2' }]), { n: 2, nInserted: 0, ok: 1 })
        })

        it('w=0 with returnList: every nInserted is 0, the same as the total; acknowledged writes are counted (control)', async function() {
            let f = await fakeMongod()
            fs.push(f)
            f.seed(N, { _id: 'x', id: '1' })
            let mkList = (qs, rows) => WOrm({ url: `${f.url}/${qs}`, db: 'worm', cl: 't' }).insert(rows, { returnList: true })
            assert.deepEqual(await mkList('?w=0', [{ id: '1' }, { id: '2' }]), [{ n: 1, nInserted: 0, ok: 1 }, { n: 1, nInserted: 0, ok: 1 }])
            assert.deepEqual(await mkList('?w=0', [{ id: '3' }]), [{ n: 1, nInserted: 0, ok: 1 }])
            assert.deepEqual(await mkList('?w=1', [{ id: '4' }, { id: '5' }]), [{ n: 1, nInserted: 1, ok: 1 }, { n: 1, nInserted: 1, ok: 1 }])
        })

    })

})
