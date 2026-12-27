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

## Connected customer journey

Every public customer page has the same Home / Shop / My list / Cart / Orders navigation and an explicit safe contextual Back link. Regular active packs with an existing positive price and listed quantity can enter a normal unpaid order request, including legacy packs awaiting the next approved supplier snapshot. They are **not** treated as verified inventory; the admin approval and payment paths still require an exact approved catalogue revision, current price and available quantity, and confirmed fulfilment. Expired, preorder and explicit enquiry packs do not enter normal checkout. Special market requests share one editable on-device list, separate from the priced cart; sending it creates a private quotation request, not a paid order. No stock, price, supplier, customer or partner records are changed by the navigation release.

Run the connected-journey browser suite as well as the earlier regression suites. The shared static customer shell can be regenerated with `python scripts/generate-customer-shell.py`.

### Food savings — Product Ajo
Customers use `food-savings.html`; admin uses `admin/food-savings.html`. This is a separate external membership, never a Biserry cart or payment. The public `app_config/biserry_product_ajo_v1` document stores at most 12 reviewed plan UUIDs only. The admin verifies each exact AjoOS production invitation against the read-only `/api/biserry/product-plan/<uuid>` endpoint. The public page reads that same authority without cookies, cached status or redirects. It hides unavailable, malformed, preview and non-food plans rather than fabricating enrollment. The page remains honestly unavailable until actual commercial plans are approved. Membership, financial disclosures and limits are enforced in AjoOS. No price or stock is invented.

### Home service directory
Home is navigation-first, with direct links for groceries, fresh/frozen (including the frozen filter), food savings, monthly/meal planning, market requests, bulk/business orders, saved lists, partner shops, delivery booking/tracking, order tracking, cart, account and support. It never loads the catalogue or duplicates Shop. Quick search sends users to the correct Shop collection; old `index.html?source=fresh` links preserve search defaults. Dispatch tracking has a booking reference form for customers who arrive without a stored booking. No changes to products, commercial data or payments.

## Production handover and routine operations

The public storefront and order-request flow are separate from confirmed inventory, money receipt, actual deliveries and approved partner sales. Use these launch checks before accepting real payment or promising delivery:

- **Catalogue:** import actual current wholesale snapshots and approved markup separately for each collection; confirm products/pack sizes, cost, quantities and delivery or pickup arrangements. Keep the unconfirmed master catalogue inactive.
- **Orders:** verify stock, price, substitutions and delivery/pickup before accepting an order. Confirm actual receipt against the order reference before marking payment verified; frozen delivery needs a verified temperature-controlled handoff.
- **Product Ajo:** create each actual food package in commercially approved AjoOS; include exact basket quantities, dates, cap, all contribution fees, delivery/cancellation terms and responsible fulfiller. Link only the exact approved invitation under Food savings admin. The public card shows the total contribution amount including fees, not a promise of food receipt. Reconcile the physical handover separately. Do not accept real members or funds from a preview.
- **Partners:** enable only agreed seller destinations and commission terms. Verify completed sale evidence before recording commission. Do not count clicks or unverified sales as income.
- **Delivery and support:** test a real owner-approved order from request to payment reconciliation and delivery receipt, including unavailable items, cancellations/refunds and frozen handling. Verify admin access, support, privacy/retention terms and backup restore before wider commercial launch. Synthetic browser and emulator tests demonstrate the software paths, not real-world operational acceptance.
