# Plan — một quy trình, một plan

| | |
|---|---|
| **Ngày** | 2026-12-10 |
| **Baseline** | nhánh `docs/lean-loop-plan` tại `dbedc8b`. `npm test`: 623 check, 0 lỗi |
| **Thay cho** | [plan vòng lặp lean](plan-2026-12-09-lean-loop.md): bỏ hai đường lean và `--full` |
| **Trạng thái** | Duyệt 2026-12-10, cả bốn đề xuất ở §9. S0 xong (`plan check`, schema, template; thêm luật: mỗi REQ phải có ít nhất một check chạy được). S1 xong (`verify t0 --slice`, `order open` kiểm slice và phụ thuộc, Round Close đọc T0 theo slice). S2 xong (một phase table, gate Plan Review `L1`, `gate --auto`, bỏ `lean` và `--full`; các substep planning cùng template của chúng đã xoá, sớm hơn S4). S3 xong (evaluator chấm theo Cases, `plan trace`, kernel không ghi pass khi còn case chưa chấm). S4 xong (xoá skill và worker `orient`, board, schema của spec tree, `docs/visualize`; viết lại executor, evaluator và tài liệu thiết kế 02, 04, 07). S5 đã chạy bốn pitch (§10, §11), thiếu phép thử build song song. Version đã lên 7.0.0, chưa phát hành |

## 1. Vấn đề

Bản lean thêm một đường rút gọn bên cạnh đường đầy đủ. Hệ quả đo được trên các run thật (sonnet, 2026-12-09 và 10, mỗi pitch một run):

- Đường lean để lọt ca `NaN` của `lerp` mà bước Orient ở đường full bắt được.
- Pitch `stats` khai một glob thay cho 20 file, nên tín hiệu leo thang không bật.
- Ở pitch `auth`, bốn finding của QA không đến được gate agent.

Khi độ đầy đủ phụ thuộc vào việc một tín hiệu đoán đúng, nó không được bảo đảm. Và mã phải nuôi hai nghĩa của cùng một workflow.

## 2. Quy tắc

1. **Một quy trình.** Mọi pitch đi cùng các bước, cùng các gate. Không có `--full`, không có đường rút gọn.
2. **Một plan.** `shapeup/<slug>/plan.md` là artifact kế hoạch duy nhất được commit. Không spec tree, wiring map, scope contract, board hay `TASK-NNN` riêng.
3. **Vắng mặt phải được nói ra.** Mục không áp dụng ghi `n/a: <lý do>`. Ô trống là lỗi.
4. **Việc lớn hay nhỏ chỉ khác số dòng** trong plan, không khác số bước.
5. **Một luật gate:** kernel trả lời khi bằng chứng trên đĩa đủ và không có tranh chấp; còn lại gate agent trả lời.

## 3. Quy trình

| Bước | Ra gì | Ai làm | Gate sau đó |
|---|---|---|---|
| Intake | receipt, launch record | kernel, loop | Intake & Config |
| Plan (đọc code, spike, viết plan) | `plan.md` | loop | **Plan Review** |
| Build, từng lát cắt | code | `task-executor` | Round Close |
| Check | T0 theo lát cắt, rồi evaluator một lần mỗi round | kernel, `spec-evaluator` | Verdict |
| Probe | finding kèm repro | `qa-edge-hunter` | QA Edge Hunt |
| Ship | census, `REPORT.md`, close | loop | Cut-List Review, Ship Sign-off, Retro Ownership |

Plan Review thay ba gate Orient Review, Wiring Review và Board Review. Đổi id gate chạm `GATE_IDS`, bảng "Gate names" trong `AGENTS.md` và ledger cũ.

## 4. `plan.md`

Frontmatter giữ: `schema_version`, `feature`, `entry_point`. Còn lại là bảng, parse bằng bộ đọc contract hiện có.

| Bảng | Cột | Nguồn | Thay cho |
|---|---|---|---|
| Requirements | `req`, `clause`, `source` | `R` của shaping | `requirements.md` |
| Cases | `case`, `req`, `kind`, `given`, `expect`, `check` | đọc code, spike | Orient, Test Surface, acceptance criteria |
| Flows | `place`, `affordance`, `calls`, `slice` | `P#`, `U#`, `N#` của breadboard | `UC-*`, `ux-behavior`, affordance manifest |
| Slices | `slice`, `reqs`, `files`, `depends_on`, `entry_call_site` | các bảng trên | `scopes/*.md`, wiring map, board |
| Risks | `risk`, `answer` hoặc `cut` | rabbit hole, no-go của pitch | cut list rời |

**Cases là phần bắt ca biên.** Mỗi REQ phải trả lời cả năm `kind`: `happy`, `boundary`, `invalid`, `state`, `failure`. Mỗi `kind` là một hoặc vài dòng có check chạy được, hoặc một dòng `n/a: <lý do>`. Với `lerp`, câu hỏi `invalid` buộc plan phải nói `NaN` ra sao. Đây là **giả thuyết**, kiểm ở S5.

**Phòng khi giả thuyết sai:** người viết plan cũng là loop đang muốn đi tiếp. Orient bắt được `NaN` có thể vì nó là agent mới, không phải vì bước của nó. Nếu S5 không bắt được, bước Plan giao phần Cases cho một worker mới đọc pitch và code, và vẫn chỉ có một quy trình.

## 5. Kernel kiểm plan

Lệnh `plan check` thay phần lint mà hiện loop tự đọc và không script nào kiểm:

- Mỗi REQ có đủ năm `kind`; mỗi dòng case có `check` hoặc `n/a` kèm lý do.
- Mỗi REQ thuộc đúng một slice, và slice nào cũng nhận ít nhất một REQ. (Sửa khi làm S1: check của slice là check của các REQ nó nhận, nên một REQ chung hai slice làm slice đầu chờ mã của slice sau, và slice không REQ thì không bao giờ xanh.)
- Mỗi `U#` của breadboard có một dòng Flows, hoặc nằm trong no-go.
- `files` là tên file, không phải glob; hai slice không phụ thuộc nhau thì không chung file.
- Slice nào cũng có `entry_call_site` hoặc `n/a: <lý do>`.
- `depends_on` trỏ tới slice có thật và không vòng.
- File committed không chứa đường dẫn run trace (luật tier hiện có).

Gate Plan Review được kernel trả lời khi `plan check` sạch và bảng Risks không còn dòng nào chưa có `answer` hay `cut`.

T0 và write fence làm việc theo lát cắt: `verify t0 plan.md --slice S1` chạy check của các case thuộc REQ của slice đó; substrate của order là cột `files` của slice. Ratchet, hash artifact và cách chạy lại fixture đỏ giữ nguyên.

Hai gate còn lại đổi theo luật 5:

- **Cut-List Review** đi qua gate agent khi có finding của QA, scope hết attempt, hoặc case không chứng minh được.
- **QA Edge Hunt** luôn chạy. Số charter tỉ lệ với số dòng case. `--no-qa` giữ nguyên vì đó là quyết định ghi vào record, không phải một đường khác.

## 6. Xoá và viết lại

Mã ship hiện tại (`kernel/`, `hooks/`, `skills/`, `agents/`, `installer/`) là 20.686 dòng. Cột "hiện tại" đo được; cột "đích" là **ước lượng**, không phải cam kết.

| Phần | Hiện tại | Làm gì | Đích |
|---|---|---|---|
| `skills/building/resources/plan/` | 4.062 | một hướng dẫn và một template | ≤ 500 |
| `skills/spec-evaluator/` | 1.583 | viết lại để chấm theo Cases; gộp các dimension | ≤ 600 |
| `skills/orient/` | 276 | nhập vào bước Plan (giữ lại nếu §4 cần) | 0 |
| `kernel/lean.mjs` | 237 | tách: `plan check` giữ, `signals` bỏ, gate cơ học nhập vào resolver | ≤ 150 |
| Schema: `UseCase`, `ScopeContract`, `ScopeBoard`, `TaskRef`, `WiringEntry`, `WiringMap`, `RequirementClause` | — | thay bằng schema của plan | — |
| Board: `tasksDir`, luật "board rỗng", `tasks[]` trong order | — | xoá; Round Close đọc T0 theo slice | 0 |
| `--full`, `full` trong launch record, signals | — | xoá | 0 |
| `tests/structural/` | 2.597 | viết lại theo bề mặt mới, không vá test cũ | nhỏ hơn, không đặt số |

Cộng các dòng có đích, bớt khoảng 4.900 dòng, tức **khoảng một phần tư** mã ship. Muốn đạt một nửa thì phải cắt tiếp ở chỗ plan này không đụng (`skills/shapeup/` 1.572 dòng, knowledge base, hỗ trợ Codex). Đó là bỏ tính năng, không phải gộp, nên để thành quyết định riêng.

## 7. Cái giá

- **Phá vỡ tương thích, bản 7.0.** Project đang dùng có `spec/`, `scopes/`, `wiring-map.md` đã commit.
- **Việc nhỏ chậm hơn lean** (561 s với `lerp`) vì có Cases và QA. Chậm bao nhiêu chưa đo.
- **Evaluator viết lại** làm mất các số đo trigger và acceptance đã có; chúng thuộc bản cũ và phải đo lại, không quy đổi.
- **Plan một file có thể to** với pitch lớn. Chưa run nào thử một pitch có UI và nhiều lát cắt.

## 8. Các stage

Mỗi stage kết thúc với `npm test` xanh và `claude plugin validate . --strict` qua. Số check được phép giảm khi test bị xoá cùng tính năng; mỗi lần giảm ghi rõ check nào mất và vì sao.

| Stage | Việc | Cổng |
|---|---|---|
| S0 | schema và template `plan.md`, lệnh `plan check` | mỗi luật ở §5 có một check đỏ trên fixture sai |
| S1 | T0 và fence theo slice; Round Close không cần board | hai slice chung file bị từ chối; slice sau chờ slice trước |
| S2 | một phase table; xoá `--full`, signals, `lean` | `building` không còn nhánh nào chọn đường |
| S3 | evaluator và QA đọc plan; finding đưa Cut-List Review tới gate agent | một FAIL đi ngược được từ bug về case và REQ |
| S4 | xoá phần ở §6, viết lại test, cập nhật `AGENTS.md`, README, docs; chạy `harness-maintenance-audit` | không tài liệu nào còn nhắc artifact đã xoá |
| S5 | đo bằng run thật | bảng dưới |

**S5, cổng đo.** Chạy lại ba pitch đã có và một pitch mới:

| Pitch | Phải thấy |
|---|---|
| `lerp` | `NaN` được quyết định trong Cases trước khi build |
| `stats` | 20 file được nêu tên; không glob |
| `auth` | finding của QA có trong entry Cut-List Review của gate agent |
| mới: có UI, breadboard, ≥ 3 slice | mỗi `U#` truy được tới slice và verdict; hai slice độc lập build song song |

Ghi thời gian từng run, cạnh số cũ (561 s, 910 s, 689 s, và 1657 s của `--full`). Không đặt ngưỡng thời gian trước khi có số.

## 9. Chờ quyết định

| # | Câu hỏi | Đề xuất |
|---|---|---|
| 1 | Project cũ có `spec/` và `scopes/`: viết công cụ chuyển đổi, hay 7.0 chỉ đọc plan mới? | chỉ đọc plan mới; file cũ để nguyên, nói rõ trong hướng dẫn nâng cấp |
| 2 | QA luôn chạy? | có, số charter theo số case |
| 3 | Gộp ba gate thành Plan Review? | có |
| 4 | Có cắt tiếp để đạt một nửa mã ship (shaping, knowledge base, Codex)? | không, trong plan này |

## 10. Run thật đầu tiên trên một quy trình (`lerp`, sonnet, 2026-12-10, n = 1)

| | Quy trình mới | Lean cũ | `--full` cũ |
|---|---|---|---|
| Thời gian | 500 s | 561 s | 1657 s |
| `NaN` | quyết định trong Cases và Risks trước khi build, ném `RangeError` | lọt, vào cut list | Orient bắt |
| Gate do gate agent trả lời | Intake & Config, Cut-List Review (QA có 3 finding) | Intake & Config | mọi gate |
| Dispatch | executor, evaluator, QA | executor, evaluator | orient, executor, evaluator ×2 |
| Kết quả | ship, 6/6 test, evaluator PASS 10 tiêu chí ngay round 1 | ship | ship |

**Giả thuyết ở §4 đúng trên mẫu này**: câu hỏi `invalid` buộc plan nói `NaN` ra sao, và không cần worker mới đọc. Một mẫu chưa phải bằng chứng chung. Phần plan không hỏi tới thì vẫn lọt: `t = null` được hiểu là 0, và QA là bước tìm ra.

Lỗi harness run này lộ ra, đã sửa: `order open` từ chối order id viết hoa trong khi template đặt slice là `S1`; hướng dẫn `verify t0 --no-ratchet` thiếu `--round` và `--attempt`; bảng report ghi bước build không đổi gì.

Còn nợ: S4, và các pitch còn lại của S5 (`stats`, `auth`, và một pitch có UI, breadboard, nhiều slice).

## 11. Ba pitch còn lại của S5 (sonnet, 2026-12-10, n = 1 mỗi pitch, sau S4)

| Pitch | Thời gian | Cổng ở §8 | Kết quả |
|---|---|---|---|
| `auth` | 590 s (lean cũ: 910 s) | finding của QA vào entry Cut-List Review của gate agent: **đạt** | ship, 16/16 tiêu chí, 12 test mới |
| `stats` | 707 s (lean cũ: 689 s) | 20 file được nêu tên, không glob: **đạt** | ship, 2 slice nối tiếp, 46/46 tiêu chí, 34 test |
| `notes` (web, breadboard, 2 màn hình, U1–U4) | 808 s (không có số cũ) | mỗi `U#` truy được tới slice và verdict: **đạt**; ≥ 3 slice và hai slice độc lập build song song: **không đạt** | ship, 2 slice nối tiếp, 43/43 tiêu chí, 33 test, `plan trace` không còn case nào chưa chấm |

**Kiểm ngoài run:** tôi tự gọi app `notes` qua HTTP: danh sách rỗng báo đúng, thêm rồi chuyển về danh sách, `<script>` được escape, id lạ trả 404, tiêu đề 101 ký tự trả 400, xoá rồi trả 404. Không dùng trình duyệt, cả trong run lẫn ở đây.

**Không run nào báo lỗi harness.** Mọi gate lập kế hoạch và kiểm do kernel trả lời; gate agent trả lời Intake & Config và Cut-List Review (vì có finding).

**Chưa được kiểm:** build song song. Với `notes`, plan chọn hai slice dùng chung `server.mjs` nên phải nối tiếp. Cần một pitch mà các slice thật sự không chung file. Cũng chưa có run nào đi qua round 2: evaluator chưa FAIL lần nào trong bốn run, nên đường `loop` và `plan trace` sau FAIL mới được kiểm bằng test.

## 12. Audit trước PR và phép thử vòng lặp (2026-12-10)

**Lỗi thật do audit tìm ra trên bản 7.0.0, đã sửa:** sau hai round đều FAIL kernel vẫn tự trả lời `ship`; round 2 qua Round Close khi chưa sửa gì; một slice hết attempt làm slice phụ thuộc chờ mãi; lần chạy T0 `--no-ratchet` của worker ghi một trial nên lần chạy lại bị tính hoà; bảng plan coi `''` và `null` là ô trống; `--auto` và `--unattended` làm `init run` từ chối; tín hiệu cho rule không đọc được order id theo slice.

**Phép thử vòng lặp (576 s, sonnet, n = 1):** trạng thái round 1 được dựng bằng tay (hai slice độc lập, mỗi slice một bug mà test mỏng không bắt, verdict FAIL), rồi `/ship` chạy tiếp bằng agent thật. Hai order `fix` được dispatch song song, Round Close, evaluator round 2 PASS, QA, gate agent xem cut list, ship. Round 1 không phải do agent thật làm, nên run này chỉ chứng minh phần từ round 2 trở đi. Bản chụp plugin dùng cho run này có trước sửa lỗi `--no-ratchet`, và lỗi đó hiện ra đúng như mô tả (trial ghi hai lần).

