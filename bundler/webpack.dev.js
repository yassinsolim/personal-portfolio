const path = require('path')
const fs = require('fs')
const { merge } = require('webpack-merge')
const commonConfiguration = require('./webpack.common.js')
const portFinderSync = require('portfinder-sync')
const workerHeaders = require('../scripts/worker-headers.js')

const shouldExportScene = process.env.EXPORT_SCENE === '1'
const MAX_EXPORT_BYTES = 100 * 1024 * 1024
// the server only listens on this machine; the first is the one it binds
const HOSTS = ['127.0.0.1', 'localhost']
const PORT = portFinderSync.getPort(8080)
// the live reload socket, on whichever port was free
const liveReload = HOSTS.map((host) => `ws://${host}:${PORT}`).join(' ')
const devSecurityHeaders = {
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'self'; base-uri 'self'; object-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data:; font-src 'self' data:; connect-src 'self' blob: ${liveReload} https://qdepbyxxzbdknkfgpwyl.supabase.co wss://qdepbyxxzbdknkfgpwyl.supabase.co; frame-src https://os.yassin.app http://localhost:3000; worker-src 'self'; form-action 'self'; frame-ancestors 'none'`
}

const infoColor = (_message) =>
{
    return `\u001b[1m\u001b[34m${_message}\u001b[39m\u001b[22m`
}

module.exports = merge(
    commonConfiguration,
    {
        stats: 'errors-warnings',
        mode: 'development',
        devtool: 'source-map',
        infrastructureLogging:
        {
            level: 'warn',
        },
        devServer:
        {
            host: HOSTS[0],
            port: PORT,
            open: shouldExportScene ? '/?export=1&save=1' : true,
            server: 'http',
            allowedHosts: HOSTS,
            headers: (req) =>
            {
                const pathname = new URL(req.url, 'http://localhost').pathname
                return {
                    ...devSecurityHeaders,
                    ...workerHeaders(pathname),
                }
            },
            hot: false,
            watchFiles: ['src/**', 'static/**'],
            static:
            {
                watch: true,
                directory: path.join(__dirname, '../static')
            },
            client:
            {
                logging: 'none',
                overlay: true,
                progress: false
            },
            setupMiddlewares: (middlewares, devServer) =>
            {
                if (!devServer)
                {
                    throw new Error('webpack-dev-server is not defined')
                }

                devServer.app.post('/api/save-glb', (req, res) =>
                {
                    if (!shouldExportScene)
                    {
                        res.statusCode = 403
                        res.setHeader('Content-Type', 'application/json')
                        res.end(JSON.stringify({ ok: false, error: 'Export disabled' }))
                        return
                    }

                    if (req.headers['content-type'] !== 'application/octet-stream')
                    {
                        res.statusCode = 415
                        res.setHeader('Content-Type', 'application/json')
                        res.end(JSON.stringify({ ok: false, error: 'Unsupported content type' }))
                        return
                    }

                    const chunks = []
                    let totalBytes = 0
                    let aborted = false

                    req.on('end', () =>
                    {
                        if (aborted)
                        {
                            return
                        }

                        try
                        {
                            const buffer = Buffer.concat(chunks)
                            const exportDir = path.resolve(__dirname, '../exports')
                            const outputPath = path.join(exportDir, 'exported-scene.glb')

                            fs.mkdirSync(exportDir, { recursive: true })
                            fs.writeFileSync(outputPath, buffer)

                            res.setHeader('Content-Type', 'application/json')
                            res.end(JSON.stringify({ ok: true, bytes: buffer.length, path: outputPath }))
                        }
                        catch (error)
                        {
                            res.statusCode = 500
                            res.setHeader('Content-Type', 'application/json')
                            res.end(JSON.stringify({ ok: false, error: error.message }))
                        }
                    })

                    req.on('data', (chunk) =>
                    {
                        if (aborted)
                        {
                            return
                        }

                        const nextTotal = totalBytes + chunk.length
                        if (nextTotal > MAX_EXPORT_BYTES)
                        {
                            // the rest of the upload is read and dropped: closing
                            // the socket here can lose the answer
                            aborted = true
                            chunks.length = 0
                            res.statusCode = 413
                            res.setHeader('Content-Type', 'application/json')
                            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }))
                            return
                        }

                        totalBytes = nextTotal
                        chunks.push(chunk)
                    })

                    req.on('error', (error) =>
                    {
                        if (aborted)
                        {
                            return
                        }

                        res.statusCode = 500
                        res.setHeader('Content-Type', 'application/json')
                        res.end(JSON.stringify({ ok: false, error: error.message }))
                    })
                })

                return middlewares
            },
            onListening: function(devServer)
            {
                const address = devServer.server.address()
                const port = address && typeof address === 'object' ? address.port : devServer.options.port
                const urls = HOSTS.map((host) => infoColor(`http://${host}:${port}`))

                console.log(`Project running at:\n  - ${urls.join('\n  - ')}`)
            }
        }
    }
)
