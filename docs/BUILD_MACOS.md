# DUI'yi macOS için derleme

DUI'nin hazır macOS paketi yayınlanmıyor. GitHub Releases'ta yalnızca Windows ve Linux
paketleri var. macOS'ta DUI'yi kaynak koddan kendiniz derlersiniz. İşlem yaklaşık 15–20 dakika
sürer ve yalnızca ilk derlemede uzundur.

## Gereksinimler

- macOS 11 (Big Sur) veya üzeri, Apple Silicon ya da Intel
- Xcode Command Line Tools:

  ```bash
  xcode-select --install
  ```

- Rust (stable):

  ```bash
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
  ```

- Node.js 20 veya üzeri (ör. `brew install node`)

## Derleme

```bash
git clone https://github.com/mcnkc/dui.git
cd dui
git checkout v0.1.3          # istediğiniz sürümün etiketi; en sonu için bu adımı atlayın
npm ci
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

`--config` bölümü gerekli. Uygulama içi güncelleme paketleri proje sahibinin gizli
anahtarıyla imzalanır. Bu bölüm olmadan derleme, o anahtarı istediği için hata verir.

Çıktılar:

- Uygulama: `src-tauri/target/release/bundle/macos/DUI.app`
- Disk görüntüsü: `src-tauri/target/release/bundle/dmg/DUI_<sürüm>_<mimari>.dmg`

`DUI.app`'i **Uygulamalar** klasörüne sürükleyin.

### Hem Intel hem Apple Silicon için tek paket (isteğe bağlı)

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run tauri build -- --target universal-apple-darwin --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

Çıktı `src-tauri/target/universal-apple-darwin/release/bundle/` altında oluşur.

## İlk açılış

Kendi derlediğiniz uygulama Apple tarafından imzalanmadığı için macOS ilk açılışta engelleyebilir.
**Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç** ile izin verin.

## Güncelleme

macOS'ta uygulama içi güncelleme yoktur. Ayarlar → Hakkında bölümü bunu belirtir. Yeni sürüm
için:

```bash
cd dui
git fetch --tags
git checkout <yeni-sürüm-etiketi>
npm ci
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

Ardından yeni `DUI.app`'i eskisinin üzerine kopyalayın. Sunucularınız, ayarlarınız ve
anahtarlarınız korunur, çünkü uygulamanın dışında saklanırlar.

## Sorunlar

- **`xcrun: error: invalid active developer path`**: `xcode-select --install` komutunu çalıştırın.
- **`TAURI_SIGNING_PRIVATE_KEY` hatası**: derleme komutuna `--config` bölümünü ekleyin.
- **Derleme bellek yetersizliğinden duruyor**: `CARGO_BUILD_JOBS=2 npm run tauri build -- ...`
  komutuyla daha az paralel derleyin.
