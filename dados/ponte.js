let enviarPergunta = null;

export function configurarEntrega(callback) {
    if (typeof callback !== 'function') {
        throw new TypeError('Callback inválido.');
    }

    enviarPergunta = callback;
}

export async function entregarPergunta(grupo, mensagem) {
    if (!enviarPergunta) {
        throw new Error('SILVA-BOT ainda não está conectado.');
    }

    return await enviarPergunta(grupo, mensagem);
}
