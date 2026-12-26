import assert from 'assert/strict'
import mongodb from 'mongodb'
import WOrm from '../../src/WOrmMongodb.mjs'


//rulebook R-ROWUNIT-01、R-UNDEF-01、R-EMPTYROW-01、R-SAMEPK-01於真實伺服器之行為, standalone與replica set之期望相同, 故兩個測試檔共用本檔之案
//  rowInputCases({ kind, getUrl, db }): kind為部署名稱字串, getUrl回傳連線字串(容器於before才取得埠, 故為函數), db為資料庫名稱字串
//  無數據之選項檢核(R-EMPTYOPT-01)不連線, 只於test/unit-rowinput.test.mjs驗
//標red者於修改前為紅


let rowInputCases = ({ kind, getUrl, db }) => {
    let client = null
    let nCl = 0

    //mk, 每案一個資料表; 種子與驗證一律由驅動直接讀寫
    let mk = async (seeds = [], opt = {}) => {
        let cl = `rowinput${++nCl}`
        let col = client.db(db).collection(cl)
        await col.drop().catch(() => {})
        if (seeds.length > 0) {
            await col.insertMany(seeds)
        }
        let w = WOrm({ url: getUrl(), db, cl, ...opt })
        let evs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        let rows = async () => col.find({}, { projection: { _id: 0 } }).sort({ _id: 1 }).toArray()
        return { cl, w, evs, rows }
    }

    //noId, 去除主鍵, 並驗證主鍵互不相同
    let noId = (rs) => {
        assert.equal(new Set(rs.map((v) => v.id)).size, rs.length)
        return rs.map((v) => {
            let { id, ...r } = v
            assert.equal(typeof id, 'string')
            return r
        })
    }

    before(async function() {
        client = new mongodb.MongoClient(getUrl())
        await client.connect()
    })

    after(async function() {
        await client.close()
    })


    describe(`the same object twice in one batch without id (${kind})`, function() {

        for (let op of ['insert', 'insertBulk']) {
            it(`red: ${op}: two rows are stored`, async function() {
                let { w, evs, rows } = await mk()
                let row = { name: 'x', value: 1 }
                assert.deepEqual(await w[op]([row, row]), { n: 2, nInserted: 2, ok: 1 })
                assert.deepEqual(noId(await rows()), [{ name: 'x', value: 1 }, { name: 'x', value: 1 }])
                assert.deepEqual(evs, [])
            })
        }

        it('red: save: two rows are stored', async function() {
            let { w, rows } = await mk()
            let row = { name: 'x', value: 1 }
            let one = { n: 1, nInserted: 1, nModified: 0, ok: 1 }
            assert.deepEqual(await w.save([row, row]), [one, one])
            assert.deepEqual(noId(await rows()), [{ name: 'x', value: 1 }, { name: 'x', value: 1 }])
        })

        it('control: insertGfs: two files are stored', async function() {
            let { cl, w } = await mk()
            let row = { u8a: new Uint8Array([1, 2]) }
            assert.deepEqual(await w.insertGfs([row, row]), { n: 2, nInserted: 2, ok: 1 })
            assert.equal((await client.db(db).collection(`${cl}.files`).distinct('filename')).length, 2)
        })

    })


    describe(`save: a field whose value is undefined (${kind})`, function() {

        //cases, [名稱, 待儲存物件, 結果之nModified, 儲存後之列]; 現值皆為{ id: 'a', name: 'n', value: 1 }
        let seed = { id: 'a', name: 'n', value: 1, meta: { x: 5, y: 6 } }
        let cases = [
            ['only undefined, the stored row has the field', { id: 'a', name: undefined }, 0, seed],
            ['only undefined, the stored row does not have the field', { id: 'a', other: undefined }, 0, seed],
            ['undefined beside an equal value', { id: 'a', name: undefined, value: 1 }, 0, seed],
            ['undefined beside a new value', { id: 'a', name: undefined, other: undefined, value: 2 }, 1, { ...seed, value: 2 }],
            ['nested undefined beside values equal to the stored object', { id: 'a', meta: { x: 5, y: 6, z: undefined } }, 0, seed],
            ['nested undefined over a stored key: the object is replaced as a whole', { id: 'a', meta: { x: undefined, y: 6 } }, 1, { ...seed, meta: { y: 6 } }],
        ]
        for (let [nm, v, nModified, want] of cases) {
            for (let autoInsert of [true, false]) {
                it(`red: ${nm}, autoInsert ${autoInsert}: nModified is ${nModified}, no null is written`, async function() {
                    let { w, evs, rows } = await mk([{ ...seed }])
                    assert.deepEqual(await w.save(v, { autoInsert }), [{ n: 1, nInserted: 0, nModified, ok: 1 }])
                    assert.deepEqual(await rows(), [want])
                    assert.deepEqual(evs, [])
                })
            }
        }

        it('red: a new row is stored without the key, saving it again changes nothing', async function() {
            let { w, rows } = await mk()
            let v = { id: 'a', name: undefined, value: 1, meta: { x: undefined } }
            assert.deepEqual(await w.save(v), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
            assert.deepEqual(await rows(), [{ id: 'a', value: 1, meta: {} }])
            assert.deepEqual(await w.save(v), [{ n: 1, nInserted: 0, nModified: 0, ok: 1 }])
            assert.deepEqual(await rows(), [{ id: 'a', value: 1, meta: {} }])
        })

        it('control: only undefined, no such row, autoInsert false: n is 0 and nothing is written', async function() {
            let { w, rows } = await mk()
            assert.deepEqual(await w.save({ id: 'a', name: undefined }, { autoInsert: false }), [{ n: 0, nInserted: 0, nModified: 0, ok: 1 }])
            assert.deepEqual(await rows(), [])
        })

        it('control: null is a value: it replaces the stored one', async function() {
            let { w, rows } = await mk([{ ...seed }])
            assert.deepEqual(await w.save({ id: 'a', name: null }), [{ n: 1, nInserted: 0, nModified: 1, ok: 1 }])
            assert.deepEqual(await rows(), [{ ...seed, name: null }])
        })

        it('control: array elements that are undefined are stored as null', async function() {
            let { w, rows } = await mk()
            await w.save({ id: 'a', list: [1, undefined, 3] })
            assert.deepEqual(await rows(), [{ id: 'a', list: [1, null, 3] }])
        })

    })


    describe(`insert, insertBulk: a field whose value is undefined (${kind})`, function() {

        for (let op of ['insert', 'insertBulk']) {
            for (let ids of [['a'], ['a', 'b']]) {
                it(`red: ${op}, ${ids.length} row(s): the key is not stored, array elements stay as null`, async function() {
                    let { w, evs, rows } = await mk()
                    let vs = ids.map((id) => ({ id, name: undefined, value: 1, meta: { x: undefined, y: 6 }, list: [1, undefined, 3] }))
                    let wants = ids.map((id) => ({ id, value: 1, meta: { y: 6 }, list: [1, null, 3] }))
                    assert.deepEqual(await w[op](vs), { n: ids.length, nInserted: ids.length, ok: 1 })
                    assert.deepEqual(await rows(), wants)
                    assert.deepEqual((await w.select()).sort((a, b) => (a.id < b.id ? -1 : 1)), wants)
                    assert.deepEqual(evs, [])
                    //再以save存同一批, 內容相同
                    assert.deepEqual((await w.save(vs)).map((v) => [v.nInserted, v.nModified, v.ok]), ids.map(() => [0, 0, 1]))
                })
            }
        }

        it('red: the row is read back without the key and is found by { field: null }', async function() {
            let { w } = await mk()
            await w.insert([{ id: 'a', name: undefined }, { id: 'b', name: 'n' }])
            assert.deepEqual(await w.select({ name: null }), [{ id: 'a' }])
            assert.deepEqual(await w.selectByPk('a'), { id: 'a' })
        })

        it('control: { field: null } matches both a stored null and a row without the field; a stored null is read back as null', async function() {
            let { w, rows } = await mk([{ id: 'a', name: null }, { id: 'b' }, { id: 'c', name: 'n' }])
            for (let find of [{ name: null }, { name: { $eq: null } }]) {
                assert.deepEqual((await w.select(find)).sort((a, b) => (a.id < b.id ? -1 : 1)), [{ id: 'a', name: null }, { id: 'b' }])
            }
            assert.deepEqual(await w.delAll({ name: null }), { n: 2, nDeleted: 2, ok: 1 })
            assert.deepEqual(await rows(), [{ id: 'c', name: 'n' }])
        })

    })


    describe(`an array whose only element is {} (${kind})`, function() {

        it('red: insert, insertBulk, save: one row with a generated id each', async function() {
            let { w, rows } = await mk()
            assert.deepEqual(await w.insert([{}]), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await w.insertBulk([{}]), { n: 1, nInserted: 1, ok: 1 })
            assert.deepEqual(await w.save([{}]), [{ n: 1, nInserted: 1, nModified: 0, ok: 1 }])
            assert.deepEqual(noId(await rows()), [{}, {}, {}])
        })

        it('red: autoGenPk false: rejects and nothing is written; del and delGfs: ok 0 and nothing is deleted', async function() {
            let { w, rows } = await mk([{ name: 'without id' }], { autoGenPk: false })
            for (let op of ['insert', 'insertBulk', 'save', 'insertGfs']) {
                await assert.rejects(() => w[op]([{}]), { message: 'invalid data[0].id, autoGenPk is false' }, op)
            }
            for (let op of ['del', 'delGfs']) {
                assert.deepEqual(await w[op]([{}]), [{ n: 0, nDeleted: 0, ok: 0, err: 'invalid id: not a string at [data[0].id]' }], op)
            }
            assert.deepEqual(await rows(), [{ name: 'without id' }])
        })

    })


    describe(`save: the same id several times in one batch (${kind})`, function() {

        it('red: applied in order, the last one wins, undefined keeps what the earlier row wrote, an equal row is 0', async function() {
            let { w, rows } = await mk()
            let r = await w.save([{ id: 'a', x: 1, y: 1 }, { id: 'a', x: 2, y: undefined }, { id: 'a', x: 2 }, { id: 'a', z: 3 }])
            assert.deepEqual(r.map((v) => [v.n, v.nInserted, v.nModified, v.ok]), [[1, 1, 0, 1], [1, 0, 1, 1], [1, 0, 0, 1], [1, 0, 1, 1]])
            assert.deepEqual(await rows(), [{ id: 'a', x: 2, y: 1, z: 3 }])
        })

    })

}


export default rowInputCases
