import assert from 'assert'
import { build, run } from './tools/fakeMongo.mjs'


//rulebook R-ERRMSG-01(2026-12-17, 第1207項MG4): 逐筆err欄位與error事件之訊息改用wsemi getErrorMessage(對任何輸入永不拋錯)取得,
//  空訊息(取不到任何內容, 如new Error('')、undefined、null、'')補固定詞彙unknown error, 令ok為0之逐筆結果其err恆為非空字串; 非空訊息(含Error之message)原樣
//  拋出之值為無原型物件、已撤銷之Proxy、message存取器拋錯者, 不得使逐筆結果或error事件失效(原getErrMsg以String(err)收尾, 無原型物件會拋TypeError)
//rulebook R-INSERTIDX-01(2026-12-17, 第1207項MG5): insert之writeErrors內index改以wsemi iseint(use: 'index')判定為有效陣列索引(0~4294967294之整數, 0須通過)才記為未插入者,
//  小數、負數、Infinity、超出索引範圍、非數字者不記; 整數字串形式(' 1 '、'1.0'、'01')依轉換後之整數值記錄
//  本檔以假MongoClient(test/tools/fakeMongo.mjs)注入驅動接縫, 不連線、不需docker


let FIXED = 'unknown error'


//nullProto, 無原型物件(String(obj)會拋TypeError: Cannot convert object to primitive value)
function nullProto(o = {}) {
    return Object.assign(Object.create(null), o)
}

//revoked, 已撤銷之Proxy(任何讀取皆拋錯)
function revoked() {
    let r = Proxy.revocable({}, {})
    r.revoke()
    return r.proxy
}

//boomTo、boomGet, 拋出含TRAP字樣之原例外(驗證其文字不得轉出)
function boomTo() {
    throw new Error('toString TRAP')
}
function boomGet() {
    throw new Error('getter TRAP')
}


describe('unit-faultvalue', function() {

    //MG4: 逐筆err與error事件之訊息
    describe('MG4: error message extraction never throws', function() {

        //逐筆: save(updateOne)與del(deleteOne)之逐筆失敗, err欄位為字串, error事件之訊息同值
        let rows = {
            save: { col: 'updateOne', fn: (w) => w.save({ id: 'a1', name: 'n' }) },
            del: { col: 'deleteOne', fn: (w) => w.del({ id: 'a1' }) },
        }

        for (let [op, def] of Object.entries(rows)) {

            //非空訊息: 原樣
            for (let [nm, mk, want] of [
                ['Error with a message', () => new Error('boom'), 'boom'],
                ['plain string', () => 'plain string', 'plain string'],
                ['null-prototype object with a message', () => nullProto({ message: 'nm' }), 'nm'],
            ]) {
                it(`${op} per-row: thrown ${nm} -> err is the message as is`, async function() {
                    let { w } = build({ col: { [def.col]: mk } })
                    let r = await run(w, def.fn)
                    assert.strictEqual(r.has, false)
                    assert.strictEqual(r.res.length, 1)
                    assert.strictEqual(r.res[0].ok, 0)
                    assert.strictEqual(r.res[0].err, want)
                    assert.strictEqual(r.evs.length, 1)
                    assert.strictEqual(r.evs[0][1], want)
                })
            }

            //無法由String(err)取得訊息者(原getErrMsg拋TypeError, 整個操作被拖垮或事件失效): 仍為ok 0與非空字串err
            for (let [nm, mk] of [
                ['null-prototype object', () => nullProto()],
                ['null-prototype object with a numeric message', () => nullProto({ message: 123 })],
                ['object whose toString throws', () => ({ toString: boomTo })],
                ['object whose message getter throws', () => Object.defineProperty({}, 'message', { get: boomGet, enumerable: true })],
            ]) {
                it(`${op} per-row: thrown ${nm} -> the row is ok 0 with a non-empty string err, error event once with the same string, nothing thrown`, async function() {
                    let { w } = build({ col: { [def.col]: mk } })
                    let r = await run(w, def.fn)
                    assert.strictEqual(r.has, false, r.has ? String(r.rej) : '')
                    assert.strictEqual(r.res.length, 1)
                    assert.strictEqual(r.res[0].ok, 0)
                    assert.strictEqual(typeof r.res[0].err, 'string')
                    assert.ok(r.res[0].err.length > 0)
                    assert.ok(r.res[0].err.indexOf('TRAP') < 0, '存取器之原例外文字不得轉出')
                    assert.strictEqual(r.evs.length, 1)
                    assert.strictEqual(r.evs[0][1], r.res[0].err)
                })
            }

            //空訊息: 固定詞彙
            for (let [nm, mk] of [
                ['Error with an empty message', () => new Error('')],
                ['undefined', () => undefined],
                ['null', () => null],
                ['empty string', () => ''],
                ['object with an empty message', () => ({ message: '' })],
                ['NaN', () => NaN],
            ]) {
                it(`${op} per-row: thrown ${nm} -> err is the fixed vocabulary "${FIXED}" (never an empty string)`, async function() {
                    let { w } = build({ col: { [def.col]: mk } })
                    let r = await run(w, def.fn)
                    assert.strictEqual(r.has, false, r.has ? String(r.rej) : '')
                    assert.strictEqual(r.res.length, 1)
                    assert.strictEqual(r.res[0].ok, 0)
                    assert.strictEqual(r.res[0].err, FIXED)
                    assert.strictEqual(r.evs.length, 1)
                    assert.strictEqual(r.evs[0][1], FIXED)
                })
            }

        }

        //固定詞彙不經遮罩(外審#1, README之原則「遮罩固定字串會讓缺口反推密碼」): 密碼恰為固定詞彙之一部分(error、unknown)時, 空訊息之逐筆err仍為完整之unknown error,
        //不得變成「unknown ***」(逐筆之outMsg曾對補上之固定詞彙再經diag.mask; 整批之error事件則不經遮罩, 兩處不一致且會洩漏密碼之字樣)
        for (let pw of ['error', 'unknown', 'unknown error']) {
            let url = `mongodb://dbuser:${pw.replace(' ', '%20')}@db.example.com:27017/app`
            for (let [op, def] of Object.entries(rows)) {
                for (let [nm, mk] of [
                    ['Error with an empty message', () => new Error('')],
                    ['undefined', () => undefined],
                    ['null', () => null],
                    ['empty string', () => ''],
                ]) {
                    it(`${op} per-row: password "${pw}" and thrown ${nm} -> err and error event are exactly "${FIXED}" (fixed vocabulary is not masked)`, async function() {
                        let { w } = build({ col: { [def.col]: mk } }, { url })
                        let r = await run(w, def.fn)
                        assert.strictEqual(r.has, false, r.has ? String(r.rej) : '')
                        assert.strictEqual(r.res[0].ok, 0)
                        assert.strictEqual(r.res[0].err, FIXED)
                        assert.deepStrictEqual(r.evs, [[op, FIXED]])
                    })
                }
                it(`${op} per-row: password "${pw}" is still masked inside a non-empty message (only the fixed vocabulary is exempt)`, async function() {
                    let { w } = build({ col: { [def.col]: () => new Error(`auth ${pw} failed`) } }, { url })
                    let r = await run(w, def.fn)
                    assert.strictEqual(r.res[0].ok, 0)
                    assert.strictEqual(r.res[0].err, 'auth *** failed')
                    assert.deepStrictEqual(r.evs, [[op, 'auth *** failed']])
                })
            }
            it(`insert batch-level: password "${pw}" and connect rejects with an empty message -> error event is exactly "${FIXED}"`, async function() {
                let { w } = build({ connect: () => new Error('') }, { url })
                let r = await run(w, (x) => x.insert({ id: 'a1', name: 'n' }))
                assert.strictEqual(r.has, true)
                assert.deepStrictEqual(r.evs, [['insert', FIXED]])
            })
        }

        //整批: connect拒絕, reject與error事件(error事件之訊息由本套件取得, 不得因拋出之值而失效)
        let batch = [
            ['null-prototype object', () => nullProto()],
            ['null-prototype object with a message', () => nullProto({ message: 'nm' }), 'nm'],
            ['revoked Proxy', () => revoked()],
            ['Error with a message', () => new Error('boom'), 'boom'],
            ['Error with an empty message', () => new Error(''), FIXED],
            ['undefined', () => undefined, FIXED],
            ['null', () => null, FIXED],
            ['empty string', () => '', FIXED],
        ]
        for (let [nm, mk, want] of batch) {
            it(`insert batch-level: connect rejects with ${nm} -> rejects, error event once with a non-empty string${want ? ` "${want}"` : ''}, no "error handler threw" diagnostic`, async function() {
                let logs = []
                let { w } = build({ connect: mk }, { funLog: (label) => logs.push(label) })
                let r = await run(w, (x) => x.insert({ id: 'a1', name: 'n' }))
                assert.strictEqual(r.has, true)
                assert.strictEqual(r.evs.length, 1, 'error事件須恰發一次')
                assert.strictEqual(typeof r.evs[0][1], 'string')
                assert.ok(r.evs[0][1].length > 0)
                if (want) {
                    assert.strictEqual(r.evs[0][1], want)
                }
                assert.deepStrictEqual(logs, [])
            })
        }

    })


    //MG5: insert之writeErrors內index
    describe('MG5: writeErrors index must be a valid array index', function() {

        let ids = ['a', 'b', 'c']
        let rowsOf = () => ids.map((id) => ({ id, name: id }))

        //withMsg, 逐筆錯誤補上伺服器之訊息(insert只把主鍵索引id_1之重複鍵視為略過, 由訊息分辨索引, R-ATOMIC-01); 巢狀形{ err }者置於err內
        let withMsg = (v) => {
            let errmsg = 'E11000 duplicate key error collection: worm.fake index: id_1 dup key: { id: "x" }'
            return v.err ? { err: { ...v.err, errmsg } } : { ...v, errmsg }
        }

        //dup, 重複鍵錯誤: writeErrors之各項(含code、errmsg)與已插入筆數
        let dup = (items, nIns) => ({ code: 11000, result: { insertedCount: nIns }, writeErrors: items.map(withMsg) })

        async function list(err) {
            let { w } = build({ col: { insertMany: () => err } })
            let r = await run(w, (x) => x.insert(rowsOf(), { returnList: true }))
            assert.strictEqual(r.has, false, r.has ? String(r.rej) : '')
            return r.res.map((v) => v.nInserted)
        }

        for (let [nm, items, want] of [
            ['index 1', [{ code: 11000, index: 1 }], [1, 0, 1]],
            ['index 0 (zero is a valid index)', [{ code: 11000, index: 0 }], [0, 1, 1]],
            ['index 0 and 2', [{ code: 11000, index: 0 }, { code: 11000, index: 2 }], [0, 1, 0]],
            ['last index 2', [{ code: 11000, index: 2 }], [1, 1, 0]],
            ['index read from err.index (nested form)', [{ err: { code: 11000, index: 1 } }], [1, 0, 1]],
            ['index given as the numeric string "1"', [{ code: 11000, index: '1' }], [1, 0, 1]],
            ['index given as the padded string " 1 " (converted value 1)', [{ code: 11000, index: ' 1 ' }], [1, 0, 1]],
            ['index given as the string "1.0" (converted value 1)', [{ code: 11000, index: '1.0' }], [1, 0, 1]],
            ['index given as the string "01" (converted value 1)', [{ code: 11000, index: '01' }], [1, 0, 1]],
            ['index out of the input range (3, 99)', [{ code: 11000, index: 3 }, { code: 11000, index: 99 }, { code: 11000, index: 1 }], [1, 0, 1]],
        ]) {
            it(`${nm}: nInserted per row ${JSON.stringify(want)}`, async function() {
                assert.deepStrictEqual(await list(dup(items, 3 - want.filter((v) => v === 0).length)), want)
            })
        }

        //不是有效索引者不記為未插入(同批之有效索引照記): 小數、負數、Infinity、超出索引範圍、非數字、陣列、無index
        for (let [nm, bad] of [
            ['fraction 1.5', 1.5],
            ['fraction 0.5', 0.5],
            ['negative -1', -1],
            ['Infinity', Infinity],
            ['beyond the array index range 4294967295', 4294967295],
            ['non-numeric string "abc"', 'abc'],
            ['fractional string "1.5"', '1.5'],
            ['hex string "0x1"', '0x1'],
            ['empty string', ''],
            ['null', null],
            ['undefined', undefined],
            ['true', true],
            ['array [1]', [1]],
            ['object', {}],
            ['NaN', NaN],
            ['BigInt 1n', 1n],
        ]) {
            it(`invalid index ${nm} is not recorded: only the valid index 2 marks its row`, async function() {
                let items = [{ code: 11000, index: bad }, { code: 11000, index: 2 }]
                assert.deepStrictEqual(await list(dup(items, 2)), [1, 1, 0])
            })
        }

        //R-ATOMIC-01: 拋出前把逐筆錯誤之索引由送出位置換回輸入位置; 改寫不成(凍結之外來錯誤)或索引無效者不得影響清除與拋出
        for (let [nm, index, want] of [['index 1 (the third input row)', 1, 2], ['invalid index -1', -1, -1], ['index beyond the rows sent', 9, 9]]) {
            it(`a real failure with ${nm}: reported as ${want}, both error shapes, the batch is removed`, async function() {
                for (let nest of [false, true]) {
                    let v = { code: 121, index, errmsg: 'bad' }
                    let { w, rec } = build({ col: { insertMany: () => ({ code: 121, message: 'bad', writeErrors: [nest ? { err: v } : v] }) } })
                    let r = await run(w, (x) => x.insert([{ id: 'a' }, { id: 'a' }, { id: 'b' }]))
                    let got = r.rej.writeErrors[0]
                    assert.strictEqual((nest ? got.err : got).index, want)
                    assert.strictEqual(rec.calls.filter((c) => c[1] === 'deleteMany').length, 1)
                }
            })
        }

        it('a real failure whose error cannot be changed (frozen): the batch is removed and that error is thrown', async function() {
            let err = Object.freeze({ code: 121, message: 'bad', writeErrors: Object.freeze([Object.freeze({ code: 121, index: 1, errmsg: 'bad' })]) })
            let { w, rec } = build({ col: { insertMany: () => err } })
            let r = await run(w, (x) => x.insert([{ id: 'a' }, { id: 'a' }, { id: 'b' }]))
            assert.strictEqual(r.rej, err)
            assert.strictEqual(rec.calls.filter((c) => c[1] === 'deleteMany').length, 1)
        })

        //白箱: 非有效索引之值不得被寫成記錄表(kpSkip, 純物件)之鍵; 於Object.prototype暫掛各鍵之set存取器觀察是否被指定(結束必移除)
        //  小數、負數、Infinity等不會改變任何逐筆結果(map僅讀索引鍵), 故只有此法可觀察[不寫入]; 此案不驗索引鍵本身(數字索引鍵掛存取器會干擾陣列之建構)
        it('white-box: invalid indexes (1.5, -1, Infinity, 4294967295) are never written as keys of the skip table', async function() {
            let keys = ['1.5', '-1', 'Infinity', '4294967295']
            let hits = []
            for (let k of keys) {
                Object.defineProperty(Object.prototype, k, { // eslint-disable-line no-extend-native
                    configurable: true,
                    get() {
                        return undefined
                    },
                    set() {
                        hits.push(k)
                    },
                })
            }
            let got
            try {
                let items = [1.5, -1, Infinity, 4294967295, 1].map((index) => ({ code: 11000, index }))
                got = await list(dup(items, 2))
            }
            finally {
                for (let k of keys) {
                    delete Object.prototype[k]
                }
            }
            for (let k of keys) {
                assert.strictEqual(Object.hasOwn(Object.prototype, k), false, `Object.prototype[${k}]須已移除`)
            }
            assert.deepStrictEqual(got, [1, 0, 1])
            assert.deepStrictEqual(hits, [])
        })

    })

})
