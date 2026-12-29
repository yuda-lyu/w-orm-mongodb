import assert from 'assert/strict'
import net from 'net'
import WOrm from '../src/WOrmMongodb.mjs'
import fakeMongod from './tools/fakeMongod.mjs'


//rulebook R-CLOSE-01: 連線、認證或操作失敗者, reject當下本次所建立之連線皆已關閉
//  以真實驅動連假mongod(test/tools/fakeMongod.mjs): 回覆錯誤而不切斷連線, 故連線只能由用戶端關閉; 不需docker


let USER = '//u:p@'

//FAILS, 失敗之階段與假伺服器之處置
let FAILS = {
    'the handshake replies with an error': {
        hook: (name) => (/^(hello|ismaster)$/i.test(name) ? { ok: 0, code: 13, errmsg: 'handshake refused' } : undefined),
    },
    'the authentication replies with an error': {
        auth: true,
        hook: (name) => (name === 'saslStart' ? { ok: 0, code: 18, codeName: 'AuthenticationFailed', errmsg: 'Authentication failed.' } : undefined),
    },
    'the command replies with an error': {
        hook: (name) => (/^(hello|ismaster|endSessions)$/i.test(name) ? undefined : { ok: 0, code: 13, errmsg: 'not authorized' }),
    },
}

let u8a = () => new Uint8Array([1])
let OPS = {
    select: (w) => w.select(),
    selectByPk: (w) => w.selectByPk('a'),
    insert: (w) => w.insert([{ id: 'a' }, { id: 'b' }]),
    insertBulk: (w) => w.insertBulk([{ id: 'a' }, { id: 'b' }]),
    save: (w) => w.save({ id: 'a' }),
    del: (w) => w.del({ id: 'a' }),
    delAll: (w) => w.delAll(),
    selectByPkGfs: (w) => w.selectByPkGfs('a'),
    insertGfs: (w) => w.insertGfs({ id: 'a', u8a: u8a() }),
    delGfs: (w) => w.delGfs({ id: 'a' }),
    delAllGfs: (w) => w.delAllGfs(),
}


describe('unit-closeconn', function() {
    this.timeout(30000)
    let f = null
    let port = ''
    let socks = []
    let connect = net.Socket.prototype.connect

    //socks, 用戶端連往本案假伺服器之各連線
    beforeEach(function() {
        socks = []
        net.Socket.prototype.connect = function(...args) {
            if (JSON.stringify(args).includes(port)) {
                socks.push(this)
            }
            return connect.apply(this, args)
        }
    })

    afterEach(async function() {
        net.Socket.prototype.connect = connect
        await f.stop()
    })

    for (let [nm, { auth, hook }] of Object.entries(FAILS)) {
        for (let [op, run] of Object.entries(OPS)) {
            it(`control: ${op}: ${nm}: every connection is closed when the result is given`, async function() {
                f = await fakeMongod({ hook })
                port = f.url.split(':').pop()
                let url = auth ? `${f.url.replace('//', USER)}/?authMechanism=SCRAM-SHA-256` : f.url
                let w = WOrm({ url, db: 'worm', cl: 't', connectTimeoutMs: 300 })
                let r = await run(w).then((r) => ({ r, open: socks.filter((s) => !s.destroyed).length }), (err) => ({ err, open: socks.filter((s) => !s.destroyed).length }))

                //逐筆回報之函數, 指令失敗者為該筆ok為0
                let isRow = nm === 'the command replies with an error' && ['del', 'delGfs'].includes(op)
                assert.ok(isRow ? r.r[0].ok === 0 : r.err instanceof Error, JSON.stringify(r.r))
                assert.ok(socks.length > 0)
                assert.equal(r.open, 0)
            })
        }
    }

    //已知限制: 伺服器收下連線而不回應握手者, 驅動不提供關閉該連線之介面; 驅動於其connectTimeoutMS(可由連線字串設定)到時關閉
    for (let op of ['select', 'insert', 'insertGfs']) {
        it(`control: ${op}: the handshake is not answered: the driver closes the connection within its own connectTimeoutMS`, async function() {
            f = await fakeMongod({ hook: (name) => (/^(hello|ismaster)$/i.test(name) ? 'hang' : undefined) })
            port = f.url.split(':').pop()
            let w = WOrm({ url: `${f.url}/?connectTimeoutMS=1000`, db: 'worm', cl: 't', connectTimeoutMs: 300 })
            await assert.rejects(() => OPS[op](w))
            assert.ok(socks.length > 0)
            await Promise.all(socks.map((s) => s.destroyed || new Promise((resolve) => s.once('close', resolve))))
            assert.equal(socks.filter((s) => !s.destroyed).length, 0)
        })
    }

})
