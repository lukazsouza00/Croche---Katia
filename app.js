import { DOMINIO_LOGIN } from './config.js';
import { sb, brl, dataBR, hojeISO, esc, lerPreco, linkWhats, reduzirFoto, aviso } from './lib.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#conteudo');

let sessao = null;
let iniciado = false;
let mesSelecionado = null;

// ---------------------------------------------------------------- login / rotas

sb.auth.onAuthStateChange((_evento, s) => {
  const mudou = !iniciado || !!s !== !!sessao;
  sessao = s;
  iniciado = true;
  if (mudou) setTimeout(rota, 0); // fora do callback, como recomenda o Supabase
});

window.addEventListener('hashchange', rota);
$('#sair').onclick = () => sb.auth.signOut();

function rota() {
  const logado = !!sessao;
  $('#nav').hidden = !logado;
  $('#sair').hidden = !logado;
  if (!logado) return telaLogin();

  const tela = location.hash.slice(1) || 'estoque';
  document.querySelectorAll('#nav a').forEach(a =>
    a.classList.toggle('ativo', a.getAttribute('href') === '#' + tela));
  const telas = { cadastro: telaCadastro, estoque: telaEstoque, financeiro: telaFinanceiro };
  (telas[tela] || telaEstoque)();
}

function telaLogin() {
  main.innerHTML = `
    <form id="f-login" class="card login">
      ${$('.topo .novelo').outerHTML}
      <h2>Olá! 🧡</h2>
      <p class="sub">Entre para cuidar do estoque e das vendas</p>
      <label>Usuário <input name="email" type="text" autocapitalize="none" autocorrect="off" autocomplete="username" required placeholder="ex.: katia"></label>
      <label>Senha <input name="senha" type="password" autocomplete="current-password" required></label>
      <button class="btn">Entrar</button>
    </form>`;
  $('#f-login').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button');
    btn.disabled = true;
    let usuario = f.email.value.trim().toLowerCase();
    if (!usuario.includes('@')) usuario += '@' + DOMINIO_LOGIN;
    const { error } = await sb.auth.signInWithPassword({ email: usuario, password: f.senha.value });
    btn.disabled = false;
    if (error) aviso('Usuário ou senha incorretos', true);
  };
}

// ---------------------------------------------------------------- tela 1: cadastro

function telaCadastro() {
  main.innerHTML = `
    <div class="cabecalho"><h2>Cadastrar peça</h2><p>Foto, nome e preço — e pronto, já vai pro estoque.</p></div>
    <div class="cadastro-layout">
    <section class="card">
      <h2>Nova peça</h2>
      <form id="f-prod">
        <label class="foto-box">
          <input type="file" name="foto" accept="image/*">
          <img id="prev" alt="" hidden>
          <span id="foto-txt" class="icone">📷</span>
          <span>Tirar ou escolher foto</span>
          <small>Toque aqui</small>
        </label>
        <label>Legenda
          <input name="legenda" required maxlength="120" placeholder="Ex.: Tapete redondo bege 80 cm">
        </label>
        <div class="linha">
          <label>Preço (R$) <input name="preco" inputmode="decimal" required placeholder="0,00"></label>
          <label>Quantidade <input name="quantidade" type="number" min="1" value="1" required></label>
        </div>
        <button class="btn">Salvar no estoque</button>
      </form>
    </section>
    <section class="card">
      <h2>Peças cadastradas</h2>
      <div id="ultimas" class="vazio">Carregando…</div>
    </section>
    </div>`;

  const f = $('#f-prod');
  f.foto.onchange = () => {
    const arq = f.foto.files[0];
    if (!arq) return;
    const img = $('#prev');
    img.src = URL.createObjectURL(arq);
    img.hidden = false;
    $('#foto-txt').hidden = true;
  };

  f.onsubmit = async e => {
    e.preventDefault();
    const arq = f.foto.files[0];
    if (!arq) return aviso('Tire ou escolha uma foto', true);
    const preco = lerPreco(f.preco.value);
    if (preco === null) return aviso('Preço inválido', true);

    const btn = f.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Salvando…';
    try {
      const blob = await reduzirFoto(arq);
      const caminho = `${crypto.randomUUID()}.jpg`;
      const up = await sb.storage.from('fotos').upload(caminho, blob, { contentType: 'image/jpeg' });
      if (up.error) throw up.error;
      const foto_url = sb.storage.from('fotos').getPublicUrl(caminho).data.publicUrl;

      const { error } = await sb.from('produtos').insert({
        legenda: f.legenda.value.trim(),
        preco,
        quantidade: Number(f.quantidade.value),
        foto_url,
      });
      if (error) {
        await sb.storage.from('fotos').remove([caminho]); // não deixa foto órfã no Storage
        throw error;
      }
      aviso('Peça salva no estoque!');
      telaCadastro();
    } catch (err) {
      aviso('Erro ao salvar: ' + err.message, true);
      btn.disabled = false;
      btn.textContent = 'Salvar no estoque';
    }
  };

  carregarCadastradas();
}

async function carregarCadastradas() {
  const { data, error } = await sb.from('produtos').select('*').eq('ativo', true)
    .order('criado_em', { ascending: false }).limit(50);
  const box = $('#ultimas');
  if (!box) return;
  if (error) return (box.textContent = error.message);
  if (!data.length) return (box.innerHTML = '<div class="estado-vazio"><span class="emoji">🧶</span>Nenhuma peça ainda. Cadastre a primeira!</div>');

  box.className = '';
  box.innerHTML = data.map(p => `
    <div class="item">
      <img src="${esc(p.foto_url)}" alt="" loading="lazy">
      <div class="info"><strong>${esc(p.legenda)}</strong><span>${brl(p.preco)}</span></div>
      <label class="qtd">Qtd <input type="number" min="0" value="${p.quantidade}" data-qtd="${p.id}"></label>
      <button class="link perigo" data-arquivar="${p.id}" title="Tirar do estoque">Arquivar</button>
    </div>`).join('');

  box.onchange = async e => {
    const id = e.target.dataset.qtd;
    if (!id) return;
    const { error } = await sb.from('produtos').update({ quantidade: Math.max(0, Number(e.target.value)) }).eq('id', id);
    aviso(error ? error.message : 'Quantidade atualizada', !!error);
  };
  box.onclick = async e => {
    const id = e.target.dataset.arquivar;
    if (!id || !confirm('Tirar esta peça do estoque? As vendas dela continuam no financeiro.')) return;
    const { error } = await sb.from('produtos').update({ ativo: false }).eq('id', id);
    if (error) return aviso(error.message, true);
    aviso('Peça arquivada');
    carregarCadastradas();
  };
}

// ---------------------------------------------------------------- tela 2: estoque / venda

async function telaEstoque() {
  main.innerHTML = `
    <div class="cabecalho"><h2>Estoque</h2><p>Toque numa peça para registrar a venda.</p></div>
    <input id="busca" class="busca" type="search" placeholder="Buscar peça…">
    <div id="grade" class="grade"><p class="vazio">Carregando…</p></div>`;

  const { data, error } = await sb.from('produtos').select('*')
    .eq('ativo', true).gt('quantidade', 0).order('criado_em', { ascending: false });
  if (!$('#grade')) return;
  if (error) return aviso(error.message, true);

  const desenhar = termo => {
    const lista = data.filter(p => p.legenda.toLowerCase().includes(termo));
    $('#grade').innerHTML = lista.length
      ? lista.map(p => `
          <button class="peca" data-id="${p.id}">
            <div class="foto">
              <img src="${esc(p.foto_url)}" alt="" loading="lazy">
              <span class="preco">${brl(p.preco)}</span>
            </div>
            <strong>${esc(p.legenda)}</strong>
            <span class="estoque${p.quantidade <= 1 ? ' pouco' : ''}">${p.quantidade <= 1 ? 'Última peça!' : p.quantidade + ' em estoque'}</span>
          </button>`).join('')
      : '<div class="estado-vazio" style="grid-column:1/-1"><span class="emoji">🧺</span>Nenhuma peça em estoque.</div>';
  };
  desenhar('');
  $('#busca').oninput = e => desenhar(e.target.value.toLowerCase().trim());
  $('#grade').onclick = e => {
    const b = e.target.closest('.peca');
    if (b) abrirVenda(data.find(p => p.id === b.dataset.id));
  };
}

function abrirVenda(p) {
  const dlg = $('#dlg-venda');
  const opcoes = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">${i + 1}x</option>`).join('');
  dlg.innerHTML = `
    <form id="f-venda">
      <img class="dlg-foto" src="${esc(p.foto_url)}" alt="">
      <h2>${esc(p.legenda)}</h2>
      <p class="sub">${brl(p.preco)} cada · ${p.quantidade} em estoque</p>
      <label>Quem comprou <input name="cliente" required autocomplete="off"></label>
      <label>WhatsApp da cliente (opcional) <input name="telefone" type="tel" inputmode="tel" placeholder="(11) 99999-9999"></label>
      <div class="linha">
        <label>Quantidade <input name="quantidade" type="number" min="1" max="${p.quantidade}" value="1" required></label>
        <label>Em quantas vezes <select name="parcelas">${opcoes}</select></label>
      </div>
      <label>1º pagamento em <input name="venc" type="date" value="${hojeISO()}" required></label>
      <p id="resumo" class="resumo"></p>
      <div class="acoes">
        <button type="button" class="btn sec" id="fechar">Cancelar</button>
        <button class="btn">Registrar venda</button>
      </div>
    </form>`;

  const f = $('#f-venda');
  const atualizar = () => {
    const total = p.preco * (Number(f.quantidade.value) || 0);
    const n = Number(f.parcelas.value);
    $('#resumo').textContent = n === 1
      ? `Total: ${brl(total)} à vista`
      : `${n}x de ${brl(total / n)} · total ${brl(total)}`;
  };
  f.oninput = atualizar;
  atualizar();

  $('#fechar').onclick = () => dlg.close();
  f.onsubmit = async e => {
    e.preventDefault();
    const btn = f.querySelector('button:not(#fechar)');
    btn.disabled = true;
    const { error } = await sb.rpc('registrar_venda', {
      p_produto_id: p.id,
      p_cliente: f.cliente.value,
      p_telefone: f.telefone.value,
      p_quantidade: Number(f.quantidade.value),
      p_num_parcelas: Number(f.parcelas.value),
      p_primeiro_vencimento: f.venc.value,
    });
    btn.disabled = false;
    if (error) return aviso(error.message, true);
    dlg.close();
    aviso('Venda registrada!');
    telaEstoque();
  };

  dlg.showModal();
}

// ---------------------------------------------------------------- tela 3: financeiro

function telaFinanceiro() {
  const mes = mesSelecionado || hojeISO().slice(0, 7);
  main.innerHTML = `
    <div class="cabecalho"><h2>Financeiro</h2><p>Parcelas do mês, atrasos e vendas.</p></div>
    <div class="filtros"><label>Mês <input type="month" id="mes" value="${mes}"></label></div>
    <div id="fin"><p class="vazio">Carregando…</p></div>`;

  $('#mes').onchange = e => { mesSelecionado = e.target.value; carregarFinanceiro(); };

  $('#fin').onclick = async e => {
    const t = e.target;
    let erro = null;
    if (t.dataset.pagar) {
      ({ error: erro } = await sb.from('parcelas').update({ pago_em: new Date().toISOString() }).eq('id', t.dataset.pagar));
      if (!erro) aviso('Pagamento confirmado ✔');
    } else if (t.dataset.desfazer) {
      if (!confirm('Marcar esta parcela como NÃO paga?')) return;
      ({ error: erro } = await sb.from('parcelas').update({ pago_em: null }).eq('id', t.dataset.desfazer));
    } else if (t.dataset.cancelar) {
      if (!confirm('Cancelar esta venda? As parcelas serão apagadas e a peça volta para o estoque.')) return;
      ({ error: erro } = await sb.rpc('cancelar_venda', { p_venda_id: t.dataset.cancelar }));
      if (!erro) aviso('Venda cancelada');
    } else return;
    if (erro) return aviso(erro.message, true);
    carregarFinanceiro();
  };

  carregarFinanceiro();
}

async function carregarFinanceiro() {
  const mes = $('#mes')?.value || hojeISO().slice(0, 7);
  const [ano, m] = mes.split('-').map(Number);
  const ini = `${mes}-01`;
  const fim = `${mes}-${String(new Date(ano, m, 0).getDate()).padStart(2, '0')}`;
  const hoje = hojeISO();
  const campos = 'id, numero, valor, vencimento, pago_em, vendas(id, cliente, telefone, num_parcelas, produto_legenda)';

  const [rMes, rAtraso, rVendas] = await Promise.all([
    sb.from('parcelas').select(campos).gte('vencimento', ini).lte('vencimento', fim).order('vencimento'),
    sb.from('parcelas').select(campos).is('pago_em', null).lt('vencimento', hoje).order('vencimento'),
    sb.from('vendas').select('*')
      .gte('criado_em', new Date(ano, m - 1, 1).toISOString())
      .lt('criado_em', new Date(ano, m, 1).toISOString())
      .order('criado_em', { ascending: false }),
  ]);
  const box = $('#fin');
  if (!box) return;
  const erro = rMes.error || rAtraso.error || rVendas.error;
  if (erro) return (box.innerHTML = `<p class="vazio">${esc(erro.message)}</p>`);

  const parcelas = rMes.data;
  const atrasadas = rAtraso.data;
  const vendas = rVendas.data;
  const soma = lista => lista.reduce((s, p) => s + Number(p.valor), 0);
  const previsto = soma(parcelas);
  const recebido = soma(parcelas.filter(p => p.pago_em));
  const nomeMes = new Date(ano, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  // agrupa as parcelas do mês por data de vencimento
  const porDia = {};
  parcelas.forEach(p => (porDia[p.vencimento] ||= []).push(p));

  box.innerHTML = `
    <div class="resumo-fin">
      <div class="kpi"><small>Previsto em ${nomeMes}</small><b>${brl(previsto)}</b></div>
      <div class="kpi ok"><small>Já recebido</small><b>${brl(recebido)}</b></div>
      <div class="kpi falta"><small>Falta receber</small><b>${brl(previsto - recebido)}</b></div>
      <div class="kpi alerta"><small>Em atraso (total)</small><b>${brl(soma(atrasadas))}</b></div>
    </div>

    ${atrasadas.length ? `
      <section class="card atraso">
        <h2>⚠️ Parcelas atrasadas</h2>
        ${atrasadas.map(p => linhaParcela(p, hoje)).join('')}
      </section>` : ''}

    <section class="card">
      <h2>Parcelas de ${nomeMes}</h2>
      ${Object.keys(porDia).length ? Object.entries(porDia).map(([dia, lista]) => `
        <div class="dia"><span>${dataBR(dia)}</span><span>${brl(soma(lista))}</span></div>
        ${lista.map(p => linhaParcela(p, hoje)).join('')}`).join('')
      : '<div class="estado-vazio"><span class="emoji">📅</span>Nenhuma parcela neste mês.</div>'}
    </section>

    <section class="card">
      <h2>Vendas feitas em ${nomeMes}</h2>
      ${vendas.length ? vendas.map(v => `
        <div class="item">
          <div class="info">
            <strong>${esc(v.cliente)}</strong>
            <span>${v.quantidade}× ${esc(v.produto_legenda)} · ${brl(v.total)} em ${v.num_parcelas}x</span>
            <span>${new Date(v.criado_em).toLocaleDateString('pt-BR')}${v.vendedor_email ? ' · vendido por ' + esc(v.vendedor_email) : ''}</span>
          </div>
          <button class="link perigo" data-cancelar="${v.id}">Cancelar</button>
        </div>`).join('')
      : '<div class="estado-vazio"><span class="emoji">🛍️</span>Nenhuma venda neste mês.</div>'}
    </section>`;
}

function linhaParcela(p, hoje) {
  const v = p.vendas;
  const pago = !!p.pago_em;
  const atrasada = !pago && p.vencimento < hoje;
  const msg = `Olá, ${v.cliente}! Passando para lembrar da parcela ${p.numero}/${v.num_parcelas} do ${v.produto_legenda}, ` +
              `no valor de ${brl(p.valor)}, com vencimento em ${dataBR(p.vencimento)}. Obrigada! 🧶`;
  return `
    <div class="parcela${pago ? ' paga' : ''}${atrasada ? ' atrasada' : ''}">
      <div class="info">
        <strong>${esc(v.cliente)}</strong>
        <span>${esc(v.produto_legenda)} · parcela ${p.numero}/${v.num_parcelas}</span>
        <span>${pago ? 'Pago em ' + new Date(p.pago_em).toLocaleDateString('pt-BR') : (atrasada ? 'Venceu ' : 'Vence ') + dataBR(p.vencimento)}</span>
        <span class="etiqueta${pago ? ' paga' : atrasada ? ' atrasada' : ''}">${pago ? 'Paga' : atrasada ? 'Atrasada' : 'A receber'}</span>
      </div>
      <div class="valor">${brl(p.valor)}</div>
      <div class="botoes">
        ${pago
          ? `<button class="link" data-desfazer="${p.id}">Desfazer</button>`
          : `<button class="btn pequeno" data-pagar="${p.id}">✔ Confirmar pagamento</button>`}
        ${!pago && v.telefone ? `<a class="link whats" target="_blank" rel="noopener" href="${esc(linkWhats(v.telefone, msg))}">💬 Lembrar no WhatsApp</a>` : ''}
      </div>
    </div>`;
}
