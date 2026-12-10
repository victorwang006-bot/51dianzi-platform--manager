#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
const out = process.env.RELEASE_OUT_DIR || '/home/ubuntu/work/package-release';
const html = fs.readFileSync(path.join(out, 'admin-index.html'), 'utf8');
const map = html.match(/<script[^>]*type=["']importmap["'][^>]*>[\s\S]*?<\/script>/);
if (!map) throw new Error('Final import map absent');
const manifest = JSON.parse(fs.readFileSync(path.join(out, 'frontend-manifest.json')));
const result = `<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>采购模块预发布校验</title>${map[0]}</head><body><div id="root"></div><pre id="result">loading</pre><script type="module">window.__ipPreflight={state:'loading'};try{const m=await import('/assets/${manifest.newBwpName}');window.__ipPreflight={state:'success',defaultType:typeof m.default,exports:Object.keys(m)}}catch(e){window.__ipPreflight={state:'error',message:String(e),stack:e.stack}}document.getElementById('result').textContent=JSON.stringify(window.__ipPreflight);</script></body></html>\n`;
fs.writeFileSync(path.join(out, 'preflight.html'), result);
console.log('PREFLIGHT_HTML_READY', manifest.newBwpName);
