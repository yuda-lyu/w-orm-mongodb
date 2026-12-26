import net from 'net'
import mongodb from 'mongodb'
import { execFile } from 'child_process'
import { promisify } from 'util'


//測試自行創建docker容器供MongoDB服務, 測試結束即銷毀, 故僅需環境已安裝docker


let execFileAsync = promisify(execFile)


let ctImage = 'mongo:8'
let ctUser = 'username'
let ctPassword = 'password'


let delay = (ms) => {
    return new Promise((resolve) => {
        setTimeout(resolve, ms)
    })
}

//getFreePort, 由系統配發空閒埠
let getFreePort = () => {
    return new Promise((resolve, reject) => {
        let srv = net.createServer()
        srv.on('error', reject)
        srv.listen(0, '127.0.0.1', () => {
            let port = srv.address().port
            srv.close(() => {
                resolve(port)
            })
        })
    })
}

//docker, 以陣列傳參不經shell, 避免路徑與引號轉譯問題
let docker = (args) => {
    return execFileAsync('docker', args)
}

//genUrl
let genUrl = (port) => {
    return `mongodb://${ctUser}:${ctPassword}@127.0.0.1:${port}`
}

//genUrlRs, replica set容器之連線字串
//directConnection=true係因容器內之replica set成員位址為127.0.0.1:27017, 由宿主機依該位址連不到,
//故不可令驅動走成員探索, 須直連本次映射之對外埠
let genUrlRs = (port) => {
    return `mongodb://127.0.0.1:${port}/?directConnection=true`
}

//probeReady, 以mongodb驅動直連容器對外埠試跑ping
//不使用容器內mongosh, 因mongo映像初始化期間會先啟動僅監聽unix socket之臨時服務,
//容器內探測會提早回報就緒, 直連TCP方為測試實際所走路徑
let probeReady = async (port) => {
    let client = new mongodb.MongoClient(genUrl(port), { serverSelectionTimeoutMS: 2000 })
    let ok = false
    try {
        await client.db('admin').command({ ping: 1 })
        ok = true
    }
    catch (err) {
        ok = false
    }
    finally {
        await client.close().catch(() => {})
    }
    return ok
}

//probeReadyRs, replica set容器須等到本節點成為PRIMARY方可寫入
let probeReadyRs = async (port) => {
    let client = new mongodb.MongoClient(genUrlRs(port), { serverSelectionTimeoutMS: 2000 })
    let ok = false
    try {
        let hello = await client.db('admin').command({ hello: 1 })
        ok = hello.isWritablePrimary === true
    }
    catch (err) {
        ok = false
    }
    finally {
        await client.close().catch(() => {})
    }
    return ok
}

//runContainer, 創建容器並回傳對外埠, 對外埠只綁127.0.0.1, 不對區網開放
//對外埠由getFreePort動態取得, 避免與既有MongoDB服務搶27017, 亦避免多測試檔並行時互搶同一埠
//getFreePort取得之埠於關閉監聽至docker實際綁定之間可能已被他者佔用, 多測試檔並行時尤其容易發生,
//故綁定失敗即改取新埠重試
let runContainer = async (ctName, genArgs) => {

    //check docker
    await docker(['version', '--format', '{{.Server.Version}}'])
        .catch(() => {
            throw new Error('需先安裝並啟動docker才能執行mongodb測試')
        })

    //清除前次殘留容器, -v連同映像宣告之匿名volume一併移除, 否則每次皆遺留懸置volume
    await docker(['rm', '-f', '-v', ctName]).catch(() => {})

    //run
    let ctPort = null
    let nTry = 10
    for (let i = 0; i < nTry; i++) {

        //ctPort
        ctPort = await getFreePort()

        //run
        let err = null
        await docker(genArgs(ctPort))
            .catch((e) => {
                err = e
            })

        //check
        if (err === null) {
            break
        }

        //僅埠被佔用方可重試, 其餘錯誤須往外拋
        let msg = `${err.stderr || ''}${err.message || ''}`
        let isPortBusy = msg.indexOf('address already in use') >= 0 || msg.indexOf('port is already allocated') >= 0
        if (!isPortBusy || i === nTry - 1) {
            throw err
        }

        //清除綁定失敗所遺留之容器
        await docker(['rm', '-f', '-v', ctName]).catch(() => {})

    }

    return ctPort
}

//isGone, 容器是否已結束; 帶--rm者結束即移除而查無此容器, 其餘查詢錯誤(如docker一時無回應)不視為已結束
let isGone = async (ctName) => {
    return docker(['inspect', '-f', '{{.State.Running}}', ctName])
        .then((r) => r.stdout.trim() === 'false')
        .catch((err) => `${err.stderr || ''}`.toLowerCase().indexOf('no such') >= 0)
}

//whyGone, 取已結束容器之離開碼與最後一筆錯誤紀錄, 帶--rm者結束即移除而取不到, 回傳空字串
let whyGone = async (ctName) => {
    let code = await docker(['inspect', '-f', '{{.State.ExitCode}}', ctName]).then((r) => r.stdout.trim()).catch(() => '')
    if (code === '') {
        return ''
    }
    let line = await docker(['logs', '--tail', '200', ctName])
        .then((r) => `${r.stdout}\n${r.stderr}`.split('\n').filter((v) => /"s":"[EF]"/.test(v)).pop() || '')
        .catch(() => '')
    return `(離開碼${code}${line === '' ? '' : `, ${line.slice(0, 400)}`})`
}

//waitReady, 輪詢至就緒, 首次需拉取映像故給予較長時間; 每次試連最多2秒, 加上間隔共約360秒, 呼叫端之before須另給更長之時限
//容器已結束者不再等待, 直接報出(錯誤物件帶gone為true); budget.n為剩餘試連次數, 重起容器者傳入同一物件, 使總等待時間不因重起而加長
let waitReady = async (fnProbe, port, ctName, msgErr, budget = { n: 90 }) => {
    let t0 = Date.now()
    for (let i = 0; budget.n > 0; i++) {
        budget.n--
        let ok = await fnProbe(port)
        if (ok) {
            return
        }
        if (i % 5 === 4 && await isGone(ctName)) {
            let why = await whyGone(ctName)
            throw Object.assign(new Error(`${msgErr}: 容器[${ctName}]於${Math.round((Date.now() - t0) / 1000)}秒內已結束${why}`), { gone: true })
        }
        await delay(2000)
    }
    throw new Error(`${msgErr}: 等待${Math.round((Date.now() - t0) / 1000)}秒`)
}

//startContainer, 創建standalone容器並等待服務就緒, 回傳容器對外埠
//mongo映像以MONGO_INITDB_ROOT_USERNAME、MONGO_INITDB_ROOT_PASSWORD即建妥帳號, 無須另跑建置語句
//帶帳號者映像分兩段啟動: 先起臨時服務建帳號, 關閉後再起正式服務; 整機忙碌時正式服務偶因容器內27017尚未釋放而以離開碼48結束
//(實測並行24個中1個, 紀錄為Address already in use), 屬映像之啟動競爭, 故就緒前自行結束者印出原因並重起, 最多3次
//不帶--rm, 否則結束即移除而無從得知原因
let startContainer = async (ctName) => {
    let budget = { n: 90 }
    let nTry = 3
    for (let i = 1; ; i++) {

        //run
        let ctPort = await runContainer(ctName, (port) => {
            return ['run', '-d', '--name', ctName, '-e', `MONGO_INITDB_ROOT_USERNAME=${ctUser}`, '-e', `MONGO_INITDB_ROOT_PASSWORD=${ctPassword}`, '-p', `127.0.0.1:${port}:27017`, ctImage]
        })

        //waitReady
        let err = await waitReady(probeReady, ctPort, ctName, 'mongodb容器啟動逾時', budget)
            .then(() => null)
            .catch((e) => e)
        if (err === null) {
            return ctPort
        }

        //僅就緒前自行結束者可重起, 逾時者往外拋
        if (err.gone !== true || i >= nTry) {
            throw err
        }
        console.log(`${err.message}, 第${i}次重起`)

    }
}

//startContainerRs, 創建replica set容器並等待PRIMARY就緒, 回傳容器對外埠
//交易須replica set或分片叢集方可用, standalone不支援, 故驗證交易路徑須另起本容器
//本容器不開啟認證: --replSet配合MONGO_INITDB_ROOT_*須另備keyFile以供成員間內部認證, 於測試無必要
let startContainerRs = async (ctName) => {

    //run
    let ctPort = await runContainer(ctName, (port) => {
        return ['run', '-d', '--rm', '--name', ctName, '-p', `127.0.0.1:${port}:27017`, ctImage, '--replSet', 'rs0', '--bind_ip_all']
    })

    //等待服務可回應, 此時尚未initiate故非PRIMARY
    let up = false
    for (let i = 0; i < 90; i++) {
        let ok = await docker(['exec', ctName, 'mongosh', '--quiet', '--eval', 'db.adminCommand({ping:1}).ok'])
            .then(() => true)
            .catch(() => false)
        if (ok) {
            up = true
            break
        }
        await delay(2000)
    }
    if (!up) {
        throw new Error('mongodb replica set容器啟動逾時')
    }

    //initiate, 單成員之replica set即足以啟用交易
    await docker(['exec', ctName, 'mongosh', '--quiet', '--eval', 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'])
        .catch((err) => {
            //已initiate者再次呼叫會報AlreadyInitialized, 屬正常
            let msg = `${err.stderr || ''}${err.message || ''}`
            if (msg.indexOf('AlreadyInitialized') < 0) {
                throw err
            }
        })

    //waitReady, 等待本節點成為PRIMARY
    await waitReady(probeReadyRs, ctPort, ctName, 'mongodb replica set選舉逾時')

    return ctPort
}

//stopContainer, 銷毀容器, -v連同映像宣告之匿名volume一併移除(--rm僅於容器自行結束時清除, 以docker rm -f強制移除時不會帶走volume)
let stopContainer = async (ctName) => {
    await docker(['rm', '-f', '-v', ctName]).catch(() => {})
}


export {
    delay,
    genUrl,
    genUrlRs,
    startContainer,
    startContainerRs,
    stopContainer
}
