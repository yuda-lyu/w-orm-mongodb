import assert from 'assert/strict'
import vm from 'vm'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-ROWSHAPE-01: 是否為陣列只看Array.isArray; insert、insertBulk、save之批次內有不是一列之元素者, 先於主鍵判定與任何寫入整批拒絕, 訊息為invalid data[<k>]: must be an object;
//  帶自訂Symbol.toStringTag而有欄位之物件為一列; del為該筆ok為0
//rulebook R-EMPTYROW-01: 無數據之形態; isRow與hasRows本身之行為由unit-hasrows驗之
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let N = 'worm.t'
let WRITES = ['insert', 'insertBulk', 'save']
let MSG_ID = (k) => `invalid id: not a string at [data[${k}].id]`

//tagged, 帶自訂標籤之物件: 標籤為自有或繼承
let tagged = (o, tag) => Object.defineProperty({ ...o }, Symbol.toStringTag, { value: tag })
class Named {
    constructor(o) {
        Object.assign(this, o)
    }

    get [Symbol.toStringTag]() {
        return 'Named'
    }
}


describe('unit-rowshape', function() {
    let fs = []

    let mk = async (opt = {}) => {
        let f = await fakeMongod()
        fs.push(f)
        let w = WOrm({ url: f.url, db: 'worm', cl: 't', ...opt })
        let evs = []
        w.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        w.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
        return { f, w, evs }
    }

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        return r.err.message
    }

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    //ODDS, 不是一列之元素
    let ODDS = [
        ['null', () => null],
        ['undefined', () => undefined],
        ['a number', () => 5],
        ['NaN', () => NaN],
        ['a string', () => 'abc'],
        ['an empty string', () => ''],
        ['a boolean', () => true],
        ['a bigint', () => 5n],
        ['a symbol', () => Symbol('s')],
        ['an array', () => [{ id: 'n' }]],
        ['an empty array', () => []],
        ['a function', () => Object.assign(() => 'f', { id: 'n' })],
        ['a Date', () => new Date(0)],
        ['a Map with an own id', () => Object.assign(new Map([['id', 'n']]), { id: 'n' })],
        ['a Set', () => new Set(['n'])],
        ['a RegExp', () => /n/],
        ['an Error', () => Object.assign(new Error('e'), { id: 'n' })],
        ['a String object', () => Object('abc')],
        ['a Buffer', () => Buffer.from('n')],
        ['an ArrayBuffer', () => new ArrayBuffer(1)],
        ['a Promise', () => Promise.resolve(1)],
        ['an arguments object', () => (function() {
            return Object.assign(arguments, { id: 'n' }) // eslint-disable-line prefer-rest-params
        })()],
        ['a Date made in another context', () => vm.runInNewContext('new Date(0)')],
        ['a Blob with an own id', () => Object.assign(new Blob(['x']), { id: 'n' })],
        ['a File with an own id', () => Object.assign(new File(['x'], 'f'), { id: 'n' })],
        ['a URL with an own id', () => Object.assign(new URL('http://127.0.0.1/'), { id: 'n' })],
        ['a Map with an own id and a tag of its own', () => Object.defineProperty(Object.assign(new Map(), { id: 'n' }), Symbol.toStringTag, { value: 'Object' })],
    ]

    for (let [nm, make] of ODDS) {
        for (let op of WRITES) {
            it(`${op}: ${nm} among rows: the whole batch rejects before connecting, one error event, whether or not keys are generated`, async function() {
                for (let autoGenPk of [true, false]) {
                    let { f, w, evs } = await mk({ autoGenPk })
                    let msg = 'invalid data[1]: must be an object'
                    assert.equal(await rej(w[op]([{ id: 'ok' }, make(), { id: 'ok2' }])), msg)
                    assert.deepEqual(evs.map((v) => [v[0], v[1], v[2].length, v[3]]), [['error', op, 3, msg]])
                    assert.equal(f.nConn(), 0)
                }
            })
        }

        it(`del: ${nm} among rows: that element is ok 0, the others are deleted`, async function() {
            let { f, w, evs } = await mk()
            f.seed(N, { _id: 1, id: 'a' }, { _id: 2, id: 'n' }, { _id: 3, id: 'b' })
            let r = await w.del([{ id: 'a' }, make(), { id: 'b' }])
            assert.deepEqual(r, [{ n: 1, nDeleted: 1, ok: 1 }, { n: 0, nDeleted: 0, ok: 0, err: MSG_ID(1) }, { n: 1, nDeleted: 1, ok: 1 }])
            assert.deepEqual(evs.map((v) => v.slice(0, 2)), [['error', 'del'], ['change', 'del']])
            assert.deepEqual(f.rows(N), [{ id: 'n' }])
        })

        //delGfs只看元素自有之id
        if (!Object.hasOwn(Object(make()), 'id')) {
            it(`control: delGfs: ${nm} among rows: that element is ok 0, the others are deleted`, async function() {
                let { f, w } = await mk()
                await w.insertGfs(['a', 'n', 'b'].map((id) => ({ id, u8a: new Uint8Array([1]) })))
                let r = await w.delGfs([{ id: 'a' }, make(), { id: 'b' }])
                assert.deepEqual(r.map((v) => [v.nDeleted, v.ok, v.err]), [[1, 1, undefined], [0, 0, MSG_ID(1)], [1, 1, undefined]])
                assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['n'])
            })
        }
    }

    it('del: an element that is not a row has an accessor named id that throws (own or inherited): it is not read, that element is ok 0, the rows of the batch are deleted', async function() {
        let boom = {
            get() {
                throw new Error('PK-TRAP')
            },
            enumerable: true,
            configurable: true,
        }
        for (let make of [() => new Error('e'), () => () => 1, () => [1], () => new Date(0), () => new Map(), () => new Blob(['x'])]) {
            let own = Object.defineProperty(make(), 'id', boom)
            let up = make()
            Object.setPrototypeOf(up, Object.create(Object.getPrototypeOf(up), { id: boom }))
            for (let v of [own, up]) {
                let { f, w, evs } = await mk()
                f.seed(N, { _id: 1, id: 'a' }, { _id: 2, id: 'b' }, { _id: 3, id: 'c' })
                let ok = { n: 1, nDeleted: 1, ok: 1 }
                assert.deepEqual(await w.del([{ id: 'a' }, v, { id: 'b' }]), [ok, { n: 0, nDeleted: 0, ok: 0, err: MSG_ID(1) }, ok])
                assert.deepEqual(evs.map((e) => [e[0], e[1]]), [['error', 'del'], ['change', 'del']])
                assert.deepEqual(f.rows(N), [{ id: 'c' }])
            }
        }
    })

    for (let op of WRITES) {

        it(`${op}: the error event of a refused batch carries the element that is not a row as it was given`, async function() {
            for (let make of [() => new Error('e'), () => () => 1, () => new Map([['k', 1]]), () => new Blob(['x']), () => new Date(NaN)]) {
                let { w, evs } = await mk()
                let v = make()
                await rej(w[op]([{ id: 'a' }, v]))
                assert.deepEqual([evs.length, evs[0][0], evs[0][2][0], evs[0][2][1] === v], [1, 'error', { id: 'a' }, true])
            }
        })

        it(`${op}: the smallest index is reported, before a row that misses its key or has a bad one`, async function() {
            let { f, w } = await mk({ autoGenPk: false })
            assert.equal(await rej(w[op]([{ v: 1 }, { id: 5 }, null, 5])), 'invalid data[2]: must be an object')
            assert.equal(await rej(w[op]([5, null])), 'invalid data[0]: must be an object')
            assert.equal(await rej(w[op]([5])), 'invalid data[0]: must be an object')
            assert.equal(await rej(w[op]([new Map()])), 'invalid data[0]: must be an object')
            assert.equal(f.nConn(), 0)
        })

        it(`control: ${op}: no data stays no data: no event, no connection`, async function() {
            let { f, w, evs } = await mk()
            let want = op === 'save' ? [] : { n: 0, nInserted: 0, ok: 1 }
            for (let v of [[], [null], [undefined], [''], [NaN], [[]], {}, null, 5, 'abc', new Map([['id', 'n']]), new Date(0), () => 1, Buffer.from('n')]) {
                assert.deepEqual(await w[op](v), want)
            }
            assert.deepEqual([evs, f.nConn()], [[], 0])
        })

        it(`${op}: an object with a tag of its own is one row, on its own and in an array; only its own fields are stored`, async function() {
            for (let [k, make] of [
                (id) => tagged({ id, v: [1, 2] }, 'Array'),
                (id) => tagged({ id, v: [1, 2] }, 'Date'),
                (id) => new Named({ id, v: [1, 2] }),
            ].entries()) {
                let { f, w, evs } = await mk()
                await w[op](make('a'))
                await w[op]([make('b')])
                await w[op]([make('c'), { id: 'd' }])
                assert.deepEqual(f.rows(N), [{ id: 'a', v: [1, 2] }, { id: 'b', v: [1, 2] }, { id: 'c', v: [1, 2] }, { id: 'd' }], String(k))
                assert.deepEqual(evs.filter((v) => v[0] === 'error'), [])
                assert.deepEqual((await w.del([make('a'), make('b')])).map((v) => v.nDeleted), [1, 1])
                assert.deepEqual((await w.del(make('c'))).map((v) => v.nDeleted), [1])
            }
        })

        it(`${op}: an array with a tag of its own is still an array`, async function() {
            let { f, w } = await mk()
            await w[op](Object.defineProperty([{ id: 'a' }, { id: 'b' }], Symbol.toStringTag, { value: 'Object' }))
            assert.deepEqual(f.rows(N), [{ id: 'a' }, { id: 'b' }])
            assert.equal(await rej(w[op](Object.defineProperty([{ id: 'c' }, 5], Symbol.toStringTag, { value: 'Object' }))), 'invalid data[1]: must be an object')
        })

        it(`control: ${op}: an array whose tag throws while being read is unreadable`, async function() {
            let msg = 'invalid data: must be a readable value'
            let data = Object.defineProperty([{ id: 'a' }, { id: 'b' }], Symbol.toStringTag, {
                get() {
                    throw new Error('TAG')
                },
            })
            let { f, w, evs } = await mk()
            assert.equal(await rej(w[op](data)), msg)
            assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
        })

        it(`${op}: an object with a tag of its own whose keys or only element throw while being read is unreadable, not no data`, async function() {
            let msg = 'invalid data: must be a readable value'
            let makes = [
                () => new Proxy(tagged({ id: 'a' }, 'Foo'), {
                    ownKeys() {
                        throw new Error('KEYS')
                    },
                }),
                () => Object.defineProperty(tagged({}, 'Foo'), 'id', {
                    get() {
                        throw new Error('GET')
                    },
                    enumerable: true,
                }),
            ]
            for (let make of makes) {
                for (let wrap of [(v) => v, (v) => [v], (v) => [{ id: 'b' }, v]]) {
                    let { f, w, evs } = await mk()
                    assert.equal(await rej(w[op](wrap(make()))), msg)
                    assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
                }
            }
        })

    }

    for (let op of ['del', 'insertGfs', 'delGfs']) {
        it(`${op}: an object with a tag of its own whose keys throw while being read is unreadable, not no data`, async function() {
            let msg = 'invalid data: must be a readable value'
            let make = () => new Proxy(tagged({ id: 'a', u8a: new Uint8Array([1]) }, 'Foo'), {
                ownKeys() {
                    throw new Error('KEYS')
                },
            })
            for (let wrap of [(v) => v, (v) => [v]]) {
                let { f, w, evs } = await mk()
                assert.equal(await rej(w[op](wrap(make()))), msg)
                assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
            }
        })
    }

    for (let [op, ns] of [['del', N], ['delGfs', `${N}.files`]]) {
        it(`control: ${op}: an id that is not a field of the element itself is not used, one that is wrong keeps its own message`, async function() {
            let ERRS = [['k0', 'not a string'], ['', 'string is empty'], [5, 'not a string'], ['a\0b', 'string contains NUL']]
            let makes = [(id) => Object.create({ id })]
            if (op === 'delGfs') { //del複製資料, 自有不可列舉者與Proxy於複本上即不存在
                makes.push((id) => Object.defineProperty({}, 'id', { value: id }))
                makes.push((id) => new Proxy(Object.create({ id }), {}))
            }
            for (let make of makes) {
                let { f, w } = await mk()
                f.seed(ns, { _id: 1, id: 'k0', filename: 'k0' }, { _id: 2, id: 'a', filename: 'a' })
                let r = await w[op]([...ERRS.map(([id]) => make(id)), new Proxy({ id: 'a' }, {})])
                assert.deepEqual(r.map((v) => [v.ok, v.nDeleted, v.err]), [...ERRS.map((v, k) => [0, 0, `invalid id: ${v[1]} at [data[${k}].id]`]), [1, 1, undefined]])
                assert.deepEqual(f.docs(ns).map((v) => v._id), [1])
            }
        })
    }

    for (let op of ['insertGfs', 'delGfs']) {
        it(`control: ${op}: an id whose keys or only element throw while being read is unreadable, any other wrong id is not`, async function() {
            let msg = 'invalid data: must be a readable value'
            let boom = () => {
                throw new Error('READ')
            }
            for (let id of [new Proxy({}, { ownKeys: boom }), Object.defineProperty([0], 0, { get: boom })]) {
                let { f, w, evs } = await mk()
                assert.equal(await rej(w[op]([{ id: 'b', u8a: new Uint8Array([1]) }, { id, u8a: new Uint8Array([1]) }])), msg)
                assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
            }
            let { f, w } = await mk()
            let r = await w[op]([{ id: {}, u8a: new Uint8Array([1]) }]).catch((err) => [{ err: err.message }])
            assert.deepEqual([r[0].err, f.nConn()], [MSG_ID(0), 0])
        })
    }

    for (let op of ['insertGfs', 'delGfs']) {
        it(`control: ${op}: the only row has a tag that throws while being read (own or inherited): rejects before connecting, one error event whose data is null`, async function() {
            let msg = 'invalid data: must be a readable value'
            let get = () => {
                throw new Error('READ')
            }
            let row = () => ({ id: 'a', u8a: new Uint8Array([1]) })
            let own = Object.defineProperty(row(), Symbol.toStringTag, { get })
            let inherited = Object.assign(Object.create(Object.defineProperty({}, Symbol.toStringTag, { get })), row())
            let named = Object.defineProperty({ ...row(), length: 1 }, Symbol.toStringTag, { get }) //a column named length does not make it an array
            for (let data of [own, inherited, named, [own], [inherited], [named]]) {
                let { f, w, evs } = await mk()
                assert.equal(await rej(w[op](data)), msg)
                assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
            }
        })
    }

    for (let op of ['insertGfs', 'delGfs']) {

        it(`${op}: a row among others has a tag that throws while being read (own or inherited): the same as when it is the only row, nothing is stored or deleted`, async function() {
            let msg = 'invalid data: must be a readable value'
            let get = () => {
                throw new Error('READ')
            }
            let row = (id = 'a') => ({ id, u8a: new Uint8Array([1]) })
            let own = () => Object.defineProperty(row(), Symbol.toStringTag, { get })
            let inherited = () => Object.assign(Object.create(Object.defineProperty({}, Symbol.toStringTag, { get })), row())
            for (let make of [own, inherited]) {
                for (let data of [[make(), row('b')], [row('b'), make()], [row('b'), make(), row('c')], [null, make()], [make(), make()]]) {
                    let { f, w, evs } = await mk()
                    assert.equal(await rej(w[op](data)), msg)
                    assert.deepEqual([evs, f.nConn()], [[['error', op, null, msg]], 0])
                }
            }
        })

        it(`control: ${op}: rows with a tag that can be read are handled as usual, each tag is read once`, async function() {
            let { f, w } = await mk()
            let n = 0
            let row = (id) => Object.defineProperty({ id, u8a: new Uint8Array([1]) }, Symbol.toStringTag, {
                get: () => {
                    n++
                    return 'Map'
                },
            })
            if (op === 'delGfs') {
                await w.insertGfs(['a', 'b', 'c'].map((id) => ({ id, u8a: new Uint8Array([1]) })))
            }
            let r = await w[op]([row('a'), row('b')])
            assert.equal(n, 2)
            if (op === 'delGfs') {
                assert.deepEqual(r.map((v) => [v.ok, v.nDeleted]), [[1, 1], [1, 1]])
                assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['c'])
            }
            else {
                assert.deepEqual(r, { n: 2, nInserted: 2, ok: 1 })
                assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['a', 'b'])
            }
        })

    }

    it('control: delGfs: a row among others whose keys throw while being read, and whose id can be read, is deleted', async function() {
        let { f, w } = await mk()
        await w.insertGfs(['a', 'b', 'c'].map((id) => ({ id, u8a: new Uint8Array([1]) })))
        let v = new Proxy({ id: 'a' }, {
            ownKeys() {
                throw new Error('KEYS')
            },
        })
        assert.deepEqual((await w.delGfs([v, { id: 'b' }])).map((v) => [v.ok, v.nDeleted]), [[1, 1], [1, 1]])
        assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['c'])
    })

    it('insertGfs, delGfs: an object with a tag of its own is one row', async function() {
        let { f, w } = await mk()
        assert.equal((await w.insertGfs(tagged({ id: 'a', u8a: new Uint8Array([1]) }, 'Array'))).nInserted, 1)
        assert.equal((await w.insertGfs([new Named({ id: 'b', u8a: new Uint8Array([1]) })])).nInserted, 1)
        assert.deepEqual((await w.delGfs(new Named({ id: 'a' }))).map((v) => v.nDeleted), [1])
        assert.deepEqual(f.docs(`${N}.files`).map((v) => v.filename), ['b'])
    })

})
