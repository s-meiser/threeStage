import Encore from '@symfony/webpack-encore';

if (!Encore.isRuntimeEnvironmentConfigured()) {
    Encore.configureRuntimeEnvironment(process.env.NODE_ENV || 'dev');
}

Encore
    .setOutputPath('public/build/')
    .setPublicPath('/build')
    .copyFiles({
        from: './assets/images',
        to: 'images/[path][name].[ext]',
    })
    .copyFiles({
        from: './assets/models',
        to: 'models/[path][name].[ext]',
        pattern: /(\.webp\.glb|\.webp|\.bin\.gz|\.json)$/,
    })
    .copyFiles({
        from: './assets/materials',
        to: 'materials/[path][name].[ext]',
        pattern: /(\.webp|\.json)$/,
    })
    .copyFiles({
        from: './assets/Controller/Editor/Templates',
        to: 'editor-templates/[path][name].[ext]',
        pattern: /\.(json|glb)$/,
    })

    /**
     * SCSS
     */
    .addEntry('bootstrap-framework', './assets/scss/component/bootstrap-framework.scss')
    .addEntry('css-theme-default', './assets/scss/themes/default/index.scss')

    /**
     * Frontend Javascript
     */
    .addEntry('app', './assets/app-frontend.js')
    .addEntry('player', './assets/player-runtime.js')

    .enableStimulusBridge('./assets/controllers.json')
    .splitEntryChunks()
    .enableSingleRuntimeChunk()
    .cleanupOutputBeforeBuild()
    .enableBuildNotifications()
    .enableSourceMaps(!Encore.isProduction())
    .enableVersioning(Encore.isProduction())
    .configureCssMinimizerPlugin((options, MinimizerPlugin) => {
        options.minify = MinimizerPlugin.cssnanoMinify;
    })
    .configureBabel((config) => {
        config.plugins.push(['babel-plugin-polyfill-corejs3', {
            method: 'usage-global',
            version: '3.23',
        }]);
    })
    .enableSassLoader()
;

export default await Encore.getWebpackConfig();
