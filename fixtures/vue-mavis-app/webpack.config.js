const { resolve } = require('node:path');
const webpack = require('@nativescript/webpack');

module.exports = (env) => {
  webpack.init(env);

  // Copy local image assets (~/assets/badge.png).
  webpack.Utils.addCopyRule('assets/**');

  // Copy Mavis icon font (~/fonts/lucide.ttf) into the updatable bundle output.
  webpack.Utils.addCopyRule({
    from: 'lucide.ttf',
    to: 'fonts',
    context: resolve(__dirname, 'node_modules/@getcortexlabs/mavis/fonts'),
  });

  // Switch validation build variants:
  //   OTA_APP_VARIANT=embedded | ota-v2 | ota-crash
  const variant = process.env.OTA_APP_VARIANT || 'embedded';
  webpack.chainWebpack((config) => {
    config.plugin('DefinePlugin').tap((args) => {
      args[0] = Object.assign(args[0] || {}, {
        __OTA_APP_VARIANT__: JSON.stringify(variant),
      });
      return args;
    });
  });

  return webpack.resolveConfig();
};
