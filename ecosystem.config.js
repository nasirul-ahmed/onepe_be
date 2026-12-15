module.exports = {
  apps: [
    {
      name: 'onepe-be',
      script: 'dist/main.js',
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'development',
        PORT: 3000,
      },
    },
  ],
};
