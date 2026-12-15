import { DOMINIO_LOGIN } from './config.js';
import { sb, brl, dataBR, hojeISO, esc, lerPreco, linkWhats, reduzirFoto, aviso } from './lib.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#conteudo');

let sessao = null;
let iniciado = false;
let mesSelecionado = null;
let perfil = null; // { nome, papel: 'dona' | 'vendedora', maxParcelas }
const ehDona = () => perfil?.papel === 'dona';

// carrinho fica guardado no aparelho até a venda ser finalizada
let carrinho = JSON.parse(localStorage.getItem('carrinho') || '[]');
function salvarCarrinho() {
  localStorage.setItem('carrinho', JSON.stringify(carrinho));
  atualizarBarra();
}

// ---------------------------------------------------------------- login / rotas

sb.auth.onAuthStateChange((_evento, s) => {
  const mudou = !iniciado || !!s !== !!sessao || s?.user?.id !== sessao?.user?.id;
  sessao = s;
  if (mudou) perfil = null;
  iniciado = true;
  if (mudou) setTimeout(rota, 0); // fora do callback, como recomenda o Supabase
});

window.addEventListener('hashchange', rota);
$('#sair').onclick = () => {
  carrinho = [];
  salvarCarrinho();
  sb.auth.signOut();
};

async function carregarPerfil() {
  const email = (sessao.user.email || '').toLowerCase();
  const [eq, cfg] = await Promise.all([
    sb.from('equipe').select('nome, papel').eq('email', email).maybeSingle(),
    sb.from('configuracoes').select('max_parcelas').eq('id', 1).maybeSingle(),
  ]);
  if (eq.error || !eq.data) return null;
  return { ...eq.data, maxParcelas: cfg.data?.max_parcelas ?? 1 };
}

async function rota() {
  const logado = !!sessao;
  $('#sair').hidden = !logado;
  if (!logado) {
    $('#nav').hidden = true;
    $('#quem').hidden = true;
    return telaLogin();
  }
  if (!perfil) {
    main.innerHTML = '<p class="vazio">Carregando…</p>';
    perfil = await carregarPerfil();
    if (!sessao) return;
    if (!perfil) return telaSemAcesso();
  }
  // a vendedora só usa o estoque/carrinho: sem abas
  $('#nav').hidden = !ehDona();
  $('#quem').hidden = false;
  $('#quem').textContent = `Olá, ${perfil.nome}`;

  let tela = location.hash.slice(1) || 'estoque';
  if (!ehDona()) tela = 'estoque';
  document.querySelectorAll('#nav a').forEach(a =>
    a.classList.toggle('ativo', a.getAttribute('href') === '#' + tela));
  const telas = { cadastro: telaCadastro, estoque: telaEstoque, financeiro: telaFinanceiro };
  (telas[tela] || telaEstoque)();
}

function telaSemAcesso() {
  $('#nav').hidden = true;
  main.innerHTML = `
    <section class="card login">
      <h2>Acesso não liberado</h2>
      <p class="sub">Este usuário não está cadastrado na equipe.</p>
      <p class="dica">Katia: confira se o arquivo <b>supabase-v2-carrinho.sql</b> já foi rodado no Supabase.</p>
    </section>`;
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

// ---------------------------------------------------------------- tela 2: estoque / carrinho

let redesenharEstoque = null;

async function telaEstoque() {
  main.innerHTML = `
    <div class="cabecalho"><h2>Estoque</h2><p>Toque na peça para pôr no carrinho; toque de novo para tirar. A quantidade você ajusta no carrinho.</p></div>
    <input id="busca" class="busca" type="search" placeholder="Buscar peça…">
    <div id="grade" class="grade"><p class="vazio">Carregando…</p></div>
    <button id="barra-carrinho" class="barra-carrinho" hidden></button>`;

  const { data, error } = await sb.from('produtos').select('*')
    .eq('ativo', true).gt('quantidade', 0).order('criado_em', { ascending: false });
  if (!$('#grade')) return;
  if (error) return aviso(error.message, true);

  // acerta o carrinho com o estoque de agora (preço, foto, quantidade disponível)
  carrinho = carrinho.map(it => {
    const p = data.find(x => x.id === it.id);
    return p && {
      ...it, legenda: p.legenda, preco: Number(p.preco), foto_url: p.foto_url,
      estoque: p.quantidade, qtd: Math.min(it.qtd, p.quantidade),
    };
  }).filter(it => it && it.qtd > 0);
  salvarCarrinho();

  let termo = '';
  const desenhar = () => {
    if (!$('#grade')) return;
    const lista = data.filter(p => p.legenda.toLowerCase().includes(termo));
    $('#grade').innerHTML = lista.length
      ? lista.map(p => {
          const noCarrinho = carrinho.find(i => i.id === p.id)?.qtd || 0;
          return `
          <button class="peca${noCarrinho ? ' escolhida' : ''}" data-id="${p.id}">
            <div class="foto">
              <img src="${esc(p.foto_url)}" alt="" loading="lazy">
              <span class="preco">${brl(p.preco)}</span>
              ${noCarrinho ? `<span class="no-carrinho">✓ ${noCarrinho > 1 ? noCarrinho + ' no carrinho' : 'No carrinho'}</span>` : ''}
            </div>
            <strong>${esc(p.legenda)}</strong>
            <span class="estoque${p.quantidade <= 1 ? ' pouco' : ''}">${p.quantidade <= 1 ? 'Última peça!' : p.quantidade + ' em estoque'}</span>
          </button>`;
        }).join('')
      : '<div class="estado-vazio" style="grid-column:1/-1"><span class="emoji">🧺</span>Nenhuma peça em estoque.</div>';
  };
  redesenharEstoque = desenhar;
  desenhar();
  atualizarBarra();

  $('#busca').oninput = e => { termo = e.target.value.toLowerCase().trim(); desenhar(); };
  $('#grade').onclick = e => {
    const b = e.target.closest('.peca');
    if (!b) return;
    const p = data.find(x => x.id === b.dataset.id);
    // toque marca / desmarca; a quantidade se ajusta no carrinho
    const it = carrinho.find(i => i.id === p.id);
    if (it) {
      carrinho = carrinho.filter(i => i !== it);
      aviso('Tirado do carrinho');
    } else {
      carrinho.push({ id: p.id, legenda: p.legenda, preco: Number(p.preco), foto_url: p.foto_url, estoque: p.quantidade, qtd: 1 });
      aviso('Adicionado ao carrinho 🛒');
    }
    salvarCarrinho();
    desenhar();
  };
  $('#barra-carrinho').onclick = abrirCarrinho;
}

const totalCarrinho = () => carrinho.reduce((s, i) => s + i.preco * i.qtd, 0);

function atualizarBarra() {
  const b = $('#barra-carrinho');
  if (!b) return;
  const n = carrinho.reduce((s, i) => s + i.qtd, 0);
  b.hidden = !n;
  b.innerHTML = `
    <span class="sacola">🛒<b>${n}</b></span>
    <span class="txt">${n === 1 ? '1 peça' : n + ' peças'}<strong>${brl(totalCarrinho())}</strong></span>
    <span class="ir">Fechar venda →</span>`;
}

async function abrirCarrinho() {
  if (!carrinho.length) return;
  // busca o limite de parcelas atualizado (a Katia pode ter mudado)
  const { data: cfg } = await sb.from('configuracoes').select('max_parcelas').eq('id', 1).maybeSingle();
  if (cfg) perfil.maxParcelas = cfg.max_parcelas;
  const limite = ehDona() ? 12 : Math.max(1, perfil.maxParcelas);
  const opcoes = Array.from({ length: limite }, (_, i) => `<option value="${i + 1}">${i + 1}x</option>`).join('');

  const dlg = $('#dlg-venda');
  dlg.innerHTML = `
    <form id="f-venda">
      <div class="dlg-topo">
        <h2>🛒 Carrinho</h2>
        <button type="button" class="fechar" id="fechar" aria-label="Fechar">×</button>
      </div>
      <div id="itens"></div>
      <button type="button" class="link" id="mais-pecas">+ Adicionar mais peças</button>
      <hr class="costura">
      <label>Quem comprou <input name="cliente" required autocomplete="off"></label>
      <label>WhatsApp da cliente (opcional) <input name="telefone" type="tel" inputmode="tel" placeholder="(11) 99999-9999"></label>
      <div class="linha">
        <label>Em quantas vezes <select name="parcelas">${opcoes}</select></label>
        <label>1º pagamento <input name="venc" type="date" value="${hojeISO()}" required></label>
      </div>
      ${ehDona() ? '' : `<p class="dica">Parcelamento em até ${limite}x (definido pela Katia).</p>`}
      <p id="resumo" class="resumo"></p>
      <button class="btn" id="finalizar">Finalizar venda</button>
    </form>`;

  const f = $('#f-venda');
  const resumo = () => {
    const total = totalCarrinho();
    const n = Number(f.parcelas.value);
    $('#resumo').textContent = n === 1
      ? `Total: ${brl(total)} à vista`
      : `${n}x de ${brl(total / n)} · total ${brl(total)}`;
  };
  const desenharItens = () => {
    if (!carrinho.length) return dlg.close();
    $('#itens').innerHTML = carrinho.map(it => `
      <div class="item-carrinho">
        <img src="${esc(it.foto_url)}" alt="">
        <div class="info"><strong>${esc(it.legenda)}</strong><span>${brl(it.preco)} cada</span></div>
        <div class="qtd-ctrl">
          <button type="button" data-menos="${it.id}" aria-label="Menos um">−</button>
          <b>${it.qtd}</b>
          <button type="button" data-mais="${it.id}" aria-label="Mais um" ${it.qtd >= it.estoque ? 'disabled' : ''}>+</button>
        </div>
        <button type="button" class="tirar" data-tirar="${it.id}" aria-label="Tirar do carrinho">×</button>
      </div>`).join('');
    resumo();
  };
  desenharItens();

  $('#itens').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    const id = b.dataset.mais || b.dataset.menos || b.dataset.tirar;
    const it = carrinho.find(i => i.id === id);
    if (!it) return;
    if (b.dataset.mais && it.qtd < it.estoque) it.qtd++;
    if (b.dataset.menos) it.qtd--;
    if (b.dataset.tirar || it.qtd < 1) carrinho = carrinho.filter(i => i !== it);
    salvarCarrinho();
    desenharItens();
  };
  f.parcelas.onchange = resumo;
  $('#fechar').onclick = () => dlg.close();
  $('#mais-pecas').onclick = () => dlg.close();
  dlg.onclose = () => redesenharEstoque?.();

  f.onsubmit = async e => {
    e.preventDefault();
    const btn = $('#finalizar');
    btn.disabled = true;
    btn.textContent = 'Registrando…';
    const { error } = await sb.rpc('registrar_venda_carrinho', {
      p_cliente: f.cliente.value,
      p_telefone: f.telefone.value,
      p_itens: carrinho.map(i => ({ produto_id: i.id, quantidade: i.qtd })),
      p_num_parcelas: Number(f.parcelas.value),
      p_primeiro_vencimento: f.venc.value,
    });
    btn.disabled = false;
    btn.textContent = 'Finalizar venda';
    if (error) return aviso(error.message, true);
    carrinho = [];
    salvarCarrinho();
    dlg.close();
    aviso('Venda registrada! 🎉');
    telaEstoque();
  };

  dlg.showModal();
}

// ---------------------------------------------------------------- tela 3: financeiro

function telaFinanceiro() {
  const mes = mesSelecionado || hojeISO().slice(0, 7);
  main.innerHTML = `
    <div class="cabecalho"><h2>Financeiro</h2><p>Parcelas do mês, atrasos e vendas.</p></div>
    <div class="filtros linha">
      <label>Mês <input type="month" id="mes" value="${mes}"></label>
      <label>Parcelamento máx. da vendedora
        <select id="max-parc">${Array.from({ length: 12 }, (_, i) =>
          `<option value="${i + 1}" ${i + 1 === perfil.maxParcelas ? 'selected' : ''}>até ${i + 1}x</option>`).join('')}</select>
      </label>
    </div>
    <div id="fin"><p class="vazio">Carregando…</p></div>`;

  $('#mes').onchange = e => { mesSelecionado = e.target.value; carregarFinanceiro(); };
  $('#max-parc').onchange = async e => {
    const n = Number(e.target.value);
    const { error } = await sb.from('configuracoes').update({ max_parcelas: n }).eq('id', 1);
    if (error) return aviso(error.message, true);
    perfil.maxParcelas = n;
    aviso(`Liliane agora pode parcelar em até ${n}x`);
  };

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
            <span>${v.produto_id && v.quantidade > 1 ? v.quantidade + '× ' : ''}${esc(v.produto_legenda)}</span>
            <span>${brl(v.total)} em ${v.num_parcelas}x · ${new Date(v.criado_em).toLocaleDateString('pt-BR')}${v.vendedor_email ? ' · vendido por ' + esc(nomeVendedora(v.vendedor_email)) : ''}</span>
          </div>
          <button class="link perigo" data-cancelar="${v.id}">Cancelar</button>
        </div>`).join('')
      : '<div class="estado-vazio"><span class="emoji">🛍️</span>Nenhuma venda neste mês.</div>'}
    </section>`;
}

// "liliane@croche.app" → "Liliane"
const nomeVendedora = email => {
  const n = String(email).split('@')[0];
  return n.charAt(0).toUpperCase() + n.slice(1);
};

function linhaParcela(p, hoje) {
  const v = p.vendas;
  const pago = !!p.pago_em;
  const atrasada = !pago && p.vencimento < hoje;
  const msg = `Olá, ${v.cliente}! Passando para lembrar da parcela ${p.numero}/${v.num_parcelas} (${v.produto_legenda}), ` +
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
