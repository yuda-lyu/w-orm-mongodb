import assert from 'assert/strict'
import mongodb from 'mongodb'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-ROWUNIT-01: 補主鍵以陣列之元素為單位, 同一物件於一批內出現多次而未帶主鍵者各自為一列
//rulebook R-UNDEF-01: insert、insertBulk、save之值為undefined之欄視為未給, 不寫成null亦不存入該鍵, 巢狀物件內者同
//rulebook R-EMPTYROW-01: [{}]為一列沒有主鍵之資料, 不是無數據
//rulebook R-EMPTYOPT-01: 無數據時仍檢核選項
//rulebook R-SAMEPK-01: save同批同主鍵依輸入次序套用, 以最後一筆為準
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker; 假伺服器對更新恆回nModified為1, 故「內容相同為0」另以真伺服器驗(test/lib/api-rowinput.mjs)
//  標red者於修改前為紅, 標control者修改前後皆同


let N = 'worm.t'
let MSG_DATA = 'invalid data: must be a readable value'

let u8a = () => new Uint8Array([1, 2, 3])

//reUuid, genIDSeq所產生之主鍵
let reUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$/

let revoked = () => {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}


describe('unit-rowinput', function() {
    let fs = []

    let mk = async (opt = {}, cfg = {}, qs = '') => {
        let f = await fakeMongod(cfg)
        fs.push(f)
        let w = WOrm({ url: `${f.url}${qs}`, db: 'worm', cl: 't', ...opt })
        let evs = []
        w.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        w.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
        return { f, w, evs }
    }

    //errs, 只取error事件之[操作別, 訊息]
    let errs = (evs) => evs.filter((v) => v[0] === 'error').map((v) => [v[1], v[3]])

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        return r.err
    }

    //expRows, 驗證各列之主鍵皆為自動產生且互不相同, 其餘欄位逐列相同
    let expRows = (rows, wants) => {
        assert.equal(rows.length, wants.length)
        assert.equal(new Set(rows.map((v) => v.id)).size, wants.length)
        rows.forEach((v) => assert.match(v.id, reUuid))
        assert.deepEqual(rows.map((v) => {
            let { id, ...r } = v
            return r
        }), wants)
    }

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('R-ROWUNIT-01: the same object several times in one batch', function() {

        //makes, 未帶主鍵之各種形態
        let makes = [
            ['no id key', () => ({ name: 'x' })],
            ['id undefined', () => ({ id: undefined, name: 'x' })],
            ['id null', () => ({ id: null, name: 'x' })],
            ['id empty string', () => ({ id: '', name: 'x' })],
            ['inherited id', () => Object.assign(Object.create({ id: 'a9' }), { name: 'x' })],
        ]

        for (let rs of [false, true]) {
            for (let [nm, make] of makes) {

                it(`red: insert (${rs ? 'replica set' : 'standalone'}), ${nm}: two rows, two keys`, async function() {
                    let { f, w, evs } = await mk({}, { rs })
                    let row = make()
                    assert.deepEqual(await w.insert([row, row]), { n: 2, nInserted: 2, ok: 1 })
                    expRows(f.rows(N), [{ name: 'x' }, { name: 'x' }])
                    assert.deepEqual(errs(evs), [])
                    assert.deepEqual(row, make()) //呼叫端之物件不被補值
                })

                it(`red: insertBulk (${rs ? 'replica set' : 'standalone'}), ${nm}: two rows instead of rejecting`, async function() {
                    let { f, w, evs } = await mk({}, { rs })
                    let row = make()
                    assert.deepEqual(await w.insertBulk([row, row]), { n: 2, nInserted: 2, ok: 1 })
                    expRows(f.rows(N), [{ name: 'x' }, { name: 'x' }])
                    assert.deepEqual(errs(evs), [])
                    assert.deepEqual(row, make())
                })

            }
        }

        for (let [nm, make] of makes) {
            it(`red: save, ${nm}: both rows are inserted`, async function() {
                let { f, w, evs } = await mk()
                let row = make()
                let one = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
                assert.deepEqual(await w.save([row, row]), [one, one])
                expRows(f.rows(N), [{ name: 'x' }, { name: 'x' }])
                assert.deepEqual(errs(evs), [])
                assert.deepEqual(row, make())
            })
        }

        it('red: insert returnList: every occurrence counts, also when other rows are in between', async function() {
            let { f, w } = await mk()
            let row = { name: 'x' }
            let r = await w.insert([row, { name: 'y' }, row, row], { returnList: true })
            assert.deepEqual(r.map((v) => v.nInserted), [1, 1, 1, 1])
            expRows(f.rows(N), [{ name: 'x' }, { name: 'y' }, { name: 'x' }, { name: 'x' }])
        })

        for (let op of ['insert', 'insertBulk', 'save']) {

            it(`red: ${op}: a row that is also a nested value of another row: the nested value gets neither id nor _id`, async function() {
                let { f, w } = await mk()
                let row = { name: 'x' }
                await w[op]([{ id: 'p', child: row }, row])
                assert.deepEqual(f.rows(N)[0], { id: 'p', child: { name: 'x' } })
                expRows(f.rows(N).slice(1), [{ name: 'x' }])
            })

            it(`red: ${op}: the change event carries separate rows`, async function() {
                let { w, evs } = await mk()
                let row = { name: 'x' }
                await w[op]([row, row])
                let data = evs.filter((v) => v[0] === 'change' && v[1] === op)[0][2]
                assert.equal(data.length, 2)
                assert.notEqual(data[0], data[1])
                assert.notEqual(data[0].id, data[1].id)
            })

            it(`control: ${op}: autoGenPk false still rejects the whole batch without connecting`, async function() {
                let { f, w, evs } = await mk({ autoGenPk: false })
                let row = { name: 'x' }
                let msg = 'invalid data[0].id, autoGenPk is false'
                assert.equal((await rej(w[op]([row, row]))).message, msg)
                assert.deepEqual(errs(evs), [[op, msg]])
                assert.equal(f.nConn(), 0)
            })

            it(`control: ${op}: a nested object used by two rows is stored in both`, async function() {
                let { f, w } = await mk()
                let sub = { k: 1, list: [1, { m: 2 }] }
                await w[op]([{ id: 'a', sub }, { id: 'b', sub }])
                assert.deepEqual(f.rows(N), [{ id: 'a', sub }, { id: 'b', sub }])
            })

        }

        it('control: insertGfs: the same object without id twice gives two files', async function() {
            let { f, w } = await mk()
            let row = { u8a: u8a() }
            assert.deepEqual(await w.insertGfs([row, row]), { n: 2, nInserted: 2, ok: 1 })
            let ids = f.docs(`${N}.files`).map((v) => v.filename)
            assert.equal(new Set(ids).size, 2)
            ids.forEach((v) => assert.match(v, reUuid))
            assert.deepEqual(Object.keys(row), ['u8a'])
        })

        it('control: an object with a valid id twice: insert skips the second, insertBulk rejects', async function() {
            let { f, w } = await mk()
            let row = { id: 'a', name: 'x' }
            assert.deepEqual((await w.insert([row, row], { returnList: true })).map((v) => v.nInserted), [1, 0])
            assert.equal((await rej(w.insertBulk([{ id: 'b' }, row, row]))).code, 11000)
            assert.deepEqual(f.rows(N), [{ id: 'a', name: 'x' }])
        })

        it('control: del: the same object twice is looked up twice', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 1, id: 'a' }, { _id: 2, id: 'b' })
            let row = { id: 'a' }
            assert.deepEqual((await w.del([row, row])).map((v) => [v.n, v.nDeleted, v.ok]), [[1, 1, 1], [0, 0, 1]])
            assert.deepEqual(f.rows(N), [{ id: 'b' }])
        })

        it('control: rows that cannot be a row keep their messages when copied one by one', async function() {
            let { f, w } = await mk()
            for (let [v, nm] of [[() => 1, 'function'], [new Error('e'), 'Error'], [new Map(), 'Map'], [[1], 'array'], [null, 'null'], [undefined, 'undefined']]) {
                for (let op of ['insert', 'insertBulk']) {
                    assert.equal((await rej(w[op]([{ id: 'ok' }, v]))).message, 'invalid data: not an object at [data[1]]', `${op} ${nm}`)
                }
                assert.equal((await w.save([{ id: 'ok' }, v]))[1].err, 'invalid data: not an object at [data[1]]', nm)
            }

            //複本保留函數與Error之原值(cloneDeep對頂層者回傳空物件), error事件所收之數據同輸入
            for (let v of [() => 1, new Error('e')]) {
                let { w, evs } = await mk()
                await rej(w.insert([v]))
                await rej(w.insert([{ id: 'ok' }, v]))
                assert.deepEqual(evs.map((e) => e[2].length), [1, 2])
                assert.equal(evs[0][2][0], v)
                assert.equal(evs[1][2][1], v)
            }

            //陣列之空位視為undefined
            let holes = [{ id: 'ok2' }]
            holes[2] = { id: 'ok3' }
            assert.equal((await rej(w.insert(holes))).message, 'invalid data: not an object at [data[1]]')
            assert.deepEqual(f.rows(N), [{ id: 'ok' }])
        })

    })


    describe('R-UNDEF-01: save treats a field whose value is undefined as not given', function() {

        //sets, 送往伺服器之各$set
        let sets = (f) => f.cmds.filter((c) => c.update).map((c) => c.updates[0].u.$set)

        for (let autoInsert of [true, false]) {

            it(`red: existing row, autoInsert ${autoInsert}: the stored value stays and is not turned into null`, async function() {
                let { f, w } = await mk()
                f.seed(N, { _id: 1, id: 'a', name: 'n', value: 1 })
                let v = { id: 'a', name: undefined, value: 2 }
                let r = await w.save(v, { autoInsert })
                assert.deepEqual([r[0].n, r[0].nInserted, r[0].ok], [1, 0, 1])
                assert.deepEqual(f.rows(N), [{ id: 'a', name: 'n', value: 2 }])
                assert.deepEqual(sets(f), [{ id: 'a', value: 2 }])
                assert.deepEqual(Object.keys(v), ['id', 'name', 'value']) //呼叫端之物件不被改寫
            })

            it(`red: existing row, autoInsert ${autoInsert}: only undefined fields: ok 1 and nothing but the id is sent`, async function() {
                let { f, w, evs } = await mk()
                f.seed(N, { _id: 1, id: 'a', name: 'n' })
                let r = await w.save({ id: 'a', name: undefined, other: undefined }, { autoInsert })
                assert.deepEqual([r[0].n, r[0].nInserted, r[0].ok], [1, 0, 1])
                assert.deepEqual(f.rows(N), [{ id: 'a', name: 'n' }])
                assert.deepEqual(sets(f), [{ id: 'a' }])
                assert.deepEqual(errs(evs), [])
            })

        }

        it('red: a new row is stored without the key', async function() {
            let { f, w } = await mk()
            assert.deepEqual(await w.save([{ id: 'a', name: undefined, value: 1 }, { name: undefined }]), [
                { n: 1, nInserted: 1, nModified: 0, ok: 1 },
                { n: 1, nInserted: 1, nModified: 0, ok: 1 },
            ])
            assert.deepEqual(f.rows(N)[0], { id: 'a', value: 1 })
            assert.deepEqual(Object.keys(f.rows(N)[1]), ['id'])
        })

        it('control: only undefined fields and no such row, autoInsert false: n is 0 and nothing is written', async function() {
            let { f, w } = await mk()
            assert.deepEqual(await w.save({ id: 'a', name: undefined }, { autoInsert: false }), [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
            assert.deepEqual(f.rows(N), [])
        })

        it('control: null is a value: it is written', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 1, id: 'a', name: 'n' })
            await w.save({ id: 'a', name: null })
            assert.deepEqual(f.rows(N), [{ id: 'a', name: null }])
        })

        it('red: nested: a key whose value is undefined is left out at any depth, the field itself is replaced as a whole', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 1, id: 'a', meta: { x: 5, y: 6 }, keep: 1 })
            await w.save({ id: 'a', meta: { x: undefined, z: { p: undefined, q: 1 } }, list: [{ k: undefined, m: 2 }] })
            assert.deepEqual(f.rows(N), [{ id: 'a', meta: { z: { q: 1 } }, keep: 1, list: [{ m: 2 }] }])
        })

        it('red: nested: only undefined keys give an empty object, a Map leaves out the entry', async function() {
            let { f, w } = await mk()
            await w.save({ id: 'a', meta: { x: undefined }, map: new Map([['x', undefined], ['y', 1]]) })
            assert.deepEqual(f.rows(N), [{ id: 'a', meta: {}, map: { y: 1 } }])
        })

        it('control: an array element that is undefined or a hole keeps its position and is stored as null', async function() {
            let { f, w } = await mk()
            let hole = [1]
            hole[2] = 3
            await w.save({ id: 'a', list: [1, undefined, 3], hole })
            assert.deepEqual(f.rows(N), [{ id: 'a', list: [1, null, 3], hole: [1, null, 3] }])
        })

        it('red: ignoreUndefined=false in the connection string does not bring the null back', async function() {
            let { f, w } = await mk({}, {}, '/?ignoreUndefined=false')
            f.seed(N, { _id: 1, id: 'a', name: 'n' })
            await w.save({ id: 'a', name: undefined })
            assert.deepEqual(f.rows(N), [{ id: 'a', name: 'n' }])
        })

        it('red: the retry after a duplicate key on upsert leaves the key out as well', async function() {
            let i = 0
            let { f, w } = await mk({}, {
                hook: (name) => (name === 'update' && ++i === 1 ? { n: 0, nModified: 0, writeErrors: [{ index: 0, code: 11000, errmsg: `E11000 duplicate key error collection: ${N} index: id_1 dup key: { id: "a" }` }], ok: 1 } : undefined),
            })
            f.seed(N, { _id: 1, id: 'a', name: 'n' })
            assert.equal((await w.save({ id: 'a', name: undefined, value: 1 }))[0].ok, 1)
            assert.deepEqual(sets(f), [{ id: 'a', value: 1 }, { id: 'a', value: 1 }])
            assert.deepEqual(f.rows(N), [{ id: 'a', name: 'n', value: 1 }])
        })

        it('control: values of other types are sent unchanged', async function() {
            let { f, w } = await mk()
            let oid = new mongodb.ObjectId()
            let v = { id: 'a', s: '', z: 0, f: false, nul: null, d: new Date(5), o: { a: [] }, e: {}, oid, b: 1.5 }
            await w.save(v)
            assert.deepEqual(f.rows(N), [v])
        })

    })


    describe('R-UNDEF-01: insert and insertBulk do not store a field whose value is undefined', function() {

        //make, 各層皆有undefined之列; want, 儲存後之列
        let make = (id) => ({ id, name: undefined, value: 1, meta: { x: undefined, z: { p: undefined, q: 1 } }, map: new Map([['x', undefined], ['y', 1]]), list: [{ k: undefined, m: 2 }, undefined, 3] })
        let want = (id) => ({ id, value: 1, meta: { z: { q: 1 } }, map: { y: 1 }, list: [{ m: 2 }, null, 3] })

        //三種路徑: 只有一筆、standalone多筆(補償)、replica set多筆(交易); insertBulk於replica set不分筆數皆用交易
        for (let op of ['insert', 'insertBulk']) {
            for (let rs of [false, true]) {
                for (let ids of [['a'], ['a', 'b', 'c']]) {
                    for (let qs of ['', '/?ignoreUndefined=false']) {
                        it(`red: ${op} (${rs ? 'replica set' : 'standalone'}), ${ids.length} row(s)${qs === '' ? '' : ', ignoreUndefined=false in the connection string'}: the keys are left out at any depth, array elements stay as null`, async function() {
                            let { f, w, evs } = await mk({}, { rs }, qs)
                            let vs = ids.map(make)
                            assert.deepEqual(await w[op](vs), { n: ids.length, nInserted: ids.length, ok: 1 })
                            assert.deepEqual(f.rows(N), ids.map(want))
                            assert.equal(f.cmds.some((c) => c.insert && c.autocommit === false), rs && (op === 'insertBulk' || ids.length > 1)) //確認走到該路徑
                            assert.deepEqual(errs(evs), [])
                            assert.deepEqual(vs, ids.map(make)) //呼叫端之物件不被改寫
                        })
                    }
                }
            }

            it(`red: ${op}: only undefined fields: a row with nothing but the generated id`, async function() {
                let { f, w } = await mk()
                assert.deepEqual(await w[op]({ id: undefined, name: undefined }), { n: 1, nInserted: 1, ok: 1 })
                expRows(f.rows(N), [{}])
            })

            it(`control: ${op}: null and values of other types are stored unchanged`, async function() {
                for (let rs of [false, true]) {
                    let { f, w } = await mk({}, { rs })
                    let oid = new mongodb.ObjectId()
                    let vs = ['a', 'b'].map((id) => ({ id, s: '', z: 0, f: false, nul: null, d: new Date(5), o: { a: [], n: null }, e: {}, oid, b: 1.5 }))
                    await w[op](vs)
                    assert.deepEqual(f.rows(N), vs)
                }
            })
        }

    })


    describe('R-EMPTYROW-01: an array whose only element is an object without own fields is one row without key', function() {

        class NoField {
            get name() {
                return 'n'
            }
        }

        //makes, 沒有自有可列舉欄位之物件
        let makes = [
            ['{}', () => ({})],
            ['Object.create(null)', () => Object.create(null)],
            ['class instance without fields', () => new NoField()],
            ['only a non-enumerable id', () => Object.defineProperty({}, 'id', { value: 'a9', enumerable: false })],
            ['only a Symbol key', () => ({ [Symbol('s')]: 1 })],
            ['Proxy of {}', () => new Proxy({}, {})],
        ]

        for (let [nm, make] of makes) {

            for (let op of ['insert', 'insertBulk']) {
                it(`red: ${op}([${nm}]): one row with a generated key`, async function() {
                    let { f, w, evs } = await mk()
                    assert.deepEqual(await w[op]([make()]), { n: 1, nInserted: 1, ok: 1 })
                    expRows(f.rows(N), [{}])
                    assert.deepEqual(errs(evs), [])
                })
            }

            it(`red: save([${nm}]): one row with a generated key`, async function() {
                let { f, w, evs } = await mk()
                assert.deepEqual(await w.save([make()]), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
                expRows(f.rows(N), [{}])
                assert.deepEqual(errs(evs), [])
            })

            for (let op of ['insert', 'insertBulk', 'save', 'insertGfs']) {
                it(`red: ${op}([${nm}]), autoGenPk false: rejects without connecting, one error event`, async function() {
                    let { f, w, evs } = await mk({ autoGenPk: false })
                    let msg = 'invalid data[0].id, autoGenPk is false'
                    assert.equal((await rej(w[op]([make()]))).message, msg)
                    assert.deepEqual(errs(evs), [[op, msg]])
                    assert.equal(f.nConn(), 0)
                })
            }

            for (let op of ['del', 'delGfs']) {
                for (let autoGenPk of [true, false]) {
                    it(`red: ${op}([${nm}]), autoGenPk ${autoGenPk}: that row is ok 0 with err, nothing is deleted, no connection`, async function() {
                        let { f, w, evs } = await mk({ autoGenPk })
                        f.seed(N, { _id: 1, id: 'a9' }, { _id: 2 })
                        let msg = 'invalid id: not a string at [data[0].id]'
                        assert.deepEqual(await w[op]([make()]), [{ n: 0, nDeleted: 0, ok: 0, err: msg }])
                        assert.deepEqual(errs(evs), [[op, msg]])
                        assert.equal(f.nConn(), 0)
                        assert.equal(f.docs(N).length, 2)
                    })
                }
            }

        }

        it('red: insert([{}]) with returnList: one element', async function() {
            let { w } = await mk()
            assert.deepEqual(await w.insert([{}], { returnList: true }), [{ n: 1, nInserted: 1, ok: 1 }])
        })

        it('red: save([{}]) with autoInsert false: no such row', async function() {
            let { f, w } = await mk()
            assert.deepEqual(await w.save([{}], { autoInsert: false }), [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
            assert.deepEqual(f.rows(N), [])
        })

        it('red: insertGfs([{}]): the row has no u8a, so it rejects as it does in a longer array', async function() {
            let { f, w, evs } = await mk()
            let msg = 'invalid data[0].u8a'
            assert.equal((await rej(w.insertGfs([{}]))).message, msg)
            assert.equal((await rej(w.insertGfs([{}, { id: 'a', u8a: u8a() }]))).message, msg)
            assert.deepEqual(errs(evs), [['insertGfs', msg], ['insertGfs', msg]])
            assert.equal(f.nConn(), 0)
        })

        it('red: a row whose only own key is a hidden _id or toBSON is refused like any other row', async function() {
            let { f, w } = await mk()
            let hide = (k, value) => Object.defineProperty({}, k, { value, enumerable: false })
            for (let op of ['insert', 'insertBulk']) {
                assert.equal((await rej(w[op]([hide('_id', 1)]))).message, 'invalid data: key is reserved at [data[0]._id]')
                assert.equal((await rej(w[op]([hide('toBSON', () => ({}))]))).message, 'invalid data: not an object at [data[0]]')
            }
            assert.equal((await w.save([hide('_id', 1)]))[0].err, 'invalid data: key is reserved at [data[0]._id]')
            assert.equal((await w.save([hide('toBSON', () => ({}))]))[0].err, 'invalid data: not an object at [data[0]]')
            assert.equal(f.nConn(), 0)
        })

        //nones, 仍為無數據者
        let nones = [
            ['{} not in an array', () => ({})],
            ['[]', () => []],
            ['[null]', () => [null]],
            ['[undefined]', () => [undefined]],
            ['[\'\']', () => ['']],
            ['[NaN]', () => [NaN]],
            ['[[]]', () => [[]]],
            ['[hole]', () => new Array(1)],
            ['5', () => 5],
            ['null', () => null],
        ]
        it('control: an array whose length or only element throws while being read is unreadable, not no data', async function() {
            let makes = [
                () => Object.defineProperty([], 0, {
                    get() {
                        throw new Error('element TRAP')
                    },
                    enumerable: true,
                }),
                () => new Proxy([{}], {
                    get(t, k) {
                        if (k === 'length') {
                            throw new Error('length TRAP')
                        }
                        return t[k]
                    },
                }),
            ]
            for (let op of ['insert', 'insertBulk', 'insertGfs', 'save', 'del', 'delGfs']) {
                let { f, w, evs } = await mk()
                for (let make of makes) {
                    assert.equal((await rej(w[op](make()))).message, MSG_DATA, op)
                }
                assert.deepEqual(evs, [['error', op, null, MSG_DATA], ['error', op, null, MSG_DATA]])
                assert.equal(f.nConn(), 0)
            }
        })

        let aggr = { n: 0, nInserted: 0, ok: 1 }
        for (let [op, want] of [['insert', aggr], ['insertBulk', aggr], ['insertGfs', aggr], ['save', []], ['del', []], ['delGfs', []]]) {
            it(`control: ${op}: the other forms of no data keep the empty result, no event, no connection`, async function() {
                for (let autoGenPk of [true, false]) {
                    let { f, w, evs } = await mk({ autoGenPk })
                    for (let [nm, make] of nones) {
                        assert.deepEqual(await w[op](make()), want, nm)
                    }
                    assert.deepEqual(evs, [])
                    assert.equal(f.nConn(), 0)
                }
            })
        }

    })


    describe('R-EMPTYOPT-01: the options are checked even when there is no data', function() {

        //bads, 不可讀之選項
        let bads = [
            ['option is a revoked Proxy', () => revoked(), () => 'invalid option: must be a readable value'],
            ['the option throws while being read', (key) => Object.defineProperty({}, key, {
                get() {
                    throw new Error('getter TRAP')
                },
                enumerable: true,
            }), (key) => `invalid option.${key}: must be a readable value`],
            ['the option value is a revoked Proxy', (key) => ({ [key]: revoked() }), (key) => `invalid option.${key}: must be a readable value`],
        ]

        let empties = [['[]', () => []], ['{}', () => ({})], ['[null]', () => [null]], ['5', () => 5], ['undefined', () => undefined]]

        for (let [op, key, color] of [['save', 'autoInsert', 'red'], ['insert', 'returnList', 'control']]) {
            for (let [nm, make, msgOf] of bads) {
                for (let [nmE, mkE] of empties) {
                    it(`${color}: ${op}(${nmE}): ${nm}: rejects as with data, one error event with null data, no connection`, async function() {
                        let { f, w, evs } = await mk()
                        let msg = msgOf(key)
                        assert.equal((await rej(w[op]([{ id: 'a' }], make(key)))).message, msg) //有數據時
                        assert.equal((await rej(w[op](mkE(), make(key)))).message, msg)
                        assert.deepEqual(evs, [['error', op, null, msg], ['error', op, null, msg]])
                        assert.equal(f.nConn(), 0)
                    })
                }
            }
        }

        it('control: save with no data and readable options of any type: [] without event or connection', async function() {
            let { f, w, evs } = await mk()
            for (let option of [undefined, null, 5, {}, { autoInsert: true }, { autoInsert: false }, { autoInsert: 'x' }, { other: revoked() }]) {
                assert.deepEqual(await w.save([], option), [])
            }
            assert.deepEqual(evs, [])
            assert.equal(f.nConn(), 0)
        })

        it('control: data and option both unreadable: save reports data, insert reports option', async function() {
            let { w } = await mk()
            assert.equal((await rej(w.save(revoked(), revoked()))).message, MSG_DATA)
            assert.equal((await rej(w.save([{ id: 'a', x: revoked() }], revoked()))).message, MSG_DATA)
            assert.equal((await rej(w.insert(revoked(), revoked()))).message, 'invalid option: must be a readable value')
        })

    })


    describe('R-SAMEPK-01: save with the same id several times in one batch', function() {

        it('control: applied in the order of the input, the last one wins and keeps the fields it does not give', async function() {
            let { f, w } = await mk()
            let r = await w.save([{ id: 'a', x: 1, y: 1 }, { id: 'b', x: 9 }, { id: 'a', x: 2 }, { id: 'a', x: 3, z: 3 }])
            assert.deepEqual(r.map((v) => [v.nInserted, v.nModified, v.ok]), [[1, 0, 1], [1, 0, 1], [0, 1, 1], [0, 1, 1]])
            assert.deepEqual(f.rows(N), [{ id: 'a', x: 3, y: 1, z: 3 }, { id: 'b', x: 9 }])
        })

        it('red: a later row whose field is undefined keeps what the earlier row wrote', async function() {
            let { f, w } = await mk()
            await w.save([{ id: 'a', x: 1 }, { id: 'a', x: undefined, y: 2 }])
            assert.deepEqual(f.rows(N), [{ id: 'a', x: 1, y: 2 }])
        })

    })

})
