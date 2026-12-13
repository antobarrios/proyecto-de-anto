import './style.css';
import { availability } from './lib.js';
import { installedWallets, connectWallet, listAgreements, createAgreement, act, scriptAddress, hasBackend } from './chain.js';

const app = document.getElementById('app');
const st = { wallet: null, address: '', pkh: '', wallets: [], agreements: [], loading: false, msgs: [], busy: false, form: { team: '', ada: '5', review: '3', final: '6' }, teamInputs: {} };
const EXPLORER = 'https://preprod.cardanoscan.io/transaction/';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const short = (s) => (s.length > 24 ? s.slice(0, 14) + '…' + s.slice(-8) : s);
const fmt = (ms) => new Date(ms).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium' });
const ada = (l) => (l / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 6 });

const NAMES = { approve: 'Aprobar', object: 'Objetar', claim: 'Cobrar por silencio', recover: 'Recuperar' };
const SIGN = { approve: 'Firma el cliente', object: 'Firma el cliente', claim: 'Firma el equipo', recover: 'Firma el cliente' };

function say(text, kind = 'ok', link) { st.msgs.unshift({ text, kind, link, t: Date.now() }); st.msgs = st.msgs.slice(0, 8); }
const roleOf = (a) => (st.pkh && st.pkh === a.datum.client ? 'cliente' : st.pkh && st.pkh === a.datum.team ? 'equipo' : 'observador');

function zoneHtml(a, now) {
  const { reviewDeadline: r, finalDeadline: f } = a.datum;
  const cur = now <= r ? 0 : now < f ? 1 : 2;
  const cls = ['zA', 'zB', 'zC'];
  const txt = ['Revisión del cliente', 'El equipo puede cobrar', 'Cliente recupera'];
  return `<div class="zones">${txt.map((t, i) => `<div class="${cls[i]}${cur === i ? ' on' : ''}">${t}</div>`).join('')}</div>`;
}

function agreementHtml(a) {
  const now = Date.now();
  const role = roleOf(a);
  const needTeamInput = !(a.meta && a.meta.teamAddr);
  const acts = ['approve', 'object', 'claim', 'recover']
    .map((k) => {
      const av = role === 'observador' ? { ok: false, why: 'No sos parte de este acuerdo.' } : availability(k, { role, now, datum: a.datum });
      return `<button class="act" data-act="${k}" data-ref="${esc(a.ref)}" ${av.ok && !st.busy ? '' : 'disabled'}><strong>${NAMES[k]}</strong><span class="why">${SIGN[k]} · ${esc(av.why)}</span></button>`;
    })
    .join('');
  return `<article class="card agr">
    <div class="agr-head"><span class="big">${ada(a.lovelace)} ADA</span><span class="status">Tu rol: ${role}</span></div>
    <div class="addr">Acuerdo ${esc(short(a.ref))}</div>
    ${zoneHtml(a, now)}
    <div class="note">Revisión hasta ${fmt(a.datum.reviewDeadline)} · Plazo final ${fmt(a.datum.finalDeadline)}</div>
    ${role === 'cliente' && needTeamInput ? `<label>Dirección del equipo (para aprobar)<input data-team="${esc(a.ref)}" value="${esc(st.teamInputs[a.ref] || '')}" placeholder="addr_test1…" /></label>` : ''}
    <div class="acts">${acts}</div>
  </article>`;
}

function listHtml() {
  return st.agreements.length ? st.agreements.map(agreementHtml).join('') : '<div class="card note">Todavía no hay acuerdos en el contrato.</div>';
}

function render() {
  const wl = st.wallets.map((w) => `<button class="btn ghost" data-wallet="${esc(w.id)}">${esc(w.name)}</button>`).join('');
  app.innerHTML = `<div class="wrap">
    <header class="top">
      <span class="badge">Preprod · Cardano DevX Hackathon 2026</span>
      <h1>HILVANA</h1>
      <p class="sub">El pago que se sujeta con hilván hasta que el trabajo está cosido.</p>
    </header>
    ${hasBackend ? '' : '<div class="card msg err">Falta configurar frontend/.env con VITE_BLOCKFROST_URL (ver .env.example).</div>'}
    <section class="card">
      <h2>Billetera</h2>
      ${st.wallet
        ? `<p class="addr">Conectada: ${esc(short(st.address))}</p>`
        : `<p class="note" style="margin-top:8px">Conectá una billetera Cardano en red Preprod.</p><div class="row">${wl || '<span class="note">No encontré billeteras instaladas (Lace, Eternl, Nami, Vespr…).</span>'}</div>`}
    </section>
    <section class="card">
      <h2>Crear acuerdo</h2>
      <p class="note">Modo demo: los plazos se cuentan en minutos. En producción serían días.</p>
      <form id="create" class="form">
        <label class="full">Dirección del equipo (Preprod)<input name="team" value="${esc(st.form.team)}" placeholder="addr_test1…" required /></label>
        <label>Monto (ADA)<input name="ada" type="number" min="2" step="1" value="${esc(st.form.ada)}" required /></label>
        <label>Revisión del cliente (min)<input name="review" type="number" min="1" step="1" value="${esc(st.form.review)}" required /></label>
        <label>Plazo final (min)<input name="final" type="number" min="2" step="1" value="${esc(st.form.final)}" required /></label>
        <div class="full"><button class="btn" type="submit" ${st.wallet && !st.busy ? '' : 'disabled'}>Bloquear fondos en el contrato</button></div>
      </form>
    </section>
    <section class="row" style="justify-content:space-between"><h2>Acuerdos</h2><button class="btn ghost" id="refresh" ${st.loading ? 'disabled' : ''}>${st.loading ? 'Cargando…' : 'Actualizar'}</button></section>
    <div id="list" class="wrap">${listHtml()}</div>
    <section class="card">
      <h2>Novedades</h2>
      ${st.msgs.length ? st.msgs.map((m) => `<p class="msg ${m.kind === 'err' ? 'err' : ''}">${esc(m.text)}${m.link ? ` · <a href="${EXPLORER}${esc(m.link)}" target="_blank" rel="noopener">ver transacción</a>` : ''}</p>`).join('') : '<p class="note">Acá vas a ver el resultado de cada operación.</p>'}
    </section>
    <p class="note">Contrato HILVANA en Preprod:<br><span class="addr">${esc(scriptAddress)}</span></p>
  </div>`;
}

async function refresh() {
  st.loading = true; render();
  try { st.agreements = await listAgreements(); } catch (e) { say(String(e.message || e), 'err'); }
  st.loading = false; render();
}

async function run(label, fn) {
  st.busy = true; render();
  try {
    const hash = await fn();
    say(label + ' enviada. Puede tardar unos segundos en confirmarse.', 'ok', hash);
    setTimeout(refresh, 20000);
  } catch (e) { say(String((e && e.message) || e), 'err'); }
  st.busy = false; render();
}

app.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.dataset.wallet) {
    try { Object.assign(st, await connectWallet(t.dataset.wallet)); say('Billetera conectada.'); await refresh(); } catch (e) { say(String(e.message || e), 'err'); render(); }
  } else if (t.id === 'refresh') {
    refresh();
  } else if (t.dataset.act) {
    const a = st.agreements.find((x) => x.ref === t.dataset.ref);
    const input = app.querySelector(`[data-team="${CSS.escape(t.dataset.ref)}"]`);
    if (a) run(NAMES[t.dataset.act], () => act(st.wallet, a, t.dataset.act, input ? input.value : ''));
  }
});

app.addEventListener('submit', (ev) => {
  if (ev.target.id !== 'create') return;
  ev.preventDefault();
  const f = new FormData(ev.target);
  run('Creación', () => createAgreement(st.wallet, {
    teamAddr: String(f.get('team')), ada: Number(f.get('ada')), reviewMin: Number(f.get('review')), finalMin: Number(f.get('final')),
  }));
});

app.addEventListener('input', (ev) => {
  const t = ev.target;
  if (t.dataset && t.dataset.team) st.teamInputs[t.dataset.team] = t.value;
  else if (t.closest && t.closest('#create') && t.name) st.form[t.name] = t.value;
});

// Los botones se habilitan solos al avanzar el reloj (solo se redibuja la lista de acuerdos)
setInterval(() => {
  const list = document.getElementById('list');
  const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
  if (list && !st.busy && !typing) list.innerHTML = listHtml();
}, 5000);

(async () => {
  try { st.wallets = await installedWallets(); } catch {}
  render();
  if (hasBackend) refresh();
})();
