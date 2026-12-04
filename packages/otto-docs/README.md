# @getcortexlabs/otto-docs

The built [Otto documentation](https://otto.getcortexlabs.com/docs/), published with the SDK and CLI. The source lives in [`docs/`](https://github.com/getcortexlabs/otto-sdk/tree/main/docs) in the public repository.

Pages, interactive Jolt examples, search indexes and assets are built for `/docs/`. The private Otto service installs an exact package version and copies `dist/` into its public directory. It does not maintain a second source tree or fetch a moving branch during deployment.

Run `npm run docs:build` at the repository root before packing this workspace. `dist/build-info.json` records the package version and source commit. Documentation changes require a new release; consuming applications update their package version and lockfile before deployment.
