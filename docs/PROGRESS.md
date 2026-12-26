# Progress

_Last updated: 26 December 2026, slice 0._

## Now
The design is approved and merged. Slice 1 is being built on branch `slice-1-bookings`.

## Next
1. Finish slice 1: login and roles, farmers and fields, requests, bookings, Hindi outbox, first "Today" page. Then stop so Ayush can check the direction.
2. Slice 2: planning.

## Slices
| Slice | State |
|---|---|
| 0 Design | Done |
| 1 Requests and bookings | In progress |
| 2 Planning | Not started |
| 3 Job to payment | Not started |
| 4 Tools and upkeep | Not started |
| 5 Owner | Not started |
| Audit, innovation, freeze, video | Not started |

## Facts worth knowing
- Machine: macOS, Node 22, PostgreSQL 17 on port 5432 with `btree_gist` available. The same server holds other projects' databases: only touch `khetflow` and `khetflow_test`.
- The rules marked "tested" in [SCHEMA.md](SCHEMA.md#rules-the-database-itself-enforces) were tried in a throwaway database, since dropped. The drive-time trigger must lock the machine or operator row first; without the lock it fails.
- On a phone over plain `http://`, browsers switch off some features. The tested list is in [ARCHITECTURE.md](ARCHITECTURE.md#the-operators-phone). Two silent traps: the "Secure" cookie flag and the `upgrade-insecure-requests` header. Tested in desktop Chrome and on the real iPhone.
- The test and demo phone is an iPhone, so Safari is what counts. This Mac has no Xcode, so there is no iPhone simulator: phone checks happen on the real phone.
- Fonts must be bundled in the project. Loading them from Google needs internet.
- All "now" and "today" values must come from one clock function, so tests and the demo can set the date.

## Known problems
None open. Saving a photo in the iPhone's storage fails in a Private tab and works in a normal one. Slice 3 follows the saving rules in [ARCHITECTURE.md](ARCHITECTURE.md#iphone-the-phone-we-test-and-demo-on) and re-tests on the phone.
