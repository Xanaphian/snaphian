# Naphian

Retro hi-fi görünümlü bir masaüstü müzik çalar. Spotify hesabınla çalışır, bilgisayarındaki ses dosyalarını da "kaset" olarak çalar.

Naphian'ın Spotify ile resmi bir bağı yoktur. Kitaplık, arama ve listeler için Spotify'ın **Web API**'sini kullanır. Sesi iki motordan biri çalar:

- **Soloist (varsayılan):** Spotify'ın resmi Spotify Connect motoru. Ayrı indirilir, anahtar ister, sesi doğrudan hoparlöre verir.
- **Librespot (deneysel, Ayarlar > Ses motoru):** Naphian'ın içine gömülü, açık kaynak Spotify Connect motoru ([librespot](https://github.com/librespot-org/librespot)). İndirme ya da anahtar istemez. Ses Naphian'dan geçtiği için efektler, EQ ve gerçek görselleştirici Spotify şarkılarında da çalışır. Spotify'ın resmi aracı değildir; Spotify'ın kullanım koşullarına uymayabilir. Spotify bazı hesaplarda (çoğunlukla yeni açılmış olanlarda) librespot'a şarkı anahtarı vermiyor ("audio key error", [librespot #1649](https://github.com/librespot-org/librespot/issues/1649)); o zaman art arda 3 şarkı açılamayınca Naphian kendiliğinden Soloist'e geçer.

Ses yakalayıcı ya da YouTube aracı içermez.

## Neler var

- **Spotify:** ana sayfa, arama (şarkı, sanatçı, albüm, liste, podcast), kitaplık, beğenilenler, çalma listeleri (oluştur, düzenle, şarkı ekle/çıkar, sürükleyerek sırala), albüm, sanatçı ve podcast sayfaları, sıra, karışık ve tekrar, ses, ileri sarma.
- **Kasetler:** MP3, M4A, AAC, FLAC, WAV, OGG, OPUS ve WMA dosyalarını içe aktar (dosya, klasör ya da sürükle bırak). Etiketler ve kapaklar okunur. Kendi kasetlerini (listelerini) oluştur.
- **Ses efektleri:** PLAK, KASET, RADYO, SALON, BAS+, LO-FI. Kasetlerde ve Spotify şarkılarında (iki motorda da). Soloist'te efekt açıkken Naphian, Soloist'in sesini Windows'un uygulama sesi yakalama özelliğiyle (Windows 10 2004+) alır, Soloist'in hoparlöre giden sesini kısar ve sesi efektten geçirip kendisi çalar; efekt kapanınca Soloist kendi sesine döner. Yalnız Naphian'ın sesi değişir; Discord ve diğer sesler temiz kalır (sanal kablo ya da Equalizer APO gerekmez).
- **Slowed + Reverb ve Speed Up:** efektlerden bağımsız iki tuş (Speed Up: reverb'lü, sade ya da normal). Yalnız kasetlerde çalışır, Spotify şarkıları normal çalar. Seçim sonraki kasetlerde de geçerli kalır.
- **Senkron şarkı sözleri** (LRCLIB), tıklayınca o satıra gider.
- **Görselleştirici:** VU ibreleri ve spektrum. Kasetlerde ve librespot motoruyla Spotify'da gerçek sese göre çalışır. Soloist motorunda Spotify sesi Naphian'a ulaşmadığı için orada temsili hareket eder.
- **8 tema:** Ceviz Hi-Fi, Gece Mavisi, Fosfor, Krom, Gün Batımı, Kâğıt, Dalga (hareketli), Derin Deniz (hareketli). CRT tarama çizgileri ve arayüz boyutu ayarı da var.
- **Hi-Fi görünümü (Ctrl+D):** tam ekran rack: geniş VFD ekran, büyük VU ibreleri, tepe noktalı spektrum, dönen pikap (Spotify) ya da bandı akan kaset, mekanik sayaç, piyano tuşları ve döner ses düğmesi.
- **Mini oynatıcı (Ctrl+Shift+M):** küçük, her zaman üstte duran pencere.
- **Hızlı ayarlar (sağ üstteki dişli, Ctrl+,):** tema, performans, kaset efekti, arayüz boyutu ve anahtarlar tek panelde. Tüm ayarlar sayfası artık bölümlere ayrılmış, her ayarın altında kısa bir açıklama var.
- **Dinleme istatistikleri:** son 14 gün, en çok dinlediklerin ve Spotify'ın senin için hesapladığı listeler.
- **Diğer:** uyku zamanlayıcısı, Windows medya tuşları ve ses denetimi kutusu, Discord'da "Dinliyor" durumu, şarkı değişince bildirim, komut paleti (Ctrl+K), otomatik güncelleme.

## Kurulum (yaklaşık 5 dakika)

İhtiyacın olanlar: **Spotify Premium** hesabı, Windows 10/11 (64 bit) ve aynı ağda Spotify uygulaması açık bir telefon ya da bilgisayar (yalnızca ilk eşleştirme için).

1. `Naphian_x.y.z_x64-setup.exe` dosyasını çalıştır. Yönetici izni istemez, kullanıcı klasörüne kurulur.
2. Naphian açılınca kurulum sihirbazı adım adım yönlendirir:

### Anahtarları derlemeye gömmek (önerilen, kişisel kullanım)

Client ID ve Soloist anahtarı derleme sırasında exe'nin içine gömülebilir. O zaman ilk açılış şuna iner: **Spotify ile giriş yap**, **ses motorunu indir**, telefondan bir kez **Naphian**'ı seç. Hiçbir şey yapıştırılmaz.

- Yerelde: `DALGA_CLIENT_ID=... DALGA_SOLOIST_KEY=... npx tauri build`
- GitHub Actions: Settings > Secrets > Actions altına `DALGA_CLIENT_ID` ve istersen `DALGA_SOLOIST_KEY` ekle.

Client ID gizli değildir (PKCE ile giriş, sır yoktur). Soloist anahtarı ise exe'nin içinden çıkarılabilir: anahtarlı kurulum dosyasını başkasıyla paylaşma. Spotify geliştirme modundaki uygulamaya yalnızca Dashboard > **User Management** listesine eklediğin hesaplar girebilir.

**İki kayıt (1. API / 2. API).** `DALGA_CLIENT_ID` gömülüyse ikinci bir Spotify kaydı da devreye girer (Client ID'si `auth.rs` içinde, `DALGA_CLIENT_ID_2` ile değiştirilebilir). Her kullanıcı tek bir kayda kalıcı bağlıdır, istek sınırında kayıtlar arasında atlanmaz. Girişte hesap o kaydın User Management listesinde yoksa (Spotify 403 döner) Naphian diğer kaydı bir kez dener, tarayıcıda ikinci bir onay sayfası açılır. Kurulumda ve Ayarlar > Hesap'ta elle de değiştirilebilir. İkinci kaydın Redirect URI'si de `http://127.0.0.1:5589/callback` olmalı.

Gömülü değer yoksa sihirbaz aşağıdaki adımları sorar.

### 1. Spotify geliştirici uygulaması (Client ID)

1. https://developer.spotify.com/dashboard adresine Spotify hesabınla gir ve **Create app** de.
2. Ad ve açıklama istediğin gibi olabilir. **Redirect URI** alanına tam olarak şunu yaz:
   `http://127.0.0.1:5589/callback`
3. "Which API/SDKs are you planning to use?" bölümünde **Web API**'yi işaretle ve kaydet.
4. Uygulamanın **Settings** sayfasındaki **Client ID**'yi kopyalayıp Naphian'a yapıştır, sonra **KAYDET VE GİRİŞ YAP** de. Tarayıcıda izin verdiğinde Naphian girişi kendisi tamamlar.

### 2. Ses motoru

Varsayılan motor Soloist'tir. Deneysel **librespot** motorunu seçersen hiçbir şey indirmen ya da anahtar girmen gerekmez; bu adımı geçebilirsin. Soloist için:

1. Naphian'da **İNDİR VE KUR** de. Spotify'ın resmi Soloist dosyası Spotify'ın sunucusundan indirilir. Naphian bu dosyayı kendi içinde dağıtmaz, Spotify'ın kuralı böyle.
2. https://developer.spotify.com/dashboard/soloist adresinden bir **Soloist anahtarı** oluştur ve Naphian'a yapıştır.
   Bu anahtar Client ID'den farklıdır. Naphian yanlış alana yapıştırırsan uyarır.

### 3. Eşleştirme (yalnızca bir kez)

Telefonundaki ya da bilgisayarındaki Spotify uygulamasında bir şarkı çal, **cihaz seç** düğmesine bas ve listeden **Naphian**'ı seç. Bundan sonra Naphian kendi başına bağlanır, bu adımı tekrar yapman gerekmez.

## Bilinmesi gerekenler

- **5 kullanıcı sınırı:** Spotify, geliştirici modundaki her uygulamaya en çok 5 kullanıcı izin veriyor. Başkası kendi Spotify hesabıyla kullanacaksa, Client ID'nin sahibi onu panodaki **User Management** bölümüne eklemeli. Ya da herkes kendi Client ID'sini oluşturur (önerilen).
- **Premium şart:** hem Web API'nin geliştirici modu hem de Soloist, Premium hesap istiyor.
- **Soloist sürümleri 90 günde bir eskir.** Süresi dolunca Naphian bunu fark eder ve **Ayarlar > Ses Motoru > GÜNCELLE / YENİDEN İNDİR** ile yenisini indirmeni ister.
- **Başkasının çalma listesi:** Spotify Şubat 2026'dan beri yalnızca senin oluşturduğun ya da ortak çalıştığın listelerin şarkılarını gösteriyor. Başkasının listesini yine çalabilirsin ama şarkı listesi görünmez.
- **Sanatçı sayfası:** Spotify "popüler şarkılar" verisini kaldırdı. Sanatçı sayfası albüm, tekli ve yer aldığı albümleri gösterir.
- **Efektler ve gerçek görselleştirici** Soloist motorunda yalnızca kasetlerde çalışır, çünkü Soloist sesi doğrudan hoparlöre verir. Librespot motorunda Spotify'da da çalışır.
- **Librespot eşleştirmesi:** telefondaki Spotify'dan cihaz olarak "Naphian"ı bir kez seçmek ya da Ayarlar > Ses Motoru > **Tarayıcıyla giriş yap** yeterli. Giriş `%APPDATA%\com.dalga.player\librespot` içine kaydedilir, sonra kendiliğinden bağlanır.
- **Discord durumu** için https://discord.com/developers/applications adresinden bir uygulama oluşturup **Application ID**'sini Ayarlar > Discord bölümüne yapıştırman gerekir.

## Ses kalitesi ve sistem kullanımı

- **Spotify (librespot):** ses 320 kbps olarak çözülür ve kasetlerle aynı ses yoluna girer (efekt → görselleştirici → hoparlör). Efekt KAPALI iken ses olduğu gibi çalar, yalnız çıkış aygıtının örnekleme hızına çevrilir.
- **Spotify (Soloist):** sesi Spotify'ın kendi motoru Soloist çalar ve doğrudan Windows'un ses sistemine (WASAPI) verir. Kaliteyi Spotify belirler; Soloist'in kalite ayarı yoktur ve Naphian sese hiç dokunmaz.
- **Kasetler:** efekt KAPALI iken dosya hiçbir işlemden geçmeden, çıkış aygıtının örnekleme hızında çalınır. Duraklatınca ses motoru birkaç saniye sonra uyur.
- **Ayarlar > Görünüm > Performans:** TASARRUF (15 kare, hareket yok), DENGELİ (30 kare, varsayılan) ve AKICI (60 kare). Göstergeler ses yokken çizim yapmaz. Bu ayar sesi etkilemez.

## Kısayollar

| Tuş | İş |
| --- | --- |
| Boşluk | Çal / duraklat |
| Ctrl + → / ← | Sonraki / önceki |
| Ctrl + ↑ / ↓ | Sesi aç / kıs |
| Ctrl + S | Çalan şarkıyı beğen |
| Ctrl + K | Komut paleti |
| Ctrl + L | Aramaya git |
| Alt + ← / → | Geri / ileri |
| Ctrl + D | Hi-Fi görünümü (Esc ile çık) |
| Ctrl + Shift + M | Mini oynatıcı |
| Ctrl + , | Hızlı ayarlar (sağ üstteki dişli) |

## Sorun giderme

- **"Port meşgul" hatası:** 5589 numaralı portu başka bir program kullanıyor. Onu kapatıp tekrar dene.
- **Motor başlamıyor:** Ayarlar > Ses Motoru > **SON GÜNLÜK SATIRLARI** ile kayıtlara bak. Anahtar reddedildiyse yeni anahtar oluştur. Sürüm eskidiyse güncelle.
- **Naphian Spotify'da cihaz olarak görünmüyor:** bilgisayar ile telefon aynı ağda olmalı (misafir Wi-Fi olmaz), VPN kapalı olmalı. Windows güvenlik duvarında Soloist motoru için `soloist.exe`'ye, librespot için Naphian'a izin ver. Soloist anahtarı onu oluşturan hesaba aittir, başkasının anahtarını kullanma. Yine çıkmıyorsa Ayarlar > Ses Motoru > **Tarayıcıyla bağlan** aynı ağı gerektirmez (motor librespot'a geçer).
- Kayıtlar ve veriler: `%APPDATA%\com.dalga.player` ve `%LOCALAPPDATA%\com.dalga.player`.

## Geliştirme

Gerekenler: Node 20+, Rust (stable) ve Windows'ta WebView2 (Windows 11'de hazır gelir).

```bash
npm install
npm run tauri dev      # uygulamayı geliştirme modunda açar
npm run dev            # yalnız arayüz, tarayıcıda sahte verilerle (http://localhost:1420)
npm run build          # tür denetimi + arayüz derlemesi
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build    # kurulum dosyası
```

Tarayıcı önizlemesinde `?setup` kurulum sihirbazını, `?theme=krom` gibi bir parametre de temayı açar.

### Sürüm yayınlama

1. `package.json` ve `src-tauri/tauri.conf.json` içindeki sürümü artır.
2. Güncelleme imza anahtarını (`dalga-updater.key` içeriği) depo ayarlarında **Secrets > Actions > TAURI_SIGNING_PRIVATE_KEY** olarak ekle. Bu anahtar gizlidir, depoya konmaz.
3. `git tag v0.1.1 && git push --tags`. GitHub Actions kurulum dosyasını derler ve sürüme yükler. Kurulu uygulamalar güncellemeyi `latest.json` üzerinden bulur.

Depo adı `Xanaphian/dalga` değilse `src-tauri/tauri.conf.json` içindeki `plugins.updater.endpoints` adresini düzelt.

### Yapı

```
src/                 Preact arayüzü
  lib/               Spotify API, Soloist bağlantısı, kaset ses yolu, ayarlar
  components/        düzen, şarkı listesi, görselleştirici, pencereler
  pages/             sayfalar
src-tauri/src/       Rust: giriş (PKCE), gömülü librespot motoru, Soloist süreci, kaset kitaplığı, Discord, medya tuşları
```

## Sürüm çıkarma ve otomatik güncelleme

- Kurulu Naphian açıldıktan 15 saniye sonra ve sonra 6 saatte bir `https://github.com/Xanaphian/snaphian/releases/latest/download/latest.json` adresine bakar. Yeni sürüm varsa arka planda indirir ve "Yeniden başlat" düğmeli bir bildirim gösterir.
- Yeni sürüm çıkarmak için `package.json`, `src-tauri/tauri.conf.json` ve `src-tauri/Cargo.toml` içindeki sürümü artırıp `main` dalına gönder. GitHub Actions o sürümün etiketi yoksa Windows kurulumunu derler, imzalar ve yayınlar.
- Gerekli Actions secret'ları: `TAURI_SIGNING_PRIVATE_KEY` (güncelleme imza anahtarı), `DALGA_CLIENT_ID`. `DALGA_SOLOIST_KEY` eklenirse kurulum anahtarlı çıkar; depo herkese açık olduğu için anahtar indirenlerce görülebilir (Enes bunu bilerek seçti).
