# Plan — việc đơn giản chạy một vòng plan → do → check → act; mỗi bước khác phải có lý do mới được thêm

| | |
|---|---|
| **Ngày** | 2026-12-09 |
| **Baseline** | `eb6d3e6` (6.1.2) trên `main`. `npm test`: 591 checks, 0 failure |
| **Nguồn** | Issue 36 trên GitHub (một `/ship` 2h50m, ~1.1M output token, diff nhỏ), ledger của 13 run còn trên máy, transcript một run đo lại |
| **Vấn đề** | Với một việc đơn giản, một vòng plan → do → check → act là đủ. Harness chạy thêm cả chục bước. Đo trên ledger thì phần lớn các bước đó **không bao giờ đổi kết quả**, nhưng chiếm phần lớn thời gian |
| **Hướng** | Mặc định là vòng lặp tối giản. Bước nào khác chỉ chạy khi có một tín hiệu đo được đòi nó. Mỗi run ghi lại bước nào đã thật sự đổi kết quả, để bước không bao giờ đổi gì thì bị nhìn thấy |
| **Trạng thái** | Đã làm và đã chạy thật một cặp (xem §9): L0 (một pitch mẫu, n=1), L1, L2 (T0 chạy lại fixture đỏ và `duration_ms`, `lean setup`, `lean warm`; `warm` chưa được chạy trong run thật), L3 (`lean report`), B1, B2 (decision row của sandbox-guard; chưa có Bash PostToolUse), B3, B4. Chưa làm: ngưỡng N và M chốt từ nhiều run (hiện N=8, M=3 là tạm), Bash PostToolUse cho B2 |

## 1. Bước nào đã từng đổi kết quả

Đọc `gates.jsonl`, `t0/trials.jsonl` và bản ghi đóng run của 13 run trên ba project (6.0.x–6.1.2).

| Bước | Câu trả lời thực tế | Đổi kết quả? | Tốn (run đo) |
|---|---|---|---|
| Intake & Config | `proceed` ở mọi run | không | 1.4 phút |
| Orient + Orient Review | `proceed` ở mọi run | không thấy | 12.9 + 3.2 phút |
| Requirements, spec tree, wiring map + Wiring Review | `proceed` ở mọi run | không thấy | ~7 phút, ~50k ký tự tài liệu |
| Scope contracts + Board Review | `proceed`; 3 lần `ask` ở một project | hiếm | ~3.5 phút |
| Build nhiều scope nối tiếp | — | — | ~30 phút mỗi scope |
| **T0 witness** | `reverted` 3 lần trong 13 run | **có** (chặn attempt làm tệ hơn) | 1–2 phút mỗi attempt, không token |
| **Verdict (evaluator)** | FAIL ở nhiều run | **có**. Ở run đọc kỹ (khach-nghe): 1 trong 3 bug là lỗi sản phẩm thật; 2 là lỗi do chính harness tạo ra (probe không ổn định, planner nhét invariant vào AC) | vài phút |
| QA Edge Hunt | `run` ở mọi run tới được | ít: "4 minor findings", không cái nào thành fix trong run | |
| Cut-List Review | `accept-cut-list` ở mọi run | không | |
| Ship Sign-off | `ship`; một lần `hold` | hiếm | |
| Retro Ownership | `file` | không đổi kết quả run | |

Ba bước có giá trị đều là **kiểm tra trên code đã viết**: T0, evaluator, và (ít hơn) QA. Mọi thứ trước dòng code đầu là giấy tờ mà gate agent luôn cho qua, và trong run đo nó chiếm **34 phút trước dòng code đầu tiên**. Tệ hơn, chính giấy tờ đó sinh ra một phần bug mà evaluator bắt.

## 2. Vòng lặp mặc định

| Bước | Làm gì | Ra gì | Ai |
|---|---|---|---|
| **Plan** | Đọc pitch và code đủ để biết file nào bị chạm. Viết **một** file plan: các REQ, mỗi REQ một hoặc vài **check chạy được** (test hoặc lệnh), danh sách file dự kiến chạm | `shapeup/<slug>/plan.md` + các test của nó | loop |
| **Do** | Một executor làm cho đến khi các check của plan xanh | code | `task-executor` |
| **Check** | T0 chạy các check (cơ học, không token). Xanh thì evaluator chấm **một lần** theo plan và diff | verdict | kernel + `spec-evaluator` |
| **Act** | FAIL thì quay lại Do với đúng các bug đó. PASS thì ship report ngắn và đóng run | `REPORT.md` | loop |

Những gì giữ nguyên, vì đều cơ học, rẻ, và là thứ duy nhất harness *bảo đảm*:

- **Receipt**: run có `run_id`, launch record, con trỏ.
- **Write fence**: substrate là danh sách file trong plan; ghi ra ngoài thì bị từ chối như hiện tại.
- **T0 witness**: ratchet, hash artifact, cây chỉ đi tới khi điểm tăng thật.
- **Single judge**: chỉ evaluator ra verdict, một lần mỗi round.
- **Dispatch receipt**: agent nào chạy, model gì, bao nhiêu token.
- **Breaker**: `round_budget`, `attempt_budget`; hết budget thì ship phần đã xanh và nói rõ phần còn thiếu.

Gate trong vòng lặp mặc định: **kernel tự trả lời phần cơ học** (receipt có, plan qua schema, mọi REQ có check, substrate hợp lệ, T0 xanh) và ghi vào ledger với `source: mechanical`. Gate agent chỉ được gọi khi phần cơ học **không** tự quyết được, hoặc khi có tín hiệu ở mục 3. Ledger vẫn có câu trả lời cho mọi gate; chỉ có người trả lời là đổi.

## 3. Khi nào thêm bước

Mỗi bước nặng là một **leo thang**, chỉ bật khi có tín hiệu đo được. Tín hiệu do kernel tính hoặc do pitch khai, không do model tự cảm thấy.

| Tín hiệu | Bước được thêm |
|---|---|
| Plan không nêu được file sẽ chạm, hoặc pitch đánh dấu rủi ro chưa giải | Orient (có trần thời gian) + Orient Review |
| Plan chạm > N file hoặc > M use case, hoặc nhiều tầng (UI + API + DB) | spec tree, wiring map, Wiring Review |
| Plan có file mà hai phần việc độc lập cùng ghi, hoặc cần build song song cho nhanh | nhiều scope + Board Review |
| Diff chạm auth, tiền, dữ liệu người dùng, xoá, migration, hoặc concurrency | QA Edge Hunt với lens tương ứng |
| Có scope hết attempt, hoặc có REQ không chứng minh được | Cut-List Review với gate agent |
| Cùng một lớp lỗi lặp lại trong run, hoặc tốn một attempt | Retro Ownership |
| Người dùng chọn `--full` | toàn bộ quy trình như hiện tại |

N và M chốt ở L0 từ số liệu, không chọn tay. Bảng này sống trong skill `building`; AGENTS.md mô tả nó ở mức "mặc định nhẹ, leo thang theo tín hiệu".

## 4. Ghi giá trị, không chỉ ghi chi phí

Mỗi run kết thúc với một bảng trong `REPORT.md`: mỗi bước đã chạy, thời gian, output token, và **nó có đổi gì không**. Đổi nghĩa là: gate trả lời khác mặc định, T0 `reverted`, evaluator ra bug thật (sửa trong run), hay QA ra finding được sửa. Bảng cũng chép vào chỉ mục chéo run sẵn có. Một bước leo thang mà qua nhiều run không đổi gì là bằng chứng để bỏ hoặc nâng ngưỡng của nó. Đây là cách tránh lặp lại tình trạng hôm nay: quy trình phình ra mà không ai đo được nó mang lại gì.

## 5. Check phải rẻ, vì nó là phần có giá trị

Từ run đo: một executor 35 phút thì ~14 phút là chờ test.

- **App ấm**: profile có `serve_cmd` và `ready_probe`. Loop khởi động app một lần mỗi round. Executor, T0 và evaluator dùng chung; `order close` tắt nó.
- **`setup_probe`** chạy một lần ở Intake (ví dụ browser Playwright). Hỏng thì là preflight refusal, không để executor tự phát hiện.
- **Executor không chạy lại cả bộ**: nó kiểm cái đang làm bằng lệnh hẹp nhất, rồi gọi `verify t0 --no-ratchet` đúng một lần trước khi trả kết quả. Không `until … sleep`.
- **T0**: fixture đỏ được chạy lại một lần (`flaky: true` nếu lần hai xanh, và ghi vào report), ghi `duration_ms`, chạy lint/typecheck song song.
- Khi đã leo thang ra nhiều scope: regression của scope khác chạy một lần mỗi round trên cây đã ghép, không chạy trong từng scope.

## 6. Sửa lỗi đi kèm

| # | Việc | Vì sao |
|---|---|---|
| B1 | `verify fence-canary` chạy trên mọi host và đòi dòng `deny` mang đúng `run_id` của receipt | Tái hiện: hook bắn từ worktree thì có `run_id`, từ checkout chính thì `null`. 312 dòng toàn null trong issue gợi ý fence không thấy run. Đây là suy luận, chưa kiểm. Canary hiện chỉ chạy trên Codex và qua được cả khi không có run (`kernel/verify/fence-canary.mjs:41-48`) |
| B2 | Decision row thêm `agent`, `order_id`, `scope_id`; PostToolUse cho `Bash` ghi thời lượng | Cần cho bảng giá trị ở mục 4. Field nào có trong payload thật thì mới dùng, đo trước |
| B3 | Khi run đang mở, hook từ chối `AskUserQuestion` và chuyển câu hỏi cho gate agent | "Run không chờ người" hiện chỉ là chữ trong skill |
| B4 | `/ship status` in phần đầu decision log; `.shapeup/<slug>/override.md` được đọc ở ranh giới gate kế tiếp, như một input cho gate agent | Người đứng trên vòng lặp: theo dõi và chen vào được, run không chờ |

## 7. Các stage

### L0 — đo bằng một pitch mẫu đơn giản

Chọn một pitch mẫu nhỏ cố định trong repo (một use case, vài file). Chạy `/ship` 6.1.2 làm baseline: tổng phút, phút trước dòng code đầu, output token, số tài liệu, và bảng giá trị (dựng tay từ ledger cho lần này). Chốt N và M của mục 3 từ các run đã có.

**Cổng:** baseline có số liệu, gắn model và ngày.

### L1 — vòng lặp mặc định

- `skills/building`: phase table mới (Plan → Do → Check → Act); bảng leo thang; template `plan.md` một file.
- Kernel: gate trả lời cơ học với `source: mechanical`; tín hiệu leo thang tính từ plan và diff.
- `kernel/schemas/domain.schema.json`: plan thay scope contract khi chỉ có một scope; substrate lấy từ danh sách file của plan.
- `--full` giữ đường cũ, đi qua cùng một test suite.
- AGENTS.md: mục Enforcement model và Phase 3 nói đúng hai đường.

**Cổng:** `npm test` xanh, số check không giảm; `harness-maintenance-audit` sạch; pitch mẫu chạy hết vòng lặp, ledger có câu trả lời cho mọi gate. So với L0: phút trước dòng code đầu, tổng phút, số tài liệu.

### L2 — check rẻ (mục 5)

**Cổng:** pitch mẫu: phút chờ lệnh mỗi executor giảm so với L1; số attempt `reverted` vì flake bằng 0.

### L3 — bảng giá trị (mục 4) và B2

**Cổng:** `REPORT.md` của pitch mẫu có bảng, mỗi dòng truy về một dòng ledger.

### L4 — B1, B3, B4

**Cổng:** canary đỏ khi `run_id` sai; `AskUserQuestion` giữa run bị từ chối; `override.md` xuất hiện trong entry của gate kế tiếp.

## 8. Phương án đã bỏ

- **Giữ quy trình, chỉ tối ưu từng bước** (bản đầu của plan này): làm nhanh hơn những bước không bao giờ đổi kết quả vẫn là làm thừa.
- **Bỏ evaluator hoặc T0 cho việc nhỏ** (gợi ý "light mode" trong issue): đây chính là hai bước có giá trị đo được.
- **Ngắt run theo thời gian**: breaker đếm sự kiện. Thời gian là thứ đo và báo cáo.
- **Hỏi người một lần ở đầu run**: run vẫn phải chờ ở bước đó. Thay bằng B4.

## 9. Kết quả đo: một cặp run thật, cùng pitch

Pitch: thêm `lerp(a, b, t)` vào một thư viện nhỏ, một use case, hai file. Cùng model (`sonnet`), cùng ngày (2026-12-09 và 2026-12-10), chạy bằng `claude -p` trong hai bản sao cùng một project. **n = 1 mỗi bên: đây là một mẫu, không phải một phân phối.** Run lean chạy trước các sửa lỗi ghi ở dưới; run full chạy sau.

| | Lean (mặc định) | `--full` |
|---|---|---|
| Thời gian | 561 s | 1657 s (gấp 2,95 lần) |
| Gate do gate agent trả lời | 1 (L0) | 11 (mọi gate) |
| Gate do kernel trả lời (`mechanical`) | 7 | 0 |
| Dispatch có receipt | 2 (executor, evaluator) | 4 (orient, executor, evaluator ×2) |
| File trong `.shapeup/` | 31 | 43 |
| File committed trong `shapeup/` | 3 (`plan.md`, profile, `REPORT.md`) | 11 (spec tree, wiring, scopes, requirements, board...) |
| Bước thêm | không có | Orient, spec tree, wiring map, scope contract, board |
| Test sau run | 5 pass | 8 pass |

**Chất lượng không đồng đều, và phải nói rõ.** Run full có Orient tìm ra khoảng trống `NaN`, và gate agent quyết định `NaN` ném `RangeError`. Run lean ship với `NaN` không bị từ chối và ghi vào cut list như một nice-to-have. Cả hai đều xanh với các test của chính chúng. Một mẫu không đủ để nói lean hay full cho kết quả đúng hơn; nó chỉ cho thấy Orient có thể bắt một ca biên mà đường lean để lọt, và lean đưa nó ra mặt cut list thay vì giấu đi.

**Lỗi thật mà cặp run này lộ ra**, đã sửa: T0 trên `plan.md` ghi trial ngoài ledger của run; evaluator đòi cây `usecases/`; run lean bỏ qua hai gate Orient Review và Wiring Review trong ledger; check dạng `node -e` bị chặn trong phiên headless (cả hai run đều gặp). Còn lại, không sửa: gate Verdict không có đáp án `pass` nên pass được ghi `loop`; request plan `requirements` thiếu `lens`.

**Chưa đo được:** token và chi phí (receipt không có `usage` trong hai run này), và bảng `lean report` trên run thật.

### 9.1 Hai run lean thêm, hai pitch khác (2026-12-10, sonnet)

| Pitch | Thời gian | Tín hiệu | Gate agent trả lời | Kết quả |
|---|---|---|---|---|
| `auth`: `verifyPassword` (1 file + test) | 910 s | `qa` (đường dẫn `auth`) | L0, QA (`run`) | QA hunt chạy 7 charter, 4 finding nice-to-have; test 9/9 |
| `stats`: 10 helper, mỗi cái một file và một test | 689 s | không có (sai: xem dưới) | L0 | test xanh; QA bị bỏ qua |

**Điều đo được.** Tín hiệu `qa` bật đúng trên đường dẫn rủi ro và đưa đúng một gate cho gate agent; mọi gate còn lại do kernel trả lời. **Ngưỡng N=8 chưa được kiểm**: pitch `stats` cần 20 file nhưng khai `stats/*.mjs` (một glob), nên tín hiệu `spec` đếm 2 mục và không bật. Đã sửa: một glob thay cho tên file giờ bật Orient ("plan không nêu được file sẽ chạm"), và số file tính cả file diff thực sự đổi. N và M vẫn là ngưỡng tạm: chưa có run nào đi qua ngưỡng đó bằng tên file thật.

**Lỗi thật, đã sửa:** `lean check` chấp nhận ô đầu của dòng REQ chứa nguyên câu yêu cầu, rồi gate Round Close từ chối (cả hai run vấp). `lean check` giờ đòi ô đầu chỉ là `REQ-<n>`.

**Quan sát chưa xử lý:** ở run `auth`, gate Cut-List Review do kernel trả lời "nothing is out of attempts" nên gate agent không bao giờ thấy bốn finding của QA. Plan chỉ cho tín hiệu cut list khi scope hết attempt hoặc REQ không chứng minh được; có nên thêm "QA có finding" là câu hỏi mở. Mỗi run lean cũng ghi `.shapeup/decisions.jsonl` vào thư mục con của plugin khi phiên lồng nhau đọc skill từ đó; thư mục này bị gitignore nhưng làm hỏng test quét `skills/` cho đến khi xoá.

