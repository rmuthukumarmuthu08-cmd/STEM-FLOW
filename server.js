const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3000;

// Serve static files
function serveFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': contentType, 'Access-Control-Allow-Origin': '*' });
    res.end(data);
  });
}

// Proxy request to Replicate
function proxyToReplicate(req, res, apiPath) {
  const apiKey = req.headers['x-api-key'];
  if (!apiKey) { res.writeHead(400); res.end(JSON.stringify({ error: 'Missing API key' })); return; }

  let body = [];
  req.on('data', chunk => body.push(chunk));
  req.on('end', () => {
    const bodyData = Buffer.concat(body);
    const contentType = req.headers['content-type'] || 'application/json';
    const contentDisposition = req.headers['content-disposition'] || '';

    const options = {
      hostname: 'api.replicate.com',
      port: 443,
      path: apiPath,
      method: req.method,
      headers: {
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type': contentType,
      }
    };
    if (contentDisposition) options.headers['Content-Disposition'] = contentDisposition;
    if (bodyData.length > 0) options.headers['Content-Length'] = bodyData.length;

    const proxyReq = https.request(options, proxyRes => {
      let data = [];
      proxyRes.on('data', chunk => data.push(chunk));
      proxyRes.on('end', () => {
        res.writeHead(proxyRes.statusCode, {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(Buffer.concat(data));
      });
    });
    proxyReq.on('error', err => {
      res.writeHead(500); res.end(JSON.stringify({ error: err.message }));
    });
    if (bodyData.length > 0) proxyReq.write(bodyData);
    proxyReq.end();
  });
}

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url);
  const pathname = parsedUrl.pathname;

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key, Content-Disposition',
    });
    res.end(); return;
  }

  // API proxy routes
  if (pathname === '/api/files' && req.method === 'POST') {
    proxyToReplicate(req, res, '/v1/files'); return;
  }
  if (pathname === '/api/predictions' && req.method === 'POST') {
    proxyToReplicate(req, res, '/v1/predictions'); return;
  }
  if (pathname.startsWith('/api/predictions/') && req.method === 'GET') {
    const predId = pathname.replace('/api/predictions/', '');
    proxyToReplicate(req, res, '/v1/predictions/' + predId); return;
  }

  // Serve frontend
  if (pathname === '/' || pathname === '/index.html') {
    serveFile(res, path.join(__dirname, 'index.html'), 'text/html'); return;
  }

  res.writeHead(404); res.end('Not found');
});

server.listen(PORT, () => console.log('StemFlow running on port ' + PORT));
