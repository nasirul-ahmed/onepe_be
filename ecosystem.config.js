module.exports = {
  apps: [
    {
      name: 'api',
      script: 'node',
      args: 'dist/apps/api/main.js',
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'development',
        PORT: 3000,
        SERVICE: 'api',
      },
    },
    {
      name: 'notification',
      script: 'node',
      args: 'dist/apps/notification/main.js',
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'development',
        PORT: 3001,
        SERVICE: 'notification',
      },
    },
  ],
};
