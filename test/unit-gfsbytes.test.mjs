import assert from 'assert/strict'
import stream from 'stream'
import mongodb from 'mongodb'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-GFSBYTES-01: selectByPkGfs收集各塊後配置一次總長之Uint8Array填入, 複製量與檔案大小成正比; insertGfs以同一塊記憶體分塊送出, 不另複製整份
//  資料流以替身取代GridFSBucket之原型方法; 內容之正確另以真實驅動連假mongod(test/tools/fakeMongod.mjs)驗證, 不需docker


let { GridFSBucket } = mongodb
let N = 'worm.t'
let MB = 1024 * 1024


describe('unit-gfsbytes', function() {
    let undos = []
    let fs = []

    //swap, 替換o之k, 於afterEach還原
    let swap = (o, k, v) => {
        let old = Object.getOwnPropertyDescriptor(o, k)
        Object.defineProperty(o, k, { value: v, writable: true, configurable: true, enumerable: old.enumerable })
        undos.push(() => Object.defineProperty(o, k, old))
        return old.value
    }

    let mk = async () => {
        let f = await fakeMongod()
        fs.push(f)
        let w = WOrm({ url: f.url, db: 'worm', cl: 't' })
        let evs = []
        w.on('error', (mode, data, err) => evs.push(['error', mode, data, err]))
        w.on('change', (mode, data, res) => evs.push(['change', mode, data, res]))
        return { f, w, evs }
    }

    let rej = async (p) => {
        let r = await p.then((v) => ({ v }), (err) => ({ err }))
        assert.ok('err' in r, '應reject而實際resolve')
        return r.err
    }

    afterEach(async function() {
        undos.splice(0).reverse().forEach((f) => f())
        for (let f of fs.splice(0)) {
            await f.stop()
        }
    })


    describe('selectByPkGfs', function() {

        //feed, 令下載之資料流依序交出chunks, 給err者其後以之結束
        let feed = (chunks, err = null) => {
            swap(GridFSBucket.prototype, 'openDownloadStreamByName', () => stream.Readable.from((function*() {
                yield * chunks
                if (err !== null) {
                    throw err
                }
            })(), { objectMode: true }))
        }

        //cntCopy, 計數Buffer.concat與型別陣列之set所複製之位元組
        let cntCopy = () => {
            let cnt = { n: 0 }
            let concat = swap(Buffer, 'concat', (list, ...a) => {
                cnt.n += list.reduce((s, v) => s + v.length, 0)
                return concat.call(Buffer, list, ...a)
            })
            let set = swap(Object.getPrototypeOf(Uint8Array.prototype), 'set', function(v, ...a) {
                cnt.n += v.length
                return set.call(this, v, ...a)
            })
            return cnt
        }

        for (let [nm, sizes] of [['an empty file', []], ['one chunk', [5]], ['several chunks', [5, 3, 1, 0, 7]]]) {
            it(`control: ${nm}: a Uint8Array (not a Buffer) with the whole content`, async function() {
                let n = 0
                let chunks = sizes.map((k) => Buffer.from(Array.from({ length: k }, () => n++)))
                feed(chunks)
                let { w } = await mk()
                let r = await w.selectByPkGfs('a')
                assert.deepEqual(Object.keys(r), ['id', 'u8a'])
                assert.equal(r.id, 'a')
                assert.ok(Object.getPrototypeOf(r.u8a) === Uint8Array.prototype)
                assert.deepEqual([...r.u8a], Array.from({ length: n }, (v, k) => k))
                assert.equal(r.u8a.buffer.byteLength, n)
            })
        }

        it('the number of bytes copied grows with the number of chunks, not with its square', async function() {
            let ns = []
            for (let nChunk of [50, 100, 200]) {
                feed(Array.from({ length: nChunk }, () => Buffer.alloc(100, 1)))
                let { w } = await mk()
                let cnt = cntCopy()
                let r = await w.selectByPkGfs('a')
                let n = cnt.n
                undos.splice(0).reverse().forEach((f) => f())
                assert.equal(r.u8a.length, nChunk * 100)
                ns.push(n)
            }
            //計數含驅動收發訊息之固定位元組, 故以增量驗: 內容每多一位元組恰多複製一次
            assert.deepEqual([ns[1] - ns[0], ns[2] - ns[1]], [5000, 10000])
            assert.ok(ns[0] < 5000 * 1.5, `${ns[0]}`)
        })

        it('control: the stream fails in between: rejects with that error, one error event', async function() {
            feed([Buffer.from([1]), Buffer.from([2])], new Error('broken in between'))
            let { w, evs } = await mk()
            assert.equal((await rej(w.selectByPkGfs('a'))).message, 'broken in between')
            assert.deepEqual(evs, [['error', 'selectByPkGfs', null, 'broken in between']])
        })

    })


    describe('insertGfs', function() {

        //take, 令上傳之資料流記下所收到之各塊
        let take = () => {
            let got = []
            swap(GridFSBucket.prototype, 'openUploadStreamWithId', () => new stream.Writable({
                write(chunk, enc, cb) {
                    got.push(chunk)
                    cb()
                },
            }))
            return got
        }

        //stored, 庫內檔案id之[長度, 各塊之位元組]
        let stored = (f, id) => {
            let doc = f.docs(`${N}.files`).find((v) => v.filename === id)
            return [doc.length, f.docs(`${N}.chunks`).filter((v) => String(v.files_id) === String(doc._id)).flatMap((v) => [...v.data.buffer])]
        }

        it('the bytes are sent in pieces from the memory that was given, without copying the whole', async function() {
            let got = take()
            let { w } = await mk()
            let all = new Uint8Array(21 * MB + 9)
            let u8a = all.subarray(5, 5 + 20 * MB + 3)
            u8a.set([1, 2, 3], 0)
            u8a.set([4, 5, 6], 20 * MB)
            all[4] = 99
            all[5 + 20 * MB + 3] = 99
            assert.equal((await w.insertGfs({ id: 'a', u8a })).nInserted, 1)
            assert.deepEqual(got.map((v) => v.length), [10 * MB, 10 * MB, 3])
            assert.deepEqual(got.map((v) => v.byteOffset), [5, 5 + 10 * MB, 5 + 20 * MB])
            assert.ok(got.every((v) => v.buffer === all.buffer))
            assert.deepEqual([...got[0].subarray(0, 3), ...got[2]], [1, 2, 3, 4, 5, 6])
        })

        it('bytes with a property of its own named buffer are also sent from their own memory, without copying the whole', async function() {
            let got = take()
            let { w } = await mk()
            let all = new Uint8Array(12 * MB)
            let u8a = all.subarray(7)
            Object.defineProperty(u8a, 'buffer', { value: new ArrayBuffer(12 * MB) })
            assert.equal((await w.insertGfs({ id: 'a', u8a })).nInserted, 1)
            assert.deepEqual(got.map((v) => [v.byteOffset, v.length]), [[7, 10 * MB], [7 + 10 * MB, 2 * MB - 7]])
            assert.ok(got.every((v) => v.buffer === all.buffer))
        })

        it('control: a part of a larger buffer, a Buffer, bytes on a SharedArrayBuffer and an empty file: only that part is stored and read back', async function() {
            let { f, w } = await mk()
            let all = new Uint8Array([0, 1, 2, 3, 4, 5])
            let shared = new Uint8Array(new SharedArrayBuffer(4), 1, 2)
            shared.set([7, 8])
            let kp = {
                part: [all.subarray(2, 5), [2, 3, 4]],
                buffer: [Buffer.from([5, 6]), [5, 6]],
                shared: [shared, [7, 8]],
                empty: [new Uint8Array(0), []],
            }
            await w.insertGfs(Object.keys(kp).map((id) => ({ id, u8a: kp[id][0] })))
            for (let id of Object.keys(kp)) {
                let doc = f.docs(`${N}.files`).find((v) => v.filename === id)
                let bs = f.docs(`${N}.chunks`).filter((v) => String(v.files_id) === String(doc._id)).flatMap((v) => [...v.data.buffer])
                assert.deepEqual([doc.length, bs], [kp[id][1].length, kp[id][1]], id)
            }
            assert.deepEqual([...all], [0, 1, 2, 3, 4, 5])
        })

        for (let [nm, make] of [
            ['a Uint8Array', () => new Uint8Array([1, 2, 3])],
            ['a part of a larger buffer', () => new Uint8Array([0, 1, 2, 3, 4]).subarray(1, 4)],
            ['a Buffer', () => Buffer.from([1, 2, 3])],
        ]) {
            it(`${nm} with properties of its own named buffer, byteOffset, byteLength or length: the bytes of the value itself are stored, those properties are not read`, async function() {
                let boom = () => {
                    throw new Error('READ')
                }
                let other = new Uint8Array(8).fill(9).buffer
                let descs = [
                    { buffer: { value: other } },
                    { byteOffset: { value: 1 } },
                    { byteLength: { value: 1 } },
                    { byteLength: { value: 99999 } },
                    { length: { value: 1 } },
                    { buffer: { value: other }, byteOffset: { value: 4 }, byteLength: { value: 4 } },
                    { buffer: { get: boom }, byteOffset: { get: boom }, byteLength: { get: boom }, length: { get: boom } },
                ]
                let { f, w, evs } = await mk()
                let r = await w.insertGfs(descs.map((d, k) => ({ id: `f${k}`, u8a: Object.defineProperties(make(), d) })))
                assert.deepEqual(r, { n: descs.length, nInserted: descs.length, ok: 1 })
                assert.deepEqual(evs.map((v) => [v[0], v[1]]), [['change', 'insertGfs']])
                for (let k = 0; k < descs.length; k++) {
                    assert.deepEqual(stored(f, `f${k}`), [3, [1, 2, 3]], `f${k}`)
                }
                assert.equal(f.docs(`${N}.files`).length, descs.length)
            })
        }

        it('the memory of the bytes has a byteLength of its own that is too small: the bytes are stored', async function() {
            let { f, w } = await mk()
            let u8a = new Uint8Array([1, 2, 3])
            Object.defineProperty(u8a.buffer, 'byteLength', { value: 1 })
            assert.equal((await w.insertGfs({ id: 'a', u8a })).nInserted, 1)
            assert.deepEqual(stored(f, 'a'), [3, [1, 2, 3]])
        })

        it('bytes that can not be read (the buffer is detached, or has become too small for the view): the whole batch rejects before connecting, one error event whose data is null', async function() {
            let detached = () => {
                let u8a = new Uint8Array([1])
                structuredClone(u8a.buffer, { transfer: [u8a.buffer] })
                return u8a
            }
            let shrunk = (C) => {
                let b = new ArrayBuffer(8, { maxByteLength: 8 })
                let u8a = C === Buffer ? Buffer.from(b, 4, 4) : new C(b, 4, 1)
                b.resize(2)
                return u8a
            }
            let msg = 'invalid data[1].u8a: must be a readable value'
            for (let u8a of [detached(), Object.defineProperty(detached(), 'buffer', { value: new ArrayBuffer(1) }), shrunk(Uint8Array), shrunk(Buffer)]) {
                let { f, w, evs } = await mk()
                assert.equal((await rej(w.insertGfs([{ id: 'a', u8a: new Uint8Array([1]) }, { id: 'b', u8a }]))).message, msg)
                assert.deepEqual([evs, f.nConn()], [[['error', 'insertGfs', null, msg]], 0])
            }
        })

        it('control: u8a that is not bytes: one that can not be read (a revoked Proxy) and one that can be read (a string) have their own messages; both reject before connecting', async function() {
            let { proxy, revoke } = Proxy.revocable({}, {})
            revoke()
            for (let [u8a, msg] of [[proxy, 'invalid data[1].u8a: must be a readable value'], ['bad', 'invalid data[1].u8a']]) {
                let { f, w, evs } = await mk()
                assert.equal((await rej(w.insertGfs([{ id: 'a', u8a: new Uint8Array([1]) }, { id: 'b', u8a }]))).message, msg)
                assert.deepEqual([evs.map((v) => [v[0], v[1], v[3]]), f.nConn()], [[['error', 'insertGfs', msg]], 0])
            }
        })

        it('control: bytes of length 0 that can be read are stored, also on a buffer that follows its length', async function() {
            let { f, w } = await mk()
            let b = new ArrayBuffer(4, { maxByteLength: 8 })
            let u8a = new Uint8Array(b)
            b.resize(0)
            assert.equal((await w.insertGfs([{ id: 'a', u8a: new Uint8Array(0) }, { id: 'b', u8a }])).nInserted, 2)
            assert.deepEqual(f.docs(`${N}.files`).map((v) => [v.filename, v.length]), [['a', 0], ['b', 0]])
        })

    })

})
