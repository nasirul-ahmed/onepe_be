module.exports = {
  apps: [
    {
      name: 'api',
      script: 'node',
      args: 'api/main.js',
      exec_mode: 'fork',
      env: {
        SERVICE: 'api',
      },
    },
    {
      name: 'notification',
      script: 'node',
      args: 'notification/main.js',
      exec_mode: 'fork',
      env: {
        SERVICE: 'notification',
      },
    },
  ],
};
