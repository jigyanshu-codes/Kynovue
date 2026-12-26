'use strict';

const http = require('http');
const net = require('net');
const { spawn } = require('child_process');
const path = require('path');

const LOCAL_PORT = Number(process.env.RELAY_PORT) || 8899;
const SSH_HOST = process.env.ORACLE_HOST || '';
const SSH_KEY = process.env.ORACLE_KEY || '';
if (!SSH_HOST || !SSH_KEY) {
  console.error('Set ORACLE_HOST (e.g. ubuntu@your-host) and ORACLE_KEY (/path/to/key) before running mac-relay.');
  process.exit(1);
}

const proxy = http.createServer((req, res) => {
  res.writeHead(405);
  res.end('CONNECT only');
});

proxy.on('connect', (req, clientSocket, head) => {
  const [host, portStr] = String(req.url || '').split(':');
  const port = Number(portStr) || 443;
  const serverSocket = net.connect(port, host, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) serverSocket.write(head);
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });
  serverSocket.on('error', () => clientSocket.destroy());
  clientSocket.on('error', () => serverSocket.destroy());
});

proxy.listen(LOCAL_PORT, '127.0.0.1', () => {
  console.log(`Mac relay listening on 127.0.0.1:${LOCAL_PORT}`);
  const ssh = spawn('ssh', [
    '-i', SSH_KEY,
    '-o', 'StrictHostKeyChecking=no',
    '-o', 'ExitOnForwardFailure=yes',
    '-o', 'ServerAliveInterval=30',
    '-N',
    '-R', `${LOCAL_PORT}:127.0.0.1:${LOCAL_PORT}`,
    SSH_HOST
  ], { stdio: 'inherit' });

  ssh.on('exit', (code) => {
    console.log(`SSH tunnel exited (${code})`);
    process.exit(code || 0);
  });

  process.on('SIGINT', () => {
    ssh.kill('SIGTERM');
    proxy.close();
    process.exit(0);
  });
});
