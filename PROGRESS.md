# DUI — İlerleme

_Son güncelleme: 2026-12-12_

## Güncel durum

Milestone 1–8'in tamamı uygulandı. Milestone 9 (cila ve sürüm) kısmen yapıldı: statik doğrulamalar, testler ve güvenlik incelemesi düzeltmeleri tamam. Gerçek bir sunucuya karşı salt-okuma uçtan uca test geçti ve Windows paketleri üretildi; yazma akışları ve arayüzün elle denenmesi henüz yapılmadı (aşağıya bakın).

## Tamamlananlar

### Milestone 1 — Temel
- Tauri 2 + React 19 + TypeScript (strict) + Vite 8 + Tailwind 4. Referans HTML'deki tasarım token'ları ve bileşen sınıfları birebir taşındı (`src/styles/globals.css`).
- Daraltılabilir sol kenar çubuğu, sağ AI paneli ve ana çalışma alanı. Hepsi bağımsız ve kalıcı durumlu.
- Komut paleti (Ctrl/⌘K): sayfalar, eylemler, sunucular ve komut parçacıkları.
- SQLite (WAL, göçler). Bölüm altında listelenen tüm tablolar mevcut.
- Terminal ve editör sayfaları gezinmede bağlı kalır, oturumlar kaybolmaz.

### Milestone 2 — SSH altyapısı
- Sunucu profilleri: grup, favori, ortam, etiket, sunucu başına AI kipi, otomatik yeniden bağlanma.
- Kimlik doğrulama: parola, özel anahtar (+ parola), SSH ajanı (Windows'ta OpenSSH ajanı/Pageant).
- Host key doğrulama: bilinmeyen anahtar hiçbir zaman sessizce kabul edilmez; değişen anahtar MITM uyarısıyla gösterilir.
- Connection Manager: sunucu başına tek çoklanmış SSH oturumu. SFTP, PTY, exec ve tüneller aynı oturumu kullanır.
- Watchdog: gecikme ölçümü, kopma tespiti, artan aralıklarla yeniden bağlanma (host key / kimlik hatalarında yeniden denemez).
- `~/.ssh/config` içe aktarma, bağlantı testi.

### Milestone 3 — Dosya yöneticisi
- Uzak SFTP ve yerel panel. Panel arası sürükle-bırak (pointer olayları) ve işletim sisteminden dosya bırakma.
- Oluştur, sil, yeniden adlandır, taşı, kopyala, chmod/chown, sembolik bağ, zip/tar/gz, arama (ad/içerik), klasör boyutu, checksum.
- Transfer kuyruğu: 3 eşzamanlı aktarım, ilerleme, hız, duraklat/sürdür (kaldığı yerden), iptal ve geçmiş.

### Milestone 4 — Terminal ve editör
- xterm.js + gerçek SSH PTY: sekmeler, bölünmüş görünüm, yeniden boyutlandırma, arama, kopyala/yapıştır, geçmiş, komut parçacıkları ve dışa aktarma.
- Monaco: yerel olarak paketlenmiş (CDN yok), sekmeler ve kaydedilmemiş değişiklik göstergesi.
- Güvenli kaydetme: SHA-256 ile çakışma tespiti, isteğe bağlı yedek, geçici dosya + atomik rename ve izinlerin korunması.
- Uzak değişiklik tespiti ve fark görünümü, otomatik kaydetme, JSON biçimlendirme.

### Milestone 5 — PM2 ve sistem
- PM2 (CLI, ajan kurulmaz): liste, işlemler, ölçekleme, loglar (canlı), ortam değişkenleri, yeni uygulama, ecosystem, save/startup/resurrect.
- systemd: servisler, durum, loglar ve işlemler. SSH'yi durdurma engellenir.
- Cron (tablo + ham düzenleyici), kullanıcı/grup yönetimi, diskler (df + lsblk), bellek, hostname ve saat dilimi.
- Paket yönetimi: apt, dnf, yum, pacman, zypper, apk. Dağıtım algılanır; yalnızca uyumlu işlemler gösterilir.

### Milestone 6 — İzleme ve ağ
- Ajansız metrikler (/proc üzerinden): CPU, RAM, swap, disk, ağ, disk G/Ç, yük, sıcaklık. Grafikler ve sağlık uyarıları (uyarılar her sayfada çalışır).
- Log gezgini: journal, auth, syslog, dosya, PM2. Sorgu ve canlı akış.
- Tüneller: yerel (-L), uzak (-R), SOCKS5 (-D). Port çakışma kontrolü var; tüneller oturumla birlikte durur ve yeniden bağlanınca otomatik başlar.
- Dinleyen portlar, aktif bağlantılar, ping, traceroute, DNS.
- UFW yönetimi: etkinleştirmeden önce SSH otomatik olarak izinli yapılır.

### Milestone 7 — Dağıtım
- Git pipeline'ı: clone/pull → .env → install → build → PM2 reload/start → sağlık kontrolü.
- Canlı adımlar ve log, geçmiş, önceki commit'e geri alma, iptal.

### Milestone 8 — DUI AI
- Sağlayıcı arayüzü + Gemini (function calling). Model merkezi olarak tanımlı (`gemini-flash-latest` → `gemini-2.5-flash` yedek); kullanıcı model seçmez.
- Araç kaydı: 21 tipli araç. Rust araç yürütmeyi sahiplenir; `execute_command` risk sınıflandırmasından geçer.
- İzin yöneticisi:
  - Kipler: sor / akıllı / elle.
  - Engellenen komutlar hiçbir kipte çalışmaz.
  - Kritik işlemler sunucu adı yazılarak onaylanır.
  - Hassas dosya okuma (.env, anahtarlar) onay ister.
  - Yollar sunucu tarafında çözülür (symlink ve `..` koruması).
- Plan kartları, adım adım yürütme, onay kartları, iptal, sohbet geçmişi (SQLite) ve denetim kaydı.
- Bağlam ekleme: dosya, terminal seçimi, log, PM2 uygulaması, servis, dağıtım çıktısı.

### Genel
- Kurulum sihirbazı (6 adım, atlanabilir, kaldığı yerden devam eder) ve Ayarlar. Etkinlik geçmişi: kullanıcı ve AI işlemlerinin denetim kaydı.
- Kimlik bilgileri ve Gemini anahtarı işletim sistemi kimlik deposunda tutulur (Windows Credential Manager / macOS Keychain / Secret Service); SQLite'ta gizli bilgi yoktur.

## Doğrulama sonuçları (2026-12-12)

| Kontrol | Sonuç |
|---|---|
| `npx prettier --write` | temiz |
| `npx tsc -b --noEmit` | 0 hata |
| `npx eslint src` | 0 hata |
| `npx vitest run` | 10/10 geçti |
| `npx vite build` | başarılı (editör chunk'ı ~4 MB, Monaco nedeniyle uyarı) |
| `cargo fmt`, `cargo clippy --all-targets` | 0 uyarı |
| `cargo test` | 44/44 geçti: birim testleri + süreç içi russh sunucusuyla SSH entegrasyon testi (host key bilinmiyor/uyuşmazlık, parola doğrulama, exec) |
| `target/debug/dui.exe` başlatma | Pencere açılıyor, SQLite oluşturuluyor, IPC çalışıyor (kurulum sihirbazı görüntülendi) |

## Gerçek ortamda doğrulanması gerekenler

### Gerçek sunucuda doğrulananlar (2026-12-12)

`src-tauri/tests/real_server.rs` (varsayılan olarak `#[ignore]`) uygulamanın kendi Rust kodunu gerçek bir Ubuntu 24.04 sunucusuna karşı **salt-okuma** çalıştırır; sunucuda hiçbir şey değiştirmez:

```
DUI_REAL_HOST=<ip> DUI_REAL_USER=root DUI_REAL_KEY=~/.ssh/id_rsa \
  cargo test --test real_server -- --ignored --nocapture
```

32/32 adım geçti: bilinmeyen host key reddi (parmak izi `known_hosts` ile aynı), RSA anahtarıyla bağlantı (ConnectionManager üzerinden), exec / exec_privileged, sistem bilgisi, diskler, bellek, metrikler (CPU% ikinci örnekte), süreçler, systemd servis listesi/durumu, kullanıcılar, crontab, saat dilimleri, PM2 (`jlist`), dinleyen portlar, bağlantılar, UFW durumu, ping, DNS, journal/auth/syslog logları, SFTP (home, listeleme, stat, okuma, dizin boyutu, checksum, uid/gid adları) ve PTY kabuk (komut + `tput cols`).

Windows'ta `npx tauri build` başarılı: `DUI_0.1.0_x64_en-US.msi` ve `DUI_0.1.0_x64-setup.exe` üretildi.

### Hâlâ doğrulanmamış olanlar

- Yazma/değişiklik yapan akışlar: SFTP yazma/yükleme/silme, editör kaydetme, servis/PM2 eylemleri, UFW kuralları, paket kurulumu, crontab yazma, tüneller ve dağıtım.
- Arayüzün gerçek sunucuyla elle uçtan uca kullanımı (vim/htop dahil).
- Gerçek bir API anahtarıyla Gemini function-calling döngüsü.
- Linux'ta Secret Service ve macOS'ta Keychain davranışı; Linux/macOS paketleri.

## Bilinen sınırlamalar

- **Dağıtım:** `keepReleases` kaydediliyor ama kullanılmıyor. Dağıtım tek dizini yerinde günceller; geri alma `git reset --hard <commit>` ile yapılır.
- **AI yol kontrolü:**
  - Symlink kontrolü ile dosya açma arasında küçük bir yarış (TOCTOU) penceresi kalıyor. Yazmalar geçici dosya + rename ile yapıldığından yaprak symlink izlenmez.
  - Okumalarda risk, sunucuda dizine yazma yetkisi olan bir saldırgan gerektirir.
- **sudo:** Yalnızca parola ile bağlanılan sunucularda kayıtlı parola kullanılır. Anahtarla bağlanılan sunucularda parolasız sudo gerekir.
- **Monitoring sayfası:** Etkin olmayan sekmeler unmount edilir; sekme değişince canlı log akışı durur.
- **PM2 canlı log:** out ve err birlikte akar.
- **Terminal komut geçmişi:** Tuş vuruşlarından tahmin edilir; sekme tamamlama ve ok tuşlarıyla çağrılan satırlar kaydedilmez.
- **Dosya yöneticisi:** Yerel checksum yalnızca SHA-256. Arşiv açma her zaman arşivin bulunduğu klasöre yapılır.
- **Gemini yanıtları:** Akış (streaming) değil, tam yanıt olarak gelir.

## Kalan işler

- Gerçek sunucu(lar)a karşı manuel uçtan uca test turu ve bulunan hataların düzeltilmesi.
- SFTP / PTY / tünel için süreç içi sunucu entegrasyon testleri (russh-sftp server handler).
- Gemini yanıt akışı (streamGenerateContent) ve token kullanımı göstergesi.
- Monaco'nun dil alt kümesiyle paket boyutunun küçültülmesi.
- Çoklu sunucu toplu eylemleri (aynı komutu seçili sunucularda çalıştırma).
- CI (GitHub Actions) üzerinde Linux/macOS/Windows için `tauri build` matrisi ve kod imzalama.
