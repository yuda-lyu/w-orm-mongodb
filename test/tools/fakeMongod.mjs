import net from 'net'
import mongodb from 'mongodb'


//假mongod(只聽127.0.0.1之臨時埠, 不需docker): 令真實驅動連上, 供觀察本套件送出之指令, 並於指定指令回覆錯誤、不回應或斷線
//只實作本套件用到之指令與語意(唯一索引、驗證失敗、交易之提交與中止), 不是MongoDB之完整語意; 交易與撞鍵之真實伺服器行為一律另以docker案證實
//交易: 只支援find與insert, 以autocommit為false之指令之lsid與txnNumber辨識; 中止只移除該交易自己寫入之列, 交易外或他方寫入者留存; 不實作隔離(交易內寫入者即為他方所見)
//參數
//  rs        布林值, 是否回報為replica set(支援交易), 預設false為standalone
//  mongos    布林值, 是否回報為分片叢集之路由(支援交易), 預設false
//  hook      函數(name, cmd, ctx), 每個指令執行前呼叫, 可為async; 回傳undefined照內建處理, 'hang'不回應, 'close'切斷該連線, 物件則以該物件為回覆; ctx為{ store, run }
//  validate  函數(ns, doc), 回傳false者該筆以121(Document failed validation)拒絕
//回傳
//  url、cmds(依序之指令, 不含hello與endSessions)、names(指令名稱陣列)、nConn(曾建立之連線數)、docs(ns)、rows(ns, 去除_id)、seed、addIdx、stop(切斷全部連線並停止監聽)


let { BSON } = mongodb


//toKey, 純量與ObjectId轉為比對用字串, 令大量列之比對可用Set
let toKey = (v) => {
    return `${typeof v}:${String(v)}`
}

//mkMatch, 由條件產生比對函數, 只支援等值、$eq、$in
let mkMatch = (q) => {
    let ts = Object.keys(q).map((k) => {
        let c = q[k]
        if (c !== null && typeof c === 'object' && Array.isArray(c.$in)) {
            return [k, new Set(c.$in.map(toKey))]
        }
        return [k, new Set([toKey(c !== null && typeof c === 'object' && '$eq' in c ? c.$eq : c)])]
    })
    return (doc) => ts.every(([k, s]) => s.has(toKey(doc[k])))
}

//idxKey, 該列於索引之比對用字串, 欄位皆未給者不比對
let idxKey = (d, ix) => {
    return ix.keys.every((k) => d[k] === undefined) ? null : ix.keys.map((k) => toKey(d[k])).join('|')
}

//setPath, 套用$set, 鍵含點號者視為巢狀路徑(同真實伺服器)
let setPath = (doc, key, value) => {
    let ks = key.split('.')
    let last = ks.pop()
    let o = doc
    for (let k of ks) {
        if (o[k] === null || typeof o[k] !== 'object') {
            o[k] = {}
        }
        o = o[k]
    }
    o[last] = value
}

//readMsg, 解析單一訊息: OP_MSG(2013)之本文與文件序列, 其餘(OP_QUERY, 只用於首次hello)取其查詢文件
let readMsg = (m) => {
    let op = m.readInt32LE(12)
    if (op !== 2013) {
        return { op, cmd: BSON.deserialize(m.subarray(m.indexOf(0, 20) + 9)), noReply: false }
    }
    let cmd = {}
    let p = 20
    while (p < m.length) {
        let kind = m[p]
        let n = m.readInt32LE(p + 1)
        if (kind === 0) {
            cmd = { ...BSON.deserialize(m.subarray(p + 1, p + 1 + n)), ...cmd }
            p += 1 + n
            continue
        }
        let end = p + 1 + n
        let z = m.indexOf(0, p + 5)
        let key = m.toString('utf8', p + 5, z)
        let docs = []
        for (p = z + 1; p < end;) {
            let nd = m.readInt32LE(p)
            docs.push(BSON.deserialize(m.subarray(p, p + nd)))
            p += nd
        }
        cmd = { ...cmd, [key]: docs }
    }
    //moreToCome(w為0之寫入)者用戶端不等回覆
    return { op, cmd, noReply: (m.readInt32LE(16) & 2) !== 0 }
}

//mkReply
let mkReply = (op, id, res) => {
    let body = BSON.serialize(res, { minInternalBufferSize: BSON.calculateObjectSize(res) + 1024 }) //回覆可大於內部緩衝之預設大小(17MB)
    let h = Buffer.alloc(op === 2013 ? 21 : 36)
    h.writeInt32LE(h.length + body.length, 0)
    h.writeInt32LE(1, 4)
    h.writeInt32LE(id, 8)
    h.writeInt32LE(op === 2013 ? 2013 : 1, 12)
    if (op !== 2013) {
        h.writeInt32LE(8, 16)
        h.writeInt32LE(1, 32)
    }
    return Buffer.concat([h, body])
}


async function fakeMongod({ rs = false, mongos = false, hook = () => undefined, validate = () => true } = {}) {
    let store = {}
    let txs = {} //各交易所寫入之列, 供中止時移除
    let cmds = []
    let socks = new Set()
    let port = 0
    let nConn = 0

    //ns, 取資料表, 不存在則建立; 索引依建立順序檢查
    let ns = (n) => {
        if (!store[n]) {
            store[n] = { docs: [], idx: [{ name: '_id_', keys: ['_id'] }] }
        }
        return store[n]
    }

    //txKey, 指令所屬交易之鍵, 不屬交易者為null
    let txKey = (c) => {
        return c.autocommit === false ? `${c.lsid.id.toString('hex')}:${c.txnNumber}` : null
    }

    //mkAdd, 產生寫入單筆之函數: 依索引順序回報首個衝突, 其次為驗證失敗, 訊息形狀同真實伺服器; 皆無則寫入並回傳null
    let mkAdd = (n) => {
        let { docs, idx } = ns(n)
        let sets = idx.map((ix) => new Set(docs.map((d) => idxKey(d, ix))))
        return (d) => {
            let ks = idx.map((ix) => idxKey(d, ix))
            let i = ks.findIndex((k, j) => k !== null && sets[j].has(k))
            if (i >= 0) {
                let keys = idx[i].keys
                return {
                    code: 11000,
                    keyPattern: Object.fromEntries(keys.map((k) => [k, 1])),
                    keyValue: Object.fromEntries(keys.map((k) => [k, d[k]])),
                    errmsg: `E11000 duplicate key error collection: ${n} index: ${idx[i].name} dup key: { ${keys.map((k) => `${k}: ${JSON.stringify(d[k])}`).join(', ')} }`,
                }
            }
            if (!validate(n, d)) {
                return { code: 121, errmsg: 'Document failed validation' }
            }
            docs.push(d)
            ks.forEach((k, j) => sets[j].add(k))
            return null
        }
    }

    let hello = () => {
        let me = `127.0.0.1:${port}`
        return {
            ismaster: true,
            isWritablePrimary: true,
            helloOk: true,
            maxBsonObjectSize: 16777216,
            maxMessageSizeBytes: 48000000,
            maxWriteBatchSize: 100000,
            logicalSessionTimeoutMinutes: 30,
            minWireVersion: 0,
            maxWireVersion: 21,
            readOnly: false,
            ...(rs ? { setName: 'rs0', setVersion: 1, secondary: false, hosts: [me], me, primary: me } : {}),
            ...(mongos ? { msg: 'isdbgrid' } : {}),
            ok: 1,
        }
    }

    let fns = {
        createIndexes: (c, n) => {
            for (let ix of c.indexes) {
                if (ix.unique && !ns(n).idx.some((v) => v.name === ix.name)) {
                    ns(n).idx.push({ name: ix.name, keys: Object.keys(ix.key) })
                }
            }
            return { ok: 1 }
        },
        listIndexes: (c, n) => {
            return { cursor: { id: BSON.Long.ZERO, ns: n, firstBatch: ns(n).idx.map((v) => ({ v: 2, key: Object.fromEntries(v.keys.map((k) => [k, 1])), name: v.name })) }, ok: 1 }
        },
        insert: (c, n) => {
            let writeErrors = []
            let cnt = 0
            let add = mkAdd(n)
            let kt = txKey(c)
            for (let i = 0; i < c.documents.length; i++) {
                let e = add(c.documents[i])
                if (e === null) {
                    cnt++
                    if (kt !== null) {
                        txs[kt] = txs[kt] || new Set()
                        txs[kt].add(c.documents[i])
                    }
                    continue
                }
                writeErrors.push({ index: i, ...e })
                if (c.ordered !== false) {
                    break
                }
            }
            return { n: cnt, ...(writeErrors.length > 0 ? { writeErrors } : {}), ok: 1 }
        },
        update: (c, n) => {
            let u = c.updates[0]
            let apply = (d) => {
                Object.keys(u.u.$set).forEach((k) => setPath(d, k, u.u.$set[k]))
                return d
            }
            let d = ns(n).docs.find(mkMatch(u.q))
            if (d) {
                apply(d)
                return { n: 1, nModified: 1, ok: 1 }
            }
            if (!u.upsert) {
                return { n: 0, nModified: 0, ok: 1 }
            }
            let nd = apply({ _id: new BSON.ObjectId(), ...u.q })
            let e = mkAdd(n)(nd)
            if (e !== null) {
                return { n: 0, nModified: 0, writeErrors: [{ index: 0, ...e }], ok: 1 }
            }
            return { n: 1, nModified: 0, upserted: [{ index: 0, _id: nd._id }], ok: 1 }
        },
        delete: (c, n) => {
            let cnt = 0
            for (let q of c.deletes) {
                let nHit = 0
                let isMatch = mkMatch(q.q)
                ns(n).docs = ns(n).docs.filter((d) => {
                    if ((q.limit === 1 && nHit > 0) || !isMatch(d)) {
                        return true
                    }
                    nHit++
                    return false
                })
                cnt += nHit
            }
            return { n: cnt, ok: 1 }
        },
        find: (c, n) => {
            let docs = ns(n).docs.filter(mkMatch(c.filter || {}))
            if (c.limit) {
                docs = docs.slice(0, c.limit)
            }

            //projection, 只支援去除_id
            if (c.projection && c.projection._id === 0) {
                docs = docs.map((d) => {
                    let { _id, ...r } = d
                    return r
                })
            }

            return { cursor: { id: BSON.Long.ZERO, ns: n, firstBatch: docs }, ok: 1 }
        },
        commitTransaction: (c) => {
            delete txs[txKey(c)]
            return { ok: 1 }
        },
        abortTransaction: (c) => {
            let ds = txs[txKey(c)] || new Set()
            for (let v of Object.values(store)) {
                v.docs = v.docs.filter((d) => !ds.has(d))
            }
            delete txs[txKey(c)]
            return { ok: 1 }
        },
    }

    //run, 以內建語意執行指令
    let run = (c) => {
        let name = Object.keys(c)[0]
        if (/^(hello|ismaster)$/i.test(name)) {
            return hello()
        }
        if (c.autocommit === false && !['find', 'insert', 'commitTransaction', 'abortTransaction'].includes(name)) {
            return { ok: 0, code: 263, errmsg: `fakeMongod: ${name} is not supported in a transaction` }
        }
        return fns[name] ? fns[name](c, `${c.$db}.${c[name]}`) : { ok: 1 }
    }

    //proc, 處理單一訊息
    let proc = async (s, m) => {
        let { op, cmd, noReply } = readMsg(m)
        let name = Object.keys(cmd)[0]
        if (!/^(hello|ismaster|endSessions)$/i.test(name)) {
            cmds.push(cmd)
        }
        let r = await hook(name, cmd, { store, run })
        if (r === 'hang') {
            return
        }
        if (r === 'close') {
            s.destroy()
            return
        }
        r = r === undefined ? run(cmd) : r
        if (!noReply && !s.destroyed) {
            s.write(mkReply(op, m.readInt32LE(4), r))
        }
    }

    let srv = net.createServer((s) => {
        nConn++
        socks.add(s)
        s.on('close', () => socks.delete(s))
        s.on('error', () => {})

        //bufs, 訊息可能分多次到達, 湊足長度才合併
        let bufs = []
        let nBuf = 0
        s.on('data', (b) => {
            bufs.push(b)
            nBuf += b.length
            while (nBuf >= 4) {
                if (bufs[0].length < 4) {
                    bufs = [Buffer.concat(bufs)]
                }
                let len = bufs[0].readInt32LE(0)
                if (nBuf < len) {
                    return
                }
                let all = bufs.length === 1 ? bufs[0] : Buffer.concat(bufs)
                bufs = [all.subarray(len)]
                nBuf -= len
                proc(s, all.subarray(0, len)).catch((err) => {
                    console.error('fakeMongod', err)
                    s.destroy() //中斷連線, 令該案以連線錯誤現形而不懸置
                })
            }
        })
    })
    await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve))
    port = srv.address().port

    return {
        url: `mongodb://127.0.0.1:${port}`,
        cmds,
        names: () => cmds.map((c) => Object.keys(c)[0]),
        nConn: () => nConn,
        docs: (n) => (store[n] ? store[n].docs : []),
        rows: (n) => (store[n] ? store[n].docs : []).map((d) => {
            let { _id, ...r } = d
            return r
        }),
        seed: (n, ...ds) => ns(n).docs.push(...ds),
        addIdx: (n, key) => ns(n).idx.push({ name: `${key}_1`, keys: [key] }),
        stop: () => new Promise((resolve) => {
            for (let s of socks) {
                s.destroy()
            }
            srv.close(resolve)
        }),
    }
}


export default fakeMongod
