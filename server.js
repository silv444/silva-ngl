import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, timingSafeEqual } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORTA = process.env.PORT || 3000;
const SECRET = process.env.NGL_BOT_SECRET;

const LIMITE = 10;
const JANELA = 10 * 60 * 1000;
const MAX_BODY = 2048;

const links = new Map();
const fila = [];
const limites = new Map();

const tipos = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8'
};

function responder(res, status, dados) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(dados));
}

function autorizado(req) {
    if (!SECRET) return false;

    const recebido = req.headers.authorization || '';
    const esperado = `Bearer ${SECRET}`;

    const a = Buffer.from(recebido);
    const b = Buffer.from(esperado);

    return a.length === b.length && timingSafeEqual(a, b);
}

function receberJSON(req) {
    return new Promise((resolve, reject) => {
        let corpo = '';
        let tamanho = 0;

        req.on('data', parte => {
            tamanho += parte.length;

            if (tamanho > MAX_BODY) {
                reject(new Error('Corpo muito grande.'));
                req.destroy();
                return;
            }

            corpo += parte;
        });

        req.on('end', () => {
            try {
                resolve(JSON.parse(corpo));
            } catch {
                reject(new Error('JSON inválido.'));
            }
        });

        req.on('error', reject);
    });
}

function verificarLimite(token) {
    const agora = Date.now();
    const envios = (limites.get(token) || [])
        .filter(t => agora - t < JANELA);

    if (envios.length >= LIMITE) {
        limites.set(token, envios);
        return false;
    }

    limites.set(token, [...envios, agora]);
    return true;
}

const servidor = http.createServer(async (req, res) => {
    const rota = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && rota.pathname === '/api/health') {
        return responder(res, 200, {
            status: 'online',
            projeto: "SILVA' NGL"
        });
    }

    // Rotas exclusivas do SILVA-BOT.
    if (rota.pathname.startsWith('/api/bot/')) {
        if (!autorizado(req)) {
            return responder(res, 401, { erro: 'Não autorizado.' });
        }

        if (req.method === 'POST' && rota.pathname === '/api/bot/registrar-link') {
            let dados;

            try {
                dados = await receberJSON(req);
            } catch {
                return responder(res, 400, { erro: 'Dados inválidos.' });
            }

            const { token, grupo, expiraEm, duracaoHoras } = dados || {};

            if (
                typeof token !== 'string' ||
                !/^[a-f0-9]{48}$/.test(token) ||
                typeof grupo !== 'string' ||
                !grupo.endsWith('@g.us') ||
                !Number.isFinite(expiraEm) ||
                expiraEm <= Date.now() ||
                ![1, 3, 5].includes(Number(duracaoHoras))
            ) {
                return responder(res, 400, { erro: 'Registro inválido.' });
            }

            links.set(token, {
                grupo,
                expiraEm,
                duracaoHoras: Number(duracaoHoras)
            });

            return responder(res, 200, { sucesso: true });
        }

        if (req.method === 'GET' && rota.pathname === '/api/bot/proxima') {
            const agora = Date.now();

            const pergunta = fila.find(item =>
                !item.confirmada && item.reservadoAte <= agora
            );

            if (!pergunta) {
                return responder(res, 200, { pergunta: null });
            }

            pergunta.reservadoAte = agora + 30000;

            return responder(res, 200, {
                pergunta: {
                    id: pergunta.id,
                    token: pergunta.token,
                    grupo: pergunta.grupo,
                    mensagem: pergunta.mensagem
                }
            });
        }

        if (req.method === 'POST' && rota.pathname === '/api/bot/confirmar') {
            let dados;

            try {
                dados = await receberJSON(req);
            } catch {
                return responder(res, 400, { erro: 'Dados inválidos.' });
            }

            const pergunta = fila.find(item => item.id === dados?.id);

            if (!pergunta) {
                return responder(res, 404, { erro: 'Pergunta não encontrada.' });
            }

            pergunta.confirmada = true;

            return responder(res, 200, { sucesso: true });
        }

        if (req.method === 'POST' && rota.pathname === '/api/bot/liberar') {
            let dados;

            try {
                dados = await receberJSON(req);
            } catch {
                return responder(res, 400, { erro: 'Dados inválidos.' });
            }

            const pergunta = fila.find(item => item.id === dados?.id);

            if (pergunta && !pergunta.confirmada) {
                pergunta.reservadoAte = 0;
            }

            return responder(res, 200, { sucesso: true });
        }

        return responder(res, 404, { erro: 'Rota não encontrada.' });
    }

    // Recebimento público das perguntas.
    if (req.method === 'POST' && rota.pathname === '/api/perguntas') {
        if (!req.headers['content-type']?.includes('application/json')) {
            return responder(res, 415, { erro: 'Formato inválido.' });
        }

        let dados;

        try {
            dados = await receberJSON(req);
        } catch {
            return responder(res, 400, { erro: 'Mensagem inválida ou muito grande.' });
        }

        const token = dados?.token;
        const mensagem = typeof dados?.mensagem === 'string'
            ? dados.mensagem.trim()
            : '';

        if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) {
            return responder(res, 400, { erro: 'Link inválido.' });
        }

        if (!mensagem || mensagem.length > 500) {
            return responder(res, 400, { erro: 'Mensagem inválida.' });
        }

        const link = links.get(token);

        if (!link || link.expiraEm <= Date.now()) {
            links.delete(token);
            return responder(res, 410, { erro: 'Este link expirou ou não existe.' });
        }

        if (!verificarLimite(token)) {
            return responder(res, 429, { erro: 'Limite de mensagens atingido. Tente novamente mais tarde.' });
        }

        fila.push({
            id: randomUUID(),
            token,
            grupo: link.grupo,
            mensagem,
            criadoEm: Date.now(),
            reservadoAte: 0,
            confirmada: false
        });

        return responder(res, 200, {
            sucesso: true,
            mensagem: 'Pergunta enviada!'
        });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
        return responder(res, 405, { erro: 'Método não permitido.' });
    }

    let caminho;

    try {
        caminho = decodeURIComponent(rota.pathname);
    } catch {
        return responder(res, 400, { erro: 'Endereço inválido.' });
    }

    if (caminho === '/') caminho = '/index.html';

    const arquivo = path.resolve(__dirname, '.' + caminho);

    if (!arquivo.startsWith(__dirname + path.sep)) {
        res.writeHead(403);
        return res.end('Acesso negado');
    }

    fs.readFile(arquivo, (erro, conteudo) => {
        if (erro) {
            res.writeHead(404);
            return res.end('Página não encontrada');
        }

        res.writeHead(200, {
            'Content-Type': tipos[path.extname(arquivo)] || 'application/octet-stream'
        });

        if (req.method === 'HEAD') return res.end();
        res.end(conteudo);
    });
});

// Limpeza de links, fila e limites.
setInterval(() => {
    const agora = Date.now();

    for (const [token, link] of links) {
        if (link.expiraEm <= agora) links.delete(token);
    }

    for (let i = fila.length - 1; i >= 0; i--) {
        if (fila[i].confirmada || agora - fila[i].criadoEm > 24 * 60 * 60 * 1000) {
            fila.splice(i, 1);
        }
    }

    for (const [token, envios] of limites) {
        const recentes = envios.filter(t => agora - t < JANELA);
        if (recentes.length) limites.set(token, recentes);
        else limites.delete(token);
    }
}, 60 * 1000).unref();

servidor.listen(PORTA, '0.0.0.0', () => {
    console.log(`🕷️ SILVA' NGL online na porta ${PORTA}`);
});
