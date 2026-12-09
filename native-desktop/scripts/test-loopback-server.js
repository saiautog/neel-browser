// Loopback test server for native download verification.
//   GET /slow.bin       -> 200 MB attachment streamed at ~2 MB/s (pause window)
//   GET /set            -> sets cookie neelcookie=e2e_ok
//   GET /echo-download  -> attachment echoing the received Cookie header
// Port 8100 (matches the test scripts).
const http = require('http');

const PORT = 8100;
const TOTAL = 200000000; // 200 MB
const CHUNK = 65536; // 64 KB every 30 ms  =>  ~2.1 MB/s

http
  .createServer((req, res) => {
    if (req.url === '/set') {
      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Set-Cookie': 'neelcookie=e2e_ok; Path=/',
      });
      res.end('cookie set');
      return;
    }
    if (req.url === '/echo-download') {
      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Disposition': 'attachment; filename="cookie-echo.txt"',
      });
      res.end(req.headers.cookie || 'NO-COOKIE');
      return;
    }
    if (req.url === '/slow.bin') {
      const range = req.headers.range;
      if (range && /^bytes=0-0/.test(range)) {
        // The app's probe asks for the first byte to learn size/type.
        res.writeHead(206, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': 1,
          'Content-Range': `bytes 0-0/${TOTAL}`,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': 'attachment; filename="slow.bin"',
        });
        res.end('x');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': TOTAL,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'attachment; filename="slow.bin"',
      });
      const chunk = Buffer.alloc(CHUNK, 0x61);
      let sent = 0;
      const timer = setInterval(() => {
        if (res.destroyed || sent >= TOTAL) {
          clearInterval(timer);
          res.end();
          return;
        }
        res.write(chunk);
        sent += CHUNK;
      }, 30);
      req.on('close', () => clearInterval(timer));
      return;
    }
    res.writeHead(404);
    res.end('not found');
  })
  .listen(PORT, '127.0.0.1', () => {
    console.log(`loopback test server on http://127.0.0.1:${PORT}`);
  });
