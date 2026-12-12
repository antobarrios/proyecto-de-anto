//// HILVANA: pago por entrega con garantia entre un cliente y un equipo.
//// El dinero queda bloqueado. Reglas por tiempo (rango de validez de la tx).

use aiken/collection/list
use aiken/crypto.{VerificationKeyHash}
use aiken/interval.{Finite, Interval}
use cardano/address.{VerificationKey}
use cardano/assets
use cardano/transaction.{
  Input, NoDatum, Output, OutputReference, Transaction, placeholder,
}

/// Datos del acuerdo guardados junto con el dinero.
pub type Datum {
  client: VerificationKeyHash,
  team: VerificationKeyHash,
  amount: Int,
  review_deadline: Int,
  final_deadline: Int,
}

pub type Action {
  Approve
  Object
  ClaimBySilence
  Recover
}

validator hilvana {
  spend(
    datum: Option<Datum>,
    redeemer: Action,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(d) = datum
    expect Some(own_input) =
      list.find(tx.inputs, fn(i) { i.output_reference == own_ref })
    let own_cred = own_input.output.address.payment_credential
    let locked = assets.lovelace_of(own_input.output.value)
    expect locked >= d.amount 

    // Evita la "doble satisfaccion": solo un deposito de HILVANA por tx.
    let only_one =
      list.length(
        list.filter(
          tx.inputs,
          fn(i) { i.output.address.payment_credential == own_cred },
        ),
      ) == 1
    when redeemer is {
      Approve ->
        and {
          only_one,
          signed_by(tx, d.client),
          pays_to(tx, d.team, d.amount),
        }
      Object ->
        and {
          only_one,
          signed_by(tx, d.client),
          ends_by(tx.validity_range, d.review_deadline),
          pays_to(tx, d.client, d.amount),
        }
      ClaimBySilence ->
        and {
          only_one,
          signed_by(tx, d.team),
          starts_after(tx.validity_range, d.review_deadline),
          ends_by(tx.validity_range, d.final_deadline),
          pays_to(tx, d.team, d.amount),
        }
      Recover ->
        and {
          only_one,
          signed_by(tx, d.client),
          starts_after(tx.validity_range, d.final_deadline),
          pays_to(tx, d.client, d.amount),
        }
    }
  }

  else(_) {
    fail
  }
}

fn signed_by(tx: Transaction, pkh: VerificationKeyHash) -> Bool {
  list.has(tx.extra_signatories, pkh)
}

fn pays_to(tx: Transaction, pkh: VerificationKeyHash, amount: Int) -> Bool {
  list.any(
    tx.outputs,
    fn(o) {
      o.address.payment_credential == VerificationKey(pkh) && assets.lovelace_of(
        o.value,
      ) >= amount
    },
  )
}

/// La tx es valida solo hasta `t` como maximo.
fn ends_by(range: Interval, t: Int) -> Bool {
  when range.upper_bound.bound_type is {
    Finite(u) -> u <= t
    _ -> False
  }
}

/// La tx es valida solo desde `t` en adelante.
fn starts_after(range: Interval, t: Int) -> Bool {
  when range.lower_bound.bound_type is {
    Finite(l) -> l >= t
    _ -> False
  }
}

// ------------------------------- TESTS -------------------------------

const client_pkh: ByteArray = #"c1c1c1c1"

const team_pkh: ByteArray = #"7e7e7e7e"

const other_pkh: ByteArray = #"0a0a0a0a"

const script_hash: ByteArray = #"5c5c5c5c"

fn own_ref() -> OutputReference {
  OutputReference { transaction_id: #"00", output_index: 0 }
}

fn script_input() -> Input {
  Input {
    output_reference: own_ref(),
    output: Output {
      address: address.from_script(script_hash),
      value: assets.from_lovelace(1000),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn pay(pkh: ByteArray, n: Int) -> Output {
  Output {
    address: address.from_verification_key(pkh),
    value: assets.from_lovelace(n),
    datum: NoDatum,
    reference_script: None,
  }
}

fn base_datum() -> Datum {
  Datum {
    client: client_pkh,
    team: team_pkh,
    amount: 1000,
    review_deadline: 1000,
    final_deadline: 2000,
  }
}

fn make_tx(
  signer: ByteArray,
  outputs: List<Output>,
  range: Interval,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [script_input()],
    outputs: outputs,
    extra_signatories: [signer],
    validity_range: range,
  }
}

test approve_ok() {
  let tx = make_tx(client_pkh, [pay(team_pkh, 1000)], interval.everything)
  hilvana.spend(Some(base_datum()), Approve, own_ref(), tx)
}

test approve_fail_without_client_signature() fail {
  let tx = make_tx(other_pkh, [pay(team_pkh, 1000)], interval.everything)
  hilvana.spend(Some(base_datum()), Approve, own_ref(), tx)
}

test approve_fail_pays_less() fail {
  let tx = make_tx(client_pkh, [pay(team_pkh, 999)], interval.everything)
  hilvana.spend(Some(base_datum()), Approve, own_ref(), tx)
}

test approve_fail_pays_wrong_address() fail {
  let tx = make_tx(client_pkh, [pay(other_pkh, 1000)], interval.everything)
  hilvana.spend(Some(base_datum()), Approve, own_ref(), tx)
}

test object_ok_before_review_deadline() {
  let tx = make_tx(client_pkh, [pay(client_pkh, 1000)], interval.between(0, 900))
  hilvana.spend(Some(base_datum()), Object, own_ref(), tx)
}

test object_fail_after_review_deadline() fail {
  let tx =
    make_tx(client_pkh, [pay(client_pkh, 1000)], interval.between(900, 1100))
  hilvana.spend(Some(base_datum()), Object, own_ref(), tx)
}

test claim_ok_after_silence() {
  let tx = make_tx(team_pkh, [pay(team_pkh, 1000)], interval.between(1001, 1500))
  hilvana.spend(Some(base_datum()), ClaimBySilence, own_ref(), tx)
}

test claim_fail_too_early() fail {
  let tx = make_tx(team_pkh, [pay(team_pkh, 1000)], interval.between(500, 1500))
  hilvana.spend(Some(base_datum()), ClaimBySilence, own_ref(), tx)
}

test claim_fail_after_final_deadline() fail {
  let tx = make_tx(team_pkh, [pay(team_pkh, 1000)], interval.between(1500, 2500))
  hilvana.spend(Some(base_datum()), ClaimBySilence, own_ref(), tx)
}

test recover_ok_after_final_deadline() {
  let tx = make_tx(client_pkh, [pay(client_pkh, 1000)], interval.after(2001))
  hilvana.spend(Some(base_datum()), Recover, own_ref(), tx)
}

test recover_fail_too_early() fail {
  let tx = make_tx(client_pkh, [pay(client_pkh, 1000)], interval.after(1500))
  hilvana.spend(Some(base_datum()), Recover, own_ref(), tx)
}

test fail_two_hilvana_inputs_in_one_tx() fail {
  let second =
    Input {
      output_reference: OutputReference { transaction_id: #"01", output_index: 0 },
      output: Output {
        address: address.from_script(script_hash),
        value: assets.from_lovelace(1000),
        datum: NoDatum,
        reference_script: None,
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [script_input(), second],
      outputs: [pay(team_pkh, 1000)],
      extra_signatories: [client_pkh],
    }
  hilvana.spend(Some(base_datum()), Approve, own_ref(), tx)
}
