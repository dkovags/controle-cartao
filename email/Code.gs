/**
 * CPC – resumo por e-mail das compras e baixas (inclusões, alterações e exclusões).
 *
 * O app envia cada gravação para cá (doPost). A janela de 6 horas é ÚNICA, de todos os
 * usuários juntos: a primeira operação, de quem quer que seja, abre a janela (gatilho de
 * tempo); tudo o que for feito nesse intervalo entra na fila e, ao fim, sai num único resumo,
 * com o responsável por cada operação.
 *
 * Produção: vai para os usuários ativos marcados com "Recebe e-mail" no menu Usuários do CPC.
 * Homologação: vai SÓ para o administrador (ADMIN), num e-mail separado.
 * Instalação em email/LEIA-ME.md.
 */
const PROJETO = 'cartao-491a2';
const ADMIN = 'kovags@gmail.com';              // recebe a homologação e é o destinatário de reserva
const TOKEN = 'cpc-7f3a9c2e';                  // deve ser igual a EMAIL_TOKEN no app
const JANELA_HORAS = 6;
const PREFIXO = 'op_';                         // itens da fila em Propriedades do script
const CHAVE_JANELA = 'janela';
const URL_CPC = 'https://cpc.kovags.com/';
const REMETENTE = 'CPC – Controle de Pagamentos com Cartão';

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
      const inicio = jan ? jan.inicio : itens[0].quando, fim = new Date().toISOString();
      const ehHml = i => i.ambiente === 'homologação';
      const prod = itens.filter(i => !ehHml(i)), hml = itens.filter(ehHml);
      if (prod.length) enviarResumo(cad.destinatarios, prod, inicio, fim, cad.nomes, {});
      if (hml.length) enviarResumo([ADMIN], hml, inicio, fim, cad.nomes, { homologacao: true });
    }
    chaves.forEach(k => props.deleteProperty(k));   // só limpa depois de enviar
    // limpa a janela e os gatilhos de envio (inclusive os da antiga janela por usuário)
    Object.keys(all).filter(k => k === CHAVE_JANELA || k.startsWith('janela_')).forEach(k => props.deleteProperty(k));
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'enviarLote').forEach(t => ScriptApp.deleteTrigger(t));
  } finally { lock.releaseLock(); }
}

function enviarResumo(para, itens, inicio, fim, nomes, opc) {
  const n = itens.reduce((s, i) => s + i.ops.length, 0);
  const prefixo = (opc.simulacao ? '[Simulação] ' : '') + (opc.homologacao ? '[Homologação] ' : '');
  MailApp.sendEmail({
    to: para.join(','),
    subject: `${prefixo}CPC – Resumo de movimentações: ${n} ${n > 1 ? 'operações' : 'operação'} (${fmt(inicio)} a ${fmtHora(fim)})`,
    htmlBody: montarHtml(itens, inicio, fim, nomes, opc),
    name: REMETENTE
  });
}

const nomeDe = (u, nomes) => (nomes || {})[String(u || '').toLowerCase()] || u || 'Não identificado';
const lista = p => p.length > 1 ? p.slice(0, -1).join(', ') + ' e ' + p[p.length - 1] : (p[0] || '');

function montarHtml(itens, inicio, fim, nomes, opc) {
  opc = opc || {};
  const brl = v => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const quem = u => nomeDe(u, nomes);
  // paleta discreta
  const TX = '#1f2937', TX2 = '#6b7280', BORDA = '#e5e7eb', FUNDO = '#f3f4f6', TOPO = '#1e293b';
  const COR = { compra: '#b91c1c', baixa: '#047857' };
  const FUNDO_TIPO = { compra: '#fef2f2', baixa: '#ecfdf5' };
  const fonte = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  const linhas = [];
  itens.forEach(i => i.ops.forEach(o => linhas.push({ ...o, usuario: i.usuario, quando: i.quando })));
  linhas.sort((a, b) => String(a.quando).localeCompare(String(b.quando)));

  // resumo por responsável
  const porPessoa = {};
  linhas.forEach(o => {
    const p = porPessoa[quem(o.usuario)] = porPessoa[quem(o.usuario)] || { n: 0, compra: 0, baixa: 0 };
    p.n++; if (o.acao !== 'Exclusão') p[o.tipo] += Number(o.valor || 0);
  });
  const soma = (t, a) => linhas.filter(o => o.tipo === t && o.acao === a).reduce((s, o) => s + Number(o.valor || 0), 0);

  const th = (t, dir) => `<th style="padding:10px 12px;text-align:${dir || 'left'};font-size:11px;font-weight:600;color:${TX2};text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid ${BORDA}">${t}</th>`;
  const td = (c, est) => `<td style="padding:10px 12px;border-bottom:1px solid ${BORDA};font-size:13px;color:${TX};vertical-align:top;${est || ''}">${c}</td>`;

  const tabPessoas = Object.entries(porPessoa).map(([n, p]) =>
    `<tr>${td(`<strong>${esc(n)}</strong>`)}${td(p.n, 'text-align:center')}${td(brl(p.compra), 'text-align:right;white-space:nowrap')}${td(brl(p.baixa), 'text-align:right;white-space:nowrap')}</tr>`).join('');

  const totais = [['Compras incluídas', soma('compra', 'Inclusão')], ['Compras excluídas', soma('compra', 'Exclusão')],
    ['Baixas incluídas', soma('baixa', 'Inclusão')], ['Baixas excluídas', soma('baixa', 'Exclusão')]].filter(t => t[1]);
  const tabTotais = totais.map(t => `<tr><td style="padding:4px 0;font-size:13px;color:${TX2}">${t[0]}</td><td style="padding:4px 0 4px 24px;font-size:13px;color:${TX};text-align:right;white-space:nowrap"><strong>${brl(t[1])}</strong></td></tr>`).join('');

  const tabDetalhe = linhas.map(o => {
    const tipo = `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:600;color:${COR[o.tipo]};background:${FUNDO_TIPO[o.tipo]}">${o.tipo === 'compra' ? 'Compra' : 'Baixa'}</span>`;
    const extras = [o.anterior != null ? `Valor anterior: ${brl(o.anterior)}` : '', o.anexo ? 'Comprovante anexado' : ''].filter(Boolean)
      .map(x => `<div style="font-size:11px;color:${TX2};margin-top:3px;white-space:nowrap">${x}</div>`).join('');
    return `<tr>${td(fmtDia(o.quando) + `<div style="font-size:11px">${fmtHora(o.quando)}</div>`, `white-space:nowrap;color:${TX2}`)}${td(esc(quem(o.usuario)), 'white-space:nowrap')}${td(esc(o.acao))}${td(tipo)}${td(esc(o.desc) + extras)}${td(brl(o.valor), `text-align:right;white-space:nowrap;font-weight:600;color:${COR[o.tipo]}`)}</tr>`;
  }).join('');

  const aviso = opc.simulacao
    ? `<tr><td style="padding:12px 32px;background:#eff6ff;border-bottom:1px solid #bfdbfe;font-size:12px;color:#1e40af">Simulação com dados fictícios, enviada somente para ${esc(ADMIN)}. Nenhuma informação foi gravada no CPC.</td></tr>`
    : opc.homologacao
      ? `<tr><td style="padding:12px 32px;background:#fffbeb;border-bottom:1px solid #fde68a;font-size:12px;color:#92400e">Ambiente de homologação (testes). Este resumo é enviado somente para ${esc(ADMIN)}.</td></tr>`
      : '';
  const n = linhas.length;
  const secao = t => `<div style="font-size:12px;font-weight:600;color:${TX2};text-transform:uppercase;letter-spacing:.06em;margin:28px 0 10px">${t}</div>`;

  return `<div style="background:${FUNDO};padding:24px 12px;${fonte}">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:720px;margin:0 auto;background:#ffffff;border:1px solid ${BORDA};border-radius:8px;border-collapse:separate;overflow:hidden">
  <tr><td style="background:${TOPO};padding:22px 32px">
    <div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#cbd5e1">CPC – Controle de Pagamentos com Cartão</div>
    <div style="font-size:20px;font-weight:600;color:#ffffff;margin-top:6px">Resumo de movimentações</div>
  </td></tr>
  ${aviso}
  <tr><td style="padding:24px 32px 8px">
    <p style="margin:0 0 6px;font-size:14px;color:${TX}">Foram registradas <strong>${n} ${n > 1 ? 'operações' : 'operação'}</strong> no período de <strong>${fmt(inicio)}</strong> a <strong>${fmt(fim)}</strong>, realizadas por ${esc(lista(Object.keys(porPessoa)))}.</p>

    ${secao('Por responsável')}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;border:1px solid ${BORDA}">
      <tr style="background:#f9fafb">${th('Responsável')}${th('Operações', 'center')}${th('Compras', 'right')}${th('Baixas', 'right')}</tr>
      ${tabPessoas}
    </table>
    <div style="font-size:11px;color:${TX2};margin-top:6px">Valores de inclusões e alterações; exclusões não entram na soma.</div>

    ${tabTotais ? `${secao('Totais do período')}<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${tabTotais}</table>` : ''}

    ${secao('Detalhamento')}
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;border:1px solid ${BORDA}">
      <tr style="background:#f9fafb">${th('Data')}${th('Responsável')}${th('Operação')}${th('Tipo')}${th('Descrição')}${th('Valor', 'right')}</tr>
      ${tabDetalhe}
    </table>
  </td></tr>
  <tr><td style="padding:20px 32px 26px">
    <a href="${URL_CPC}${opc.homologacao ? 'homolog/' : ''}" style="display:inline-block;background:${TOPO};color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 18px;border-radius:6px">Abrir o CPC</a>
  </td></tr>
  <tr><td style="padding:16px 32px;border-top:1px solid ${BORDA};background:#f9fafb;font-size:11px;line-height:1.5;color:${TX2}">
    Mensagem automática do CPC. O resumo reúne as operações registradas nas ${JANELA_HORAS} horas seguintes à primeira alteração do período. O histórico completo de cada registro está disponível no menu Histórico do sistema.
  </td></tr>
</table>
</div>`;
}

const fmt = d => Utilities.formatDate(new Date(d || Date.now()), 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
const fmtDia = d => Utilities.formatDate(new Date(d || Date.now()), 'America/Sao_Paulo', 'dd/MM/yyyy');
const fmtHora = d => Utilities.formatDate(new Date(d || Date.now()), 'America/Sao_Paulo', 'HH:mm');
function resposta(t) { return ContentService.createTextOutput(t); }

// Lê o cadastro de usuários no Firestore com a conta dona do script (dona do projeto Firebase):
// destinatários (ativos com "Recebe e-mail") e nomes, para mostrar o responsável por cada operação
function cadastro() {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents/data/main/usuarios?pageSize=300`;
    const r = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error(r.getContentText());
    const docs = JSON.parse(r.getContentText()).documents || [];
    const f = (d, k) => d.fields && d.fields[k];
    const nomes = {}, para = [];
    docs.forEach(d => {
      const email = decodeURIComponent(d.name.split('/').pop()).toLowerCase();
      if (f(d, 'nome') && f(d, 'nome').stringValue) nomes[email] = f(d, 'nome').stringValue;
      if (f(d, 'ativo') && f(d, 'ativo').booleanValue && f(d, 'recebeEmail') && f(d, 'recebeEmail').booleanValue) para.push(email);
    });
    return { destinatarios: para.length ? para : [ADMIN], nomes, lidos: docs.length };
  } catch (err) { console.warn('Usando só o ADMIN: ' + err); return { destinatarios: [ADMIN], nomes: {}, lidos: 0 }; }
}

/** Rode pelo editor para autorizar sem enviar e-mail: mostra no registro quem recebe os resumos. */
function conferirDestinatarios() {
  const c = cadastro();
  console.log(`Usuários lidos: ${c.lidos}. Produção: ${c.destinatarios.join(', ')}. Homologação: ${ADMIN}. Nomes: ${JSON.stringify(c.nomes)}`);
}

/** Simulação: envia SÓ para o ADMIN um resumo de exemplo, sem mexer na fila nem nos gatilhos. */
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
  enviarResumo([ADMIN], itens, h(6), new Date().toISOString(), cadastro().nomes, { simulacao: true });
  console.log('Simulação enviada para ' + ADMIN);
}
