# DUI — Linux sunucu istemcisi

DUI, Linux sunucularını SSH üzerinden yöneten bir masaüstü uygulamasıdır. SSH istemcisi, SFTP dosya yöneticisi, uzak kod editörü, terminal, PM2 yöneticisi, sistem izleme, ağ/tünel yönetimi, dağıtım yöneticisi ve ajan tabanlı bir AI asistanı (DUI AI) aynı uygulamada.

## Yığın

- **Masaüstü:** Tauri 2, Rust (tokio, russh, russh-sftp, rusqlite, keyring, reqwest)
- **Arayüz:** React 19, TypeScript (strict), Vite 8, Tailwind CSS 4, Radix UI, lucide-react, Zustand, TanStack Query, Recharts, Monaco, xterm.js
- **AI:** Google Gemini (function calling), sağlayıcı arayüzü ile soyutlanmış

## Geliştirme

```bash
npm install
npm run tauri dev       # uygulamayı geliştirme modunda başlatır
npm run tauri build     # platform paketlerini üretir
```

Gereksinimler: Node 20+, Rust stable, [Tauri 2 önkoşulları](https://v2.tauri.app/start/prerequisites/) (Windows'ta WebView2 + MSVC, Linux'ta webkit2gtk-4.1, libsecret).

## Doğrulama

```bash
npx tsc -b --noEmit         # TypeScript
npx eslint src              # lint
npx prettier --check "src/**/*.{ts,tsx,css}"
npx vitest run              # frontend birim testleri
cd src-tauri
cargo fmt --check && cargo clippy --all-targets && cargo test
```

`cargo test`, süreç içinde çalışan bir russh SSH sunucusuna karşı uçtan uca bağlantı testi içerir (host key doğrulama, parola kimlik doğrulama, komut çalıştırma).

## Mimari

```
src-tauri/src
├── core/        hata tipi, olaylar, denetim kaydı, uygulama durumu
├── database/    SQLite şeması, göçler, depolar (gizli bilgi içermez)
├── security/    shell quoting, yol doğrulama, komut risk sınıflandırma, OS kimlik deposu
├── ssh/         Connection Manager (sunucu başına tek çoklanmış oturum), kimlik doğrulama, host key
├── sftp/        dosya işlemleri, güvenli kaydetme, aktarım kuyruğu, yerel dosya sistemi
├── terminal/    PTY oturumları (xterm.js'e IPC kanalı)
├── pm2/ system/ monitoring/ network/ deployment/
├── ai/          sağlayıcı arayüzü, Gemini, araç kaydı, izin yöneticisi, ajan döngüsü
└── commands/    ince Tauri komut sarmalayıcıları
src
├── components/  kabuk (sidebar, üst bar, AI paneli, komut paleti) ve UI kiti
├── features/    sayfalar (her özellik kendi klasöründe)
├── services/    tipli backend çağrıları
├── stores/      Zustand durumları
└── types/       backend DTO tipleri
```

Ayrıntılar ve kurallar: [`docs/FRONTEND_GUIDE.md`](docs/FRONTEND_GUIDE.md), ilerleme: [`PROGRESS.md`](PROGRESS.md).

## Lisans

DUI, [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only) ile lisanslanmıştır.
DUI'yi veya değiştirilmiş bir sürümünü dağıtan ya da ağ üzerinden kullanıcılara sunan herkes,
kaynak kodunu aynı lisansla paylaşmak zorundadır. Farklı koşullarla (örneğin kapalı kaynak ticari
kullanım) lisans için proje sahibiyle iletişime geçin.
