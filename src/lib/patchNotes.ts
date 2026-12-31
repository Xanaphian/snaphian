// Yama notları: her sürümde neyin değiştiği, ekran görüntüleriyle.
//
// YENİ SÜRÜM ÇIKARKEN: listenin en üstüne bir kayıt ekle. Henüz sürüm numarası belli değilse
// `version: NEXT` yaz; uygulama o kaydı çalışan sürümün numarasıyla gösterir (package.json'dan).
// Sürüm artırılırken NEXT gerçek numarayla değiştirilebilir, değiştirilmezse de doğru görünür.
// Ekran görüntüleri src/assets/yama/ içinde durur; `img` alanına yalnız dosya adı yazılır.
import { setSetting, settings } from "./settings";
import { toast, ui } from "./ui";

declare const __APP_VERSION__: string;

/** Çalışan uygulamanın sürümü (package.json). */
export const APP_VERSION: string = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0";

/** Sürüm numarası henüz verilmemiş (toplu yayında çıkacak) kayıt. */
export const NEXT = "next";

export interface PatchItem {
  /** Kısa başlık (kalın) */
  title: string;
  /** Bir iki cümlelik açıklama */
  text?: string;
  /** src/assets/yama/ içindeki ekran görüntüsünün dosya adı */
  img?: string;
  /** Görüntünün altında yazan kısa not */
  cap?: string;
}

export interface PatchNote {
  version: string;
  /** YYYY-AA-GG; NEXT kayıtta boş bırakılabilir */
  date?: string;
  /** Sürümün tek satırlık özeti */
  title: string;
  items: PatchItem[];
}

export const PATCH_NOTES: PatchNote[] = [
  {
    version: "0.8.164",
    date: "2026-12-31",
    title: "Spotify'da görünmeyen Naphian",
    items: [
      {
        title: "Listede çıkmıyorsa tarayıcıyla bağlan",
        text: "Naphian, Spotify'ın cihaz listesinde görünmüyorsa Ayarlar > Ses Motoru'ndan tarayıcıda giriş yapıp bağlanabilirsin. Telefon ve aynı ağ gerekmez; ses motoru Librespot'a geçer.",
      },
    ],
  },
  {
    version: "0.8.163",
    date: "2026-12-30",
    title: "Tam ekran sözler",
    items: [
      {
        title: "Uzun satırlar kesilmiyor",
        text: "Tam ekranda söylenen satır büyüyünce kenardan taşmıyor, başı da sonu da görünüyor.",
      },
      {
        title: "Sözlerde tekerlekle gezin",
        text: "Tekerleği çevirip sözlerin tamamına bakabilirsin. Dört saniye dokunmazsan çalan satıra geri döner; bir satıra tıklarsan şarkı oraya atlar.",
      },
      {
        title: "Sözler ve kapak kayarak yer değiştiriyor",
        text: "Sözleri öbür yana sürükleyip bırakınca ikisi de yumuşakça yeni yerine kayar.",
      },
    ],
  },
  {
    version: "0.8.162",
    date: "2026-12-30",
    title: "Slowed ve Speed Up yalnız kasetlerde",
    items: [
      {
        title: "Slowed + Reverb ve Speed Up kasetlere özel",
        text: "İki tuş artık yalnız kasetlerde çalışır. Spotify şarkıları hep normal hızda çalar ve ses motoru uyarısı çıkmaz.",
      },
    ],
  },
  {
    version: "0.8.161",
    date: "2026-12-30",
    title: "Slowed + Reverb, Speed Up ve kaset beğenileri",
    items: [
      {
        title: "Slowed + Reverb ve Speed Up",
        text: "Efektlerden bağımsız iki yeni tuş. Seçtiğin, sonraki şarkılarda da kendiliğinden geçerli kalır. Kasetlerde her zaman çalışır; Spotify şarkıları için Ayarlar > Ses motoru'ndan Librespot seçili olmalı.",
      },
      {
        title: "Kasetleri beğen",
        text: "Kasetçalardaki şarkıları da beğenebilirsin. Beğenilen Şarkılar'da Kasetlerden bölümünde çıkar, Spotify hesabına eklenmez.",
      },
      {
        title: "Sözler her modda parlıyor",
        text: "Söylenen harfin parlayıp yükselmesi artık Tasarruf, Dengeli ve Akıcı modlarının hepsinde görünür; \"Hareketli süslemeler\" kapalıyken de çalışır.",
      },
      {
        title: "Yanan düğmeler aynı yerden kapanıyor",
        text: "Karıştırma düğmesi Akıllı Mix'i de kapatır; Sözler ve Sıra düğmelerine ikinci kez basınca önceki sayfaya dönersin.",
      },
    ],
  },
  {
    version: "0.8.160",
    date: "2026-12-29",
    title: "Sözlerde kayan parlama",
    items: [
      {
        title: "Sözler söylendiği yerden parlıyor",
        text: "Çalan satır artık harf harf doluyor: ışık söylenen yerde soldan sağa akıyor, harfler hafifçe yukarı kalkıp yerine oturuyor. Dinleme modunda, sözler sayfasında ve çark ekranında çalışır.",
        img: "next-kayan-sozler.webp",
      },
    ],
  },
  {
    version: "0.8.159",
    date: "2026-12-26",
    title: "Sana özel listeler, karışımlar, yıl özeti, ekolayzer ve düzeltmeler",
    items: [
      {
        title: "Sana özel listeler",
        text: "Ana sayfada dört hazır liste: Haftalık keşif (her pazartesi bilmediğin şarkılar), Günün karışımı, günün saatine göre değişen karışım ve sevdiğin sanatçıların yeni çıkanları (her cuma). Beğendiğin karışımı tek tuşla kendi listene çevirebilirsin.",
        img: "next-sana-ozel.webp",
      },
      {
        title: "Karışımların",
        text: "Bu ay en çok döndürdüklerin (Tekrar tekrar), çok dinleyip bıraktığın şarkılar (Eski sevdiklerin), en sevdiğin türler ve yıllar için ayrı karışımlar. Ana sayfada, Hi-Fi rafta ve Çark menüsünde.",
        img: "next-karisimlar.webp",
      },
      {
        title: "Karışım kur",
        text: "Tür, yıl ve ne kadar tanıdık olsun seç, Naphian sana 20, 30 ya da 50 şarkılık bir karışım kursun. Haftalık keşifte de artık tür seçebilirsin.",
        img: "next-karisim-kur.webp",
      },
      {
        title: "Yıl özetin",
        text: "Kaç dakika dinlediğin, en çok dinlediğin şarkılar ve sanatçılar, en sevdiğin saatler ve paylaşabileceğin bir görsel. Hangi yılların müziğini sevdiğine göre dinleme yaşın ve bu yıl zevkinin nasıl değiştiği de yazar. Profil menüsünde, İstatistik sayfasında ve Çark menüsünde.",
        img: "next-yil-ozeti.webp",
      },
      {
        title: "Ekolayzer",
        text: "6 bant ve 12 hazır ayar. Spotify şarkılarında da kasetlerde de çalışır; kapalıyken ses hiçbir işlemden geçmez. Efekt düğmesinde ve Ayarlar > Ses'te.",
        img: "next-ekolayzer.webp",
      },
      {
        title: "Şarkı ve sanatçı gizleme",
        text: "Sağ tıkla gizlediğin şarkı ya da sanatçı sırada gelince atlanır, karışımlara ve önerilere girmez. Kendin açarsan yine çalar. Bıktığın şarkıyı yalnız 30 gün de gizleyebilirsin. Ayarlar > Görünüm'deki Müstehcen şarkıları çalma düğmesi E işaretli şarkıları atlar.",
      },
      {
        title: "Karışımlarıma katma",
        text: "Uyku sesleri ya da çocuk şarkıları gibi bir listeye, albüme ya da tek bir şarkıya sağ tıklayıp bunu seçersen, dinlediklerin karışımlarını ve özetindeki sıralamaları etkilemez.",
      },
      {
        title: "Klasörler, sabitleme ve öneriler",
        text: "Çalma listelerini klasörlere ayır, sevdiklerini en üste sabitle. Bir şarkı listede zaten varsa Naphian haber verir. Kendi listenin altındaki Şarkı öner düğmesi o listeye yakın şarkılar bulur.",
        img: "next-klasorler.webp",
      },
      {
        title: "Eksik düğmeler",
        text: "Bir cihaza bağlan (telefon, hoparlör), listeye ekle ve mini oynatıcı alt çubukta. Podcastte 15 saniye geri ve ileri. Sıradan tek şarkı çıkarma ve Sırayı temizle. Karıştır düğmesine sağ tıkta Akıllı Mix. Sanatçı sayfasında Karışık ve Radyo. Mini oynatıcıda beğenme.",
      },
      {
        title: "Sürükle bırak",
        text: "Şarkıyı tutup soldaki bir listeye, Beğenilen Şarkılar'a ya da Sıra düğmesine bırak. Birden çok şarkı seçip birlikte de taşıyabilirsin. Listeler klasörlere sürüklenir. Kendi listende şarkıların yerini sürükleyerek değiştirmek Windows'ta da çalışır.",
        img: "next-surukle.webp",
      },
      {
        title: "Listenin içinden şarkı bul",
        text: "Kendi listenin altındaki arama kutusuna yaz, çıkan şarkıyı Ekle ile listeye koy; sayfadan çıkmana gerek yok. Üç nokta menüsündeki Tekrarları çıkar, iki kez eklenmiş şarkıları temizler. Çark görünümünde de listeye sağ tıkla.",
        img: "next-listeye-bul.webp",
      },
      {
        title: "Şarkıları kopyala yapıştır",
        text: "Listede şarkıları seçip Ctrl + C, başka bir listende Ctrl + V. Shift + ok tuşlarıyla seçim uzar. Kopyalanan şarkılar bağlantı olarak da paylaşılabilir.",
      },
      {
        title: "Başka uygulamadan liste taşı",
        text: "Şarkı adlarını yapıştır ya da CSV dosyasını seç, Naphian hepsini Spotify'da bulup liste yapar. Yanlış eşleşenlerin işaretini kaldırabilirsin. Kitaplıktaki artı düğmesinde.",
        img: "next-liste-tasi.webp",
      },
      {
        title: "Bölümü dinlendi olarak işaretle",
        text: "Podcast bölümünün yanındaki işarete basınca bölüm Dinlenmemiş süzgecinden düşer. Tekrar basınca geri gelir.",
      },
      {
        title: "Aramada podcast bölümleri",
        text: "Arama artık podcast bölümlerini de bulur, Bölümler sekmesinde hepsi görünür. Beğendiğin şarkılar arasında eşleşen varsa ayrıca gösterilir.",
      },
      {
        title: "Diskografi",
        text: "Sanatçı sayfasında Albümler'in yanındaki Tümünü göster, sanatçının bütün albüm ve teklilerini açar. Yıla ya da ada göre sırala, içinde ara. Aynı sayfada sanatçının geçtiği çalma listeleri de görünür.",
        img: "next-diskografi.webp",
      },
      {
        title: "Liste ve albüm radyosu",
        text: "Bir listeye ya da albüme sağ tıklayıp radyosunu aç: içindekilere yakın ama listede olmayan şarkılar çalar. Şarkı menüsündeki Hemen sonra çal, şarkıyı sıraya eklediklerinin önüne geçirir. Sağ paneldeki Sırada bölümünde bir şarkıya basınca ona geçilir.",
      },
      {
        title: "Liste bitince devam et",
        text: "Albüm ya da liste bitince benzer şarkılar çalmasın istersen Ayarlar > Görünüm'den kapat, müzik orada durur.",
      },
      {
        title: "Göz at ve sağ tık",
        text: "Arama sayfası boşken türler görünür: Türkçe Pop, Türkçe Rap, Arabesk, Elektronik ve diğerleri. Albüm, liste, sanatçı ve podcast kapaklarına sağ tıklayınca çal, sıraya ekle, kitaplığa ekle, paylaş seçenekleri açılır.",
        img: "next-goz-at.webp",
      },
      {
        title: "Kitaplık ve sayfalar",
        text: "Soldaki kitaplık sıkışık ya da ızgara görünebilir (sıralama düğmesinde). Her liste kendi sıralamasını hatırlar. Sıranı liste olarak kaydedebilirsin. Albümün altında sanatçının diğer albümleri, podcastte Dinlenmemiş ve Yarım kalan süzgeçleri var.",
      },
      {
        title: "Yeni klavye kısayolları",
        text: "Shift + ok tuşlarıyla sarma, M ile sessize alma, Ctrl + Shift + S karıştır, Ctrl + R tekrar, Ctrl + F listede ara, Ctrl + artı ve eksi ile yakınlaştırma, Alt + Shift + harf ile sayfalar arası geçiş. Hepsinin listesi Ctrl + / ile açılır.",
      },
      {
        title: "Podcast bölümlerin",
        text: "Kaydettiğin bölümler ve takip ettiğin podcastlerin yeni bölümleri tek sayfada. Bölümün yanındaki kalbe basınca kaydedilir, yarım bıraktığın yer çubukta görünür.",
        img: "next-bolumler.webp",
      },
      {
        title: "Yenilikler ve son dinlediklerin",
        text: "Ana sayfadaki zil, takip ettiğin sanatçıların yeni şarkılarını ve podcastlerin yeni bölümlerini gösterir. Saat simgesi son dinlediklerini gün gün açar.",
        img: "next-yenilikler.webp",
      },
      {
        title: "Beğenilenlerde türler",
        text: "Beğenilen Şarkılar'ın üstünde tür düğmeleri var. Birine basınca yalnız o tür kalır, istersen tek tuşla ayrı bir liste yaparsın. Sanatçı sayfasında o sanatçıdan beğendiklerin görünür.",
        img: "next-turler.webp",
      },
      {
        title: "Sözleri görsel olarak paylaş",
        text: "Sözler sayfasındaki Paylaş düğmesiyle sevdiğin satırları seç, rengini belirle, görseli kaydet ya da kopyala.",
        img: "next-soz-paylas.webp",
      },
      {
        title: "Şarkıyı, albümü, listeyi görsel olarak paylaş",
        text: "Sağ tık menüsündeki Görsel olarak paylaş, kapağın renginde bir kart hazırlar. İstersen kaç kez dinlediğin de yazar. Kopyalayıp sohbete yapıştırabilir ya da hikâyene koymak için kaydedebilirsin.",
        img: "next-kart.webp",
      },
      {
        title: "Listede var işareti",
        text: "Listeye ekle penceresi şarkının hangi listelerde olduğunu gösterir. Yuvarlak düğmeyle pencereyi kapatmadan birkaç listeye ekleyebilir ya da listeden çıkarabilirsin.",
        img: "next-listede-var.webp",
      },
      {
        title: "Listelerde yeni düzen",
        text: "Sütun başlığına basınca liste ona göre sıralanır. Sıralama menüsündeki En çok dinlediğim, şarkıları kaç kez dinlediğine göre dizer. Sık görünümde daha çok şarkı sığar. Ortak listede şarkıyı kimin eklediği yazar, çok diskli albümler disk disk ayrılır. Listeyi silebilir (geri alınır) ya da kopyasını oluşturabilirsin.",
      },
      {
        title: "Kitaplığı daralt",
        text: "Alt + Shift + L ya da soldaki ok, kitaplığı yalnız kapaklara indirir. Sıralamaya Son çalınanlar ve Oluşturan eklendi.",
        img: "next-dar-kitaplik.webp",
      },
      {
        title: "Arama hatırlar, bağlantı açar",
        text: "Boş arama sayfasında son baktığın sanatçı, albüm ve listeler durur. Arama kutusuna Spotify bağlantısı yapıştırınca o şarkı ya da liste gelir.",
      },
      {
        title: "Sırada çoklu seçim",
        text: "Ctrl ve Shift ile birden çok şarkı seç, birlikte çıkar ya da en üste al. Yeniden karıştır düğmesi sıradaki şarkıları baştan karıştırır. Son dinlediklerin de Sıra sayfasında bir sekme.",
      },
      {
        title: "Sanatçı ve podcast sayfaları",
        text: "Sanatçı sayfasında son çıkanı, benzer sanatçılar ve (Spotify bağlantısı varsa) hayat öyküsü var. Podcastte bölümlerde arayabilir, en eskiden başlayarak dinleyebilirsin.",
        img: "next-sanatci.webp",
      },
      {
        title: "Liste kapağını değiştir ya da yap",
        text: "Kendi listende kapağa basınca bilgisayarından resim seçebilir ya da renk, desen ve yazıyla kapak yapabilirsin. Kapak Spotify'daki listene yüklenir.",
        img: "next-kapak-yap.webp",
      },
      {
        title: "Çalan şarkıya git, sanatçı kartı",
        text: "Sağ panelin başlığına ya da Alt + Shift + J'ye basınca çalan şarkının listesi o satırda açılır. Panelde sanatçının fotoğrafı ve Takip et düğmesi var.",
      },
      {
        title: "Gizli oturum ve mono ses",
        text: "Profil menüsündeki gizli oturum açıkken dinlediklerin Discord'da, geçmişinde ve özetinde görünmez; 6 saat sonra kapanır. Ayarlar > Ses'teki mono, tek kulaklıkla dinleyenler için iki tarafa aynı sesi verir.",
      },
      {
        title: "Çark'ta göz at ve bölümler",
        text: "Çark menüsünde türlere göz atma, beğenilenlerde tür seçme, podcast bölümlerin, yenilikler ve son dinlediklerin de var.",
        img: "next-cark-goz-at.webp",
      },
      {
        title: "İnternet geç gelince yeniden eşleştirme istemez",
        text: "librespot motorunda uygulama internetten önce açılırsa (bilgisayarla birlikte başlarken) kayıtlı Spotify girişi unutulmaz; bağlantı gelene kadar kendiliğinden yeniden dener.",
      },
      {
        title: "Kitaplıkta bütün albümler ve podcastler",
        text: "Kaydettiğin albümler ve podcastler 50 taneyle sınırlı değil, hepsi listelenir.",
      },
      {
        title: "Uzun listeler ve dinleme modu hafifledi",
        text: "Binlerce şarkılık listelerde tıklamak ve kaydırmak takılmaz, daha az bellek kullanılır. Dinleme modu, Çark ve büyük kasetler çalarken bilgisayarı daha az yorar.",
      },
      {
        title: "DJ ekranı",
        text: "Karışık ve Tekrar düğmeleri kaset çalarken de çalışır. Şarkının sonuna yakın kurulan döngü şarkıyı bitirmez, fren düğmesine art arda basınca ses kısık kalmaz. Remiks açıkken uygulama kapanırsa ses düzeyin bir sonraki açılışta geri gelir.",
      },
      {
        title: "Kısayollar ve Esc",
        text: "Esc yalnız en üstteki pencereyi kapatır, alttaki ekrana dokunmaz. Ses ya da efekt çubuğuna tıkladıktan sonra Boşluk yine çalar/duraklatır. Kısayollar görünmeyen ekranları gizlice açmaz.",
      },
      {
        title: "Listeler ve beğeniler",
        text: "Bağlantı yavaşken şarkı listeye iki kez eklenmez, aynı liste iki kez oluşmaz. Yeni verdiğin beğeni eski bilgiyle geri dönmez.",
      },
      {
        title: "Sohbet ve birlikte dinleme",
        text: "Sohbeti ayardan kapatınca arkada yeniden bağlanmaz. Birlikte dinlemeye kaset çalarken katılınca iki ses üst üste çalmaz.",
      },
      {
        title: "Kitaplık her yerde güncel",
        text: "Kaydettiğin albüm, sanatçı ya da listenin kitaplıkta görünmesi için beklemek gerekmez. Açık duran listeye başka yerden şarkı eklersen hemen görünür. A→Z sıralaması klasörlerin içinde ve sabitlenenlerde de geçerli.",
      },
      {
        title: "Kasetler ve sözler",
        text: "Kaset çalarken Karışık düğmesi sıraya hemen uygulanır, kapatınca liste eski sırasına döner. Bilgisi geç gelen şarkılarda sözler doğru sanatçıyla aranır. Yalnız düz metni bulunan şarkılarda zamanlı sözler de aranır.",
      },
      {
        title: "Hesap değiştirme ve giriş",
        text: "Başka bir Spotify hesabına geçince beğenilenler, karışımlar ve son çalınanlar eski hesaptan kalmaz. Tarayıcıdaki giriş sekmesini kapattıysan yeniden deneyebilirsin. Açılan pencerelerde yazı alanı her zaman yazmaya hazır gelir.",
      },
      {
        title: "Ses",
        text: "DJ'de \"Bu haliyle kaydet\" tek kanallı (mono) şarkıları iki hoparlöre de yazar, sağ taraf sessiz kalmaz; ekolayzer açıksa kayda da işlenir. Remikste ses kısayolu iki şarkıyı birlikte kısar. Tempo eşleme, Spotify çalarken eski kasetin temposunu kullanmaz. Uygulama saatlerce açık kalınca kaset ve su altı gibi efektlerin dalgalanması bozulmaz.",
      },
      {
        title: "Klavye",
        text: "Ctrl + L artık Hi-Fi görünümünden, dinleme modundan ve Çark'tan da aramayı açar. Tuşu basılı tutmak görünümü ya da çalmayı durmadan açıp kapatmaz. Açık pencerede Tab arkadaki sayfaya kaçmaz, Esc yalnız en üsttekini kapatır.",
      },
      {
        title: "Sohbet",
        text: "Bilgisayar uykudan dönünce ya da internet değişince sohbet ve Eşlik et kendiliğinden yeniden bağlanır, bu arada yazılanlar okunmamış sayılır. İsimler açık renkli görünümlerde de okunur.",
      },
      { title: "Okunaklı yazılar", text: "Bazı renklerde zemine karışan yazılar düzeldi: açık renk raflarda yama notları, komut paleti ve sağ tık menüsü, Çark'ın turuncu, mavi ve gri kasaları, Buzlu Cam ve Ukiyo-e tarzları, Standart görünümde yeşil düğmeler." },
      {
        title: "Küçük pencere",
        text: "Uzun şarkı adları alttaki kapağı ezmez. Dar pencerede sol alttaki kapak yerine sığar. Mini oynatıcı daraltılınca düğmeler kenarda kesilmez. Arayüz %110 ya da %120 büyütülünce mini oynatıcının büyütme düğmesi ve alttaki ses çubuğu dışarıda kalmaz.",
      },
      {
        title: "Daha sağlam",
        text: "Spotify'da silinmiş tek bir şarkı ya da liste, Beğenilenler'in ve kitaplığın açılmasını artık engellemez. 100'den çok şarkı listeden bir kerede kaldırılabilir. Kaset kitaplığı bilgisayar aniden kapansa da korunur. Art arda şarkı açınca hep son seçtiğin çalar. Tekrar açıkken dinlediğin her tur istatistiklere ayrı yazılır. İnternet kısa süre donunca sayfalar ve güncelleme takılı kalmaz; bağlantı dönünce kitaplık, arama, Çark listeleri ve açık sayfa kendiliğinden yüklenir. İnternetin kötü olduğu anda kurulan yarım karışım bütün gün kalmaz. Çark binlerce beğenide takılmaz; uygulama günlerce açık kalsa da listeler tazelenir. Aynı adlı iki şarkıyı bağlantıdan indirince ikisi de gelir. Sıradaki bir şarkının sağ tık menüsü açıkken şarkı değişirse yanlış şarkı sıradan çıkmaz. Liste açıklamasındaki kesme işareti düzenleyince bozulmaz.",
      },
    ],
  },
  {
    version: "0.8.158",
    date: "2026-12-20",
    title: "Sözlere tıklayınca atla ve düzeltmeler",
    items: [
      {
        title: "Söze tıkla, o saniyeye atla",
        text: "Dinleme modunda (F11) kapağın yanındaki sözlerden birine tıklayınca şarkı o satırın başladığı yere atlar. Üstüne gelince satır belirginleşir. Sözleri tutup sürüklemek hâlâ öbür yana taşır.",
      },
      {
        title: "Beğendiğin şarkı Beğenilenler'de hemen görünür",
        text: "MP3 çalarda bir şarkıyı beğenince ya da beğeniyi kaldırınca Beğenilenler listesi bir sonraki açılışta yeniden yüklenir. Eskiden uygulama açık kaldıkça ilk yüklenen liste gösteriliyordu, yeni beğeniler görünmüyordu.",
      },
      {
        title: "Çark'ta pencere taşınamıyor ve büyütülemiyordu",
        text: "Arada bir (çoğunlukla bilgisayar uyuyup uyandıktan ya da uzun süre açık kaldıktan sonra) MP3 çalar tutup taşınamıyor, köşelerinden büyütülüp küçültülemiyordu; tıklamalar arkadaki pencereye geçiyordu. Artık imlecin cihazın neresinde olduğu her an doğru hesaplanıyor; sürükleme ve büyütme yarıda kopmuyor.",
      },
    ],
  },
  {
    version: "0.8.157",
    date: "2026-12-18",
    title: "Dinleme modunda sözler, akıllı remiks ve tersine çalma",
    items: [
      {
        title: "Tekrar düğmesi küçük düğmelerin yanında",
        text: "MP3 çalar ekranında Tekrar artık beğen, sözler ve listeye ekle düğmelerinin yanında küçük bir kare düğme. Basınca kapalı → liste → şarkı arasında döner; açıkken yanar, şarkı tekrarında simgesinde 1 görünür. Böylece ekranda Karışık ve Sözler satırlarına yer açıldı.",
      },
      {
        title: "Kapağın yanında sözler",
        text: "Dinleme modunda (F11) zamanlı söz varsa kapağın yanında sözler akar, çalan satır kelime kelime dolar. Sözleri tutup kapağın öbür yanına sürükleyebilir ya da üstteki ok düğmesiyle sola/sağa alabilirsin; seçimin hatırlanır. Söz düğmesiyle gizlenip açılır.",
        img: "next-dinleme-sozler.webp",
        cap: "Çalan satır şarkının sesiyle büyür ve titrer, kapağın rengiyle parlar",
      },
      {
        title: "Sesle oynayan sözler",
        text: "Çalan satır şarkının ses seviyesine göre büyür, bas vuruşlarında hafifçe sarsılır; kapağın arkasındaki renkli hale de sesle birlikte solur. Renkler kapaktan alınır. Hareketler kapalıyken ya da Tasarruf modunda sözler sabit durur.",
      },
      {
        title: "Yeni yama notları penceresi",
        text: "Yama notları baştan tasarlandı: geniş pencerede sürümler solda başlıklarıyla ve tarihleriyle listelenir, yenilikler numaralı ve ferah bir düzende okunur. Çark'ta ve dar pencerede sürümler üstte kaydırma çubuğu olmayan bir şeritte durur, alttaki gezinme düğmeleri hep görünür.",
        img: "next-yama-notlari.webp",
        cap: "Standart görünümde yeni yama notları",
      },
      {
        title: "YouTube Music hesabını bağla",
        text: "Ayarlar > Bağlantılar'da yeni bir YouTube Music hesabı anahtarı var; varsayılan olarak kapalı, açmazsan hiçbir şey değişmez. Açıp hesabını bağlarsan Kasetçalar'daki YouTube hesabım düğmesinden kendi listelerini ve beğendiğin şarkıları seçip MP3 olarak kasete indirebilirsin (gizli listeler dahil).",
      },
      {
        title: "Tek tuşla remiks",
        text: "DJ ekranının REMİKS sekmesinde AKILLI REMİKS tuşu var. Basınca çalan şarkının temposunu ve tonunu ölçer, kasetlerinden en uyan şarkıyı B'ye yükler; hızını eşitler, tonunu korur, basını keser, vuruşlarını hizalar ve karışımı yavaşça ortaya getirir. Beğenmezsen yine bas, başka bir şarkı dener. Hiçbir şey çalmıyorsa A'yı da kendisi seçer.",
        img: "next-akilli-remiks.webp",
        cap: "Üstte iki şarkının temposu, tonu ve uyum yüzdesi görünür",
      },
      {
        title: "Basılı tut, şarkı tersine aksın",
        text: "DJ görünümünde sol çenenin üstüne GERİ tuşu geldi. Basılı tuttuğun sürece şarkı plağı elle geri çeviriyormuş gibi tersine, kesintisiz çalar (saniye saniye atlamaz). Bırakınca geri döndüğün yerden ileri devam eder. Son 30 saniyeye kadar geri gidebilirsin.",
        img: "next-dj-geri-cal.webp",
        cap: "Basılıyken tuş kırmızı yanar, sol plak ters döner",
      },
      {
        title: "Yeni MP3 çalar köşeden yine büyüyüp küçülüyor",
        text: "Yeni gövdede köşeden sürükleyince çalar boyu değişmiyor, yalnız yan paneller büyüyüp küçülüyordu. Artık köşeden tutunca bütün çalar panelleriyle birlikte orantılı küçülür ve pencereye sığacak boya kadar büyür; çift tık varsayılan boya döndürür.",
      },
    ],
  },
  {
    version: "0.8.156",
    date: "2026-12-18",
    title: "Hata ayıklama: yeni MP3 çalar ve genel düzeltmeler",
    items: [
      {
        title: "Gövde pencereye sığıyor",
        text: "Çarkı köşeden büyüttüysen yeni gövdenin alt kısmı pencereden taşıyordu; artık her boyda sığar. Ekrandaki kapak ve yazılar da gövdeyle aynı oranda küçülür, kapak taşmaz.",
      },
      {
        title: "Köşeler temiz",
        text: "Gövdenin köşelerinde görünen renk çizgileri ve büyütme işaretleri kalktı; köşeden sürükleyerek büyütme aynen çalışır.",
      },
      {
        title: "Küçük pencerede MP3 ekranı taşmıyor",
        text: "Pencere kısa olduğunda (ya da çarkı büyütüp sonra pencereyi küçülttüğünde) ekrandaki kapak küçülüp Karışık/Tekrar/Sözler satırları kesiliyordu. Artık bütün çalar pencereye orantılı sığar; kapak, yazılar ve düğmeler birlikte küçülür. Büyütme ayarın kaybolmaz, pencere yeniden büyüyünce geri gelir.",
      },
      {
        title: "Dar pencerede liste sekmeleri okunuyor",
        text: "En küçük pencere boyunda çarkın Playlists kanadındaki Liste/Sanatçı/Albüm/Podcast/Kaset sekmelerinin yazıları birbirine giriyordu; artık sığacak kadar küçülüyor.",
      },
      {
        title: "Çark'ta sohbet Enter ile gönderilir",
        text: "Çark görünümündeki sohbette mesajı yazıp Enter'a basınca artık doğrudan gönderiliyor; Enter çarkın orta tuşuna basmış gibi davranmıyor. Yazı alanındayken çarkın ok ve Enter kısayolları devre dışı kalır.",
      },
    ],
  },
  {
    version: "0.8.155",
    date: "2026-12-18",
    title: "Yeni MP3 çalar: gerçek alüminyum gövde",
    items: [
      {
        title: "Çark'a yeni MP3 çalar gövdesi",
        text: "Çark görünümü artık gerçek fotoğraf kalitesinde alüminyum bir gövdeyle geliyor: ekran, çark, orta tuş ve ses düğmesi gövdedeki oyuklara oturuyor. Metal, Mat ve Cila kaplamaların hepsinde çalışır, seçtiğin renk gövdeye, çarka, yan tuşlara ve açılan panellere uygulanır. Çarkı çevirince ışıltı eskisi gibi döner.",
        img: "0.8.155-yeni-mp3.webp",
        cap: "Metal gümüş, Mat siyah, Cila mavi, Metal kırmızı",
      },
      {
        title: "Mini oynatıcı da yenilendi",
        text: "Yatay mini oynatıcı da aynı alüminyum gövdeye geçti; kaplama ve rengi büyük çalarla aynı.",
        img: "0.8.155-mini.webp",
        cap: "Yeni mini oynatıcı",
      },
      {
        title: "Eski görünümü seçebilirsin",
        text: "Herkes yeni gövdeye otomatik geçer. Eskisini istersen çarkın hızlı ayarlar şeridinden ya da Ayarlar > Görünüm'den \"Eski MP3 çalar\"ı seç. Çark tarzı seçimi bunun yerine kalktı.",
      },
    ],
  },
  {
    version: "0.8.154",
    date: "2026-12-18",
    title: "Dinleme modu, Spotify gibi sağ tık menüsü, dinlenme sayıları ve dahası",
    items: [
      {
        title: "Yama notları geldi",
        text: "Her güncellemede neyin değiştiğini ekran görüntüleriyle buradan görebilirsin. Standart ve Retro görünümde üst çubuktaki ışıltı düğmesinde, Çark'ta ekranın üstündeki ışıltıda ve ana menüdeki Yama notları satırında. Güncellemeden sonra yenilikler bir bildirimle haber verilir, okuyana kadar düğmede bir nokta yanar.",
        img: "next-yama-std.webp",
        cap: "Standart görünümde yama notları",
      },
      {
        title: "Çark'ta da aynı yerde",
        text: "Çark görünümünde yama notları cihazın ekranının tam üstünde açılır.",
        img: "next-yama-cark.webp",
        cap: "Çark görünümünde yama notları",
      },
      {
        title: "Tam ekran dinleme modu",
        text: "Standart görünümde F11 ile sade, tam ekran bir dinleme ekranı açılır: arkada bulanık kapak, önde büyük kapak, şarkı adı, düğmeler ve ilerleme çubuğu. Sıra düğmesi sırayı sağdan kayan bir panelde açar; fare durunca imleç gizlenir.",
        img: "0.8.154-dinleme.webp",
        cap: "Standart görünümde dinleme modu",
      },
      {
        title: "Spotify gibi sağ tık menüsü",
        text: "Şarkı menüsünde solda simgeler, sağda kısayollar (P, L, Q, R, A, S) ve alt menüler var: çalma listesine ekle, uyku zamanlayıcı, sanatçıya git, paylaş. Alttaki çalan şarkı kartına sağ tıklayınca da aynı menü açılır.",
        img: "0.8.154-sagtik.webp",
        cap: "Şarkı sağ tık menüsü",
      },
      {
        title: "Dinlenme sayıları ve aylık dinleyiciler",
        text: "Sanatçı sayfasında aylık dinleyici sayısı ve popüler şarkıların dinlenme sayıları, albüm sayfasında her şarkının dinlenme sayısı görünür. Çark'ta da sanatçının en çok dinlenenlerinde yazar. Soloist motorunda bir kez Ayarlar › Ses motoru › Spotify ile bağlan demek gerekir.",
        img: "0.8.154-dinlenme.webp",
        cap: "Sanatçı sayfasında dinlenme sayıları",
      },
      {
        title: "Seçili şarkılar döngüsü",
        text: "Ayarlar › Görünüm › Çalma › Seçili şarkılar döngüsü açılınca şarkı listelerinde her satırın solunda bir kutu çıkar. İşaretlediğin şarkılar (ör. 1., 3. ve 5.) yalnız kendi aralarında döner. Sağ tık menüsünden de seçilebilir.",
        img: "0.8.154-dongu.webp",
        cap: "Üç şarkı döngü için seçili",
      },
      {
        title: "Mini oynatıcıda kayan sözler",
        text: "Mini oynatıcıda sözler açıkken önceki, çalan ve sonraki satır görünür; yeni satır gelince şerit yavaşça kayar, çalan satır kelime kelime dolar. Hem normal hem Çark mini oynatıcıda.",
      },
      {
        title: "Kasetçalar: YouTube playlist",
        text: "Kasetçalar'a bir YouTube playlist linki yapıştırınca bütün şarkılar MP3 olarak iner ve playlist adıyla kendi kasetine konur. İlerleme ve İptal düğmesi var; kasetin menüsündeki Playlisti güncelle yalnız yeni şarkıları indirir.",
      },
      {
        title: "Aramada Profiller",
        text: "Aramada yeni Profiller sekmesi var; Tümü'nde de en altta görünür. Karta tıklayınca profil uygulamanın içinde açılır.",
      },
      {
        title: "Çark: menüde çevirince ses",
        text: "Çark görünümünde tıklama çarkını çevirmek artık menülerde ve listelerde de sesi ayarlar. Listede gezmek için ok tuşları ve tıklama aynen çalışır.",
      },
      {
        title: "Görev çubuğunda çalan şarkı",
        text: "Windows görev çubuğu önizlemesinde ve Alt+Tab'da artık çalan şarkının adı ve sanatçısı yazar.",
      },
      {
        title: "Düzeltmeler",
        text: "Standart görünümde sohbet paneli kapanınca bozulan düzen düzeldi; bir bölüm çizilemezse artık yalnız o bölümde Tekrar dene çıkar. Soloist efektleri (EQ, DJ mikseri, 16D…) bir süre sonra kendiliğinden kapanmıyor.",
      },
    ],
  },
  {
    version: "0.8.153",
    date: "2026-12-16",
    title: "Çark mini oynatıcıda sözler, kitaplıkta çift tıkla çal",
    items: [
      {
        title: "Çark mini oynatıcıda satır sözler",
        text: "Sözler düğmesi artık pencereyi büyütmüyor. Sanatçı adının yerinde, şarkı adıyla süre arasında o anki söz satırı görünüyor.",
        img: "0.8.153-cark-mini.webp",
        cap: "Çark mini oynatıcı, sözler açık",
      },
      {
        title: "Çark kitaplığında çift tıkla çal",
        text: "Bir listeye, albüme, sanatçıya, Beğenilenler'e ya da kasete çift tıklayınca hemen çalmaya başlar.",
      },
    ],
  },
  {
    version: "0.8.152",
    date: "2026-12-16",
    title: "Soloist efektinde yanlış hata düzeldi",
    items: [
      {
        title: "Efekt açıkken yanlış hata çıkmıyor",
        text: "Soloist şarkıyı yüklerken birkaç saniye sessiz kalınca efekt kapanıp hata çıkıyordu. Artık Soloist'in gerçekten ses verip vermediğine bakılıyor; sessizse beklenir, gerekirse yakalama bir kez yeniden açılır.",
      },
      {
        title: "Mini oynatıcıda satır sözler",
        text: "Sözler düğmesi pencereyi büyütmek yerine o anki satırı şarkı adının altında gösterir.",
        img: "0.8.152-mini.webp",
        cap: "Mini oynatıcı, sözler açık",
      },
    ],
  },
  {
    version: "0.8.151",
    date: "2026-12-16",
    title: "Mini oynatıcıda sözler düğmesi",
    items: [
      {
        title: "Mini oynatıcıya Sözler düğmesi",
        text: "Normal ve Çark mini oynatıcıda çalan şarkının sözlerini açıp kapatan bir düğme var.",
      },
    ],
  },
  {
    version: "0.8.150",
    date: "2026-12-15",
    title: "Çark'ta listeden ve kasetten şarkı çıkarma",
    items: [
      {
        title: "Listeden kaldır",
        text: "Çark görünümünde kendi Spotify listende bir şarkıya sağ tıklayıp Listeden kaldır diyebilirsin. Liste hemen güncellenir, geri alınabilir.",
      },
      {
        title: "Kasetten çıkar",
        text: "Kasette sağ tık: Bu kasetten çıkar (geri alınabilir) ya da onaylı Kitaplıktan kaldır.",
      },
    ],
  },
  {
    version: "0.8.149",
    date: "2026-12-12",
    title: "Kullanılmadığında daha az bellek",
    items: [
      {
        title: "Arka planda daha hafif",
        text: "Pencere simge durumundayken ya da tepsideyken Naphian düşük bellek moduna geçer. Başka bir programa geçtiğinde de 30 saniye sonra bellek bir kez toparlanır; müzik çalmaya devam eder.",
      },
    ],
  },
  {
    version: "0.8.148",
    date: "2026-12-12",
    title: "Sözler kendi arka planınla uyumlu",
    items: [
      {
        title: "Özel arka planla sözler",
        text: "Standart görünümde kendi arka planın ya da kapak arka planı açıkken sözler kart düzeninde, resim net görünür.",
      },
      {
        title: "Daha okunur satırlar",
        text: "Çalan satır ve komşuları net, uzaklaşanlar bulanık. Üstüne gelinen satır netleşir. Yazılar daha kalın ve gölgeli.",
      },
    ],
  },
  {
    version: "0.8.147",
    date: "2026-12-12",
    title: "Kelime kelime akan sözler",
    items: [
      {
        title: "Kelime kelime dolan sözler",
        text: "Çalan satır kelime kelime dolar (Standart, Retro ve Çark). Standart görünümde sözlerin arkasında kapağın renklerinden akan bir arka plan var; sayfadaki düğmeyle kapatılabilir.",
        img: "0.8.147-sozler.webp",
        cap: "Standart görünümde akan sözler",
      },
      {
        title: "Standart görünüm düzeltmeleri",
        text: "Kaydırma çubuğu, giriş kutuları ve ayırıcılar görünür; motor hatası üst çubukta yazar. Aramada boş sekme ve hata durumları belli olur, ilerleme çubuğu klavyeyle de kullanılır.",
      },
    ],
  },
  {
    version: "0.8.146",
    date: "2026-12-11",
    title: "Sohbette efektli şarkı paylaşımı",
    items: [
      {
        title: "Efektiyle paylaş",
        text: "Sohbette paylaşılan şarkı kartı paylaşanın açık efektini (ör. Plak · 16D) gösterir; Ben de çal'a basan aynı efektle dinler.",
      },
      {
        title: "Düzeltmeler",
        text: "Çark'ta arayüz boyutu %100 değilken tıklamalar kayıyordu, düzeldi. Ortak listelerde yanlış şarkının çalması da düzeldi.",
      },
    ],
  },
  {
    version: "0.8.145",
    date: "2026-12-11",
    title: "Akıllı Mix daha yoğun",
    items: [
      {
        title: "Her şarkıdan sonra bir öneri",
        text: "Liste ya da albüm çalarken her şarkıdan sonra yakın bir şarkı araya girer. Tek şarkı açınca o tarzda 4 şarkı sıraya girer ve sıra çaldıkça kendini tamamlar.",
      },
    ],
  },
  {
    version: "0.8.144",
    date: "2026-12-11",
    title: "Akıllı Mix düzeltmesi, temaya uyumlu tuş",
    items: [
      {
        title: "Akıllı Mix artık şarkı ekliyor",
        text: "Spotify sanatçı bilgisini eksik verdiğinde Akıllı Mix hiç şarkı eklemiyordu, düzeldi. Eklenemezse nedeni tuşun altında yazar.",
      },
      {
        title: "Temaya uyumlu tuş",
        text: "Akıllı Mix tuşu turuncu blok yerine temanın kendi dilinde; açıkken vurgu ışığıyla yanar.",
      },
    ],
  },
  {
    version: "0.8.143",
    date: "2026-12-11",
    title: "Akıllı Mix",
    items: [
      {
        title: "Akıllı Mix",
        text: "On Air panelinde sıranın altında yeni bir tuş. Açıkken çalan şarkıya benzeyen şarkılar Spotify sırasına eklenir ve MİX etiketiyle görünür. Önce başka sanatçılar seçilir, son çalınanlar tekrar eklenmez.",
        img: "0.8.143-mix.webp",
        cap: "Çark görünümünde On Air paneli ve Akıllı Mix tuşu",
      },
    ],
  },
];

const IMGS = import.meta.glob("../assets/yama/*.{webp,png,jpg}", { eager: true, import: "default" }) as Record<string, string>;

/** Ekran görüntüsünün adresi (dosya yoksa undefined). */
export function patchImg(name?: string): string | undefined {
  return name ? IMGS[`../assets/yama/${name}`] : undefined;
}

/** "1.2.10" > "1.2.9" */
export function cmpVer(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

function newestNumbered(): string {
  return PATCH_NOTES.reduce((m, n) => (n.version !== NEXT && cmpVer(n.version, m) > 0 ? n.version : m), "0.0.0");
}

/**
 * Kaydın gösterilen sürümü: NEXT kayıt çalışan sürümün numarasını alır (sürüm henüz
 * artırılmamışsa, yalnız geliştirme önizlemesinde görünür, "Sonraki" yazar).
 */
export function noteVersion(n: PatchNote): string {
  if (n.version !== NEXT) return n.version;
  return cmpVer(APP_VERSION, newestNumbered()) > 0 ? APP_VERSION : "Sonraki";
}

/**
 * Gösterilecek notlar, yeniden eskiye. NEXT kayıt yalnız çalışan sürüm numaralı kayıtların
 * hepsinden yeniyse gösterilir (yoksa henüz yayınlanmamış demektir; geliştirme önizlemesi hariç).
 */
export function visibleNotes(): PatchNote[] {
  const showNext = cmpVer(APP_VERSION, newestNumbered()) > 0 || import.meta.env.DEV;
  // NEXT kayıt hep en üstte; numaralılar yeniden eskiye
  const rank = (n: PatchNote) => (n.version === NEXT ? "999999" : n.version);
  return PATCH_NOTES.filter((n) => n.version !== NEXT || showNext).sort((a, b) => cmpVer(rank(b), rank(a)));
}

/** En yeni notun sürümü */
export function latestNoteVersion(): string {
  const first = visibleNotes()[0];
  const v = first ? noteVersion(first) : APP_VERSION;
  return /^\d/.test(v) ? v : APP_VERSION;
}

/** Okunmamış yenilik var mı (düğmelerdeki nokta) */
export function hasUnseenNotes(seen: string): boolean {
  return !!seen && cmpVer(latestNoteVersion(), seen) > 0;
}

/** Yama notları penceresini aç ve okundu say. */
export function openPatchNotes() {
  ui.set({ dialog: { kind: "patchNotes" } });
  markNotesSeen();
}

export function markNotesSeen() {
  const v = latestNoteVersion();
  if (settings.get().patchSeen !== v) setSetting("patchSeen", v);
}

/** Bu açılışta yenilik bildirimi gösterildi mi */
let announced = false;

/**
 * Açılışta bir kez: güncellemeden sonra ilk açılışsa yenilikleri bildirimle haber ver.
 * İlk kurulumda (henüz hiç not görülmemiş ve kurulum yeni bitmişse) sessizce okundu sayılır.
 */
export function announceNotes(wasSetUp: boolean) {
  if (announced) return;
  announced = true;
  const seen = settings.get().patchSeen;
  const latest = latestNoteVersion();
  if (!seen) {
    // Bu özellik gelmeden önce kurulmuş olanlar da (ayar boş ama kurulum eski) yenilikleri görsün.
    if (!wasSetUp) return markNotesSeen();
  } else if (cmpVer(latest, seen) <= 0) return;
  // Mini oynatıcıda pencere açılamaz; orada yalnız düğmelerdeki nokta haber verir.
  if (ui.get().view !== "mini") toast(`NAPHIAN ${latest} İLE YENİLİKLER VAR`, "info", { label: "GÖR", run: openPatchNotes }, 9000);
  // Bildirim kaçarsa düğmelerdeki nokta okunana kadar yanar.
  if (!seen) setSetting("patchSeen", "0.0.0");
}
