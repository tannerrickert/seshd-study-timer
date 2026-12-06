const { FusesPlugin } = require('@electron-forge/plugin-fuses');
const { FuseV1Options, FuseVersion } = require('@electron/fuses');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = {
  packagerConfig: {
    asar: true,
    // Forge adds the right extension per platform: icon.icns on macOS, icon.ico on Windows.
    icon: 'assets/icon',
    appBundleId: 'com.tannerrickert.seshd',
    appCategoryType: 'public.app-category.productivity',
    // The program file keeps the package's name ("seshd"); the Linux installers look for it by that name.
    // The app still shows as "Seshd" everywhere people see it.
    executableName: 'seshd',
    // Linux reads the window icon at runtime, so ship it in the app's resources folder.
    extraResource: ['assets/icon.png'],
  },
  rebuildConfig: {},
  hooks: {
    // Packaging changes the app after Electron's built-in ad-hoc signature was made, which leaves it invalid,
    // and macOS then calls a downloaded copy "damaged". Re-sign the finished app ad hoc so its signature is valid.
    // (A real Developer ID signature is still needed to open without any warning.)
    postPackage: async (_forgeConfig, { platform, outputPaths }) => {
      if (platform !== 'darwin' || process.platform !== 'darwin') return;
      for (const outputPath of outputPaths) {
        const appPath = path.join(outputPath, 'Seshd.app');
        execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath]);
        execFileSync('codesign', ['--verify', '--deep', '--strict', appPath]);
      }
    },
  },
  makers: [
    {
      name: '@electron-forge/maker-squirrel',
      config: { setupIcon: 'assets/icon.ico' },
    },
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-deb',
      config: { options: { icon: 'assets/icon.png', categories: ['Utility', 'Education'] } },
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
        // If you are familiar with Vite configuration, it will look really familiar.
        build: [
          {
            // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
            entry: 'src/main.js',
            config: 'vite.main.config.mjs',
            target: 'main',
          },
          {
            entry: 'src/preload.js',
            config: 'vite.preload.config.mjs',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mjs',
          },
        ],
      },
    },
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};
