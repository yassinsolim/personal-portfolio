const path = require('path')
const webpack = require('webpack')
const { merge } = require('webpack-merge')
const commonConfiguration = require('./webpack.common.js')
const { CleanWebpackPlugin } = require('clean-webpack-plugin')
const assetVersions = require('../scripts/asset-versions.js')
const dracoWorker = require('../scripts/draco-worker.js')

const assets = assetVersions(path.resolve(__dirname, '../static'), dracoWorker())

module.exports = merge(
    commonConfiguration,
    {
        mode: 'production',
        devtool: false,
        // three and react change far less often than the site, so a deploy
        // leaves them in a returning visitor's cache. initial chunks only: a
        // lazy chunk keeps the libraries only it uses
        optimization: {
            splitChunks: {
                cacheGroups: {
                    vendor: {
                        test: /[\\/]node_modules[\\/](three|react|react-dom|scheduler)[\\/]/,
                        name: 'vendor',
                        chunks: 'initial',
                        enforce: true,
                    },
                },
            },
        },
        plugins:
        [
            new CleanWebpackPlugin(),
            // content hashes of the static files, for their ?v= urls, and
            // their sizes, for loading progress
            new webpack.DefinePlugin({
                __ASSET_VERSIONS__: JSON.stringify(assets.versions),
                __ASSET_SIZES__: JSON.stringify(assets.sizes),
            }),
        ]
    }
)
