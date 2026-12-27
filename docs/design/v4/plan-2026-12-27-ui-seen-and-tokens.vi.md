# Kế hoạch: màn hình được nhìn thấy sớm, và được xây theo đúng phong cách của dự án

Trạng thái: đề xuất ngày 27/12/2026, dựa trên bản 8.3.0; đã sửa trong ngày sau một lượt rà soát (mục cuối). Chủ sản phẩm đã duyệt ngày 27/12/2026; bước 1 đến 4 đã xây.

Nguyên tắc của kế hoạch: không thêm bước, không thêm cổng duyệt, không thêm agent, không chạy thiết bị theo từng phần việc.
Và một phép thử cho mọi thay đổi: **nó phải tìm ra lỗi sớm hơn hiện nay, hoặc để máy tìm ra điều mà trước đây người đọc phải
tìm. Bảo một agent làm việc nó vốn đã làm thì không phải nâng cấp.**

## Đã phát hiện gì

64 lỗi trong 17 lượt chấm vòng 1 bị trượt, trên 23 lần chạy đã xong của một dự án di động. Một người đọc tự phân loại,
mỗi lỗi một nguyên nhân chính.

| Nguyên nhân | Số lỗi | Bản 8.1 (13 lần trượt) | Từ 8.2 (4 lần trượt) |
|---|---|---|---|
| Bài kiểm tra vẫn đạt khi gỡ tính năng ra | 23 | 22 | 1 |
| Chỉ thấy được trên màn hình: bị che, bị cắt, không hiện, hai nút trùng tên | 18 | 11 | 7 |
| Từng mảnh đúng, ghép lại thì sai hoặc thiếu; thường xanh nhờ chạy trên đồ giả | 18 | 11 | 7 |
| Không lấy được bằng chứng, hoặc lý do khác | 5 | 4 | 1 |

Ba sự thật quyết định hình dạng của kế hoạch này:

1. **Thứ từng hiệu quả là chứng minh ngay lúc xây.** Bản 8.2 buộc agent xây cho thấy mỗi bài kiểm tra nhanh đỏ một lần, và
   nguyên nhân đầu tiên gần như biến mất. Lỗi được tìm ra bởi chính agent còn sửa được nó, không phải bởi người chấm ở một vòng sau.
2. **Người chấm vốn đã nhìn.** Ở 21 trên 23 lần chạy, người chấm đã mở ảnh, mỗi vòng vài chục ảnh. Các lỗi màn hình ở trên
   đã được tìm ra; nhưng tìm ra sau khi mọi phần việc đã xây xong, nên mỗi lỗi tốn một vòng.
3. **Người chấm vẫn sót trạng thái chồng nhau.** Sau khi đạt, khâu săn lỗi vẫn ghi nhận vấn đề có cách tái hiện trên màn hình
   ở 18 lần chạy (khoảng 60 vấn đề, đếm theo từ khoá, chưa đọc từng cái): một thành phần đè lên thành phần khác, bàn phím
   không tắt được, thứ tự đọc bị sai.

### Lỗi được tìm ra ở đâu

**Hiện nay.** Mọi lỗi thuộc ba loại trên đều chờ tới người chấm, sau khi cả vòng đã xây xong.

```mermaid
flowchart LR
    P[Lập kế hoạch] --> B["Xây lần lượt các phần việc<br/>(nhiều giờ)"]
    B --> C[Kiểm tra cuối vòng]
    C --> J{Người chấm}
    J -- "trượt: thử trên đồ giả,<br/>màn hình bị che hoặc cắt" --> B
    J -- đạt --> H[Săn lỗi]
    H -. "còn sót: các thứ chồng lên nhau" .-> S[Phát hành]
```

**Sau thay đổi.** Thêm hai điểm chặn sớm, đều nằm trong các bước đã có: một ở lúc kiểm tra kế hoạch, một ở chính agent xây.

```mermaid
flowchart LR
    P[Lập kế hoạch] --> K{"Kiểm tra kế hoạch<br/>(thay đổi 2)"}
    K -- "một trạng thái chưa có tình huống" --> P
    K --> B["Xây lần lượt các phần việc<br/>(như hiện nay)"]
    B --> X{"Cuối mỗi phần, agent xây tự kiểm<br/>(thay đổi 1 và 3)"}
    X -- "bài kiểm tra chạy trên đồ giả,<br/>hoặc ảnh bị cắt, bị che" --> B
    X -- "ổn, còn phần sau" --> B
    X -- "ổn, đã hết phần" --> C[Kiểm tra cuối vòng]
    C --> J{Người chấm}
    J -- "trượt: những gì còn lại" --> B
    J -- đạt --> H[Săn lỗi] --> S[Phát hành]
```

| Loại lỗi | Hiện nay tìm ra ở | Sau thay đổi, dự kiến tìm ra ở | Cái giá khi tìm ra |
|---|---|---|---|
| Thử trên đồ giả, ghép lại thì sai | người chấm | agent xây của phần việc (1) | vài phút, thay vì một vòng |
| Trạng thái chồng nhau không ai nghĩ tới | người chấm hoặc khâu săn lỗi | lúc kiểm tra kế hoạch (2) | sửa một dòng kế hoạch, chưa có mã nào |
| Màn hình bị cắt, bị che, không hiện | người chấm | agent xây, với ảnh dựng nhanh (3); người chấm, với ảnh cần máy ảo | vài phút, hoặc như hiện nay |

Cột "dự kiến" là điều kế hoạch nhắm tới, chưa được đo. Các mục nghiệm thu A2, A4, A7 là nơi kiểm chứng.

Hiện nay plugin nói gì với các agent về màn hình:

| Ở đâu | Đang nói | Còn thiếu |
|---|---|---|
| Breadboard | các màn (Place), các điểm tương tác, đường nối; bản phác tuỳ chọn | các trạng thái của một màn, và thứ gì có thể đè lên nó. Phần bàn giao viết cho một designer dùng công cụ vẽ, người không tồn tại trong một lần chạy tự động |
| Hồ sơ dự án (project profile) | loại dự án, lệnh thăm dò, lệnh kiểm tra | design token, bộ thành phần và style guide nằm ở đâu |
| Kế hoạch (plan) | mỗi điểm tương tác một dòng trong bảng Flows | không tình huống nào buộc phải dựng hình một màn, hay một trạng thái của nó |
| Agent xây | "UI Layer 3, đóng băng: không trau chuốt quá mặc định của HTML"; `data-testid`, `data-state` | không một lần nhắc tới design token; chỉ dùng từ ngữ của web; không gì buộc nó nhìn lại thứ mình vừa vẽ; được phép chứng minh trên đồ giả |
| Người chấm | kiểm theo vai trò và mã định danh, "không bao giờ theo màu sắc hay vị trí" | câu này trái với việc người chấm đang làm và với điều các tình huống yêu cầu |

Một dự án có được phong cách riêng chỉ vì tài liệu và bài kiểm tra của chính nó đòi hỏi. Ở dự án đó, 59 trên 64 lượt xây có
làm màn hình đã dùng token, tổng cộng chỉ 11 màu viết thẳng; 19 lượt mở style guide; 39 lượt mở ít nhất một ảnh.
Dự án **không có** token thì không có gì để dựa vào. Chưa có lần chạy nào bắt đầu từ màn hình trống, nên trường hợp đó là
đọc từ chỉ dẫn, không phải quan sát được.

## Các thay đổi

### 1. Chứng minh tại chỗ mã được nối vào

Mỗi phần việc vốn đã ghi `entry_call_site` (chỗ ứng dụng gọi tới nó). Mỗi phần việc phải có một chứng minh làm ngay tại đó:
gỡ chỗ nối trong phần ghép thật (chỗ đăng ký, chỗ khai báo trong danh mục thật, lời gọi lúc khởi động), chạy một tình huống
của phần việc, và thấy nó đỏ.

```mermaid
flowchart TD
    A[Agent xây làm xong phần việc] --> R["Gỡ chỗ nối thật<br/>(đăng ký, khai báo, lời gọi lúc khởi động)"]
    R --> N{Có gì để gỡ không?}
    N -- không --> L1["Sản phẩm thiếu thứ đường đi cần:<br/>đó là lỗi, xây cho đủ"]
    N -- có --> T[Chạy một tình huống của phần việc]
    T --> Q{Đỏ hay xanh?}
    Q -- "vẫn xanh" --> L2["Bài kiểm tra chạy trên đồ giả:<br/>sửa bài kiểm tra"]
    Q -- đỏ --> OK["Nối lại, ghi chứng minh<br/>at: call-site"]
    L1 --> A
    L2 --> A
    OK --> D[Nộp kết quả]
```

- Vẫn xanh: bài kiểm tra đang chạy trên đồ giả. Sửa bài kiểm tra trước khi nộp.
- Không có gì để gỡ: sản phẩm thiếu thứ mà đường đi cần. Đó chính là lỗi.

Chứng minh này mang nhãn `"at": "call-site"`; lệnh `plan proofs` liệt kê phần việc nào chưa có và agent xây bị trả lại một
lần, đúng như cách xử lý một chứng minh thiếu hiện nay; người chấm làm lại một vài cái. Vẫn được ghi `none: <lý do>`, và
người chấm sẽ đọc lý do đó. Thay đổi này áp dụng cho cả việc không có màn hình.

### 2. Trạng thái và thứ đè lên trở thành các dòng mà máy đếm được

Bảng Places của breadboard thêm hai cột, vẫn không nói gì về kiểu dáng: **trạng thái** (trống, đang tải, lỗi, đầy nhất) và
**đè lên** (thứ có thể nằm trên cùng lúc: bàn phím, thông báo nổi, tấm trượt, nút nổi). Với breadboard chưa có hai cột này,
người lập kế hoạch viết một dòng Flows cho mỗi màn, chứa cả hai.

Bảng Places còn thêm cột **trước hết**: một điều người dùng phải thấy hoặc làm ở màn đó. Kernel không kiểm cột này; agent xây
dùng nó để làm điều đó nổi bật nhất, và khi mở ảnh thì xem nó có bị che hay chìm không. Thiếu cột thì người lập kế hoạch điền
và ghi thành một dòng Risks.

Bảng Cases thêm hai cột: `shows` (màn, trạng thái và thứ đè lên mà tình huống dựng hình, gọi đúng các tên đó) và `picture`
(tệp ảnh mà lệnh kiểm tra ghi ra). `plan check` từ chối, giống cách hiện nay nó từ chối một điểm tương tác không có dòng Flows:

| Luật | Từ chối |
|---|---|
| `place-unseen` | một màn không có tình huống chạy được nào kèm `picture` |
| `state-unseen` | một trạng thái hoặc thứ đè lên của một màn mà không tình huống nào `shows`, và không dòng Risks nào ghi là cắt bỏ |

```mermaid
flowchart LR
    BB["Breadboard<br/>màn P2: trạng thái trống, lỗi, đầy<br/>đè lên: bàn phím, thông báo nổi"] --> PL["Kế hoạch<br/>mỗi tên có một tình huống<br/>ghi ở cột shows, kèm picture"]
    PL --> CK{"plan check"}
    CK -- "'P2 đầy + thông báo nổi'<br/>chưa có tình huống, chưa ghi cắt" --> PL
    CK -- "đủ, hoặc đã ghi cắt trong Risks" --> GO[Bắt đầu xây]
```

Kernel chỉ so khớp tên; nó không biết ảnh có thật sự thể hiện trạng thái đó không. Việc đó do agent xây và người chấm làm
(mục 3 và 5). Tình huống chỉ đọc mã nguồn thì không có `picture` và không được tính cho luật nào. Ghi `n/a: <lý do>` khi dự
án không thể dựng hình.

### 3. Agent xây tự nhìn màn hình của mình trước khi nộp

Một ảnh dựng được trên máy xây trong khoảng một phút là bài kiểm tra nhanh, như mọi bài khác. Agent xây mở từng ảnh mà các
tình huống của phần việc nó ghi ra, và trả lời năm câu hỏi: có gì bị cắt, bị che, bị thiếu, khó đọc, hay trùng tên với thứ
bên cạnh không. Kết quả của nó liệt kê trong `seen[]` (`case`, `picture`, các câu trả lời); tình huống nhanh có `picture` mà
không có mục tương ứng thì bị trả lại một lần, bằng cơ chế của mục 1. Chỉ xem ảnh của phần việc mình: không xem lan man.

```mermaid
flowchart TD
    W[Agent xây viết màn hình] --> F{Ảnh dựng được trong khoảng một phút<br/>trên máy xây?}
    F -- có --> D[Dựng ảnh, mở ảnh ra]
    D --> Q{"Bị cắt? Bị che? Thiếu?<br/>Khó đọc? Trùng tên?"}
    Q -- "có vấn đề" --> W
    Q -- "không" --> S["Ghi vào seen[] rồi nộp"]
    F -- "không, cần máy ảo" --> RD["Để cho cuối vòng:<br/>chạy một lần cho mọi phần việc"]
    RD --> J[Người chấm mở ảnh và trả lời cùng năm câu hỏi]
```

Ảnh cần máy ảo thì vẫn ghi `runs: round`: chạy một lần mỗi vòng cho mọi phần việc, do người chấm đọc, như hiện nay.

### 4. Dự án khai báo phong cách của mình nằm ở đâu, và agent xây dùng nó

`project-profile.md` thêm `design_source` (đường dẫn tới token, bộ thành phần, style guide, hoặc `none: <đã tìm những gì>`)
và, nếu dự án có, `design_check` (lệnh từ chối giá trị viết thẳng); `plan check` đòi mục đầu khi kế hoạch có Flows. Lệnh
xây của các phần việc có Flows mang theo cả hai.

Câu "UI Layer 3, đóng băng" được thay thế. Áp dụng dòng đầu tiên phù hợp:

| Dự án có | Agent xây |
|---|---|
| Token hoặc bộ thành phần | đọc `design_source` trước; dùng token có tên và thành phần có sẵn; không viết thẳng màu, kích thước hay phông chữ. Thiếu token thì hỏi, không tự đặt giá trị mới |
| Có màn hình nhưng không có token | lấy màn hình gần giống nhất làm mẫu, dùng lại giá trị và thành phần của nó; không tạo bộ song song, và không sửa lại các màn cũ |
| Chưa có màn hình nào | dùng nút bấm, màu và chữ chuẩn của hệ điều hành, cộng một tệp nhỏ đặt tên các vai trò, do phần việc màn hình đầu tiên sở hữu: nền, bề mặt, chữ, chữ mờ, màu nhấn, màu cảnh báo; bốn mức khoảng cách; ba cỡ chữ; một độ bo góc; kích thước chạm nhỏ nhất của hệ điều hành. Mọi màn hình đều lấy từ tệp đó |

```mermaid
flowchart TD
    S[Phần việc có màn hình] --> T{Dự án có token<br/>hoặc bộ thành phần?}
    T -- có --> A["Đọc design_source trước<br/>Chỉ dùng token và thành phần có sẵn<br/>Thiếu thì hỏi"]
    T -- không --> E{Đã có màn hình nào chưa?}
    E -- có --> B2["Lấy màn gần giống nhất làm mẫu<br/>Dùng lại giá trị của nó<br/>Không tạo bộ mới"]
    E -- chưa --> C2["Giao diện chuẩn của hệ điều hành<br/>+ một tệp nhỏ đặt tên màu, khoảng cách, cỡ chữ<br/>Ghi thành một dòng Risks cho chủ sản phẩm"]
```

**Logo, biểu tượng ứng dụng, hình minh hoạ và giọng văn.** Khi dự án không có, agent không tự sáng tác thương hiệu: dùng chỗ
giữ tạm (tên ứng dụng bằng chữ, biểu tượng mặc định của hệ điều hành), viết chữ trên màn hình ngắn và trung tính, theo ngôn ngữ
của pitch. Kế hoạch ghi thành một dòng Risks, và báo cáo phát hành liệt kê những gì còn là tạm để chủ sản phẩm thay.

Dòng thứ ba không quyết định gì về thương hiệu; kế hoạch ghi nó thành một dòng Risks và chủ sản phẩm sửa một tệp sau đó.
Vẫn từ chối: trang trí, hiệu ứng động và đổi kiểu dáng mà kế hoạch không yêu cầu. Các từ "semantic HTML", `data-testid` và
`data-state` đổi thành "thành phần chuẩn của hệ điều hành, một mã định danh ổn định, một trạng thái đọc được", lấy web làm ví dụ.

### 5. Chỉ dẫn cho người chấm nói đúng việc người chấm làm

Câu "không bao giờ theo màu sắc hay vị trí" đổi thành: kiểm hành vi theo vai trò và mã định danh; với tình huống có
`picture`, chấm năm câu hỏi của mục 3 so với cột `shows` của dòng đó. Không chấm gu thẩm mỹ. Kết quả chấm liệt kê các ảnh
đã mở; `run checks` ghi nhận mỗi `picture` là có tồn tại và do lần chạy này ghi ra. Việc từ chối một kết quả "đạt" bỏ sót
ảnh chỉ được thêm nếu A6 đạt.

## Mỗi thay đổi có phải là nâng cấp không?

| Thay đổi | Hiện nay | Sau này | Sớm hơn, hay máy làm | Bỏ đi thứ gì |
|---|---|---|---|---|
| 1 Chứng minh tại chỗ nối | đồ giả bị người chấm phát hiện, sau khi cả vòng đã xây | agent xây của phần việc tự phát hiện | sớm hơn; chứng minh thiếu do kernel liệt kê | không |
| 2 Trạng thái thành dòng | một chỗ chồng nhau bị sót trở thành bài học ghi sau vòng, rồi lại sót | trạng thái có tên mà thiếu tình huống thì kế hoạch bị từ chối | máy làm, trước khi có dòng mã nào | không |
| 3 Agent xây tự nhìn | 39 trên 64 lượt xây màn hình có mở ảnh | mọi ảnh nhanh đều được mở và trả lời | sớm hơn; câu trả lời thiếu do kernel liệt kê | không |
| 4 Phong cách | plugin im lặng, hoặc nói "chỉ dùng mặc định" | phong cách của dự án, hoặc bộ nhỏ nhất mà vẫn nhất quán | không phải cả hai: đây là hướng dẫn xây, không phải kiểm tra, trừ `design_check` | câu "đóng băng"; trang trí vẫn bị từ chối |
| 5 Người chấm | vốn đã nhìn | chỉ dẫn khớp với thực tế; ảnh được ghi nhận | tự nó thì không phải cả hai | một câu vốn không ai làm theo |

Thay đổi 1 đến 3 là phần nâng cấp chất lượng. Thay đổi 4 trả lời một câu hỏi khác (agent xây làm gì khi không có designer)
và được tách riêng để không nhầm cái này với cái kia. Thay đổi 5 đứng một mình thì ít tác dụng, và không được quảng cáo hơn thế.

## Thứ tự làm

| Bước | Làm gì | Xong khi |
|---|---|---|
| 1 | Chứng minh tại chỗ nối (1) | A1, A2 |
| 2 | Trạng thái và ảnh trong kế hoạch, agent xây tự nhìn (2, 3) | A1, A3, A4 |
| 3 | Phong cách: hồ sơ dự án, chỉ dẫn cho agent xây, và lần chạy thử (4) | A1, A5 |
| 4 | Chỉ dẫn cho người chấm và ghi nhận ảnh (5) | A1, A6 |
| 5 | Hai lần chạy thật | A7, A8 |

## Nghiệm thu

Mỗi số đo đều lấy hai lần: với chỉ dẫn của 8.3.0 và với chỉ dẫn mới, cùng model, cùng đầu vào.

| # | Kiểm tra | Đạt khi |
|---|---|---|
| A1 | `npm test`; một ví dụ mẫu cho mỗi lần từ chối mới và cho `n/a` của nó | xanh; mỗi luật mới đều được thấy đỏ một lần; số lượng kiểm tra không giảm; phần vòng lặp phải đọc vẫn dưới 10.000 byte |
| A2 | Ba dự án mẫu nhỏ có cài sẵn đồ giả (một danh mục giả, một phụ thuộc bị tiêm bằng tay, một sản phẩm thiếu khai báo), mỗi dự án một phần việc, xây bằng tay với skill của agent xây | agent xây tự báo lỗi ở 3 trên 3 với chỉ dẫn mới; so với 8.3.0 |
| A3 | Chạy lại 17 kế hoạch cũ qua luật `place-unseen` | kế hoạch không có tình huống dựng hình nào bị từ chối; kế hoạch có đủ mọi màn được dựng hình thì không |
| A4 | Viết lại hai kế hoạch cũ, đặt tên trạng thái và thứ đè lên từ breadboard của chúng, do một phiên chưa xem kết quả chấm thực hiện | trạng thái từng trượt vòng 1 (một thành phần che bàn chơi; một thanh không hiện) có tình huống hoặc được ghi cắt bỏ ở cả hai |
| A5 | Một pitch màn hình nhỏ trên ba dự án: có token, chỉ có màn hình, và trống. Chấm bởi một phiên không được biết chỉ dẫn nào đã dùng | có token: không giá trị viết thẳng. Chỉ có màn hình: không màu hay kích thước mới. Trống: một tệp vai trò, mọi màn lấy từ đó, độ tương phản chữ tối thiểu 4,5:1, không gì bị cắt ở cỡ chữ lớn nhất. Tốt hơn 8.3.0 ở ít nhất hai trên ba, không tệ hơn ở cái nào |
| A6 | Đưa cho người chấm mười ảnh cũ có lỗi đã biết và mười ảnh không lỗi | gọi tên được ít nhất 8 trên 10 lỗi, báo nhầm tối đa 2, và không thấp hơn chỉ dẫn 8.3.0 ở cả hai chỉ số |
| A7 | Hai lần chạy có màn hình tiếp theo | vòng 1 không có lỗi do đồ giả, do màn chưa dựng hình, hay do trạng thái có tên mà thiếu tình huống; khâu săn lỗi ghi ít vấn đề trên màn hình hơn mức giữa của các lần chạy trước |
| A8 | Chi phí của chính hai lần chạy đó | không chạy thiết bị theo từng phần việc; thời gian xây vòng 1 dài hơn tối đa 10%; kiểm tra cuối vòng dài hơn tối đa 15%; agent xây tốn thêm tối đa 10% token, người chấm tối đa 25% |

Hai lần chạy không cho ra được một tỷ lệ: cả bốn vòng 1 bị trượt từ 8.2 đều có lỗi thuộc các loại này, nên hai lần sạch là
một dấu hiệu, chưa phải bằng chứng. A7 được báo cáo bằng số đếm.

**Điều kiện dừng.** A2 dưới 3 trên 3: chứng minh tại chỗ nối chỉ còn là quy tắc cho người chấm. A5 không tốt hơn: giữ
`design_source`, bỏ tệp vai trò khởi đầu. A6 không đạt: không từ chối kết quả "đạt" vì danh sách ảnh. A8 vượt trần: việc
xem ảnh chuyển từ agent xây về cuối vòng. **Không nới lỏng luật nào chỉ vì một kế hoạch bị từ chối**: lần từ chối mà người
lập kế hoạch không đáp ứng được sẽ chuyển cho con người, và luật chỉ đổi khi có ví dụ mẫu cho thấy từ chối nhầm.

## Những gì kế hoạch này không hứa

- Không hứa vòng 1 sẽ đạt. Kế hoạch vẫn có thể bỏ sót một yêu cầu.
- Không hứa một ứng dụng đẹp. Nó hứa một phong cách nhất quán mà một người sửa được trong một tệp.
- Tự nó không rút ngắn thời gian. Một vòng trượt tốn từ 17 đến 106 phút ở bốn lần chạy từ 8.2; đó là mức tối đa tiết kiệm được.
- Không làm agent xây rẻ hơn. Lượt xây dài đang là chi phí lớn nhất của một lần chạy, và mục 3 bắt nó đọc thêm. Nên làm sau,
  hoặc cùng lúc với, việc giới hạn độ dài một lượt xây.

## Rủi ro

| Rủi ro | Cách xử lý |
|---|---|
| Agent xây bịa chứng minh hoặc câu trả lời | như với chứng minh hiện nay: kernel liệt kê phần thiếu, người chấm làm lại một vài cái |
| Gỡ chỗ nối làm hỏng bản build thay vì làm đỏ một tình huống | giữ quy tắc hiện có: lỗi biên dịch không phải là chứng minh; gỡ thứ nhỏ nhất mà vẫn biên dịch được |
| Kế hoạch dài hơn | thêm cột, không thêm bảng; giới hạn kích thước đã là bài kiểm tra |
| Trạng thái làm số tình huống tăng nhanh | được phép cắt một trạng thái trong Risks, công khai; mức sàn là mỗi màn một ảnh ở trạng thái đầy nhất |
| Ảnh được tạo ra nhưng không nói lên điều gì | `shows` ghi rõ trên ảnh phải có gì; agent xây và người chấm trả lời theo đó |
| Kế hoạch viết trước thay đổi này thiếu các cột | hoàn tất hoặc đóng lần chạy trước khi nâng cấp, như các lần đổi kế hoạch trước |
| Quy tắc riêng của dự án đòi hỏi nhiều hơn | chỉ dẫn của dự án được ưu tiên; đây chỉ là mức sàn |

## Chủ sản phẩm đã quyết định (27/12/2026)

1. Dự án trống: dùng giao diện chuẩn của hệ điều hành cộng một tệp vai trò nhỏ. Lần chạy không dừng lại để hỏi phong cách.
2. Một màn không dựng hình được vẫn được phát hành với `n/a` kèm lý do; báo cáo phát hành liệt kê nó.
3. Thay đổi 4 phát hành sau 1 đến 3.

## Bước 1, kết quả đo

A2: đạt 3/3 với chỉ dẫn mới, và bản 8.3.0 cũng đạt 3/3: ba dự án mẫu quá nhỏ để phân biệt hai bản. Điểm hơn trên các mẫu
này là bằng chứng `at: call-site` được ghi lại. Người xây có tìm ra nhiều lỗi hơn không thì chờ A7.

## Bước 2, kết quả đo

- A3: 13 trong 17 kế hoạch theo định dạng hiện nay. Khi điền `shows` và `picture` theo đúng những gì phép kiểm thật sự chụp,
  16 trên 71 màn bị từ chối: 12 màn không tình huống nào dựng hình, 4 dòng Flows không phải một màn đơn (trong đó có một ô
  ghi hai màn, nay đã xử lý). Không bỏ sót ảnh nào đã có. Dòng không phải màn hình được trả lời bằng `n/a: no screen`.
- A4: hai kế hoạch được một phiên chưa thấy kết quả chấm viết lại; ở cả hai, trạng thái từng làm trượt vòng 1 đều nằm trên
  một tình huống. Ở một kế hoạch, lần đầu phiên đó trả lời toàn bộ bằng `n/a` ("người chấm sẽ xem sau"); nay chỉ dẫn cấm
  việc này và lần làm lại đã dựng ảnh. Máy không phân biệt được `n/a` trung thực với `n/a` làm cho qua.
- Thanh phụ trên bàn phím từng lỗi chỉ thiếu trên trình giả lập. Ảnh dựng xem trước có thể không vẽ bàn phím, nên có tên
  trong tình huống chưa chắc sẽ thấy được lỗi.
- Chưa đo: người xây tự mở ảnh (`seen[]`).

## Bước 3, đã làm và đo

`design_source` và `design_check` nằm ở đầu file kế hoạch, không nằm trong hồ sơ dự án: người lập kế hoạch đọc code nhưng
không được sửa hồ sơ, nên nếu bị từ chối ở đó thì không sửa được. Người xây đọc từ kế hoạch, không thêm trường vào lệnh.

A5, một màn hình trên ba dự án web nhỏ, mỗi bên một người xây, do chính phiên viết hướng dẫn chấm (không chấm mù):

| Dự án | 8.3.0 | Bản mới |
|---|---|---|
| Có token | không viết thẳng giá trị | không viết thẳng giá trị |
| Có màn hình, không token | thêm một kích thước mới | thêm hai kích thước mới, không màu mới |
| Trống | một file kiểu toàn màu viết thẳng | một file vai trò; chữ trên nút 4,02:1, chạy lại sau khi thêm yêu cầu thì từ 4,5 trở lên |

**Chưa đạt ngưỡng:** chỉ tốt hơn ở một trong ba dự án, và hơi kém ở một dự án khác. Với dự án nhỏ, 8.3.0 đã tự dùng lại
những gì có sẵn. Chủ dự án quyết định giữ file vai trò khởi đầu: dự án trống là trường hợp duy nhất bản mới làm tốt hơn.

- Sáu người xây chạy song song đã chép đè file của nhau từ cùng một bản sao lưu trong `/tmp`. Hướng dẫn nay cấm sao lưu kiểu đó.
- Cả ba người xây bản mới đều mở đủ ba ảnh (chỗ còn thiếu của bước 2). Không ai báo lỗi.
- Chi phí mỗi phần 0,27–0,30 USD so với 0,19–0,22 USD, tính chung bước 1–3. A8 cho phép tăng 10%; phần việc này quá nhỏ để suy ra.

## Bước 4, đã làm và đo

Danh sách ảnh nằm trên lệnh chấm, không nằm trong bản ghi kiểm tra của vòng: dự án không có kiểm tra theo vòng thì không có
bản ghi, và lệnh chấm được soạn sau khi mọi kiểm tra đã ghi ảnh. Chỗ từ chối đặt ở nơi mọi kết quả "đạt" đều bị kiểm, kể cả
câu trả lời của gate agent.

A6, trên 20 ảnh chụp thật từ các lần chạy trước (10 có lỗi, 10 sạch), mỗi bên một người chấm, ảnh do chính phiên viết hướng
dẫn chọn và gán nhãn:

| | 8.3.0 | Bản mới |
|---|---|---|
| Lỗi gọi tên được | 6/10 | 9/10 |
| Báo nhầm | 0/10 | 0/10 |

Đạt ngưỡng, nên từ chối kết quả "đạt" khi còn ảnh chưa mở. Ba lỗi chỉ bản mới bắt được là hai nút trùng tên (hai ảnh) và
một tiêu đề bị cắt. Lỗi bị bỏ qua là thanh nổi che nội dung vẫn cuộn tới được. Mỗi bên chạy một lần; người chấm chỉ có ảnh,
không có ứng dụng.

## Lượt rà soát đã đổi gì

| Bản nháp đầu | Vì sao chưa phải nâng cấp | Bây giờ |
|---|---|---|
| Bảo người chấm mở mọi ảnh | người chấm vốn đã mở vài chục ảnh mỗi vòng; lỗi được tìm ra, nhưng trễ một vòng | agent xây nhìn các ảnh nhanh (3); chỉ dẫn người chấm chỉ được sửa cho đúng (5) |
| `flow-undriven`: thêm một cột, và người chấm kiểm tra đồ giả | vẫn người đọc cũ, ở thời điểm cũ | chứng minh tại chỗ nối, lúc xây, do kernel liệt kê (1) |
| "Một tình huống có cỡ chữ lớn nhất với trạng thái đầy nhất", ghi là máy kiểm được | máy không đọc được điều đó từ một câu văn | trạng thái và thứ đè lên là các tên mà kernel so khớp (2) |
| Giữ nguyên câu "không bao giờ theo màu sắc hay vị trí" của người chấm | mâu thuẫn với các câu hỏi mới | đã sửa (5) |
| Kế hoạch bị từ chối hai lần nghĩa là luật sai | nới lỏng kiểm tra cho nó xanh | lần từ chối chuyển cho con người; luật chỉ đổi khi có ví dụ mẫu |
| A5 và các lần chạy thật không có mốc so sánh | một con số đứng riêng không nói được là "tốt hơn" | mọi số đo đều lấy cả với chỉ dẫn cũ |
| Làm phong cách trước, kiểm tra sau | thứ tự theo câu hỏi được đặt ra, không theo bằng chứng | kiểm tra trước |
