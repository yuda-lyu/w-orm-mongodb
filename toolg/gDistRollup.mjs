import rollupFiles from 'w-package-tools/src/rollupFiles.mjs'
import getFiles from 'w-package-tools/src/getFiles.mjs'


let fdSrc = './src'
let fdTar = './dist'


rollupFiles({
    fns: 'WOrmMongodb.mjs',
    fdSrc,
    fdTar,
    nameDistType: 'kebabCase',
    globals: {
        'util': 'util',
        'events': 'events',
        'stream': 'stream',
        'mongodb': 'mongodb',
    },
    external: [
        'util',
        'events',
        'stream',
        'mongodb',
    ],
})

