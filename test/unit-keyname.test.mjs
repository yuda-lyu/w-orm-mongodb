import assert from 'assert/strict'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-KEYNAME-01: 資料頂層之鍵不得為_id(自有、不可列舉、繼承皆算)、不得含點號、不得以$開頭; insert、insertBulk整批reject且不連線, save該筆ok為0
//rulebook R-ROWOBJ-01: 各筆須為一般物件(標籤為[object Object]且無可呼叫之toBSON), 不合格者之處置同上
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let N = 'worm.t'


//hidden, 自有而不可列舉之_id
let hidden = (o, _id) => {
    return Object.defineProperty(o, '_id', { value: _id, enumerable: false, configurable: true, writable: true })
}

//inherit, 原型上之_id
let inherit = (o, _id) => {
    return Object.assign(Object.create({ _id }), o)
}


describe('unit-keyname', function() {
    let fs = []

    let mk = async (cfg = {}) => {
        let f = await fakeMongod(cfg)
        fs.push(f)
        let w = WOrm({ url: f.url, db: 'worm', cl: 't' })
        let evs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        return { f, w, evs }
    }

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        return r.err
    }

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    //kinds, 各種鍵與訊息(固定詞彙, 不寫出呼叫端之鍵名); at為該筆之索引
    let kinds = [
        ['own _id', () => ({ id: 'n', _id: 'k9' }), (k) => `invalid data: key is reserved at [data[${k}]._id]`],
        ['own _id whose value is undefined', () => ({ id: 'n', _id: undefined }), (k) => `invalid data: key is reserved at [data[${k}]._id]`],
        ['own non-enumerable _id', () => hidden({ id: 'n' }, 'k9'), (k) => `invalid data: key is reserved at [data[${k}]._id]`],
        ['inherited _id', () => inherit({ id: 'n' }, 'k9'), (k) => `invalid data: key is reserved at [data[${k}]._id]`],
        ['key a.b', () => ({ 'id': 'n', 'a.b': 1 }), (k) => `invalid data: key contains "." at [data[${k}].<invalid key>]`],
        ['key .', () => ({ 'id': 'n', '.': 1 }), (k) => `invalid data: key contains "." at [data[${k}].<invalid key>]`],
        ['key $a', () => ({ id: 'n', $a: 1 }), (k) => `invalid data: key starts with "$" at [data[${k}].<invalid key>]`],
        ['key $a.b (the dot is reported first)', () => ({ 'id': 'n', '$a.b': 1 }), (k) => `invalid data: key contains "." at [data[${k}].<invalid key>]`],
    ]


    describe('red: rejected before connecting', function() {

        for (let [nm, make, msgOf] of kinds) {

            for (let op of ['insert', 'insertBulk']) {
                it(`${op}: ${nm}: the whole batch rejects without connecting, one error event`, async function() {
                    let { f, w, evs } = await mk()
                    let err = await rej(w[op]([{ id: 'ok' }, make()]))
                    assert.equal(err.message, msgOf(1))
                    assert.deepEqual(evs, [[op, msgOf(1)]])
                    assert.equal(f.nConn(), 0)

                    //單一物件(非陣列)之輸入
                    assert.equal((await rej(w[op](make()))).message, msgOf(0))
                    assert.equal(f.nConn(), 0)
                })
            }

            it(`save: ${nm}: that row is ok 0, the other rows are written, one error event`, async function() {
                let { f, w, evs } = await mk()
                let r = await w.save([{ id: 'a', v: 1 }, make(), { id: 'b', v: 2 }])
                assert.deepEqual(r, [
                    { n: 1, nInserted: 1, nModified: 0, ok: 1 },
                    { n: 1, nInserted: 0, nModified: 0, ok: 0, err: msgOf(1) },
                    { n: 1, nInserted: 1, nModified: 0, ok: 1 },
                ])
                assert.deepEqual(evs, [['save', msgOf(1)]])
                assert.deepEqual(f.rows(N), [{ id: 'a', v: 1 }, { id: 'b', v: 2 }])
            })

        }

        it('save: a dotted key no longer rewrites a nested field of the stored row', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 'x', id: '1', profile: { role: 'user', name: 'n' } })
            let r = await w.save({ 'id': '1', 'profile.role': 'admin' })
            assert.equal(r[0].ok, 0)
            assert.deepEqual(f.rows(N), [{ id: '1', profile: { role: 'user', name: 'n' } }])
        })

    })


    describe('red: _id whose accessor throws is still reported as reserved', function() {

        //makes, 原型上之_id為拋錯之存取器(可列舉、不可列舉), 或_id可讀而另一繼承之欄位拋錯
        let trap = {
            get() {
                throw new Error('getter TRAP')
            },
            configurable: true,
        }
        let makes = [
            ['inherited enumerable _id accessor that throws', () => Object.assign(Object.create(Object.defineProperty({}, '_id', { ...trap, enumerable: true })), { id: 'n' })],
            ['inherited non-enumerable _id accessor that throws', () => Object.assign(Object.create(Object.defineProperty({}, '_id', trap)), { id: 'n' })],
            ['own _id with another inherited accessor that throws', () => Object.assign(Object.create(Object.defineProperty({}, 'x', { ...trap, enumerable: true })), { id: 'n', _id: 1 })],
            ['own _id with an inherited id accessor that throws', () => Object.assign(Object.create(Object.defineProperty({}, 'id', trap)), { _id: 1 })],
            ['own non-enumerable _id with another inherited accessor that throws', () => Object.defineProperty(Object.assign(Object.create(Object.defineProperty({}, 'x', { ...trap, enumerable: true })), { id: 'n' }), '_id', { value: 1 })],
        ]

        for (let [nm, make] of makes) {
            let msg = 'invalid data: key is reserved at [data[1]._id]'
            for (let op of ['insert', 'insertBulk']) {
                it(`${op}: ${nm}: rejects without connecting, the text of the accessor is not given out`, async function() {
                    let { f, w, evs } = await mk()
                    assert.equal((await rej(w[op]([{ id: 'ok' }, make()]))).message, msg)
                    assert.deepEqual(evs, [[op, msg]])
                    assert.equal(f.nConn(), 0)
                })
            }
            it(`save: ${nm}: only that row is ok 0`, async function() {
                let { f, w, evs } = await mk()
                let r = await w.save([{ id: 'a' }, make(), { id: 'b' }])
                assert.deepEqual(r.map((v) => [v.ok, v.err]), [[1, undefined], [0, msg], [1, undefined]])
                assert.deepEqual(evs, [['save', msg]])
                assert.deepEqual(f.rows(N), [{ id: 'a' }, { id: 'b' }])
            })
        }

        it('autoGenPk false, save: a row with _id and without id rejects the whole call for the missing id, nothing is written', async function() {
            let { f } = await mk()
            let w = WOrm({ url: f.url, db: 'worm', cl: 't', autoGenPk: false, funLog: () => {} })
            assert.equal((await rej(w.save([{ _id: 1 }, { id: 'z' }]))).message, 'invalid data[0].id, autoGenPk is false')
            assert.deepEqual(f.rows(N), [])
        })

        it('a non-enumerable one together with a lone surrogate in an own field: the surrogate is reported first', async function() {
            let { w } = await mk()
            let err = await rej(w.insert(Object.assign(makes[1][1](), { v: '\ud800' })))
            assert.equal(err.message, 'invalid data: string contains lone surrogate at [data[0].v]')
        })

    })


    describe('red: a row that is not an ordinary object is refused before connecting', function() {

        class Tagged {
            constructor(o) {
                Object.assign(this, o)
            }

            get [Symbol.toStringTag]() {
                return 'Tagged'
            }
        }
        class WithToBSON {
            constructor(o) {
                Object.assign(this, o)
            }

            toBSON() {
                return { id: 'other', _id: 'k1' }
            }
        }
        let trap = {
            get() {
                throw new Error('getter TRAP')
            },
            configurable: true,
        }
        let odds = [
            ['null', () => null],
            ['undefined', () => undefined],
            ['a number', () => 5],
            ['a string', () => 'abc'],
            ['an array', () => [{ id: 'n' }]],
            ['a function', () => () => 'f'],
            ['a Date', () => new Date(0)],
            ['a Map', () => new Map([['id', 'n']])],
            ['a Map with an own id', () => Object.assign(new Map([['_id', 'k1']]), { id: 'n' })],
            ['an arguments object', () => (function() {
                return Object.assign(arguments, { id: 'n' }) // eslint-disable-line prefer-rest-params
            })()],
            ['an instance of a class with Symbol.toStringTag', () => new Tagged({ id: 'n' })],
            ['own toBSON', () => ({ id: 'n', toBSON: () => ({ id: 'other' }) })],
            ['own non-enumerable toBSON', () => Object.defineProperty({ id: 'n' }, 'toBSON', { value: () => ({ id: 'other' }) })],
            ['inherited toBSON', () => new WithToBSON({ id: 'n' })],
            ['an inherited toBSON accessor that throws', () => Object.assign(Object.create(Object.defineProperty({}, 'toBSON', trap)), { id: 'n' })],
        ]

        for (let [nm, make] of odds) {
            let msg = 'invalid data: not an object at [data[1]]'
            for (let op of ['insert', 'insertBulk']) {
                it(`${op}: ${nm}: the whole batch rejects without connecting, one error event`, async function() {
                    let { f, w, evs } = await mk()
                    assert.equal((await rej(w[op]([{ id: 'ok' }, make()]))).message, msg)
                    assert.deepEqual(evs, [[op, msg]])
                    assert.equal(f.nConn(), 0)
                })
            }
            it(`save: ${nm}: that row is ok 0, the other rows are written, one error event`, async function() {
                let { f, w, evs } = await mk()
                assert.deepEqual(await w.save([{ id: 'a' }, make(), { id: 'b' }]), [
                    { n: 1, nInserted: 1, nModified: 0, ok: 1 },
                    { n: 1, nInserted: 0, nModified: 0, ok: 0, err: msg },
                    { n: 1, nInserted: 1, nModified: 0, ok: 1 },
                ])
                assert.deepEqual(evs, [['save', msg]])
                assert.deepEqual(f.rows(N), [{ id: 'a' }, { id: 'b' }])
            })
        }

        it('a single object with toBSON (not in an array): refused as row 0', async function() {
            let { f, w } = await mk()
            let msg = 'invalid data: not an object at [data[0]]'
            assert.equal((await rej(w.insert(new WithToBSON({ id: 'n' })))).message, msg)
            assert.equal((await rej(w.insertBulk(new WithToBSON({ id: 'n' })))).message, msg)
            assert.equal((await w.save(new WithToBSON({ id: 'n' })))[0].err, msg)
            assert.equal(f.nConn(), 0)
        })

        it('the object of the caller is left as it was (no id, no _id added)', async function() {
            let { w } = await mk()
            let row = new Tagged({ v: 1 })
            await rej(w.insert([row]))
            await rej(w.insertBulk([row]))
            await w.save([row])
            assert.deepEqual(Object.getOwnPropertyNames(row), ['v'])
        })

        it('toBSON whose accessor gives a function only after the first reading: judged by the copy, which is what would be sent', async function() {
            let { f, w } = await mk()
            let msg = 'invalid data: not an object at [data[0]]'
            let make = () => {
                let n = 0
                return Object.defineProperty({ id: 'n' }, 'toBSON', {
                    get: () => (n++ === 0 ? undefined : () => ({ id: 'other' })),
                    enumerable: true,
                })
            }
            assert.equal((await rej(w.insert([make()]))).message, msg)
            assert.equal((await rej(w.insertBulk([make()]))).message, msg)
            assert.equal((await w.save([make()]))[0].err, msg)
            assert.equal(f.nConn(), 0)
        })

        it('autoGenPk false, save: such a row without id is ok 0 and does not reject the batch', async function() {
            let f = await fakeMongod()
            fs.push(f)
            let w = WOrm({ url: f.url, db: 'worm', cl: 't', autoGenPk: false })
            assert.deepEqual((await w.save([{ id: 'a' }, new Map(), null])).map((v) => v.ok), [1, 0, 0])
            assert.deepEqual(f.rows(N), [{ id: 'a' }])
        })

    })


    describe('red: standalone, an existing row is never removed through a given _id', function() {

        it('insertBulk with the _id of an existing row: rejects and that row remains', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 'k1', id: 'old', v: 'keep' })
            await rej(w.insertBulk([{ _id: 'k1', id: 'new' }]))
            assert.deepEqual(f.docs(N), [{ _id: 'k1', id: 'old', v: 'keep' }])
        })

        for (let [nm, give] of [['inherited', inherit], ['non-enumerable', hidden]]) {
            for (let op of ['insert', 'insertBulk']) {
                it(`${op}: ${nm} _id together with a row that fails: rejects before connecting, the existing row remains, nothing of the batch is left`, async function() {
                    let { f, w } = await mk({ validate: (n, d) => d.bad !== true })
                    f.seed(N, { _id: 'k1', id: 'old', v: 'keep' }, { _id: 'k2', id: 'dup' })
                    let other = op === 'insert' ? { id: 'z', bad: true } : { id: 'dup' }
                    assert.equal((await rej(w[op]([give({ id: 'new' }, 'k1'), other]))).message, 'invalid data: key is reserved at [data[0]._id]')
                    assert.equal(f.nConn(), 0)
                    assert.deepEqual(f.docs(N), [{ _id: 'k1', id: 'old', v: 'keep' }, { _id: 'k2', id: 'dup' }])
                })
            }
        }

    })


    describe('control: what stays accepted', function() {

        it('keys inside nested objects and arrays are literal and not limited', async function() {
            let { f, w } = await mk()
            let row = { id: '1', a: { 'b.c': 1, '_id': 2, '$d': 3 }, list: [{ 'x.y': 1, '_id': 5 }] }
            assert.deepEqual(await w.insert(row), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await w.select(), [row])
            assert.deepEqual(await w.insertBulk({ ...row, id: '2' }), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await w.save({ ...row, id: '3' }), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
            assert.deepEqual(f.rows(N).map((v) => v.a), [row.a, row.a, row.a])
        })

        it('keys that only look similar: id_, __id, a$, an inherited dotted key', async function() {
            let { f, w } = await mk()
            let row = Object.assign(Object.create({ 'p.q': 1, '$r': 1 }), { id: '1', id_: 1, __id: 2, a$: 3 })
            assert.deepEqual(await w.insert(row), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(f.rows(N), [{ id: '1', id_: 1, __id: 2, a$: 3 }])
        })

        it('del and delAll do not check key names, and a row read back by select can be given to save', async function() {
            let { f, w } = await mk()
            await w.insert([{ id: '1', v: 1 }, { id: '2', v: 2 }])
            let rows = await w.select()
            assert.deepEqual((await w.save(rows)).map((v) => v.ok), [1, 1])
            assert.deepEqual(await w.del({ 'id': '1', '_id': 'k', 'a.b': 1 }), [{ n: 1, nDeleted: 1, ok: 1 }])
            assert.deepEqual(f.rows(N), [{ id: '2', v: 2 }])
        })

        it('an instance of a class without toBSON, an object without prototype, and a field named toBSON that is not a function', async function() {
            class Row {
                constructor(id) {
                    this.id = id
                }

                hello() {
                    return this.id
                }
            }
            let { f, w } = await mk()
            let rows = (k) => [new Row(`c${k}`), Object.assign(Object.create(null), { id: `p${k}` }), { id: `t${k}`, toBSON: 1 }]
            assert.equal((await w.insert(rows(1))).nInserted, 3)
            assert.equal((await w.insertBulk(rows(2))).nInserted, 3)
            assert.deepEqual((await w.save(rows(3))).map((v) => v.nInserted), [1, 1, 1])
            assert.deepEqual(f.rows(N), [1, 2, 3].flatMap((k) => [{ id: `c${k}` }, { id: `p${k}` }, { id: `t${k}`, toBSON: 1 }]))
        })

        it('the order of checks: a bad id and a lone surrogate are still reported first', async function() {
            let { w } = await mk()
            assert.equal((await rej(w.insert({ id: 5, _id: 1 }))).message, 'invalid id: not a string at [data[0].id]')
            assert.equal((await rej(w.insert({ id: '1', _id: 1, v: '\ud800' }))).message, 'invalid data: string contains lone surrogate at [data[0].v]')
        })

        it('a hidden _id is found even if a later row is not an object', async function() {
            let { f, w } = await mk()
            for (let op of ['insert', 'insertBulk']) {
                assert.equal((await rej(w[op]([hidden({ id: '1' }, 'k9'), null]))).message, 'invalid data: key is reserved at [data[0]._id]')
            }
            assert.equal(f.nConn(), 0)
        })

        it('a row that throws only when asked for _id: judged by its copy, which has none', async function() {
            let { f, w } = await mk()
            let row = new Proxy({ id: '1', v: 1 }, {
                has(t, k) {
                    if (k === '_id') {
                        throw new Error('has TRAP')
                    }
                    return Reflect.has(t, k)
                },
            })
            assert.deepEqual(await w.insert(row), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(f.rows(N), [{ id: '1', v: 1 }])
        })

        it('a row that throws when asked for _id does not hide the _id of another row', async function() {
            let { f, w } = await mk()
            let odd = new Proxy({ id: '1' }, {
                has(t, k) {
                    if (k === '_id') {
                        throw new Error('has TRAP')
                    }
                    return Reflect.has(t, k)
                },
            })
            assert.equal((await rej(w.insert([odd, hidden({ id: '2' }, 'k9')]))).message, 'invalid data: key is reserved at [data[1]._id]')
            assert.equal(f.nConn(), 0)
        })

        it('a row without _id whose inherited accessor throws: its own error, not reported as _id', async function() {
            let { f, w } = await mk()
            let row = Object.create(Object.defineProperty({}, 'id', {
                get() {
                    throw new Error('getter TRAP')
                },
                configurable: true,
            }))
            for (let op of ['insert', 'insertBulk']) {
                assert.equal((await rej(w[op]([Object.assign(Object.create(row), { v: 1 })]))).message, 'getter TRAP')
            }
            assert.equal(f.nConn(), 0)
        })

        it('an input that throws while being read is still reported as unreadable', async function() {
            let { f, w } = await mk()
            let bad = new Proxy({ id: '1' }, {
                has() {
                    throw new Error('has TRAP')
                },
                ownKeys() {
                    throw new Error('ownKeys TRAP')
                },
            })
            assert.equal((await rej(w.insert([{ id: '0' }, bad]))).message, 'invalid data: must be a readable value')
            assert.equal(f.nConn(), 0)
        })

    })

})
