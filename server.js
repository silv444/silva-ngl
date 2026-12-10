import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { consultarLink } from './dados/gerenciador.js';
import { entregarPergunta } from './dados/ponte.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORTA = process.env.PORT || 3000;

const LIMITE = 10;
const JANELA = 10 * 60 * 1000;
const MAX_BODY = 2048;

const tipos = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8'
};

// Controle temporário por link. Nenhum IP ou remetente é armazenado.
const limites = new Map();

function responder(res, status, dados) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(dados));
}

function verificarLimite(token) {
    const agora = Date.now();
    let envios = limites.get(token) || [];

    envios = envios.filter(tempo => agora - tempo < JANELA);

    if (envios.length >= LIMITE) {
        limites.set(token, envios);
        return false;
    }

    return true;
}

function registrarEnvio(token) {
    const agora = Date.now();
    const envios = limites.get(token) || [];

    limites.set(token, [
        ...envios.filter(tempo => agora - tempo < JANELA),
        agora
    ]);
}

function receberJSON(req) {
    return new Promise((resolve, reject) => {
        let corpo = '';
        let tamanho = 0;

        req.on('data', parte => {
            tamanho += parte.length;

            if (tamanho > MAX_BODY) {
                reject(new Error('Mensagem muito grande.'));
                req.destroy();
                return;
            }

            corpo += parte;
        });

        req.on('end', () => {
            try {
                resolve(JSON.parse(corpo));
            } catch {
                reject(new Error('Dados inválidos.'));
            }
        });

        req.on('error', reject);
    });
}

const servidor = http.createServer(async (req, res) => {
    const rota = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && rota.pathname === '/api/health') {
        return responder(res, 200, {
            status: 'online',
            projeto: "SILVA' NGL"
        });
    }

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

        if (
            typeof token !== 'string' ||
            !/^[a-f0-9]{48}$/.test(token)
        ) {
            return responder(res, 400, { erro: 'Link inválido.' });
        }

        if (!mensagem || mensagem.length > 500) {
            return responder(res, 400, { erro: 'A mensagem deve ter entre 1 e 500 caracteres.' });
        }

        const link = consultarLink(token);

        if (!link) {
            return responder(res, 410, { erro: 'Este link expirou ou não existe.' });
        }

        if (!verificarLimite(token)) {
            return responder(res, 429, {
                erro: 'Limite de 10 mensagens por link atingido. Tente novamente em até 10 minutos.'
            });
        }

        try {
            await entregarPergunta(link.grupo, mensagem);
            registrarEnvio(token);

            return responder(res, 200, {
                sucesso: true,
                mensagem: 'Pergunta enviada!'
            });
        } catch {
            return responder(res, 503, {
                erro: 'Sistema temporariamente indisponível. Tente novamente.'
            });
        }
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

// Limpa os registros temporários de limite a cada minuto.
const limpeza = setInterval(() => {
    const agora = Date.now();

    for (const [token, envios] of limites) {
        const recentes = envios.filter(t => agora - t < JANELA);

        if (recentes.length) limites.set(token, recentes);
        else limites.delete(token);
    }
}, 60 * 1000);

limpeza.unref();

servidor.listen(PORTA, '0.0.0.0', () => {
    console.log(`🕷️ SILVA' NGL online na porta ${PORTA}`);
});
