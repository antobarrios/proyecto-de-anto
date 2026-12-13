# HILVANA

**Escrow-style payments with deadlines, on Cardano.** A client locks a payment in a smart contract; a team delivers; the rules (not a platform) decide who gets paid and when. Nobody can hold the funds hostage, and nothing stays locked forever.

*Built solo for the Cardano DevX Hackathon 2026, by Antonella Barrios ([@antobarrios](https://github.com/antobarrios)).*

The name comes from *hilvanar*, the long tacking stitch a tailor uses to hold fabric in place until the real seam is sewn.

---

## The problem

When a client hires a freelancer or a small team they have never met, both sides are exposed:

- The team fears delivering the work and never being paid.
- The client fears paying upfront and receiving nothing.
- Platforms that solve this keep custody of the money, charge fees and can freeze funds.

## How HILVANA works

The client deposits the payment into the HILVANA validator together with an inline datum: the client key, the team key, the amount, and two deadlines (review deadline and final deadline). From then on there are exactly four ways out:

| Action | Who signs | When | Funds go to |
|---|---|---|---|
| **Approve** | Client | Any time | Team |
| **Object** | Client | Until the review deadline | Back to the client |
| **Claim by silence** | Team | After the review deadline and before the final deadline | Team |
| **Recover** | Client | After the final deadline | Back to the client |

Example: a client locks 500 ADA for a website. If the client likes the work, they approve and the team is paid immediately. If not, they object during the review window and get the money back. If the client simply disappears, the team can claim after the review deadline. If the team never claims, the client can recover after the final deadline.

## What is real and what is not

- **Real:** the Aiken validator and its 12 tests; a frontend (Vite + MeshJS) that derives the script address from the compiled blueprint, reads agreements from a Preprod provider, and builds the create / approve / object / claim / recover transactions.
- **Honest status at submission time:** the transaction flow has been implemented but has **not yet been exercised end to end on Preprod with a wallet**, so there are no example transactions yet. The on-chain rules are covered by the unit tests.
- **Not in this version:** multiple milestones per agreement, an arbiter for disputes, reputation, tokens other than ADA, and any fee mechanism. These are listed under *Roadmap*.
- The scaffold example `giftcard.ak` and `helpers.ak` come from the `cardano-init` template and are not part of HILVANA.

## Security model

- **Signatures:** every action requires the signature of the right party.
- **Exact payout:** the contract checks that the funds are paid to the right key and for at least the agreed amount.
- **Time rules:** each action is only valid inside its own time window, enforced through the transaction validity range.
- **Funded agreements only:** the validator requires the locked value to cover the agreed amount.
- **Double satisfaction:** a transaction may spend only one HILVANA input, so a single payment cannot satisfy two agreements.
- **No permanent lock:** after the final deadline the client can always recover the funds.
- **Tests:** 12 on-chain tests cover the happy path and the failure cases of every action (`just test`).

Known limits: the review and final deadlines are fixed at creation, and an agreement created without enough funds cannot be spent (the app always creates fully funded agreements).

## Why this is a business

- **Who uses it:** freelancers, small agencies and the clients who hire them across borders, where trust is the main obstacle.
- **Why Cardano:** funds are locked by public, verifiable rules, with low fees and no custodian.
- **Revenue hypothesis (not implemented):** a small fee per agreement. We have not validated pricing with users yet.

## Deployment (Preprod)

| Item | Value |
|---|---|
| Network | Cardano Preprod |
| HILVANA script address | `addr_test1wqrxk0e4ehl39aeyh6rpqaxngtxhpckyvv7xk96n5mapkgc8xezuj` |
| Script hash | the `hash` field of the `hilvana` spend validator in `blueprint/plutus.json` |
| Minting policy ID | none: the validator does not mint tokens |
| Example transactions | none yet (see *What is real and what is not*) |

The script address is derived from the compiled validator and is shown at the bottom of the frontend.

## Run it

Requirements: [Aiken](https://aiken-lang.org) v1.1.24, Node 22, [just](https://just.systems), Java 21 (for the local devnet).

```bash
just build              # compile validators and bundle the blueprint
just test               # on-chain tests, off-chain tests and devnet integration
                        # (the devnet step needs a machine with enough memory to start Yaci Store)
just frontend           # frontend against Preprod (see Configuration)
```

### Configuration

1. Create a Preprod provider key at [Demeter](https://demeter.run) (Blockfrost port, Preprod).
2. Copy `frontend/.env.example` to `frontend/.env` and set `VITE_BLOCKFROST_URL`. This file is git-ignored.
3. Never commit keys or mnemonics. The shared root `.env` holds only non-secret defaults; see `.env.example`.
4. Run `just frontend` and open the printed address with a CIP-30 wallet set to Preprod.

## Project layout

```
on-chain/    Aiken validators and tests (hilvana.ak is ours)
off-chain/   MeshJS code from the cardano-init template
frontend/    Vite app: wallet connection, create agreements, run the four actions
blueprint/   Generated CIP-57 blueprint
devnet/      Local Yaci DevKit setup from the template
```

## Tools and third-party material

- `cardano-init` project template (scaffold, Justfile, devnet and off-chain structure, `giftcard` example).
- Aiken and `aiken-lang/stdlib` v4.
- MeshJS for building and signing transactions.
- Yaci DevKit for the local devnet.
- Demeter for the Preprod provider.
- Vite for the frontend.

## Roadmap

1. Several milestones per agreement.
2. Optional arbiter role for disputes.
3. Stable-coin payments.
4. A protocol fee and a way to validate pricing with real users.
5. Auditing before any use with real funds. This code has not been audited.