import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const pasta = path.dirname(fileURLToPath(import.meta.url));
const arquivo = path.join(pasta, 'links.json');

function carregar() {
    try {
        if (!fs.existsSync(arquivo)) return {};
        return JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    } catch {
        return {};
    }
}

function salvar(dados) {
    const temporario = arquivo + '.tmp';
    fs.writeFileSync(temporario, JSON.stringify(dados, null, 2));
    fs.renameSync(temporario, arquivo);
}

export function criarLink(grupo, duracaoHoras = 1) {
    if (!grupo?.endsWith('@g.us')) {
        throw new Error('Grupo inválido.');
    }

    duracaoHoras = Number(duracaoHoras);

    if (![1, 3, 5].includes(duracaoHoras)) {
        throw new Error('Duração inválida. Use 1, 3 ou 5 horas.');
    }

    const dados = carregar();
    const agora = Date.now();
    const atual = dados[grupo];

    if (atual && atual.expiraEm > agora) {
        return { ...atual, existente: true };
    }

    const link = {
        token: randomBytes(24).toString('hex'),
        criadoEm: agora,
        expiraEm: agora + duracaoHoras * 60 * 60 * 1000,
        duracaoHoras
    };

    dados[grupo] = link;
    salvar(dados);

    return { ...link, existente: false };
}

export function consultarLink(token) {
    if (
        typeof token !== 'string' ||
        !/^[a-f0-9]{48}$/.test(token)
    ) return null;

    const dados = carregar();
    const agora = Date.now();

    for (const [grupo, link] of Object.entries(dados)) {
        if (link.token !== token) continue;

        if (link.expiraEm <= agora) {
            delete dados[grupo];
            salvar(dados);
            return null;
        }

        return {
            grupo,
            token: link.token,
            criadoEm: link.criadoEm,
            expiraEm: link.expiraEm,
            duracaoHoras: link.duracaoHoras
        };
    }

    return null;
}

export function encerrarLink(grupo) {
    const dados = carregar();

    if (!dados[grupo]) return false;

    delete dados[grupo];
    salvar(dados);

    return true;
}

export function limparLinksExpirados() {
    const dados = carregar();
    const agora = Date.now();
    let removidos = 0;

    for (const [grupo, link] of Object.entries(dados)) {
        if (link.expiraEm <= agora) {
            delete dados[grupo];
            removidos++;
        }
    }

    if (removidos > 0) salvar(dados);

    return removidos;
}
