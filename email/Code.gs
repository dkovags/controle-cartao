/**
 * CPC – resumo por e-mail das compras e baixas (inclusões, alterações e exclusões).
 *
 * O app envia cada gravação para cá (doPost). A janela de 6 horas é ÚNICA, de todos os
 * usuários juntos: a primeira operação, de quem quer que seja, abre a janela (gatilho de
 * tempo); tudo o que qualquer usuário fizer nesse intervalo entra na fila e, ao fim, sai num
 * único e-mail, com quem fez cada operação (compras em vermelho, baixas em verde).
 * Instalação em email/LEIA-ME.md.
 */
// Quem recebe os resumos: usuários ativos marcados com "Recebe e-mail" no menu Usuários do CPC
// (cadastro da produção). DESTINATARIOS só é usado se a leitura do cadastro falhar.
const PROJETO = 'cartao-491a2';
const DESTINATARIOS = ['kovags@gmail.com'];
const TOKEN = 'cpc-7f3a9c2e';                  // deve ser igual a EMAIL_TOKEN no app
const JANELA_HORAS = 6;
const PREFIXO = 'op_';                         // itens da fila em Propriedades do script
const CHAVE_JANELA = 'janela';

function doPost(e) {
  let d;
  try { d = JSON.parse(e.postData.contents); } catch (err) { return resposta('json inválido'); }
  if (d.token !== TOKEN) return resposta('não autorizado');
  const ops = (d.ops || []).slice(0, 200);
  if (!ops.length) return resposta('sem operações');
  enfileirar({ ambiente: d.ambiente, usuario: d.usuario, quando: d.quando || new Date().toISOString(), ops });
  return resposta('ok');
}

// Guarda na fila e, se for a primeira operação da janela, agenda o envio para daqui a 6 horas
function enfileirar(item) {
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    // cada propriedade aceita ~9 KB: lotes grandes são divididos
    let parte = [];
    const gravar = () => { props.setProperty(`${PREFIXO}${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, JSON.stringify({ ...item, ops: parte })); parte = []; };
    item.ops.forEach(o => { parte.push(o); if (JSON.stringify(parte).length > 7000) gravar(); });
    if (parte.length) gravar();
    if (!props.getProperty(CHAVE_JANELA)) {
      const t = ScriptApp.newTrigger('enviarLote').timeBased().after(JANELA_HORAS * 3600 * 1000).create();
      props.setProperty(CHAVE_JANELA, JSON.stringify({ inicio: new Date().toISOString(), gatilho: t.getUniqueId() }));
    }
  } finally { lock.releaseLock(); }
}

// Executado pelo gatilho ao fim da janela de 6 horas
function enviarLote() { enviarJanela(); }
/** Envia agora o que estiver na fila, sem esperar o fim da janela. */
function enviarAgora() { enviarJanela(); }

function enviarJanela() {
  const lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    const all = props.getProperties();
    const jan = all[CHAVE_JANELA] ? JSON.parse(all[CHAVE_JANELA]) : null;
    const chaves = Object.keys(all).filter(k => k.startsWith(PREFIXO)).sort();
    const itens = chaves.map(k => JSON.parse(all[k]));
    if (itens.length) {
      const cad = cadastro();
      const inicio = jan ? jan.inicio : itens[0].quando;
      MailApp.sendEmail({ to: cad.destinatarios.join(','), subject: assunto(itens, inicio, cad.nomes), htmlBody: montarHtml(itens, inicio, cad.nomes), name: 'CPC – Controle de Pagamentos' });
    }
    chaves.forEach(k => props.deleteProperty(k));   // só limpa depois de enviar
    // limpa a janela e os gatilhos de envio (inclusive os da antiga janela por usuário)
    Object.keys(all).filter(k => k === CHAVE_JANELA || k.startsWith('janela_')).forEach(k => props.deleteProperty(k));
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'enviarLote').forEach(t => ScriptApp.deleteTrigger(t));
  } finally { lock.releaseLock(); }
}

function assunto(itens, inicio, nomes) {
  const n = itens.reduce((s, i) => s + i.ops.length, 0);
  return `CPC: ${n} ${n > 1 ? 'operações' : 'operação'} de ${pessoas(itens, nomes)} (${fmt(inicio)} a ${fmt(new Date())})`;
}
const nomeDe = (u, nomes) => (nomes || {})[String(u || '').toLowerCase()] || u || 'desconhecido';
const pessoas = (itens, nomes) => { const p = [...new Set(itens.map(i => nomeDe(i.usuario, nomes)))]; return p.length > 1 ? p.slice(0, -1).join(', ') + ' e ' + p[p.length - 1] : p[0]; };

function montarHtml(itens, inicio, nomes) {
  nomes = nomes || {};
  const brl = v => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const quem = u => nomeDe(u, nomes);
  const VERM = '#c62828', VERDE = '#0a7d3c';
  const td = 'padding:7px;border-bottom:1px solid #eee';
  const th = 'padding:7px;text-align:left';
  const secoes = ['produção', 'homologação'].map(amb => {
    const linhas = [];
    itens.filter(i => (i.ambiente || 'produção') === amb).forEach(i => i.ops.forEach(o => linhas.push({ ...o, usuario: i.usuario, quando: i.quando })));
    if (!linhas.length) return '';
    linhas.sort((a, b) => String(a.quando).localeCompare(String(b.quando)));
    const soma = (t, a) => linhas.filter(o => o.tipo === t && o.acao === a).reduce((s, o) => s + Number(o.valor || 0), 0);
    const tr = linhas.map(o => {
      const cor = o.tipo === 'compra' ? VERM : VERDE;
      const ant = o.anterior != null ? `<div style="font-size:11px;color:#777">antes: ${brl(o.anterior)}</div>` : '';
      return `<tr>
        <td style="${td};white-space:nowrap;font-size:12px;color:#555">${fmt(o.quando)}</td>
        <td style="${td};white-space:nowrap;font-weight:bold">${esc(quem(o.usuario))}</td>
        <td style="${td}">${esc(o.acao)}</td>
        <td style="${td};color:${cor};font-weight:bold">${o.tipo === 'compra' ? 'Compra' : 'Baixa'}</td>
        <td style="${td}">${esc(o.desc)}${o.anexo ? ' 📎' : ''}</td>
        <td style="${td};text-align:right;white-space:nowrap;color:${cor};font-weight:bold;font-size:14px">${brl(o.valor)}${ant}</td></tr>`;
    }).join('');
    const resumo = [['Compras incluídas', soma('compra', 'Inclusão'), VERM], ['Baixas incluídas', soma('baixa', 'Inclusão'), VERDE],
      ['Compras excluídas', soma('compra', 'Exclusão'), VERM], ['Baixas excluídas', soma('baixa', 'Exclusão'), VERDE]]
      .filter(r => r[1]).map(r => `<tr><td style="padding:3px 10px">${r[0]}</td><td style="padding:3px 0;text-align:right;font-weight:bold;color:${r[2]}">${brl(r[1])}</td></tr>`).join('');
    return `${amb === 'homologação' ? '<div style="background:#fbbf24;color:#000;padding:6px 10px;font-weight:bold;border-radius:4px;margin-top:18px">HOMOLOGAÇÃO – ambiente de testes</div>' : '<h3 style="margin:18px 0 6px">Produção</h3>'}
      <table style="border-collapse:collapse;width:100%;font-size:13px;margin-top:6px">
        <thead><tr style="background:#f3f0fa"><th style="${th}">Quando</th><th style="${th}">Quem</th><th style="${th}">Operação</th><th style="${th}">Tipo</th><th style="${th}">Descrição</th><th style="padding:7px;text-align:right">Valor</th></tr></thead>
        <tbody>${tr}</tbody></table>
      ${resumo ? `<table style="border-collapse:collapse;font-size:13px;margin:10px 0 0 auto">${resumo}</table>` : ''}`;
  }).join('');
  const porPessoa = {};
  itens.forEach(i => i.ops.forEach(o => { const p = porPessoa[quem(i.usuario)] = porPessoa[quem(i.usuario)] || { compra: 0, baixa: 0, n: 0 }; p.n++; if (o.acao !== 'Exclusão') p[o.tipo] += Number(o.valor || 0); }));
  const tabPessoas = Object.entries(porPessoa).map(([n, p]) => `<tr><td style="padding:4px 12px 4px 0;font-weight:bold">${esc(n)}</td><td style="padding:4px 12px">${p.n} ${p.n > 1 ? 'operações' : 'operação'}</td><td style="padding:4px 12px;color:${VERM}">compras ${brl(p.compra)}</td><td style="padding:4px 0;color:${VERDE}">baixas ${brl(p.baixa)}</td></tr>`).join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:820px">
    <h2 style="margin:0 0 4px">CPC – Controle de Pagamentos com Cartão</h2>
    <div style="font-size:15px;margin:6px 0 2px">Alterações feitas por <b>${esc(pessoas(itens, nomes))}</b></div>
    <div style="color:#555;font-size:13px">Período: ${fmt(inicio)} a ${fmt(new Date())}.</div>
    <table style="border-collapse:collapse;font-size:13px;margin-top:10px">${tabPessoas}</table>
    <div style="font-size:11px;color:#777">Valores incluídos ou alterados por pessoa (exclusões não somam).</div>
    ${secoes}
    <div style="font-size:11px;color:#777;margin-top:14px">Compras em <span style="color:${VERM};font-weight:bold">vermelho</span>, baixas em <span style="color:${VERDE};font-weight:bold">verde</span>. Detalhes no menu Histórico do CPC.</div>
  </div>`;
}

const fmt = d => Utilities.formatDate(new Date(d || Date.now()), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
function resposta(t) { return ContentService.createTextOutput(t); }

// Lê o cadastro de usuários no Firestore com a conta dona do script (dona do projeto Firebase):
// destinatários (ativos com "Recebe e-mail") e nomes, para mostrar quem fez cada operação
function cadastro() {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents/data/main/usuarios?pageSize=300`;
    const r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error(r.getContentText());
    const docs = JSON.parse(r.getContentText()).documents || [];
    const f = (d, k) => d.fields && d.fields[k];
    const nomes = {}, lista = [];
    docs.forEach(d => {
      const email = decodeURIComponent(d.name.split('/').pop()).toLowerCase();
      if (f(d, 'nome') && f(d, 'nome').stringValue) nomes[email] = f(d, 'nome').stringValue;
      if (f(d, 'ativo') && f(d, 'ativo').booleanValue && f(d, 'recebeEmail') && f(d, 'recebeEmail').booleanValue) lista.push(email);
    });
    return { destinatarios: lista.length ? lista : DESTINATARIOS, nomes, lidos: docs.length };
  } catch (err) { console.warn('Usando DESTINATARIOS: ' + err); return { destinatarios: DESTINATARIOS, nomes: {}, lidos: 0 }; }
}
function destinatarios() { return cadastro().destinatarios; }

/** Rode pelo editor para autorizar sem enviar e-mail: mostra no registro quem recebe os resumos. */
function conferirDestinatarios() {
  const c = cadastro();
  console.log(`Usuários lidos: ${c.lidos}. Destinatários: ${c.destinatarios.join(', ')}. Nomes: ${JSON.stringify(c.nomes)}`);
}

/** Simulação: envia SÓ para kovags@gmail.com um resumo de exemplo, sem mexer na fila nem nos gatilhos. */
function simularParaMim() {
  const agora = Date.now(), h = n => new Date(agora - n * 3600 * 1000).toISOString();
  const itens = [
    { ambiente: 'produção', usuario: 'kovags@gmail.com', quando: h(5.8), ops: [
      { acao: 'Inclusão', tipo: 'compra', desc: 'Supermercado Exemplo (25/11/2026) em 1x', valor: 412.37, anexo: true } ] },
    { ambiente: 'produção', usuario: 'kelianeserra@gmail.com', quando: h(4.2), ops: [
      { acao: 'Inclusão', tipo: 'compra', desc: 'Loja Exemplo (24/11/2026) em 3x', valor: 899.90 },
      { acao: 'Alteração', tipo: 'compra', desc: 'Farmácia Exemplo (22/11/2026) em 1x', valor: 156.40, anterior: 165.40 } ] },
    { ambiente: 'produção', usuario: 'kovags@gmail.com', quando: h(1.5), ops: [
      { acao: 'Inclusão', tipo: 'baixa', desc: 'Fatura Novembro/2026, pago em 25/11/2026', valor: 3250, anexo: true } ] },
    { ambiente: 'produção', usuario: 'kelianeserra@gmail.com', quando: h(0.4), ops: [
      { acao: 'Exclusão', tipo: 'compra', desc: 'Compra duplicada (21/11/2026) em 1x', valor: 59.90 } ] } ];
  const nomes = cadastro().nomes;
  MailApp.sendEmail({ to: 'kovags@gmail.com', subject: '[SIMULAÇÃO] ' + assunto(itens, h(6), nomes),
    htmlBody: '<div style="background:#e3f2fd;padding:8px 12px;border-radius:4px;font-family:Arial,Helvetica,sans-serif;margin-bottom:12px"><b>Simulação</b>: dados fictícios, enviada só para kovags@gmail.com. Nada foi gravado no CPC.</div>' + montarHtml(itens, h(6), nomes),
    name: 'CPC – Controle de Pagamentos' });
  console.log('Simulação enviada para kovags@gmail.com');
}
