# Biserry Groceries

Public grocery storefront and authenticated operations workspace. Groceries & Provisions and Fresh & Frozen are separate shopping collections sharing a Biserry cart. No supplier cost or private fulfilment information is intended for public records.

## Authoritative catalogue updates

- Open **Admin → Catalogue refresh**. Select *Complete current supplier snapshot* and the relevant collection. Enter the actual supplier confirmation date, optional verified valid-through date, agreed markup and rounding.
- Upload CSV/TSV (or paste spreadsheet cells). Convert XLSX/PDF to the template after checking the actual product names, size, unit cost and quantity. Unknown quantity stays inquiry-only. Explicit preorder also stays inquiry-only. Mark genuinely frozen products with category `frozen`. Never infer a cold-chain requirement from a generic fresh-food listing.
- Use the matching template with stable product or option IDs where possible. Preview the proposed costs, retail price, gross margin, stock and retirements before authorizing the complete list. A partial update must not retire unlisted inventory: use Products or the Fresh & Frozen pricing desk for specific changes.
- The whole approved replacement is an atomic Firestore transaction. Missing items/options become inactive for that collection, not deleted. The other collection and orders are not changed.
- Markup is calculated on wholesale cost. ₦500 + 10% markup gives ₦550 retail and 9.09% gross margin, not 10% gross margin. **Admin → Basket economics** estimates contribution using recorded costs and the operator's actual expense assumptions. It is not accounting profit or realized income.

## Deployment

GitHub Pages serves this static application. Production Firestore rules are tracked in `firestore.rules.v11.1-stability` and must be validated in the emulator and published separately before activating dependent features. No credentials, supplier price sheets, or partner secrets belong in this repository. Legacy AI product enrichment documentation is historical; it must not be used to auto-activate unverified stock.

Run `node --test tests/*.test.cjs` and the browser and emulator suites in the Catalogue repository checks workflow. Synthetic fixtures are not real ordering, payment or physical fulfilment acceptance.
