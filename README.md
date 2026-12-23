# Wealthier

Ứng dụng web quản lý tài chính cá nhân: theo dõi tài sản ròng, danh mục đầu tư vàng & cổ phiếu Việt Nam, sổ thu chi và quản lý công nợ.

## Tính năng chính

- **Tổng quan (Dashboard):** Biểu đồ và thống kê tài sản ròng, phân bổ tài sản.
- **Danh mục đầu tư (Portfolio):** Theo dõi cổ phiếu Việt Nam (HOSE/HNX) và vàng trong nước, tự động đồng bộ giá thị trường qua proxy server (Yahoo Finance & Mi Hồng). Khi không kết nối được API ngoài, app tự dùng giá tham chiếu cục bộ (`simulated`).
- **Sổ thu chi (Transactions):** Ghi chép, lọc và quản lý các giao dịch thu/chi.
- **Quản lý công nợ (Debts):** Theo dõi các khoản vay/cho vay.
- **Lưu trữ & Đồng bộ:** Lưu cục bộ qua `localStorage` và hỗ trợ đồng bộ thời gian thực qua Firebase Firestore.
- **Giao diện:** Hỗ trợ chế độ sáng/tối (`light` / `dark`).

## Yêu cầu

- [Node.js](https://nodejs.org/) (khuyến nghị bản LTS mới; riêng lệnh `npm run start` gọi trực tiếp `node server.ts` nên cần phiên bản Node hỗ trợ chạy TypeScript gốc)
- `npm`

## Cài đặt và chạy local

1. **Cài đặt dependencies:**

   ```bash
   npm install
   ```

2. **Khởi chạy ở chế độ phát triển:**

   ```bash
   npm run dev
   ```

   Server mặc định chạy tại `http://localhost:3000`. Có thể đổi cổng bằng biến môi trường `PORT`.

3. **Build và chạy production:**

   ```bash
   npm run build
   NODE_ENV=production npm run start
   ```

   Trên Windows PowerShell:

   ```powershell
   npm run build
   $env:NODE_ENV="production"; npm run start
   ```

> **Lưu ý về `.env.example`:** File `.env.example` có sẵn `GEMINI_API_KEY` và `APP_URL` từ template gốc, nhưng hiện **không được dùng** trong mã nguồn. Bạn không cần tạo `.env.local` hay điền API key để chạy Wealthier.

## Tự dùng Firebase riêng

Hiện tại file `src/firebase.ts` đang chứa cấu hình Firestore của project mặc định (`wealthier-396f3`). Nếu muốn lưu dữ liệu trên tài khoản Firebase của riêng bạn:

1. Tạo một project trên [Firebase Console](https://console.firebase.google.com/) và bật **Cloud Firestore**.
2. Thay đối tượng `firebaseConfig` trong `src/firebase.ts` bằng cấu hình Web App của bạn.
3. Cấu hình **Firestore Security Rules** phù hợp trước khi đưa lên môi trường thật.

Các collection đang được `src/services/cloudSync.ts` sử dụng: `transactions`, `stocks`, `gold`, `debts`, `settings`.

## Các script có sẵn

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy Express + Vite middleware ở chế độ dev (có proxy `/api/*`). |
| `npm run build` | Build frontend ra thư mục `dist/`. |
| `npm run start` | Chạy `node server.ts` (đặt `NODE_ENV=production` để phục vụ từ `dist/`). |
| `npm run preview` | Xem trước bản build bằng Vite (lưu ý: không có API proxy `/api/*` của Express). |
| `npm run lint` | Kiểm tra kiểu dữ liệu TypeScript (`tsc --noEmit`). |
| `npm run clean` | Xóa `dist` và `server.js` (dùng lệnh `rm -rf`, phù hợp bash/Unix). |

## API nội bộ (`server.ts`)

- `GET /api/market-prices?symbols=VCB,FPT` — Lấy giá cổ phiếu Việt Nam (`*.VN` từ Yahoo Finance) và giá vàng trong nước (Mi Hồng). Tối đa 30 mã cổ phiếu mỗi lần gọi.
- `GET /api/stock-quote?symbol=VCB` — Tra cứu giá của một mã cổ phiếu cụ thể.

## Cấu trúc thư mục

```text
├── server.ts                  # Express server, Vite middleware & API proxy giá thị trường
├── src/
│   ├── App.tsx                # Khung ứng dụng chính & điều hướng tab
│   ├── firebase.ts            # Khởi tạo Firebase & Firestore
│   ├── components/            # Các view & modal (Dashboard, Portfolio, Transactions, Debts...)
│   ├── data/seedData.ts       # Dữ liệu mẫu & bảng giá tham chiếu
│   ├── services/              # Đồng bộ Firestore & gọi API giá thị trường
│   ├── types/finance.ts       # Định nghĩa kiểu TypeScript
│   └── utils/                 # Tính toán tài chính, test & lưu trữ localStorage
├── vite.config.ts
└── tsconfig.json
```

## Công nghệ sử dụng

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Recharts, Lucide React, Motion
- **Backend proxy:** Express 4
- **Database / Sync:** Firebase Firestore & `localStorage`
