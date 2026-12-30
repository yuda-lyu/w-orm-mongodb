import assert from 'assert/strict'
import vm from 'vm'
import mongodb from 'mongodb'
import WOrm from '../src/WOrmMongodb.mjs'
import copyRows, { chkRows, peek } from '../src/copyRows.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-OWNDATA-01: 複製後之檢核與寫入不執行繼承而來之存取器, 檢核通過之值即寫入之值
//rulebook R-ROWUNIT-01: 位元組值為獨立之複本; 他領域(vm)之內建值, 結果與本領域者相同; 不能讀取者整批拒絕
//  遮蔽與位元組值複製本身之行為由unit-hideaccessors、unit-copybytes驗之, 本檔驗其接線
//rulebook R-BADDATE-01: insert、insertBulk、save之資料內無效之Date存為null
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let N = 'worm.t'
let WRITES = ['insert', 'insertBulk', 'save']
let H = 'a\uD800'
let MSG_DATA = 'invalid data: must be a readable value'
let { EJSON } = mongodb.BSON

//withGetter, 令o之原型帶一個存取器k, 讀取時計次並執行effect
let withGetter = (o, k, effect, enumerable = true) => {
    let cnt = { n: 0 }
    Object.setPrototypeOf(o, Object.create(Object.prototype, {
        [k]: {
            get() {
                cnt.n++
                return effect(this)
            },
            enumerable,
            configurable: true,
        },
    }))
    return cnt
}

//UNREADS, 內容不能讀取之位元組值: 緩衝區已分離者, 縮小至容不下該檢視者, 與自帶可讀之buffer屬性者
let detached = (C = Uint8Array) => {
    let b = new ArrayBuffer(8)
    let v = C === Buffer ? Buffer.from(b) : new C(b)
    structuredClone(b, { transfer: [b] })
    return v
}
let shrunk = (C) => {
    let b = new ArrayBuffer(8, { maxByteLength: 8 })
    let v = C === Buffer ? Buffer.from(b, 4, 4) : new C(b, 4, 1)
    b.resize(2)
    return v
}
let UNREADS = {
    'a detached Uint8Array': () => detached(),
    'a detached Buffer': () => detached(Buffer),
    'a detached DataView': () => detached(DataView),
    'a detached ArrayBuffer': () => detached().buffer,
    'a detached Uint8Array with a property named buffer': () => Object.defineProperty(detached(), 'buffer', { value: new ArrayBuffer(8) }),
    'a Uint8Array on a buffer that became too small': () => shrunk(Uint8Array),
    'a Buffer on a buffer that became too small': () => shrunk(Buffer),
    'a Float32Array on a buffer that became too small': () => shrunk(Float32Array),
    'a DataView on a buffer that became too small': () => shrunk(DataView),
}

//lateProxy, 複製時於原物件讀取原型鏈而不受影響, 複製之後才讀取者即拋錯之Proxy陷阱; o為原物件, 複製時另以set、add、forEach與索引鍵寫入複本
let lateProxy = (up, o) => {
    let trap = () => {
        throw new Error('LATE')
    }
    return new Proxy(up, {
        get: (t, k, r) => (r === o || ['set', 'add', 'forEach', 'constructor'].includes(k) || /^\d+$/.test(String(k)) ? Reflect.get(t, k, r === o ? o : r) : trap()),
        ownKeys: trap,
        getOwnPropertyDescriptor: trap,
        getPrototypeOf: trap,
    })
}


describe('unit-copyrows', function() {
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

    //rowOf, 庫內主鍵為id之列
    let rowOf = (f, id) => f.rows(N).find((v) => v.id === id)

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('accessors on the prototype', function() {

        //EFFECTS, 存取器讀取時對該列之改寫
        let EFFECTS = {
            'makes the date invalid': (self) => {
                self.d = new Date(NaN)
            },
            'makes the date invalid in place': (self) => {
                self.d.setTime(NaN)
            },
            'points the key at another stored row': (self) => {
                self.id = 'k0'
            },
            'makes the key a number': (self) => {
                self.id = 5
            },
            'puts a lone surrogate into the text': (self) => {
                self.s = H
            },
            'puts a lone surrogate into the nested text': (self) => {
                self.o.s = H
            },
            'removes a field': (self) => {
                delete self.s
            },
            'throws': () => {
                throw new Error('TRAP')
            },
            'returns a lone surrogate': () => H,
        }

        for (let [name, effect] of Object.entries(EFFECTS)) {
            for (let op of WRITES) {
                it(`${op}: an enumerable accessor that ${name}: called 0 times, what is stored is what was given`, async function() {
                    for (let k of ['flip', '0', 'toString', 'zz', '_bsontype']) {
                        for (let isUpdate of op === 'save' ? [false, true] : [false]) {
                            let { f, w, evs } = await mk()
                            f.seed(N, { _id: 1, id: 'k0', s: 'pre' }, ...(isUpdate ? [{ _id: 2, id: 'a', s: 'old' }] : []))
                            let row = { id: 'a', s: 'x', d: new Date(0), o: { s: 'y' } }
                            let cnt = withGetter(row, k, effect)
                            await w[op]([row])
                            assert.equal(cnt.n, 0, k)
                            assert.deepEqual(rowOf(f, 'a'), { id: 'a', s: 'x', d: new Date(0), o: { s: 'y' } })
                            assert.deepEqual(rowOf(f, 'k0'), { id: 'k0', s: 'pre' })
                            assert.deepEqual(evs.filter((v) => v[0] === 'error'), [])
                            assert.deepEqual(row.o, { s: 'y' })
                        }
                    }
                })
            }
        }

        it('del: an enumerable accessor that points the key at another row: called 0 times, only the given row is deleted', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 1, id: 'k0' }, { _id: 2, id: 'a' })
            let row = { id: 'a' }
            let cnt = withGetter(row, 'flip', EFFECTS['points the key at another stored row'])
            assert.deepEqual(await w.del([row]), [{ n: 1, nDeleted: 1, ok: 1 }])
            assert.deepEqual([cnt.n, f.rows(N)], [0, [{ id: 'k0' }]])
        })

        for (let enumerable of [true, false]) {

            for (let op of WRITES) {
                it(`${op}: an ${enumerable ? 'enumerable' : 'non-enumerable'} accessor named id: called 0 times, the row counts as having no key`, async function() {
                    let { f, w } = await mk()
                    f.seed(N, { _id: 1, id: 'k0' })
                    let row = { v: 1 }
                    let cnt = withGetter(row, 'id', () => 'k0', enumerable)
                    await w[op]([row])
                    let r = f.rows(N)[1]
                    assert.deepEqual([cnt.n, f.rows(N).length, r.v, Object.keys(row)], [0, 2, 1, ['v']])
                    assert.ok(r.id !== 'k0' && typeof r.id === 'string' && r.id !== '')

                    let t = await mk({ autoGenPk: false })
                    assert.equal(await rej(t.w[op]([{ id: 'b' }, row])), 'invalid data[1].id, autoGenPk is false')
                    assert.deepEqual([cnt.n, t.f.nConn()], [0, 0])
                })
            }

            for (let [op, ns] of [['del', N], ['delGfs', `${N}.files`]]) {
                it(`${op}: an ${enumerable ? 'enumerable' : 'non-enumerable'} accessor named id: called 0 times, that row is ok 0`, async function() {
                    let { f, w } = await mk()
                    f.seed(ns, { _id: 1, id: 'k0', filename: 'k0' })
                    let row = { v: 1 }
                    let cnt = withGetter(row, 'id', () => 'k0', enumerable)
                    assert.deepEqual(await w[op]([row]), [{ n: 0, nDeleted: 0, ok: 0, err: 'invalid id: not a string at [data[0].id]' }])
                    assert.deepEqual([cnt.n, f.docs(ns).length], [0, 1])
                })
            }

            for (let op of WRITES) {
                it(`${op}: ${enumerable ? 'enumerable' : 'non-enumerable'} accessors with the names the driver reads, on the row and inside it: called 0 times, the own fields are stored`, async function() {
                    for (let k of ['toBSON', 'constructor', Symbol.toStringTag]) {
                        let { f, w } = await mk()
                        let n = 0
                        let mkO = (o) => Object.setPrototypeOf(o, Object.create(Object.prototype, {
                            [k]: {
                                get() {
                                    //複製時於原物件讀取constructor與標籤, 不計; 複製之後才讀者計入, toBSON者一律計入
                                    n += this === o && k !== 'toBSON' ? 0 : 1
                                    return k === Symbol.toStringTag ? 'Object' : () => ({ id: 'BAD' })
                                },
                                enumerable,
                            },
                        }))
                        await w[op]([mkO({ id: 'a', o: mkO({ p: 1 }), l: [mkO({ q: 2 })] })])
                        assert.deepEqual([n, f.rows(N)], [0, [{ id: 'a', o: { p: 1 }, l: [{ q: 2 }] }]], String(k))
                    }
                })
            }

        }

        for (let op of WRITES) {

            it(`${op}: accessors on the prototype of nested objects, array elements and entries of a Map: called 0 times`, async function() {
                let { f, w } = await mk()
                let vs = [{ p: 1 }, { q: 2 }, { r: 3 }, { t: 4 }]
                let cs = vs.map((v) => withGetter(v, 'flip', () => H))
                await w[op]([{ id: 'a', o: vs[0], l: [vs[1]], m: new Map([['k', vs[2]]]), s: new Set([vs[3]]) }])
                assert.deepEqual(cs.map((v) => v.n), [0, 0, 0, 0])
                assert.deepEqual(f.rows(N), [{ id: 'a', o: { p: 1 }, l: [{ q: 2 }], m: { k: { r: 3 } }, s: {} }])
            })

            it(`${op}: a Proxy on the prototype chain is not asked after the copy, only the own fields are stored`, async function() {
                let { f, w } = await mk()
                let n = 0
                let row = { id: 'a', o: { p: 1 } }
                let mkProto = (o) => new Proxy({}, {
                    get(t, k, r) {
                        n += r === o || Object.hasOwn(o, k) ? 0 : 1 //自有欄位之同名鍵於複製階段賦值時讀取, 不計
                        return k === 'toBSON' ? () => ({ id: 'BAD' }) : t[k]
                    },
                    ownKeys() {
                        throw new Error('KEYS')
                    },
                    getOwnPropertyDescriptor() {
                        throw new Error('DESC')
                    },
                })
                Object.setPrototypeOf(row, mkProto(row))
                Object.setPrototypeOf(row.o, mkProto(row.o))
                await w[op]([row])
                assert.deepEqual([n, f.rows(N)], [0, [{ id: 'a', o: { p: 1 } }]])
                assert.equal((await w.del(row))[0].nDeleted, 1)
            })

            it(`control: ${op}: an own accessor is read once and its value stored; a data field on the prototype is not stored but its text is checked; toBSON of a nested value is used`, async function() {
                let { f, w } = await mk()
                let n = 0
                let row = Object.defineProperty({ id: 'a' }, 'v', {
                    get() {
                        n++
                        return n
                    },
                    enumerable: true,
                })
                await w[op]([row])
                assert.deepEqual([n, rowOf(f, 'a')], [1, { id: 'a', v: 1 }])

                await w[op]([Object.assign(Object.create({ inh: 'ok' }), { id: 'b' })])
                assert.deepEqual(rowOf(f, 'b'), { id: 'b' })
                let bad = Object.assign(Object.create({ inh: H }), { id: 'c' })
                let msg = 'invalid data: string contains lone surrogate at [data[0].inh]'
                if (op === 'save') {
                    assert.equal((await w.save([bad]))[0].err, msg)
                }
                else {
                    assert.equal(await rej(w[op]([bad])), msg)
                }

                class Sub {
                    get twice() {
                        return this.p * 2
                    }

                    toBSON() {
                        return { j: this.twice }
                    }
                }
                await w[op]([{ id: 'd', o: Object.assign(new Sub(), { p: 1 }) }])
                assert.deepEqual(rowOf(f, 'd').o, { j: 2 })
            })

            it(`control: ${op}: values of the driver (ObjectId, Decimal128, Binary, ...) keep their types at any depth`, async function() {
                let { BSON } = mongodb
                let vs = () => ({
                    oid: new BSON.ObjectId('0123456789abcdef01234567'),
                    dec: BSON.Decimal128.fromString('1.50'),
                    lng: BSON.Long.fromString('9007199254740993'),
                    dbl: new BSON.Double(2),
                    i32: new BSON.Int32(3),
                    ts: new BSON.Timestamp({ t: 1, i: 2 }),
                    bin: new BSON.Binary(Buffer.from([1, 2]), 0),
                    uid: new BSON.UUID('00112233-4455-6677-8899-aabbccddeeff'),
                    re: new BSON.BSONRegExp('a', 'i'),
                    cd: new BSON.Code('f', { k: 1 }),
                    min: new BSON.MinKey(),
                    sym: new BSON.BSONSymbol('s'),
                })
                let { f, w } = await mk()
                await w[op]([{ id: 'a', ...vs(), o: { l: [vs()] } }])
                assert.equal(EJSON.stringify(f.rows(N)[0], { relaxed: false }), EJSON.stringify(BSON.deserialize(BSON.serialize({ id: 'a', ...vs(), o: { l: [vs()] } })), { relaxed: false }))
            })

        }

        it('an accessor on the prototype reads as undefined in the data of the events', async function() {
            let { w, evs } = await mk()
            let row = { id: 'a', v: 1 }
            let cnt = withGetter(row, 'flip', () => 5)
            await w.insert([row])
            let v = evs[0][2][0]
            assert.deepEqual([Object.keys(v), v.flip, cnt.n], [['id', 'v'], undefined, 0])
        })

        it('copyRows: hides by own non-enumerable data properties only; the own fields and the prototype stay; what is not copied is left alone', function() {
            let row = { a: 1 }
            withGetter(row, 'flip', () => 5)
            let r = copyRows(row)
            assert.deepEqual(Object.getOwnPropertyDescriptor(r[0], 'flip'), { value: undefined, writable: true, enumerable: false, configurable: true })
            assert.ok(Object.getPrototypeOf(r[0]) === Object.getPrototypeOf(row))
            assert.deepEqual([Object.keys(r[0]), Reflect.ownKeys(row)], [['a'], ['a']])

            //plain, 沒有存取器者不增加任何屬性(__proto__不為可列舉者)
            assert.deepEqual(Reflect.ownKeys(copyRows([{ a: { b: 1 } }])[0].a), ['b'])

            //存取器之上層有資料屬性者, 取其值
            let up = Object.create(Object.create({ toBSON: 7 }, { toBSON: { get: () => 5 } }))
            assert.equal(copyRows([up])[0].toBSON, 7)

            //名為id之不可列舉存取器: 只於列遮蔽, 巢狀值(如ObjectId)不動
            let mkId = () => Object.create(Object.create({}, { id: { get: () => 5 } }))
            let v = copyRows([Object.assign(mkId(), { sub: mkId() })])[0]
            assert.deepEqual([v.id, v.sub.id], [undefined, 5])

            let e = Object.setPrototypeOf(new Error('e'), Object.create(Error.prototype, { flip: { get: () => 5, enumerable: true } }))
            let u = new URL('http://127.0.0.1/')
            let z = Object.freeze(Object.create(Object.create({}, { flip: { get: () => 5, enumerable: true } })))
            let keys = [e, u, z].map((v) => Reflect.ownKeys(v))
            let k = copyRows([{ e, u, z }])[0]
            assert.deepEqual([k.e === e, k.u === u, k.z === z], [true, true, false])
            assert.deepEqual([e, u, z].map((v) => Reflect.ownKeys(v)), keys)

            //id為物件者(其後拒收)亦走訪
            let g = { id: Object.create(Object.create({}, { flip: { get: () => 5, enumerable: true } })) }
            assert.equal(copyRows([g])[0].id.flip, undefined)

            //循環參照
            let c = { a: 1 }
            withGetter(c, 'flip', () => 5)
            c.self = c
            assert.equal(copyRows([c])[0].self.flip, undefined)
        })

        it('subclasses of an array, Map, Set, Date, ArrayBuffer and Uint8Array with a Proxy on the prototype chain: its traps do not run after the copy, what is stored is the same as for an ordinary one', async function() {
            let MKS = {
                'array': [() => [1, 'x'], Array],
                'Map': [() => new Map([['k', { p: 1 }]]), Map],
                'Set': [() => new Set([1, 'x']), Set],
                'Date': [() => new Date(1e12), Date],
                'ArrayBuffer': [() => new Uint8Array([1, 2, 3]).buffer, ArrayBuffer],
                'Uint8Array': [() => new Uint8Array([1, 2, 3]), Uint8Array],
            }
            for (let [name, [make, C]] of Object.entries(MKS)) {
                for (let op of WRITES) {
                    let get = async (v) => {
                        let { f, w, evs } = await mk()
                        await w[op]([{ id: 'a', v, l: [v] }])
                        assert.ok(evs.every((e) => e[0] === 'change'))
                        assert.ok(evs[0][2][0].v instanceof C)
                        return EJSON.stringify(f.rows(N), { relaxed: false })
                    }
                    let v = make()
                    class Sub extends C {}
                    Object.setPrototypeOf(Sub.prototype, lateProxy(C.prototype, v))
                    Object.setPrototypeOf(v, Sub.prototype)
                    assert.equal(await get(v), await get(make()), `${name} ${op}`)
                }
            }
        })

        it('control: copyRows: a Date that is not a valid time becomes null only when asked for; not the id of a row, elements of a Set, nor symbol keys', function() {
            let bad = () => new Date(NaN)
            assert.ok(copyRows([{ d: bad() }])[0].d instanceof Date)
            let s = Symbol('s')
            let r = copyRows([{ id: bad(), d: bad(), [s]: bad(), o: { id: bad(), l: [bad()] }, m: new Map([['k', bad()]]), t: new Set([bad()]) }], true)[0]
            assert.deepEqual([r.d, r.o, r.m.get('k')], [null, { id: null, l: [null] }, null])
            assert.ok([r.id, r[s], ...r.t].every((v) => v instanceof Date))
            assert.equal(r.t.size, 1)
        })

        it('peek: reads data properties along the prototype chain, never an accessor nor a Proxy on the chain', function() {
            let acc = { get: () => assert.fail('the accessor must not be called') }
            assert.equal(peek({ k: 1 }, 'k'), 1)
            assert.equal(peek(Object.create({ k: 2 }), 'k'), 2)
            assert.equal(peek(Object.create(Object.create({ k: 3 }, { k: acc })), 'k'), 3)
            assert.equal(peek(Object.create({ k: 4 }, { k: acc }), 'k'), undefined)
            assert.equal(peek({}, 'k'), undefined)
            assert.equal(peek(Object.create(new Proxy({ k: 5 }, { getOwnPropertyDescriptor: acc.get, getPrototypeOf: acc.get })), 'k'), undefined)
        })

    })


    describe('copyRows, chkRows', function() {

        it('a single object and an array both give an array of separate copies', function() {
            let o = { a: { b: 1 } }
            for (let r of [copyRows(o), copyRows([o])]) {
                assert.deepEqual(r, [o])
                assert.ok(r[0] !== o && r[0].a !== o.a)
            }
            let rs = copyRows([o, o])
            assert.ok(rs[0] !== rs[1])
        })

        it('an element that is not a row stays the object that was given, its members are not read; bytes are a copy', function() {
            let boom = { get: () => assert.fail('must not be read'), enumerable: true }
            let args = (function() {
                return arguments // eslint-disable-line prefer-rest-params
            })(1, 'a')
            let vs = [new Date(NaN), new Error('e'), () => 1, [1], new Map(), args, 5, null].map((v) => (Object(v) === v ? Object.defineProperty(v, 'id', boom) : v))
            let r = copyRows([{ id: 'a' }, ...vs], true)
            assert.deepEqual(r.map((v, k) => k === 0 || Object.is(v, vs[k - 1])), Array(9).fill(true))
            for (let k = 0; k < vs.length; k++) {
                assert.equal(chkRows([{ id: 'a' }, ...r.slice(k + 1)]), 'invalid data[1]: must be an object')
            }
            let b = new Uint8Array([1])
            assert.ok(copyRows([b])[0] !== b)
        })

        it('chkRows: null when all are rows, else the message of the smallest index', function() {
            assert.equal(chkRows([{}, { a: 1 }]), null)
            assert.equal(chkRows([{}, null, 5]), 'invalid data[1]: must be an object')
            assert.equal(chkRows([5]), 'invalid data[0]: must be an object')
        })

    })


    describe('values made in another context, and bytes that can not be read', function() {

        //VALS, 於本領域與他領域以同一程式建立之值
        let VALS = {
            'ArrayBuffer': 'new Uint8Array([1, 2, 3]).buffer',
            'SharedArrayBuffer': '(() => { let b = new SharedArrayBuffer(3); new Uint8Array(b).set([1, 2, 3]); return b })()',
            'Uint8Array': 'new Uint8Array([1, 2, 3])',
            'Uint8Array on a SharedArrayBuffer': '(() => { let b = new Uint8Array(new SharedArrayBuffer(3)); b.set([1, 2, 3]); return b })()',
            'Uint8Array of 20 bytes': 'new Uint8Array(20).fill(7)',
            'Uint8ClampedArray': 'new Uint8ClampedArray([1, 2, 3])',
            'Int16Array': 'new Int16Array([1, -2, 3])',
            'Float64Array': 'new Float64Array([1.5, 2])',
            'part of a Uint8Array': 'new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4)',
            'DataView': 'new DataView(new Uint8Array([1, 2, 3]).buffer)',
            'Date': 'new Date(1e12)',
            'invalid Date': 'new Date(NaN)',
            'Map': 'new Map([["k", { a: 1 }]])',
            'Set': 'new Set([1, "x"])',
            'RegExp': '/a/i',
            'Object': '({ a: { b: [1, "x", null] } })',
            'Array': '[1, [2], { a: 3 }]',
        }
        for (let [name, code] of Object.entries(VALS)) {
            it(`${name}: what is stored, given back and emitted is the same as for a value made here`, async function() {
                let protos = []
                let get = async (op, v) => {
                    let { f, w, evs } = await mk()
                    let r = await w[op]({ id: 'a', v, o: { v: [v] } })
                    let o = evs.find((v) => v[1] === op)[2][0]
                    protos.push(o.v === null ? null : Object.getPrototypeOf(o.v))
                    return [r, EJSON.stringify(f.rows(N), { relaxed: false }), Object.prototype.toString.call(o.v), o.v !== v || v === null]
                }
                for (let op of WRITES) {
                    let local = await get(op, vm.runInThisContext(code))
                    let other = await get(op, vm.runInNewContext(code))
                    assert.deepEqual(other, local, op)

                    //事件之資料亦為本領域之型別(instanceof為真); 一般物件、陣列、RegExp不在此限
                    let [p0, p1] = protos.splice(0)
                    assert.ok(p0 === p1 || ['RegExp', 'Object', 'Array'].includes(name), op)
                }
            })
        }

        for (let op of WRITES) {

            it(`${op}: rows, the array and bytes of another context changed right after the call: what is stored does not change`, async function() {
                let { f, w } = await mk()
                let ctx = vm.createContext({})
                let rows = vm.runInContext('globalThis.u = new Uint8Array([1, 2, 3]); globalThis.s = new Uint8Array(new SharedArrayBuffer(2)); globalThis.rows = [{ id: "a", b: u, s, d: new Date(0), o: { p: 1 } }, { id: "b" }]; rows', ctx)
                let p = w[op](rows)
                vm.runInContext('u.fill(9); s.fill(9); rows[0].d.setTime(5); rows[0].o.p = 2; rows[1].id = "z"; rows.push({ id: "c" })', ctx)
                await p
                assert.equal(f.rows(N).length, 2)
                let r = f.rows(N)[0]
                assert.deepEqual([[...r.b.buffer], [...r.s.buffer], r.d, r.o, f.rows(N)[1]], [[1, 2, 3], [0, 0], new Date(0), { p: 1 }, { id: 'b' }])
            })

            it(`${op}: bytes that can not be read, at any depth: the whole batch rejects, one error event whose data is null, nothing is written`, async function() {
                for (let [name, make] of Object.entries(UNREADS)) {
                    for (let wrap of [(v) => ({ id: 'k0', v }), (v) => ({ id: 'k0', p: [v] }), (v) => ({ id: 'k0', m: new Map([['k', v]]) }), (v) => v]) {
                        let { f, w, evs } = await mk()
                        assert.equal(await rej(w[op]([{ id: 'a' }, wrap(make())])), MSG_DATA, name)
                        assert.deepEqual([evs, f.nConn()], [[['error', op, null, MSG_DATA]], 0], name)
                    }
                }
            })

            it(`control: ${op}: bytes of length 0 that can be read are stored`, async function() {
                let { f, w } = await mk()
                await w[op]([{ id: 'a', v: new Uint8Array(0), b: Buffer.alloc(0), r: new Uint8Array(new ArrayBuffer(0, { maxByteLength: 8 })) }])
                let r = f.rows(N)[0]
                assert.deepEqual([r.v, r.b, r.r].map((v) => v.length()), [0, 0, 0])
            })

        }

        it('del: bytes that can not be read: rejects, nothing is deleted', async function() {
            for (let [name, make] of Object.entries(UNREADS)) {
                for (let wrap of [(v) => ({ id: 'a', v }), (v) => v]) {
                    let { f, w, evs } = await mk()
                    f.seed(N, { _id: 1, id: 'a' })
                    assert.equal(await rej(w.del([{ id: 'a' }, wrap(make())])), MSG_DATA, name)
                    assert.deepEqual([evs, f.nConn(), f.docs(N).length], [[['error', 'del', null, MSG_DATA]], 0, 1], name)
                }
            }
        })

    })


    describe('R-BADDATE-01: a Date that is not a valid time is stored as null', function() {

        let bad = () => new Date(NaN)
        let make = (id) => ({ id, d: bad(), ok: new Date(5), o: { d: bad(), l: [bad(), 1, [bad()]] }, m: new Map([['x', bad()], ['y', new Date(6)]]) })
        let want = (id) => ({ id, d: null, ok: new Date(5), o: { d: null, l: [null, 1, [null]] }, m: { x: null, y: new Date(6) } })

        for (let op of WRITES) {
            it(`${op}: at any depth, in arrays and in a Map; the events show null, the values of the caller stay`, async function() {
                let { f, w, evs } = await mk()
                f.seed(N, { _id: 1, id: 'z', d: new Date(1) })
                let rows = [make('a'), make('b')]
                await w[op](rows)
                assert.deepEqual(f.rows(N).slice(1), [want('a'), want('b')])
                assert.deepEqual(evs.filter((v) => v[0] === 'error'), [])
                let data = evs.find((v) => v[1] === op)[2]
                assert.deepEqual([data[0].d, data[0].o, data[0].m.get('x')], [null, { d: null, l: [null, 1, [null]] }, null])
                assert.ok(Number.isNaN(rows[0].d.getTime()) && Number.isNaN(rows[0].o.l[0].getTime()) && Number.isNaN(rows[0].m.get('x').getTime()))
            })
        }

        for (let op of WRITES) {
            it(`control: ${op}: such a Date as the id is refused as before, no new id is given; a nested id is a value like any other`, async function() {
                let { f, w, evs } = await mk()
                let msg = 'invalid id: not a string at [data[0].id]'
                let r = await w[op]([{ id: bad(), k: 1 }]).catch((err) => [{ ok: 0, err: err.message }])
                assert.deepEqual([r[0].ok, r[0].err], [0, msg])
                assert.deepEqual([f.rows(N), evs.map((v) => v[0])], [[], op === 'save' ? ['error', 'change'] : ['error']])
                await w[op]([{ id: 'a', o: { id: bad() } }])
                assert.deepEqual(f.rows(N), [{ id: 'a', o: { id: null } }])
            })
        }

        it('save: the stored value is replaced by null', async function() {
            let { f, w } = await mk()
            f.seed(N, { _id: 1, id: 'a', d: new Date(1), k: 1 })
            assert.equal((await w.save({ id: 'a', d: bad() }))[0].ok, 1)
            assert.deepEqual(f.rows(N), [{ id: 'a', d: null, k: 1 }])
        })

        it('control: del: nothing is stored, so the data of the event keeps such a Date as it was given', async function() {
            let { w, evs } = await mk()
            await w.del([{ id: 'a', d: bad(), l: [bad()] }])
            let v = evs.find((v) => v[0] === 'change')[2][0]
            for (let d of [v.d, v.l[0]]) {
                assert.ok(d instanceof Date && Number.isNaN(d.getTime()))
            }
        })

        it('control: a find with such a Date is still rejected', async function() {
            let { f, w } = await mk()
            assert.match(await rej(w.select({ d: bad() })), /^invalid find: /)
            assert.match(await rej(w.delAll({ d: { $gt: bad() } })), /^invalid find: /)
            assert.equal(f.nConn(), 0)
        })

    })

})
