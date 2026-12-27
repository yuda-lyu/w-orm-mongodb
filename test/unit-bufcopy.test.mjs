import assert from 'assert/strict'
import { spawnSync } from 'child_process'


//rulebook R-ROWUNIT-01第6點: 寫入者為呼叫當下之位元組, 於打包後之dist亦然
//打包後之lodash得見exports與module, 其cloneDeep即改以buffer.slice()複製Buffer而與原值共用記憶體, 直接使用src時則不共用;
//於子行程造出相同條件, 並以cloneDeep之結果證明條件成立. 直接使用src之條件(packed為false)一併驗證
//以真實驅動連假mongod(test/tools/fakeMongod.mjs), 不需docker
describe('unit-bufcopy', function() {

    //run, 於子行程執行, 回傳[cloneDeep是否共用記憶體, 各寫入入口所存入之值]
    let run = (packed) => {
        let s = `
            if (${packed}) {
                globalThis.exports = {}
                globalThis.module = { exports: globalThis.exports }
            }
            let { default: cloneDeep } = await import('lodash-es/cloneDeep.js')
            let { default: WOrm } = await import(process.argv[1])
            let { default: fakeMongod } = await import(process.argv[2])
            let isShared = (() => {
                let b = Buffer.alloc(4, 1)
                let c = cloneDeep({ b }).b
                b.fill(0)
                return c[0] === 0
            })()
            let f = await fakeMongod({})
            let wo = WOrm({ url: f.url, db: 'worm', cl: 't' })
            await wo.insert({ id: 'd', v: 0 })
            for (let [fn, id] of [['insert', 'a'], ['insertBulk', 'b'], ['save', 'c'], ['save', 'd']]) {
                let vs = [Buffer.alloc(4, 1), new Uint8Array(4).fill(1), Buffer.alloc(4, 1), Buffer.alloc(0)]
                let p = wo[fn]([{ id, x: vs[0], y: vs[1], o: { z: [vs[2]] }, e: vs[3] }])
                vs.forEach((v) => v.fill(9))
                await p
            }
            let hex = (v) => Buffer.from(v.buffer ?? v).toString('hex')
            let r = f.rows('worm.t').map((v) => [v.id, hex(v.x), hex(v.y), hex(v.o.z[0]), hex(v.e)].join())
            await f.stop()
            console.log(JSON.stringify([isShared, r]))
            process.exit(0)`
        let at = (p) => new URL(p, import.meta.url).href
        let q = spawnSync(process.execPath, ['--input-type=module', '-e', s, at('../src/WOrmMongodb.mjs'), at('./tools/fakeMongod.mjs')], { encoding: 'utf8', timeout: 60000, windowsHide: true })
        assert.equal(q.stderr, '')
        return JSON.parse(q.stdout)
    }

    for (let packed of [false, true]) {
        it(`${packed ? '打包後之dist之條件下(red)' : '直接使用src(control)'}: 呼叫後改動位元組值, 存入者仍為呼叫當下之值`, function() {
            assert.deepEqual(run(packed), [packed, ['d', 'a', 'b', 'c'].map((id) => `${id},01010101,01010101,01010101,`)])
        })
    }

})
