import assert from 'assert/strict'
import { fork } from 'child_process'
import mongodb from 'mongodb'
import WOrm from '../../src/WOrmMongodb.mjs'


//rulebook R-ATOMIC-01、R-KEYNAME-01: insert之全有全無於真實伺服器之行為, standalone(補償)與replica set(交易)之期望相同, 故兩個測試檔共用本檔之案
//  atomicCases({ kind, getUrl, db }): kind為部署名稱字串, getUrl回傳連線字串(容器於before才取得埠, 故為函數), db為資料庫名稱字串
//標red者於修改前之行為為: 衝突者被略過而回ok為1, 或其餘列留存於庫內


//rej, 取reject之值, 未reject者拋錯
let rej = async (p) => {
    let r = await p.then((v) => ({ v }), (err) => ({ err }))
    assert.ok('err' in r, `應reject而實際resolve: ${String(JSON.stringify(r.v)).slice(0, 200)}`)
    return r.err
}

//genRace, 起兩個子行程, 回傳{ go, stop }, go令兩者同時各insert一批並取回結果
let genRace = async () => {
    let ps = await Promise.all([0, 1].map(() => new Promise((resolve, reject) => {
        let p = fork('./test/tools/atomicWorker.mjs', [], { windowsHide: true })
        p.once('error', reject)
        p.once('message', () => resolve(p))
    })))
    return {
        go: (msgs) => Promise.all(ps.map((p, k) => new Promise((resolve) => {
            p.once('message', resolve)
            p.send(msgs[k])
        }))),
        stop: () => Promise.all(ps.map((p) => new Promise((resolve) => {
            p.once('exit', resolve)
            p.send('exit')
        }))),
    }
}


let atomicCases = ({ kind, getUrl, db }) => {
    let client = null
    let nCl = 0

    //mk, 每案一個資料表; email為true者先於id_1建立email之唯一索引, 使兩者皆衝突時伺服器先回報email; validator為資料表之驗證條件
    let mk = async ({ email = false, validator = null, seeds = [], qs = '' } = {}) => {
        let cl = `atomic${++nCl}`
        let col = client.db(db).collection(cl)
        await col.drop().catch(() => {})
        if (validator !== null) {
            await client.db(db).createCollection(cl, { validator })
        }
        if (email) {
            await col.createIndex({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } })
        }
        if (seeds.length > 0) {
            await col.insertMany(seeds)
        }
        let url = getUrl()
        let opt = { url: qs === '' ? url : `${url}${url.includes('?') ? '&' : '/?'}${qs}`, db, cl }
        let w = WOrm(opt)
        let evs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        let ids = async () => (await col.find({}, { projection: { _id: 0, id: 1 } }).toArray()).map((v) => v.id).sort()
        return { cl, col, opt, w, evs, ids }
    }

    before(async function() {
        client = new mongodb.MongoClient(getUrl())
        await client.connect()
    })

    after(async function() {
        await client.close()
    })


    describe(`red: insert writes all rows or none (${kind})`, function() {

        it('single row, only email conflicts: rejects with code 11000 naming email_1, one error event, nothing changed', async function() {
            let { w, evs, ids } = await mk({ email: true, seeds: [{ id: '1', email: 'a' }] })
            let err = await rej(w.insert({ id: '2', email: 'a' }))
            assert.equal(err.code, 11000)
            assert.match(err.message, /^E11000 duplicate key error collection: \S+ index: email_1 /)
            assert.deepEqual(evs, [['insert', err.message]])
            assert.deepEqual(await ids(), ['1'])
        })

        it('the email itself contains "index: id_1 dup key": still rejects', async function() {
            let email = 'x index: id_1 dup key'
            let { w, ids } = await mk({ email: true, seeds: [{ id: '1', email }] })
            assert.equal((await rej(w.insert({ id: '2', email }))).code, 11000)
            assert.deepEqual(await ids(), ['1'])
        })

        it('existing, valid, failing validation, valid: rejects with code 121 and only the original row is stored', async function() {
            let { w, evs, ids } = await mk({ validator: { bad: { $exists: false } }, seeds: [{ id: '1' }] })
            let err = await rej(w.insert([{ id: '1' }, { id: '2' }, { id: '3', bad: true }, { id: '4' }]))
            assert.equal(err.code, 121)
            assert.equal(err.message, 'Document failed validation')
            assert.equal(evs.length, 1)
            assert.deepEqual(await ids(), ['1'])
        })

        it('existing, conflict on email, failing validation: the error is that of the first real failure, in either order', async function() {
            let { w, ids } = await mk({ email: true, validator: { bad: { $exists: false } }, seeds: [{ id: '1' }, { id: '9', email: 'a' }] })
            let err = await rej(w.insert([{ id: '1' }, { id: '2', email: 'a' }, { id: '3', bad: true }]))
            assert.equal(err.code, 11000)
            assert.match(err.message, /^E11000 duplicate key error collection: \S+ index: email_1 /)
            err = await rej(w.insert([{ id: '1' }, { id: '3', bad: true }, { id: '2', email: 'a' }]))
            assert.deepEqual([err.code, err.message], [121, 'Document failed validation'])
            assert.deepEqual(await ids(), ['1', '9'])
        })

        it('an existing row and a repeated id before the failing row: its index in writeErrors is the position in the input', async function() {
            let { w, ids } = await mk({ validator: { bad: { $exists: false } }, seeds: [{ id: '1' }] })
            let err = await rej(w.insert([{ id: '1' }, { id: '2' }, { id: '2' }, { id: '3' }, { id: '4', bad: true }]))
            assert.deepEqual(err.writeErrors.map((v) => v.err).filter((v) => v.code === 121).map((v) => v.index), [4])
            assert.deepEqual(await ids(), ['1'])
        })

        for (let op of ['insert', 'insertBulk']) {
            it(`${op}, forceServerObjectId=true in the connection string: none of a failed batch remains`, async function() {
                let { w, ids } = await mk({ validator: { bad: { $exists: false } }, seeds: [{ id: '1' }], qs: 'forceServerObjectId=true' })
                assert.equal((await rej(w[op]([{ id: '2' }, { id: '3', bad: true }, { id: '4' }]))).code, 121)
                assert.deepEqual(await ids(), ['1'])
            })
        }

        it('25000 rows, one email conflicts: rejects and the number of rows is unchanged', async function() {
            this.timeout(180000)
            let { w, col } = await mk({ email: true, seeds: [{ id: 'old', email: 'a' }] })
            let rows = Array.from({ length: 25000 }, (v, k) => (k === 12345 ? { id: `r${k}`, email: 'a' } : { id: `r${k}` }))
            assert.equal((await rej(w.insert(rows))).code, 11000)
            assert.equal(await col.countDocuments({}), 1)
        })

    })


    describe(`control: insert skips existing primary keys (${kind})`, function() {

        it('the same row sent again while email_1 is checked first: skipped, no error event', async function() {
            let { w, evs } = await mk({ email: true, seeds: [{ id: '1', email: 'a' }] })
            assert.deepEqual(await w.insert({ id: '1', email: 'a' }), { n: 1, nInserted: 0, ok: 1 })
            assert.deepEqual((await w.insert([{ id: '1', email: 'a' }, { id: '2', email: 'b' }], { returnList: true })).map((v) => v.nInserted), [0, 1])
            assert.deepEqual(evs, [])
        })

        it('ids 2, 2, 3 with 3 existing: positions follow the input and the first of the repeated ids is stored', async function() {
            let { w, col } = await mk({ seeds: [{ id: '3', v: 'keep' }] })
            assert.deepEqual((await w.insert([{ id: '2', v: 'first' }, { id: '2', v: 'second' }, { id: '3', v: 'new' }], { returnList: true })).map((v) => v.nInserted), [1, 0, 0])
            assert.deepEqual(await col.find({}, { projection: { _id: 0 } }).sort({ id: 1 }).toArray(), [{ id: '2', v: 'first' }, { id: '3', v: 'keep' }])
        })

        it('w=0 in the connection string with returnList: nInserted is 0 as the outcome is unknown', async function() {
            let { w } = await mk({ qs: 'w=0' })
            assert.deepEqual(await w.insert([{ id: '1' }], { returnList: true }), [{ n: 1, nInserted: 0, ok: 1 }])
        })

        it('25000 rows, 100 of them existing: the rest are written', async function() {
            this.timeout(180000)
            let { w, col } = await mk({ seeds: Array.from({ length: 100 }, (v, k) => ({ id: `r${k * 250}`, v: 'keep' })) })
            assert.deepEqual(await w.insert(Array.from({ length: 25000 }, (v, k) => ({ id: `r${k}` }))), { n: 25000, nInserted: 24900, ok: 1 })
            assert.deepEqual([await col.countDocuments({}), await col.countDocuments({ v: 'keep' })], [25000, 100])
        })

        it('two processes insert 50 rows each, 25 ids in common, 5 rounds: both resolve, every id is written by exactly one of them', async function() {
            this.timeout(180000)
            let race = await genRace()
            try {
                for (let i = 0; i < 5; i++) {
                    let { opt, w, ids } = await mk()
                    await w.insert({ id: 'x' })
                    let mkRows = (from, n0) => Array.from({ length: 50 }, (v, k) => ({ id: `r${n0 + k}`, from }))
                    let rs = await race.go([{ opt, rows: mkRows('p0', 0) }, { opt, rows: mkRows('p1', 25) }])
                    assert.deepEqual(rs.map((v) => v.err), [undefined, undefined])
                    assert.equal(rs.flatMap((v) => v.res).filter((v) => v.nInserted === 1).length, 75)
                    assert.equal((await ids()).length, 76)

                    //各方所得之逐筆結果與庫內之來源一致
                    let got = Object.fromEntries((await w.select()).map((v) => [v.id, v.from]))
                    rs[0].res.forEach((v, k) => assert.equal(got[`r${k}`] === 'p0', v.nInserted === 1))
                    rs[1].res.forEach((v, k) => assert.equal(got[`r${25 + k}`] === 'p1', v.nInserted === 1))
                }
            }
            finally {
                await race.stop()
            }
        })

    })


    describe(`known difference: the row exists and would also fail validation (${kind})`, function() {

        it('one row: the server reports the validation first, so it rejects', async function() {
            let { w } = await mk({ validator: { bad: { $exists: false } }, seeds: [{ id: '1' }] })
            assert.equal((await rej(w.insert({ id: '1', bad: true }))).code, 121)
        })

        it(`several rows: ${kind === 'standalone' ? 'rejects likewise' : 'looked up first and never sent, so it is skipped'}`, async function() {
            let { w, ids } = await mk({ validator: { bad: { $exists: false } }, seeds: [{ id: '1' }] })
            let p = w.insert([{ id: '1', bad: true }, { id: '2' }])
            if (kind === 'standalone') {
                assert.equal((await rej(p)).code, 121)
                assert.deepEqual(await ids(), ['1'])
                return
            }
            assert.deepEqual(await p, { n: 2, nInserted: 1, ok: 1 })
            assert.deepEqual(await ids(), ['1', '2'])
        })

    })


    describe(`key names against a real server (${kind})`, function() {

        it('red: insertBulk with the _id of an existing row: rejects and that row remains', async function() {
            let { w, col } = await mk({ seeds: [{ _id: 'k1', id: 'old', v: 'keep' }] })
            assert.equal((await rej(w.insertBulk([{ _id: 'k1', id: 'new' }]))).message, 'invalid data: key is reserved at [data[0]._id]')
            assert.deepEqual(await col.find({}).toArray(), [{ _id: 'k1', id: 'old', v: 'keep' }])
        })

        it('red: save with a dotted key: ok 0, the nested field of the stored row is not rewritten', async function() {
            let { w } = await mk({ seeds: [{ id: '1', profile: { role: 'user' } }] })
            assert.deepEqual(await w.save({ 'id': '1', 'profile.role': 'admin' }), [{ n: 1, nInserted: 0, nModified: 0, ok: 0, err: 'invalid data: key contains "." at [data[0].<invalid key>]' }])
            assert.deepEqual(await w.select(), [{ id: '1', profile: { role: 'user' } }])
        })

        it('control: keys inside nested objects are stored and read back unchanged', async function() {
            let { w } = await mk()
            let row = { id: '1', a: { 'b.c': 1, '_id': 2, '$d': 3 } }
            assert.deepEqual(await w.insert(row), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await w.select(), [row])
        })

        it('control: save with an empty key is refused by the server for that row only, nothing is written', async function() {
            let { w, evs, ids } = await mk()
            let r = await w.save([{ 'id': '1', '': 1 }, { id: '2' }])
            assert.deepEqual(r.map((v) => v.ok), [0, 1])
            assert.ok(r[0].err.length > 0)
            assert.equal(evs.length, 1)
            assert.deepEqual(await ids(), ['2'])
        })

    })

    return { mk, rej, getClient: () => client }
}


export default atomicCases
