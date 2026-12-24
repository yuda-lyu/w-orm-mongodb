import WOrm from '../../src/WOrmMongodb.mjs'


//子行程, 供test/lib/api-atomic.mjs驗證兩個行程同時insert重疊之主鍵(以fork執行)
//  收到{ opt, rows }即執行一次insert(returnList為true)並回傳{ res }或{ err }; 收到'exit'即結束


process.on('message', async (msg) => {
    if (msg === 'exit') {
        process.disconnect()
        return
    }
    try {
        let res = await WOrm(msg.opt).insert(msg.rows, { returnList: true })
        process.send({ res })
    }
    catch (err) {
        process.send({ err: `${err.name} ${err.code} ${err.message}` })
    }
})
process.send('ready')
