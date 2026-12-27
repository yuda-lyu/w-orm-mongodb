import assert from 'assert'
import { buildRaw, build, run } from './tools/fakeMongo.mjs'


//rulebook R-OPTPURE-01(2026-12-17, 第1207項MG1): 建構子不改寫呼叫端傳入之opt
//  opt.url、opt.db、opt.cl未給(undefined、null)時之預設值存於建構子內之區域變數, 不寫回呼叫端之物件; opt為凍結(Object.freeze)、不可擴充、屬性不可寫或帶set陷阱之物件亦可建構
//  建構失敗(opt.autoGenPk不可讀、url含孤立代理字元、給了而無效等)時亦不留下預設值於呼叫端之opt
//  未給時之預設值不變: url=mongodb://127.0.0.1:27017、db=worm、cl=test
//  opt給了而不是物件者(數字、字串、函數等)以固定詞彙拒絕, null為未給(R-STOREOPT-01; 逐值之全集見unit-storeopt)
//rulebook R-ISSTR-01(2026-12-17, 第1207項MG3): insertGfs/delGfs探針id改用wsemi isstr(只收原始字串, 與typeof判定相同), 行為不變; opt.url/db/cl亦只收原始字串, 其餘給了者拒絕(R-STOREOPT-01)
//  本檔以假MongoClient(test/tools/fakeMongo.mjs)注入驅動接縫, 不連線、不需docker


let DEF = { url: 'mongodb://127.0.0.1:27017', db: 'worm', cl: 'test' }
let LONE = '\ud800'


//used, 以select觸發連線, 取得實際使用之url、資料庫名稱、資料表名稱
async function used(w, rec) {
    let r = await run(w, (x) => x.select())
    assert.strictEqual(r.has, false, '假驅動之select不應失敗')
    return { url: rec.urls[0], db: rec.dbs[0], cl: rec.calls[0][0] }
}

//revoked, 已撤銷之Proxy(任何讀取皆拋錯)
function revoked() {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}

//countStrTagReads, 於執行fn期間於String.prototype暫設Symbol.toStringTag之存取器並計其讀取次數(結束後必移除);
//  對原始字串或String包裝物件做標籤判斷(wsemi之isobj、isarr、chkReadable)皆會讀到它, 故次數可反映「是否對該值做了可讀性探針」
async function countStrTagReads(fn) {
    let n = 0
    Object.defineProperty(String.prototype, Symbol.toStringTag, { // eslint-disable-line no-extend-native
        configurable: true,
        get() {
            n++
            return 'String'
        },
    })
    try {
        await fn()
    }
    finally {
        delete String.prototype[Symbol.toStringTag]
    }
    return n
}

//ctorErr, 建構並取得拋出之值(未拋出回傳null)
function ctorErr(opt) {
    try {
        buildRaw({}, opt)
    }
    catch (err) {
        return err
    }
    return null
}


describe('unit-ctoropt', function() {

    //R-OPTPURE-01 之預設值
    describe('MG1: constructor does not rewrite the caller opt', function() {

        //dspec〈輸入參數之檢測機制〉V11: 每個鍵只讀一次(修改前url、db、cl各讀兩次: 判斷預設一次、取值一次)
        it('each of url, db, cl, autoGenPk is read exactly once (also when they are not given)', function() {
            for (let given of [true, false]) {
                let reads = {}
                let t = given ? { url: 'mongodb://h:1', db: 'd', cl: 'c', autoGenPk: true } : {}
                let p = new Proxy(t, {
                    get(o, k, r) {
                        if (typeof k === 'string') {
                            reads[k] = (reads[k] || 0) + 1
                        }
                        return Reflect.get(o, k, r)
                    },
                })
                buildRaw({}, p)
                for (let k of ['url', 'db', 'cl', 'autoGenPk']) {
                    assert.strictEqual(reads[k], 1, `given=${given}: opt.${k} read ${reads[k]} times`)
                }
            }
        })

        it('opt {} : keys stay empty and the defaults are used', async function() {
            let o = {}
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(Object.keys(o), [])
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        //unchanged, 執行fn後o之鍵與值皆與之前相同, 回傳fn之結果
        function unchanged(o, fn) {
            let snap = Object.keys(o).map((k) => [k, o[k]])
            let r = fn()
            assert.deepStrictEqual(Object.keys(o), snap.map((p) => p[0]))
            for (let [k, v] of snap) {
                assert.ok(Object.is(o[k], v), `opt.${k} was rewritten to ${String(o[k])}`)
            }
            return r
        }

        for (let v of [undefined, null]) {
            it(`opt whose url, db and cl are ${v}: object unchanged (same keys, same values) and the defaults are used`, async function() {
                let o = { url: v, db: v, cl: v }
                let { w, rec } = unchanged(o, () => buildRaw({}, o))
                assert.deepStrictEqual(await used(w, rec), DEF)
            })
        }

        for (let v of ['', 0, false, NaN]) {
            it(`opt with falsy ${JSON.stringify(v)} (${typeof v}) is given: construction throws, the default is not used and the object is unchanged`, function() {
                for (let k of ['url', 'db', 'cl']) {
                    let o = { url: undefined, db: undefined, cl: undefined, [k]: v }
                    let err = unchanged(o, () => ctorErr(o))
                    assert.ok(err instanceof Error, String(err))
                    assert.strictEqual(err.message, `invalid opt.${k}: must be a non-empty string`)
                }
            })
        }

        it('partial opt { url }: only url is kept, db and cl take the defaults without being written back', async function() {
            let o = { url: 'mongodb://h:2' }
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(o, { url: 'mongodb://h:2' })
            assert.deepStrictEqual(await used(w, rec), { url: 'mongodb://h:2', db: DEF.db, cl: DEF.cl })
        })

        it('partial opt { db, cl }: url takes the default without being written back', async function() {
            let o = { db: 'd2', cl: 'c2' }
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(o, { db: 'd2', cl: 'c2' })
            assert.deepStrictEqual(await used(w, rec), { url: DEF.url, db: 'd2', cl: 'c2' })
        })

        it('opt with all three given: used as given, object unchanged', async function() {
            let o = { url: 'mongodb://h:3', db: 'd3', cl: 'c3' }
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(o, { url: 'mongodb://h:3', db: 'd3', cl: 'c3' })
            assert.deepStrictEqual(await used(w, rec), { url: 'mongodb://h:3', db: 'd3', cl: 'c3' })
        })

        it('frozen opt {} constructs (no TypeError: Cannot add property) and uses the defaults', async function() {
            let o = Object.freeze({})
            let { w, rec } = buildRaw({}, o)
            assert.ok(Object.isFrozen(o))
            assert.deepStrictEqual(Object.keys(o), [])
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        it('frozen opt with null and undefined values constructs and uses the defaults (assigning to a frozen property would throw)', async function() {
            let o = Object.freeze({ url: null, db: undefined, cl: null })
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        it('frozen opt with all three given constructs and uses them', async function() {
            let o = Object.freeze({ url: 'mongodb://h:4', db: 'd4', cl: 'c4' })
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(await used(w, rec), { url: 'mongodb://h:4', db: 'd4', cl: 'c4' })
        })

        it('sealed and non-extensible opt {} construct (adding a property would throw)', async function() {
            for (let o of [Object.seal({}), Object.preventExtensions({})]) {
                let { w, rec } = buildRaw({}, o)
                assert.deepStrictEqual(Object.keys(o), [])
                assert.deepStrictEqual(await used(w, rec), DEF)
            }
        })

        it('opt with non-writable null properties constructs (assigning to a read-only property would throw)', async function() {
            let o = {}
            for (let k of ['url', 'db', 'cl']) {
                Object.defineProperty(o, k, { value: null, writable: false, enumerable: true, configurable: false })
            }
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        it('opt with accessor properties without a setter constructs (assigning would throw) and uses the defaults', async function() {
            let o = {}
            for (let k of ['url', 'db', 'cl']) {
                Object.defineProperty(o, k, { get: () => null, enumerable: true, configurable: false })
            }
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        it('opt as a Proxy: no set and no defineProperty trap is ever called (nothing is written)', async function() {
            let writes = []
            let o = new Proxy({}, {
                set(t, k, v) {
                    writes.push(['set', String(k)])
                    return Reflect.set(t, k, v)
                },
                defineProperty(t, k, d) {
                    writes.push(['defineProperty', String(k)])
                    return Reflect.defineProperty(t, k, d)
                },
                deleteProperty(t, k) {
                    writes.push(['deleteProperty', String(k)])
                    return Reflect.deleteProperty(t, k)
                },
            })
            let { w, rec } = buildRaw({}, o)
            assert.deepStrictEqual(writes, [])
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        it('opt as a function: refused as not an object, the function gets no new property', function() {
            let o = function() {}
            let before = Object.getOwnPropertyNames(o).sort()
            let err = ctorErr(o)
            assert.ok(err instanceof Error, String(err))
            assert.strictEqual(err.message, 'invalid opt: must be an object')
            assert.deepStrictEqual(Object.getOwnPropertyNames(o).sort(), before)
        })

        it('the same opt {} used for two instances: both take the defaults, the object stays empty', async function() {
            let o = {}
            let a = buildRaw({}, o)
            let b = buildRaw({}, o)
            assert.deepStrictEqual(Object.keys(o), [])
            assert.deepStrictEqual(await used(a.w, a.rec), DEF)
            assert.deepStrictEqual(await used(b.w, b.rec), DEF)
        })

        it('after construction, changing the caller opt does not affect the instance (documented, unchanged)', async function() {
            let o = {}
            let { w, rec } = buildRaw({}, o)
            o.url = 'mongodb://changed:1'
            o.db = 'dx'
            o.cl = 'cx'
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

        //建構失敗亦不留下預設值(帳本R-READABLE-01規則句7所記之V9缺口)
        it('opt.autoGenPk unreadable: construction throws and the defaults were not written into opt', function() {
            let o = { autoGenPk: revoked() }
            let err = ctorErr(o)
            assert.ok(err instanceof Error, String(err))
            assert.strictEqual(err.message, 'invalid opt.autoGenPk: must be a readable value')
            assert.deepStrictEqual(Object.keys(o), ['autoGenPk'])
        })

        for (let k of ['url', 'db', 'cl']) {
            it(`opt.${k} with a lone surrogate: construction throws and the other defaults were not written into opt`, function() {
                let o = { [k]: `x${LONE}` }
                let err = ctorErr(o)
                assert.ok(err instanceof Error, String(err))
                assert.strictEqual(err.message, `invalid opt.${k}: string contains lone surrogate`)
                assert.deepStrictEqual(Object.keys(o), [k])
            })

            it(`opt.${k} unreadable: construction throws and the other defaults were not written into opt`, function() {
                let o = { [k]: revoked() }
                let err = ctorErr(o)
                assert.ok(err instanceof Error, String(err))
                assert.strictEqual(err.message, `invalid opt.${k}: must be a readable value`)
                assert.deepStrictEqual(Object.keys(o), [k])
            })
        }

        it('frozen opt with opt.autoGenPk unreadable throws the fixed vocabulary, not a TypeError about adding a property', function() {
            let o = Object.freeze({ autoGenPk: revoked() })
            let err = ctorErr(o)
            assert.ok(err instanceof Error, String(err))
            assert.strictEqual(err.message, 'invalid opt.autoGenPk: must be a readable value')
        })

        //原始值之opt不得靜默照收, 亦不得以不可讀回報; null為未給(R-STOREOPT-01)
        for (let [nm, v] of [['number 5', 5], ['empty string', ''], ['string', 'abc'], ['true', true], ['symbol', Symbol('s')], ['bigint', 1n]]) {
            it(`opt primitive ${nm}: refused with the fixed vocabulary (not a native TypeError, not silently accepted)`, function() {
                let err = ctorErr(v)
                assert.strictEqual(err.constructor, Error, String(err))
                assert.strictEqual(err.message, 'invalid opt: must be an object')
            })
        }

        it('opt null is not given: the defaults are used', async function() {
            let { w, rec } = buildRaw({}, null)
            assert.deepStrictEqual(await used(w, rec), DEF)
        })

    })


    //R-ISSTR-01: insertGfs/delGfs之id探針改用isstr, 與原typeof判定逐值相同; opt.url/db/cl只收原始字串, 包裝物件與偽標籤物件不轉為字串(R-STOREOPT-01)
    describe('MG3: isstr parity (only primitive strings are checked / skip the unreadable probe)', function() {

        for (let k of ['url', 'db', 'cl']) {
            let mk = (v) => ({ ...{ url: 'mongodb://h:1', db: 'd', cl: 'c' }, [k]: v })

            it(`opt.${k}: primitive string with a lone surrogate throws the fixed vocabulary`, function() {
                let err = ctorErr(mk(`a${LONE}b`))
                assert.ok(err instanceof Error, String(err))
                assert.strictEqual(err.message, `invalid opt.${k}: string contains lone surrogate`)
            })

            it(`opt.${k}: primitive string with NUL is accepted (NUL is not checked for values)`, function() {
                assert.strictEqual(ctorErr(mk('a\u0000b')), null)
            })

            it(`opt.${k}: primitive well-formed string is accepted`, function() {
                assert.strictEqual(ctorErr(mk('ok')), null)
            })

            let notStr = `invalid opt.${k}: must be a non-empty string`

            it(`opt.${k}: String wrapper object is not a string (refused as such, even with a lone surrogate)`, function() {
                assert.strictEqual(ctorErr(mk(new String('ok')))?.message, notStr) // eslint-disable-line no-new-wrappers
                assert.strictEqual(ctorErr(mk(new String(`a${LONE}`)))?.message, notStr) // eslint-disable-line no-new-wrappers
            })

            it(`opt.${k}: object posing as a string through Symbol.toStringTag is not a string (refused as such, never converted)`, function() {
                let n = 0
                let fake = {
                    [Symbol.toStringTag]: 'String',
                    toString: () => {
                        n++
                        return `a${LONE}`
                    },
                }
                assert.strictEqual(ctorErr(mk(fake))?.message, notStr)
                assert.strictEqual(n, 0)
            })

            it(`opt.${k}: non-strings (number 5, true, plain object, array, bigint) are refused`, function() {
                for (let v of [5, true, {}, [], 1n]) {
                    assert.strictEqual(ctorErr(mk(v))?.message, notStr, String(v))
                }
            })

            it(`opt.${k}: unreadable non-string (revoked Proxy) throws the unreadable vocabulary`, function() {
                let err = ctorErr(mk(revoked()))
                assert.ok(err instanceof Error, String(err))
                assert.strictEqual(err.message, `invalid opt.${k}: must be a readable value`)
            })
        }

        //insertGfs/delGfs之id探針: 非字串(含包裝物件、偽標籤物件)才探針可讀性, 不可讀者與頂層不可讀同一通道; 皆不連線
        let u8a = new Uint8Array([1, 2, 3])
        let wrapped = () => new String('a') // eslint-disable-line no-new-wrappers
        let fakeTag = () => ({ [Symbol.toStringTag]: 'String' })

        it('insertGfs: id as a revoked Proxy rejects invalid data: must be a readable value, once on the error event, without connecting', async function() {
            let { w, rec } = build({})
            let r = await run(w, (x) => x.insertGfs([{ id: revoked(), u8a }]))
            assert.strictEqual(r.has, true)
            assert.strictEqual(r.rej.message, 'invalid data: must be a readable value')
            assert.strictEqual(r.evs.length, 1)
            assert.deepStrictEqual(rec.urls, [])
        })

        it('insertGfs: id as a String wrapper / posing object / number is readable but not a string: invalid id: not a string', async function() {
            for (let mk of [wrapped, fakeTag, () => 5, () => true, () => ({}), () => []]) {
                let { w, rec } = build({})
                let r = await run(w, (x) => x.insertGfs([{ id: mk(), u8a }]))
                assert.strictEqual(r.has, true)
                assert.strictEqual(r.rej.message, 'invalid id: not a string at [data[0].id]')
                assert.strictEqual(r.evs.length, 1)
                assert.deepStrictEqual(rec.urls, [])
            }
        })

        it('insertGfs: a later row with an unreadable id rejects the whole batch, even when earlier rows are valid', async function() {
            let { w, rec } = build({})
            let r = await run(w, (x) => x.insertGfs([{ id: 'a', u8a }, { id: revoked(), u8a }]))
            assert.strictEqual(r.has, true)
            assert.strictEqual(r.rej.message, 'invalid data: must be a readable value')
            assert.deepStrictEqual(rec.urls, [])
        })

        it('delGfs: id as a revoked Proxy rejects invalid data: must be a readable value, once on the error event, without connecting', async function() {
            let { w, rec } = build({})
            let r = await run(w, (x) => x.delGfs([{ id: revoked() }]))
            assert.strictEqual(r.has, true)
            assert.strictEqual(r.rej.message, 'invalid data: must be a readable value')
            assert.strictEqual(r.evs.length, 1)
            assert.deepStrictEqual(rec.urls, [])
        })

        it('delGfs: id as a String wrapper / posing object / number is readable but not a string: that row ok 0 with invalid id: not a string, without connecting', async function() {
            for (let mk of [wrapped, fakeTag, () => 5, () => true, () => ({}), () => []]) {
                let { w, rec } = build({})
                let r = await run(w, (x) => x.delGfs([{ id: mk() }]))
                assert.strictEqual(r.has, false)
                assert.strictEqual(r.res.length, 1)
                assert.strictEqual(r.res[0].ok, 0)
                assert.strictEqual(r.res[0].err, 'invalid id: not a string at [data[0].id]')
                assert.strictEqual(r.evs.length, 1)
                assert.deepStrictEqual(rec.urls, [])
            }
        })

        it('delGfs: a later row with an unreadable id rejects the whole batch (no row is processed)', async function() {
            let { w, rec } = build({})
            let r = await run(w, (x) => x.delGfs([{ id: 5 }, { id: revoked() }]))
            assert.strictEqual(r.has, true)
            assert.strictEqual(r.rej.message, 'invalid data: must be a readable value')
            assert.deepStrictEqual(rec.urls, [])
        })

        //有效輸入不經探針(rulebook R-READABLE-01 規則句1): 原始字串之id經isstr判為字串, 不進可讀性探針; 探針會讀String.prototype之標籤, 故以其讀取次數為觀察量
        //  對照組: String包裝物件之id不是字串(isstr為false)而進探針, 必讀到標籤(證明觀察量有效)
        for (let [nm, call] of [
            ['insertGfs', (w, id) => w.insertGfs([{ id, u8a }])],
            ['delGfs', (w, id) => w.delGfs([{ id }])],
        ]) {
            it(`${nm}: a valid primitive string id is not probed for readability (the String tag is never read)`, async function() {
                let { w } = build({ connect: () => new Error('stop') })
                let n = await countStrTagReads(() => run(w, (x) => call(x, 'a1')))
                assert.strictEqual(n, 0)
            })

            it(`${nm}: a String wrapper id is probed (the String tag is read), proving the observation works`, async function() {
                let { w } = build({ connect: () => new Error('stop') })
                let n = await countStrTagReads(() => run(w, (x) => call(x, wrapped())))
                assert.ok(n >= 1, `String tag reads = ${n}`)
            })

            //id為原始字串而不合格(含NUL、孤立代理字元; delGfs另含空字串)者走chkPk之失敗分支, 該分支內之探針只對非字串(isstr為false)執行, 原始字串不探針
            for (let bad of ['a\u0000b', `a${LONE}b`, ...(nm === 'delGfs' ? [''] : [])]) {
                it(`${nm}: an invalid primitive string id (${JSON.stringify(bad)}) is rejected by chkPk without being probed (the String tag is never read)`, async function() {
                    let { w, rec } = build({ connect: () => new Error('stop') })
                    let r
                    let n = await countStrTagReads(async () => {
                        r = await run(w, (x) => call(x, bad))
                    })
                    assert.strictEqual(n, 0)
                    let msg = r.has ? r.rej.message : r.res[0].err
                    assert.ok(/^invalid id: /.test(msg), msg)
                    assert.deepStrictEqual(rec.urls, [])
                })
            }
        }

    })


})
