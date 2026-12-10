const mensagem = document.getElementById('mensagem');
const contador = document.getElementById('contador');
const enviar = document.getElementById('enviar');
const status = document.getElementById('status');

const token = new URLSearchParams(location.search).get('t');

mensagem.addEventListener('input', () => {
    contador.textContent = `${mensagem.value.length}/500`;
});

enviar.addEventListener('click', async () => {
    const texto = mensagem.value.trim();

    if (!texto) {
        status.textContent = '⚠️ Escreva uma mensagem primeiro.';
        return;
    }

    if (!token) {
        status.textContent = '⚠️ Link inválido ou não informado.';
        return;
    }

    enviar.disabled = true;
    status.textContent = '⏳ Enviando mensagem...';

    try {
        const resposta = await fetch('/api/perguntas', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                token,
                mensagem: texto
            })
        });

        const resultado = await resposta.json();

        if (!resposta.ok) {
            throw new Error(resultado.erro || 'Não foi possível enviar.');
        }

        mensagem.value = '';
        contador.textContent = '0/500';
        status.textContent = '✅ Mensagem enviada com sucesso!';
    } catch (erro) {
        status.textContent = `❌ ${erro.message}`;
    } finally {
        enviar.disabled = false;
    }
});
