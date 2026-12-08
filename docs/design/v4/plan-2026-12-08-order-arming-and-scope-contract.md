# Plan — `scope_contract` là đường dẫn, và order chỉ "sống" từ lúc `order open`

| | |
|---|---|
| **Ngày** | 2026-12-08 |
| **Baseline** | `4182132` (6.1.1) trên `main`. `npm test`: 577 checks, **1 failure có sẵn** (`claude plugin validate . --strict` đỏ vì cảnh báo thư mục `bin/`, CLI 2.1.337). `npm run demo` và `npm run verify:cross-dir` xanh trên bản copy chưa sửa |
| **Nguồn** | Báo lỗi trên 6.1.1, mục 12 và 13 |
| **Mục tiêu** | (12) Order viết đúng theo `orders.md` phải qua schema. (13) Order chưa mở thì sửa được tại chỗ và không chặn order khác; order đang chạy vẫn không ai nới được |
| **Quy tắc stage** | Một stage một commit. Mỗi stage có cổng chạy được. Số check của `npm test` không giảm |
| **Trạng thái** | Đã triển khai và merge ở PR 34. S4 chạy gọn hơn: phiên thật thử ghi, sửa và dispatch bị từ chối, chưa chạy trọn một run có hai scope dispatch song song |

## 1. Sự thật đã kiểm

| # | Sự thật | Đọc ở |
|---|---|---|
| F1 | Hướng dẫn và worker nói `scope_contract` là đường dẫn; schema đòi object. `order open` từ chối: `$.payload.scope_contract: expected object, got string` | `skills/building/resources/orders.md:63`, `skills/task-executor/SKILL.md:27`, `kernel/schemas/domain.schema.json:1802` |
| F2 | Lệch từ commit `7da9840`: bỏ verb `compile` (thứ từng parse contract thành object), đổi chữ trong skill, không đổi schema | `git show 7da9840` |
| F3 | Chỉ `execute` và `fix` hỏng. `orient`, `evaluate`, `hunt`, `plan`, `learn` viết theo hướng dẫn đều qua schema | tái hiện |
| F4 | Code kernel duy nhất đọc `scope_contract` đã nhận cả hai dạng | `kernel/shapeup/signals.mjs:41-42` |
| F5 | Fence coi mọi file trong `orders/` chưa có result là đang chạy, không xét đã `order open` hay chưa. Order build vừa viết đã đóng băng `.shapeup/<slug>/**`, gồm cả chính nó | `hooks/sandbox-guard.mjs:142-157` |
| F6 | Chỉ xảy ra từ order thứ hai của run (khi đã có con trỏ `active-order`) | tái hiện |
| F7 | Đã xảy ra trong run thật: `rules-r2-a1.json is frozen by envlint/rules-r2-a1` | `traces/v4/native-first-s4-envlint*/shapeup-local/decisions.jsonl` |
| F8 | Skill đã mô tả `order open` là bước đưa order vào fence; hành vi thật không khớp | `skills/building/SKILL.md:97` |

Kết quả tái hiện lỗi 13 trên `main`: sửa order bị `order open` từ chối → **DENY**; viết order build thứ hai khi order đầu chưa mở → **DENY**; khi order đầu đang chạy → **DENY**. Trên bản prototype cả ba đều **ALLOW**.

## 2. Quyết định

| # | Quyết định | Vì sao |
|---|---|---|
| D1 | Schema nhận đường dẫn (`\.md$`), vẫn nhận object | Đổi hướng dẫn sang object sẽ bắt model chép tay markdown thành JSON, bản chép dễ cũ. Giữ object để order và fixture hiện có không vỡ |
| D2 | Order sống từ `order open`. Verb này ghi thêm `{order_id, opened_at}` vào `.shapeup/<slug>/receipts/opened.jsonl`, `opened_at` đúng bằng `compiled_at` kernel vừa đóng dấu. Fence chỉ tính order có dòng khớp | Một field trong order sẽ bị mang theo khi model chép order cũ; dấu thời gian đối chiếu với ledger thì không |
| D3 | Cổng dispatch từ chối order `orchestrated` trong `orders/` chưa được mở | Bắt buộc đi cùng D2, nếu không "quên mở" thành "worker chạy không fence" |
| D4 | Phiên loop (không có `agent_id`) được viết file order không có dispatch đang sống, kể cả khi một leg **build** đang đóng băng nó | Cần cho việc thả thêm scope khi scope khác đang chạy. `plan`, `evaluate`, `hunt` giữ luật "trả lời xong mới viết order kế". Worker vẫn bị chặn; order đã mở và chưa có result không sửa được bằng Write/Edit |

Phương án đã bỏ: chỉ mở `orders/**` cho phiên loop. Nó cho phép loop nới substrate của order đang chạy, và bản nháp hỏng vẫn chặn các file khác.

## 3. Các stage

### S0 — nhánh và baseline

Nhánh `fix/order-arming` từ `main`. Chạy `npm test`, `npm run demo`, `npm run verify:cross-dir`.

### S1 — `fix(schema): scope_contract takes the contract's path`

- `kernel/schemas/domain.schema.json:1802`: `anyOf` gồm chuỗi `\.md$` và `ScopeContract`.
- Sửa mô tả cũ: cùng file ở dòng 24, 708 và 1804; `kernel/core/contract.mjs:25-28` (còn nhắc `compile-order`); `docs/design/07-domain-erd.md:52`.
- Test mới trong `tests/structural/07-envelope.mjs`: mỗi operation một order viết đúng theo `orders.md`, tất cả qua schema.

**Cổng:** `npm test` không có failure mới.

### S2 — `fix(fence): an order is live from the moment it is opened`

| File | Việc |
|---|---|
| `kernel/core/runtrace.mjs`, `kernel/shapeup/paths.mjs` | thêm đường dẫn `openedOrders` |
| `kernel/core/order.mjs` | ghi dòng ledger trước khi ghi con trỏ; hàm `wasOpened` |
| `hooks/sandbox-guard.mjs` | `liveOrders` chỉ tính order đã mở (đọc ledger một lần mỗi lượt); ngoại lệ bản nháp của D4; sửa banner |
| `kernel/core/fence.mjs` | `judgeWrites` nhận predicate `draft` |
| `kernel/core/envelope.mjs`, `kernel/verify/envelope.mjs` | từ chối với rule `order-not-opened`; bỏ cụm "or harness compile" đã cũ (đổi 3 chuỗi trong `tests/golden/refusals.json`) |

Fixture phải đổi theo (đã thấy đỏ trên prototype):

| File | Đổi gì |
|---|---|
| `tests/structural/03-fence.mjs` | check "frozen to the worker" gửi `agent_id`; order plan trong test đang mang `operation: "execute"`, sửa thành `plan`; thêm check: loop viết được order kế, không ai sửa được order đang chạy |
| `tests/lib/refusals.mjs` | `fence/order-dir` gửi `agent_id` (chuỗi golden của check này giữ nguyên) |
| `tests/structural/07-envelope.mjs`, `24-codex-plugin.mjs` | mở order trước khi dispatch; thêm check order chưa mở bị từ chối |
| `tools/demo/record-demo.mjs`, `tools/verify-cross-dir.mjs` | seed order phải qua bước mở (cả hai hiện báo "sandbox-guard said nothing" trên prototype) |

**Cổng:** `npm test` chỉ còn failure có sẵn; `npm run demo` và `npm run verify:cross-dir` xanh.

### S3 — `docs(harness): an order is live from order open`

- `AGENTS.md:16` (thêm "order chưa mở" vào danh sách bị hook từ chối) và `:194` ("live from the moment its order is written").
- `skills/building/resources/orders.md`: đoạn mở đầu, câu "An order with no result is live", và mục "Answer an order before you write the next one" (chỉ còn áp cho `plan`, `evaluate`, `hunt`).
- `SECURITY.md:78` (định nghĩa LIVE order) và `CHANGELOG.md`.

**Cổng:** skill `harness-maintenance-audit` sạch, `npm test` như S2.

### S4 — một phiên thật

`claude -p --plugin-dir . --permission-mode acceptEdits` trên một project nháp có hai scope không đè nhau.

**Cổng:** `decisions.jsonl` có quyết định của hook, không có `frozen` deny nào trên `orders/`, cả hai order build được mở và dispatch.

## 4. Rủi ro

- **Nâng plugin giữa một run:** order mở bằng 6.1.1 không có dòng ledger nên không được fence cho tới khi mở lại. Ghi vào CHANGELOG: đóng run trước khi nâng.
- **Order `plan` quên mở** sẽ không fence gì (không có dispatch để D3 bắt). Skill đã yêu cầu mở.
- **Codex:** chưa kiểm lệnh ghi của sub-agent có mang `agent_id` không. Nếu không, worker viết được một bản nháp, và bản nháp không có hiệu lực cho tới khi được mở.
- **Chưa kiểm bằng model thật:** mọi bằng chứng đến nay là chạy hook và kernel trực tiếp. S4 lấp chỗ này.

## 5. Ngoài phạm vi

- Check đỏ có sẵn của `claude plugin validate . --strict`.
- Bump version (6.1.2: `package.json`, `.claude-plugin/plugin.json`, `plugin.json`), làm khi phát hành.
