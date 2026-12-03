const webpack = require('@nativescript/webpack');

module.exports = (env) => {
  webpack.init(env);

  // Copy assets/ so ~/assets/badge.png is included in the bundle output.
  webpack.Utils.addCopyRule('assets/**');

  // Allow switching build variants for spike verification:
  //   OTA_SPIKE_VARIANT=embedded | ota-v2 | ota-crash
  const variant = process.env.OTA_SPIKE_VARIANT || 'embedded';
  webpack.chainWebpack((config) => {
    config.plugin('DefinePlugin').tap((args) => {
      args[0] = Object.assign(args[0] || {}, {
        __OTA_SPIKE_VARIANT__: JSON.stringify(variant),
      });
      return args;
    });
  });

  return webpack.resolveConfig();
};
