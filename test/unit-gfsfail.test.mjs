import assert from 'assert/strict'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-ATOMIC-01之GridFS部分: insertGfs任一檔失敗(主鍵已存在除外)即清除本批全部files與chunks後reject; delGfs、delAllGfs遇他方先刪者視為未命中, 分段依序刪除
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker


let F = 'worm.t.files'
let C = 'worm.t.chunks'
let u8a = new Uint8Array([1, 2, 3])
let invalid = { n: 0, writeErrors: [{ index: 0, code: 121, errmsg: 'Document failed validation' }], ok: 1 }
let unauth = { ok: 0, code: 13, codeName: 'Unauthorized', errmsg: 'not authorized to remove' }
let MSG_UNDO = 'can not undo partial insert, some data may remain'


describe('unit-gfsfail', function() {
    let fs = []

    let mk = async (cfg = {}) => {
        let f = await fakeMongod(cfg)
        fs.push(f)
        let logs = []
        let w = WOrm({ url: f.url, db: 'worm', cl: 't', funLog: (label, safe) => logs.push([label, safe]) })
        let evs = []
        w.on('error', (mode, data, err) => evs.push([mode, err]))
        return { f, w, evs, logs }
    }

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, `應reject而實際resolve: ${JSON.stringify(r.v)}`)
        return r.err
    }

    //nth, 第k次(1起算)符合之指令以res回覆
    let nth = (name, col, k, res) => {
        let i = 0
        return (nm, c) => (nm === name && c[name] === col && ++i === k ? res : undefined)
    }

    let cut = (f, name) => f.cmds.filter((c) => Object.keys(c)[0] === name)

    afterEach(async function() {
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('red: insertGfs writes all files or none', function() {

        it('the second of three files fails when its files document is written: rejects with that error, nothing is left', async function() {
            let { f, w, evs, logs } = await mk({ hook: nth('insert', 't.files', 2, invalid) })
            let err = await rej(w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }, { id: 'c', u8a }]))
            assert.equal(err.code, 121)
            assert.equal(err.message, 'Document failed validation')
            assert.deepEqual(evs, [['insertGfs', err.message]])
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 0])
            assert.deepEqual(logs, [])

            //原因排除後以同一輸入再呼叫即成功
            assert.deepEqual(await w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }, { id: 'c', u8a }]), { n: 3, nInserted: 3, ok: 1 })
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [3, 3])
        })

        it('the chunk of the second file fails: the first file is removed too', async function() {
            let { f, w } = await mk({ hook: nth('insert', 't.chunks', 2, invalid) })
            assert.equal((await rej(w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }]))).code, 121)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 0])
        })

        it('one file of three chunks, the second chunk fails: no chunk is still being written when the removal is sent, nothing is left', async function() {
            this.timeout(60000)
            let nOn = 0
            let onDel = null
            let { f, w } = await mk({
                hook: async (name, c) => {
                    if (name === 'insert' && c.insert === 't.chunks') {
                        nOn++
                        //第3塊刻意較慢: 若與第2塊同時送出, 其寫入會晚於清除
                        await new Promise((resolve) => setTimeout(resolve, c.documents[0].n === 2 ? 500 : 20))
                        nOn--
                        return c.documents[0].n === 1 ? invalid : undefined
                    }
                    if (name === 'delete' && onDel === null) {
                        onDel = nOn
                    }
                },
            })
            assert.equal((await rej(w.insertGfs({ id: 'a', u8a: new Uint8Array(21 * 1024 * 1024) }))).code, 121)
            await new Promise((resolve) => setTimeout(resolve, 600))
            assert.equal(onDel, 0)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 0])
        })

        it('the batch contains an existing id and a later file fails: the existing file and its chunks remain, nothing else is left', async function() {
            let { f, w } = await mk({ hook: nth('insert', 't.files', 3, invalid) })
            await w.insertGfs({ id: 'old', u8a })
            let fid = String(f.docs(F)[0]._id)
            assert.equal((await rej(w.insertGfs([{ id: 'old', u8a: new Uint8Array([9]) }, { id: 'b', u8a }]))).code, 121)
            assert.deepEqual(f.docs(F).map((v) => [v.filename, String(v._id)]), [['old', fid]])
            assert.deepEqual(f.docs(C).map((v) => String(v.files_id)), [fid])
            assert.deepEqual(await w.selectByPkGfs('old'), { id: 'old', u8a })
        })

        it('the removal fails: fixed message, the original error as cause, one diagnostic output', async function() {
            let bad = nth('insert', 't.files', 2, invalid)
            let { w, evs, logs } = await mk({ hook: (name, c) => (name === 'delete' ? unauth : bad(name, c)) })
            let err = await rej(w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }]))
            assert.equal(err.message, MSG_UNDO)
            assert.equal(err.cause.code, 121)
            assert.deepEqual(evs, [['insertGfs', MSG_UNDO]])
            assert.deepEqual(logs, [['undo partial insert failed', { mode: 'insertGfs', errType: 'Error', errCode: 13 }]])
        })

        it('the chunks cannot be removed, for a failed batch and for a skipped file: fixed message', async function() {
            let bad = nth('insert', 't.files', 2, invalid)
            let { w } = await mk({ hook: (name, c) => (name === 'delete' && c.delete === C.slice(5) ? unauth : bad(name, c)) })
            await w.insertGfs({ id: 'a', u8a })
            assert.equal((await rej(w.insertGfs({ id: 'b', u8a }))).message, MSG_UNDO)
            let err = await rej(w.insertGfs({ id: 'a', u8a }))
            assert.deepEqual([err.message, err.cause.code], [MSG_UNDO, 13])
        })

        it('another unique index conflicts and the id does not exist: a failure, not a skip', async function() {
            let { f, w } = await mk()
            f.addIdx(F, 'length')
            await w.insertGfs({ id: 'a', u8a })
            let err = await rej(w.insertGfs({ id: 'b', u8a }))
            assert.equal(err.code, 11000)
            assert.match(err.message, /index: length_1 /)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [1, 1])
        })

    })


    describe('control: insertGfs skips existing ids', function() {

        it('an existing id and a repeated id in one batch are skipped, their chunks are not left behind', async function() {
            let { f, w, evs } = await mk()
            await w.insertGfs({ id: 'a', u8a })
            assert.deepEqual(await w.insertGfs([{ id: 'a', u8a: new Uint8Array([9]) }, { id: 'b', u8a }, { id: 'b', u8a: new Uint8Array([8]) }]), { n: 3, nInserted: 1, ok: 1 })
            assert.deepEqual(f.docs(F).map((v) => v.filename), ['a', 'b'])
            assert.equal(f.docs(C).length, 2)
            assert.deepEqual(await w.selectByPkGfs('a'), { id: 'a', u8a })
            assert.deepEqual(await w.selectByPkGfs('b'), { id: 'b', u8a })
            assert.deepEqual(evs, [])
        })

        it('the same file sent again while another unique index is checked first: looked up by id and skipped', async function() {
            let { f, w } = await mk()
            f.addIdx(F, 'length')
            await w.insertGfs({ id: 'a', u8a })
            assert.deepEqual(await w.insertGfs({ id: 'a', u8a }), { n: 1, nInserted: 0, ok: 1 })
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [1, 1])
        })

        it('an existing id is told by the index name without a lookup; the lookup, when needed, asks for _id only', async function() {
            let { f, w } = await mk()
            let looks = () => cut(f, 'find').filter((c) => c.filter.filename !== undefined).map((c) => [c.find, c.filter, c.projection, c.limit])
            await w.insertGfs({ id: 'a', u8a })
            await w.insertGfs({ id: 'a', u8a })
            assert.deepEqual(looks(), [])
            let { f: f2, w: w2 } = await mk()
            f2.addIdx(F, 'length')
            await w2.insertGfs({ id: 'a', u8a })
            await w2.insertGfs({ id: 'a', u8a })
            f = f2
            assert.deepEqual(looks(), [['t.files', { filename: 'a' }, { _id: 1 }, 1]])
        })

        it('an existing id whose chunk cannot be written: rejects with that error, not a skip', async function() {
            let { f, w } = await mk({ hook: nth('insert', 't.chunks', 2, invalid) })
            await w.insertGfs({ id: 'a', u8a })
            assert.equal((await rej(w.insertGfs({ id: 'a', u8a }))).code, 121)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [1, 1])
        })

        it('that lookup fails: treated as not existing, rejects with the original duplicate key error', async function() {
            let bOn = false
            let { f, w } = await mk({ hook: (name, c) => (bOn && name === 'find' && c.filter.filename !== undefined ? unauth : undefined) })
            f.addIdx(F, 'length')
            await w.insertGfs({ id: 'a', u8a })
            bOn = true
            assert.equal((await rej(w.insertGfs({ id: 'a', u8a }))).code, 11000)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [1, 1])
        })

        it('content over several chunks is stored and read back unchanged', async function() {
            this.timeout(60000)
            let size = 10 * 1024 * 1024
            for (let n of [size - 1, size, size + 1, 2 * size + 5]) {
                let { f, w } = await mk()
                let big = new Uint8Array(n)
                for (let i = 0; i < n; i += 4099) {
                    big[i] = i % 251 + 1
                }
                big[n - 1] = 7
                await w.insertGfs({ id: 'a', u8a: big })
                assert.deepEqual(f.docs(C).map((v) => [v.n, v.data.length()]), Array.from({ length: Math.ceil(n / size) }, (v, k) => [k, Math.min(size, n - k * size)]))
                assert.equal(f.docs(F)[0].length, n)
                let got = (await w.selectByPkGfs('a')).u8a
                assert.equal(Buffer.compare(Buffer.from(got), Buffer.from(big)), 0)
            }
        })

    })


    describe('red: delGfs and delAllGfs when another party removed the file first', function() {

        //rival, 首次刪除files之指令到達前, 由他方移除filename為a者
        let rival = () => {
            let bDone = false
            return (name, c, x) => {
                if (!bDone && name === 'delete' && c.delete === 't.files') {
                    bDone = true
                    x.store[F].docs = x.store[F].docs.filter((v) => v.filename !== 'a')
                }
            }
        }

        it('delGfs: not found, ok 1, no error event; other rows are not affected', async function() {
            let { f, w, evs } = await mk({ hook: rival() })
            await w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }])
            assert.deepEqual(await w.delGfs([{ id: 'a' }, { id: 'b' }]), [{ n: 0, nDeleted: 0, ok: 1 }, { n: 1, nDeleted: 1, ok: 1 }])
            assert.deepEqual(evs, [])
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 0])
        })

        it('delAllGfs: resolves with the number actually removed', async function() {
            let { f, w, evs } = await mk({ hook: rival() })
            await w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }, { id: 'c', u8a }])
            assert.deepEqual(await w.delAllGfs(), { n: 2, nDeleted: 2, ok: 1 })
            assert.deepEqual(evs, [])
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 0])
        })

    })


    describe('red: delAllGfs removes part by part', function() {

        let seedMany = (f, n) => {
            f.seed(F, ...Array.from({ length: n }, (v, k) => ({ _id: `f${k}`, filename: `n${k}`, length: 1, chunkSize: 1 })))
        }

        it('three files: one delete for the files and one for the chunks', async function() {
            let { f, w } = await mk()
            seedMany(f, 3)
            assert.deepEqual(await w.delAllGfs(), { n: 3, nDeleted: 3, ok: 1 })
            assert.deepEqual(cut(f, 'delete').map((c) => [c.delete, c.deletes.length]), [['t.files', 1], ['t.chunks', 1]])
        })

        it('10001 files: two parts in order, files before chunks', async function() {
            this.timeout(60000)
            let { f, w } = await mk()
            seedMany(f, 10001)
            assert.deepEqual(await w.delAllGfs(), { n: 10001, nDeleted: 10001, ok: 1 })
            assert.deepEqual(cut(f, 'delete').map((c) => [c.delete, (c.deletes[0].q._id || c.deletes[0].q.files_id).$in.length]), [['t.files', 10000], ['t.chunks', 10000], ['t.files', 1], ['t.chunks', 1]])
            assert.equal(f.docs(F).length, 0)
        })

        it('the first part fails: rejects, and no further delete is sent afterwards', async function() {
            this.timeout(60000)
            let { f, w, evs } = await mk({ hook: (name) => (name === 'delete' ? unauth : undefined) })
            seedMany(f, 10001)
            assert.equal((await rej(w.delAllGfs())).code, 13)
            let n = cut(f, 'delete').length
            await new Promise((resolve) => setTimeout(resolve, 200))
            assert.deepEqual([n, cut(f, 'delete').length], [1, 1])
            assert.equal(evs.length, 1)
        })

    })


    describe('control: delGfs and delAllGfs', function() {

        it('not found, found, repeated filename, and a failure of one row', async function() {
            let bOn = false
            let { f, w, evs } = await mk({ hook: (name, c) => (bOn && name === 'delete' ? unauth : undefined) })
            f.seed(F, { _id: 1, filename: 'd', length: 1, chunkSize: 1 }, { _id: 2, filename: 'd', length: 1, chunkSize: 1 }, { _id: 3, filename: 'e', length: 1, chunkSize: 1 })
            f.seed(C, { _id: 1, files_id: 1, n: 0 }, { _id: 2, files_id: 2, n: 0 }, { _id: 3, files_id: 3, n: 0 })
            assert.deepEqual(await w.delGfs([{ id: 'none' }, { id: 'd' }]), [{ n: 0, nDeleted: 0, ok: 1 }, { n: 1, nDeleted: 2, ok: 1 }])
            assert.deepEqual(f.docs(C).map((v) => v._id), [3])
            assert.deepEqual(evs, [])
            bOn = true
            assert.deepEqual(await w.delGfs({ id: 'e' }), [{ n: 1, nDeleted: 0, ok: 0, err: 'not authorized to remove' }])
            assert.deepEqual(evs, [['delGfs', 'not authorized to remove']])
        })

        it('the file is removed but its chunks cannot be: ok 0 for delGfs, delAllGfs rejects', async function() {
            let { f, w } = await mk({ hook: (name, c) => (name === 'delete' && c.delete === 't.chunks' ? unauth : undefined) })
            await w.insertGfs([{ id: 'a', u8a }, { id: 'b', u8a }])
            assert.deepEqual(await w.delGfs({ id: 'a' }), [{ n: 1, nDeleted: 0, ok: 0, err: 'not authorized to remove' }])
            assert.equal((await rej(w.delAllGfs())).code, 13)
            assert.deepEqual([f.docs(F).length, f.docs(C).length], [0, 2])
        })

        it('w=0: the number removed is unknown and stays 0', async function() {
            let f = await fakeMongod()
            fs.push(f)
            f.seed(F, { _id: 1, filename: 'a', length: 1, chunkSize: 1 }, { _id: 2, filename: 'b', length: 1, chunkSize: 1 })
            let w = WOrm({ url: `${f.url}/?w=0`, db: 'worm', cl: 't' })
            assert.deepEqual(await w.delGfs({ id: 'a' }), [{ n: 0, nDeleted: 0, ok: 1 }])
            assert.equal((await w.delAllGfs()).nDeleted, 0)
        })

        it('no file at all: delAllGfs sends no delete', async function() {
            let { f, w } = await mk()
            assert.deepEqual(await w.delAllGfs(), { n: 0, nDeleted: 0, ok: 1 })
            assert.equal(cut(f, 'delete').length, 0)
        })

    })

})
