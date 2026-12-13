// Todo lo que toca la blockchain: billetera, consulta de acuerdos y transacciones.
import {
  BrowserWallet,
  MeshTxBuilder,
  deserializeAddress,
  serializePlutusScript,
  applyParamsToScript,
} from '@meshsdk/core';
import blueprint from './blueprint.json';
import { parseDatum, slotFloor, slotCeil } from './lib.js';

const BF = (import.meta.env.VITE_BLOCKFROST_URL || '').replace(/\/$/, '');
const ADA = 1_000_000;
const WINDOW = 15 * 60 * 1000; // validez máxima de cada transacción
const EX_UNITS = { mem: 1_000_000, steps: 700_000_000 };
const ACTION_INDEX = { approve: 0, object: 1, claim: 2, recover: 3 };

// Validador HILVANA (el handler "spend") dentro del blueprint
const entry =
  blueprint.validators.find((v) => v.title.includes('hilvana') && v.title.endsWith('.spend')) ||
  blueprint.validators.find((v) => v.title.includes('hilvana'));
if (!entry) throw new Error('No encontré el validador HILVANA en el blueprint. Corré "just build".');

export const script = { code: applyParamsToScript(entry.compiledCode, []), version: 'V3' };
export const scriptAddress = serializePlutusScript(script, undefined, 0).address;
export const hasBackend = Boolean(BF);

const metaKey = (ref) => 'hilvana:' + ref;
const saveMeta = (ref, meta) => {
  try { localStorage.setItem(metaKey(ref), JSON.stringify(meta)); } catch {}
};
const loadMeta = (ref) => {
  try { return JSON.parse(localStorage.getItem(metaKey(ref)) || 'null'); } catch { return null; }
};

async function bf(path) {
  if (!BF) throw new Error('Falta VITE_BLOCKFROST_URL en frontend/.env');
  const r = await fetch(BF + path, { headers: { project_id: import.meta.env.VITE_BLOCKFROST_API_KEY || ''} });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('Blockfrost respondió ' + r.status + ' en ' + path);
  return r.json();
}

export async function installedWallets() {
  return BrowserWallet.getInstalledWallets();
}

export async function connectWallet(name) {
  const enable = BrowserWallet.enable || BrowserWallet.enableWallet;
  const wallet = await enable.call(BrowserWallet, name);
  const netId = await wallet.getNetworkId();
  if (netId !== 0) throw new Error('La billetera está en otra red. Cambiala a Preprod (testnet).');
  const change = await wallet.getChangeAddress();
  return { wallet, address: change, pkh: deserializeAddress(change).pubKeyHash };
}

export async function listAgreements() {
  const utxos = await bf(`/addresses/${scriptAddress}/utxos?count=100&order=desc`);
  if (!utxos) return [];
  return utxos
    .filter((u) => u.inline_datum)
    .map((u) => {
      const datum = parseDatum(u.inline_datum);
      const lovelace = Number((u.amount.find((a) => a.unit === 'lovelace') || { quantity: 0 }).quantity);
      const ref = `${u.tx_hash}#${u.output_index}`;
      return { ref, txHash: u.tx_hash, index: u.output_index, amount: u.amount, lovelace, datum, meta: loadMeta(ref) };
    })
    .filter((a) => a.datum);
}

export async function createAgreement(wallet, { teamAddr, ada, reviewMin, finalMin }) {
  const change = await wallet.getChangeAddress();
  const client = deserializeAddress(change).pubKeyHash;
  let team;
  try { team = deserializeAddress(teamAddr.trim()).pubKeyHash; } catch { throw new Error('La dirección del equipo no es válida.'); }
  if (!(ada >= 2)) throw new Error('El monto mínimo es 2 ADA.');
  const now = Date.now();
  const review = Math.ceil((now + reviewMin * 60000) / 1000) * 1000;
  const final = Math.ceil((now + finalMin * 60000) / 1000) * 1000;
  if (!(final > review)) throw new Error('El plazo final tiene que ser mayor que el plazo de revisión.');
  const lovelace = Math.round(ada * ADA);
  const datum = {
    constructor: 0,
    fields: [{ bytes: client }, { bytes: team }, { int: lovelace }, { int: review }, { int: final }],
  };
  const utxos = await wallet.getUtxos();
  const tx = new MeshTxBuilder({});
  const unsigned = await tx
    .txOut(scriptAddress, [{ unit: 'lovelace', quantity: String(lovelace) }])
    .txOutInlineDatumValue(datum, 'JSON')
    .changeAddress(change)
    .selectUtxosFrom(utxos)
    .complete();
  const signed = await wallet.signTx(unsigned);
  const hash = await wallet.submitTx(signed);
  saveMeta(`${hash}#0`, { clientAddr: change, teamAddr: teamAddr.trim() });
  return hash;
}

export async function act(wallet, agreement, action, teamAddrInput) {
  const d = agreement.datum;
  const now = Date.now();
  const change = await wallet.getChangeAddress();
  const me = deserializeAddress(change).pubKeyHash;

  const signerOk = action === 'claim' ? me === d.team : me === d.client;
  if (!signerOk) throw new Error(action === 'claim' ? 'Esta acción la firma el equipo.' : 'Esta acción la firma el cliente.');

  // A quién se le paga: aprobar -> equipo; el resto -> quien firma
  let payTo = change;
  if (action === 'approve') {
    payTo = (agreement.meta && agreement.meta.teamAddr) || (teamAddrInput || '').trim();
    if (!payTo) throw new Error('Pegá la dirección del equipo en el campo de ese acuerdo.');
    let pkh;
    try { pkh = deserializeAddress(payTo).pubKeyHash; } catch { throw new Error('La dirección del equipo no es válida.'); }
    if (pkh !== d.team) throw new Error('Esa dirección no corresponde al equipo de este acuerdo.');
  }

  const collaterals = await wallet.getCollateral();
  const col = collaterals && collaterals[0];
  if (!col) throw new Error('Tu billetera no tiene colateral. Activalo en los ajustes de la billetera y reintentá.');
  const utxos = await wallet.getUtxos();

  const tx = new MeshTxBuilder({});
  tx.spendingPlutusScriptV3()
    .txIn(agreement.txHash, agreement.index, agreement.amount, scriptAddress)
    .txInInlineDatumPresent()
    .txInRedeemerValue({ constructor: ACTION_INDEX[action], fields: [] }, 'JSON', EX_UNITS)
    .txInScript(script.code)
    .txOut(payTo, [{ unit: 'lovelace', quantity: String(agreement.lovelace) }])
    .requiredSignerHash(me)
    .txInCollateral(col.input.txHash, col.input.outputIndex, col.output.amount, col.output.address)
    .changeAddress(change)
    .selectUtxosFrom(utxos);

  if (action === 'object') {
    if (now > d.reviewDeadline) throw new Error('Ya pasó el plazo de revisión.');
    tx.invalidHereafter(slotFloor(Math.min(d.reviewDeadline, now + WINDOW)));
  } else if (action === 'claim') {
    if (now < d.reviewDeadline) throw new Error('Todavía no terminó el plazo de revisión.');
    if (now >= d.finalDeadline) throw new Error('Ya pasó el plazo final.');
    tx.invalidBefore(slotCeil(d.reviewDeadline));
    tx.invalidHereafter(slotFloor(Math.min(d.finalDeadline, now + WINDOW)));
  } else if (action === 'recover') {
    if (now < d.finalDeadline) throw new Error('Todavía no terminó el plazo final.');
    tx.invalidBefore(slotCeil(d.finalDeadline));
  }

  const unsigned = await tx.complete();
  const signed = await wallet.signTx(unsigned, true);
  return wallet.submitTx(signed);
}
