// Abre cada página .html da raiz no Chrome, em computador e celular, e falha se houver
// erro de JavaScript, arquivo do site que não carrega ou imagem quebrada.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const raiz = process.argv[2] ?? '.';
const tipos = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

const servidor = createServer(async (req, res) => {
  try {
    const caminho = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const arquivo = join(raiz, caminho === '/' ? 'index.html' : caminho);
    const corpo = await readFile(arquivo);
    res.writeHead(200, { 'content-type': tipos[extname(arquivo).toLowerCase()] ?? 'application/octet-stream' }).end(corpo);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${servidor.address().port}`;

const paginas = (await readdir(raiz)).filter((f) => f.endsWith('.html'));
const telas = { computador: { width: 1366, height: 768 }, celular: { width: 390, height: 780 } };
const falhas = [];
const navegador = await chromium.launch({ channel: 'chrome' });

for (const pagina of paginas) {
  for (const [nome, viewport] of Object.entries(telas)) {
    const aba = await navegador.newPage({ viewport });
    const falhou = (texto) => falhas.push(`${pagina} (${nome}): ${texto}`);
    // Bloqueadores de anúncios derrubam páginas que sobrescrevem window.open
    await aba.addInitScript(() => {
      const abrir = window.open;
      Object.defineProperty(window, 'open', { get: () => abrir, set() { throw new Error('o site sobrescreve window.open'); } });
    });
    aba.on('pageerror', (e) => falhou(`erro de JavaScript: ${e.message}`));
    aba.on('response', (r) => {
      if (r.url().startsWith(base) && r.status() >= 400 && !r.url().endsWith('/favicon.ico')) falhou(`não carregou ${r.url().slice(base.length)}`);
    });
    await aba.goto(`${base}/${pagina}`, { waitUntil: 'load' });
    await aba.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += innerHeight / 2) {
        scrollTo(0, y);
        await new Promise((ok) => setTimeout(ok, 60));
      }
    });
    await aba.waitForTimeout(800);
    const quebradas = await aba.evaluate(() => [...document.images].filter((i) => i.getAttribute('src') && i.complete && !i.naturalWidth).map((i) => i.getAttribute('src')));
    quebradas.forEach((src) => falhou(`imagem quebrada ${src}`));
    await aba.close();
  }
}

await navegador.close();
servidor.close();
if (!paginas.length) falhas.push('nenhuma página .html encontrada');
if (falhas.length) {
  console.error(`${falhas.length} falha(s):\n- ${falhas.join('\n- ')}`);
  process.exit(1);
}
console.log(`${paginas.length} página(s) sem falhas, em computador e celular.`);
