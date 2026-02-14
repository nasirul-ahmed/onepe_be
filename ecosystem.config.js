module.exports = {
  apps: [
    {
      name: 'api-gateway',
      script: 'node',
      args: 'api-gateway/main.js',
      exec_mode: 'fork',
      env: {
        SERVICE: 'api-gateway',
      },
    },
    {
      name: 'user-service',
      script: 'node',
      args: 'user-service/main.js',
      exec_mode: 'fork',
      env: {
        SERVICE: 'user-service',
      },
    },
  ],
};
