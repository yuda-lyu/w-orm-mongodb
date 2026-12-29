import mongodb from 'mongodb'


//隨機操作之產生器: 同一種子得到相同之操作序列, 供unit-interfere.test.mjs與改版前後之比對使用
//  mkOps(seed, n)回傳n個{ fn, make }: fn為公開函數名稱, make()每次產生內容相同之全新引數


//mkRand, 由種子產生0~1之亂數函數(mulberry32)
export let mkRand = (seed) => {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6D2B79F5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

class Row {
    constructor(o) {
        Object.assign(this, o)
    }

    get size() {
        return 1
    }
}

let pick = (rd, vs) => vs[Math.floor(rd() * vs.length)]
let int = (rd, n) => Math.floor(rd() * n)

//genBytes, 長度0~39之位元組
let genBytes = (rd) => Uint8Array.from({ length: int(rd, 40) }, () => int(rd, 256))

//genValue, 任一種可寫入之值
let genValue = (rd, depth = 0) => {
    let scalars = [
        () => int(rd, 3),
        () => rd() * 1000 - 500,
        () => pick(rd, ['', 'x', '中文', '😀', 'a.b', '$c']),
        () => rd() < 0.5,
        () => null,
        () => undefined,
        () => new Date(int(rd, 1e12)),
        () => genBytes(rd),
        () => Buffer.from(genBytes(rd)),
        () => genBytes(rd).subarray(1),
        () => BigInt(int(rd, 1e9)),
        () => new mongodb.ObjectId('0123456789abcdef0123456' + int(rd, 10)),
        () => /a.b/i,
    ]
    let nests = [
        () => genFields(rd, depth + 1),
        () => Array.from({ length: int(rd, 4) }, () => genValue(rd, depth + 1)),
        () => new Map([['k', genValue(rd, depth + 1)], ['m', genValue(rd, depth + 1)]]),
        () => new Set([1, 2]),
        () => new Row(genFields(rd, depth + 1)),
        () => Object.assign(Object.create(null), genFields(rd, depth + 1)),
    ]
    return pick(rd, depth < 3 ? [...scalars, ...nests, ...nests] : scalars)()
}

//genFields, 數個欄位之物件
let genFields = (rd, depth = 0) => {
    let o = {}
    for (let k of ['a', 'b', 'c', 'd']) {
        if (rd() < 0.5) {
            o[k] = genValue(rd, depth)
        }
    }
    return o
}

let genId = (rd) => `k${int(rd, 8)}`

//genRow, 一列: 主鍵多取自少數幾個值而常重複, 少數未給或不合格
let genRow = (rd) => {
    let r = rd()
    let id = r < 0.85 ? genId(rd) : r < 0.9 ? undefined : r < 0.93 ? '' : r < 0.95 ? 5 : r < 0.97 ? 'a\uD800' : genId(rd)
    let o = { id, ...genFields(rd) }
    if (rd() < 0.02) {
        o['p.q'] = 1
    }
    return rd() < 0.1 ? new Row(o) : o
}

//genRows, 一批: 陣列或單一物件, 偶有同一物件出現多次
let genRows = (rd) => {
    if (rd() < 0.15) {
        return genRow(rd)
    }
    let vs = Array.from({ length: int(rd, 5) }, () => genRow(rd))
    if (vs.length > 1 && rd() < 0.15) {
        vs.push(vs[0])
    }
    return vs
}

let genFiles = (rd) => Array.from({ length: 1 + int(rd, 3) }, () => ({ id: `f${int(rd, 5)}`, u8a: pick(rd, [genBytes(rd), Buffer.from(genBytes(rd)), genBytes(rd).subarray(1)]), note: 1 }))

let genFind = (rd, k) => pick(rd, [() => ({}), () => ({ [k]: genId(rd) }), () => ({ [k]: { $in: [genId(rd), genId(rd)] } }), () => ({ a: int(rd, 3) }), () => ({ a: undefined })])()

let GENS = [
    ['insert', (rd) => [genRows(rd), pick(rd, [undefined, { returnList: true }, { returnList: false }])]],
    ['insertBulk', (rd) => [genRows(rd)]],
    ['save', (rd) => [genRows(rd), pick(rd, [undefined, { autoInsert: true }, { autoInsert: false }])]],
    ['save', (rd) => [genRows(rd)]],
    ['del', (rd) => [genRows(rd)]],
    ['delAll', (rd) => [genFind(rd, 'id')]],
    ['select', (rd) => [genFind(rd, 'id')]],
    ['selectByPk', (rd) => [genId(rd)]],
    ['insertGfs', (rd) => [genFiles(rd)]],
    ['selectByPkGfs', (rd) => [`f${int(rd, 5)}`]],
    ['delGfs', (rd) => [genFiles(rd).map((v) => ({ id: v.id }))]],
    ['delAllGfs', (rd) => [genFind(rd, 'filename')]],
]

//mkOps
export let mkOps = (seed, n) => {
    let rd = mkRand(seed)
    return Array.from({ length: n }, () => {
        let [fn, gen] = pick(rd, GENS)
        let sub = int(rd, 2 ** 31)
        return { fn, make: () => gen(mkRand(sub)) }
    })
}

//toText, 任意結果轉為可比對之文字: 保留型別與鍵之順序, 位元組以十六進位列出; 自動產生之主鍵一律視為相同
export let toText = (v) => {
    let f = (v) => {
        if (v === undefined || v === null || typeof v === 'boolean') {
            return String(v)
        }
        if (typeof v === 'number') {
            return Object.is(v, -0) ? '-0' : String(v)
        }
        if (typeof v !== 'object') {
            return `${typeof v}:${String(v)}`
        }
        if (v instanceof Error) {
            return `Error:${v.message}`
        }
        if (v instanceof Date) {
            return `Date:${v.getTime()}`
        }
        if (ArrayBuffer.isView(v)) {
            return `${v.constructor.name}:${Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('hex')}`
        }
        if (v instanceof mongodb.Binary) {
            return `Binary:${Buffer.from(v.value()).toString('hex')}`
        }
        if (v instanceof mongodb.ObjectId || v instanceof mongodb.Long || v instanceof RegExp) {
            return `${v.constructor.name}:${v.toString()}`
        }
        if (v instanceof Map) {
            return `Map(${[...v].map(([k, e]) => `${f(k)}=>${f(e)}`).join()})`
        }
        if (v instanceof Set) {
            return `Set(${[...v].map(f).join()})`
        }
        if (Array.isArray(v)) {
            return `[${Array.from(v, f).join()}]`
        }
        return `${v.constructor === undefined ? '' : v.constructor.name}{${Object.keys(v).map((k) => `${JSON.stringify(k)}:${f(v[k])}`).join()}}`
    }
    return f(v).replace(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'AUTO')
}
