# Architecture decisions

- Use unique per-subscription postgres_changes channel names to avoid cached channels during async removal; keep broadcast and presence topics stable.

- Checkout PIX uses a shared PixPaymentView on desktop and mobile so amount entry, focus and quick amounts stay consistent without generating payment QR payloads.

- Deletion paths share requiresMasterPasswordForDeletion using item.printed (including accepted queued items); MasterPasswordConfirmModal returns explicit authorizedByPassword for audit so bypasses never imply password validation.

- Admin password mismatches return HTTP 200 with success=false; reserve HTTP errors for request/session/service failures so master-password distinctness checks do not report runtime failures or authorize invalid credentials.

- Resolve recipe ingredient aliases in getPreselectedFlavorsForProduct for both explicit defaults and description matching, preserving catalog names and recipe pricing without mutating catalog classifications.

- StoreContext reads share a session/tenant-scoped SharedRefresh flight per entity (orders and tables share one key); realtime and post-write invalidations require a trailing read, while focus/poll overlap joins existing reads, so deduplication never drops changes and settled data is not cached.
- Store notifications carry changed entities and tenant identity; complete catalog payloads patch local state while reconnect/focus and periodic reconciliation repair missed events. Operational orders load all active pages plus linked and recently missing order IDs, never treating a failed partial read as an empty table.
- Historical orders use a separate dated paginated query; sales reports and register totals collect every page for their own period plus minimal order attribution, and closeout re-reads the full shift before persisting totals so partial pages cannot understate money.
- Plan billing history resolves provider payment methods through `resolvePaymentMethodLabel` and narrows raw notes to strings before rendering, because provider metadata can contain objects rather than display text.

- Zezinho order writes use a tenant-scoped durable browser outbox, revision-matched acknowledgements, pending-change overlays, and reconnect replay without printing; production sending requires server item confirmation so network failure cannot produce unrecorded kitchen items.

- Print-server ownership is a server-timed per-tenant lease acquired atomically and enforced on legacy writes; only the confirmed owning device processes the queue, preventing competing servers.
- Forced or failed print jobs are claimed only from pending/error. Immediately before physical transport, the owning host atomically records dispatch in the database; dispatched jobs never return to pending/error, even after ambiguous transport failures or host changes. Retry only pre-dispatch failures, never restart Bluetooth receipts or switch transport after sending bytes, and treat recovered jobs as single-copy reprints to prevent duplicate output.

- Use the shared `CurrencyInput` and BRL helpers for every editable monetary amount, so display and numeric parsing remain consistent across the app.
- Use `OrderItemDetails` and `getOrderItemNoteLines` for item customization display, so carts and receipts handle structured and legacy notes consistently.
- Group item customization through getOrderItemCustomizationGroups and formatCustomizationLine, snapshot each selected option's classification, and treat unclassified legacy options as additions; 'both' options appear in both groups and items snapshot the group used, so history never changes when the catalog is edited.
- Product administration uses a compact, image-free table while the existing StoreContext setters remain the single CRUD synchronization path.
- The tenant root always opens Home on every device, so the sidebar Início link always works.
- Production printing carries an explicit `new` or `reprint` intent, so per-printer duplicate-copy settings never affect manual reprints.
- Kitchen tickets identify table orders by table number and omit order IDs; headings stay enlarged while products, additions, and notes follow each printer's font-size setting and active column width.
- Receipt generation and preview use the shared receiptColumnsForWidth rule, and double-width text halves that capacity, so preview wrapping matches printed output at every paper size.
- Thermal receipts are the single layout source for HTML and text previews; receipt-layout provides Menuzin-style hanging indents, while receipt-renderer interprets formatting commands using UTF-8 only for browser output to preserve calibrated physical printing.
- Printed text is encoded with each printer's calibrated `char_encoding` (single-byte table + its `ESC t n`, from `src/lib/escpos-encoding.ts`), never with the ESC/POS profile, because table indexes differ across brands/firmwares and only the printed calibration page can confirm the right one.
- Every single-byte receipt sends `FS .` (cancel Chinese/Kanji mode) after each `ESC @` and before `ESC t n` via encodingSetupCommand, because generic printers boot into double-byte mode where accents swallow the next byte and table selection is ignored.
- Balcão orders use the Mesas order modal; `/balcao` always starts a new order, and open balcão orders with items stay saved and are resumed from their own section on the Mesas page, so counter tabs never block tables.
- Orders persist the original opener's ID and name, and all kitchen tickets and bills resolve the attendant from that immutable attribution with legacy item-author fallback.
- Printer activation is stored per attendant and browser device, so shared devices never transfer one attendant's local printing choice to another.
- QZ Tray readiness requires a completed handshake (not `qz.websocket.isActive()`, which is true while CONNECTING) and connects through one shared in-flight promise, so concurrent print jobs never call the socket before it can send.
- Store custom character calibration as validated table@index IDs in printer_configs.char_encoding, so direct and queued receipt builders share it without parallel configuration; native UTF-8 must never assume ESC t 8 enables Unicode.
- Build QZ payloads through qzRawData with format=command and flavor=hex, matching QZ 2.x binary semantics instead of the obsolete format=hex shape.
- A mesa has at most one open order (unique partial index); a second device's order is absorbed into the existing one, and orders with items/value are deleted only after allowOrderDelete marks an explicit user action, so sync gaps never erase tables.
- Order deletions, item removals/quantity reductions and non-terminal table releases are audited by database triggers, so every loss is traceable even when the app path skipped logging.
- Tables are released only through `release_table(number, order_id)`/`move_order_table`, and DB triggers refuse to free a table whose open order still has content and recolocate items dropped outside `save_order_items`, so stale devices or old app versions can never make tables or items disappear.
- Tenant accounts keep private login_email addresses; slug login uses resolve_tenant_login, while general-login verifies candidates server-side, revokes only local probe sessions and offers only password-authorized stores; browser session installation is gated until the matching account is loaded, preserving tenant isolation.
- A database trigger refuses to finalize a mesa order with items unless it has a sale or completed_at, and audits every table move, so no tab can leave the tables without passing through payment.
- Item transfers between tables go only through the transfer_order_items RPC, and move_order_table refuses occupied destinations, so a table is never overwritten and partial/total transfers stay atomic.
- ESC closes only the topmost layer via the global stack in src/lib/escape-stack.ts (ui dialog/alert/sheet contents register automatically; custom overlays use useEscapeLayer); never add raw window ESC listeners, because parallel listeners close several layers at once.
