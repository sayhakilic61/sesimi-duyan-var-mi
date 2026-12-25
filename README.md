# Sesimi Duyan Var mı?

![CI](https://github.com/sayhakilic61/sesimi-duyan-var-mi/actions/workflows/ci.yml/badge.svg)
![Lisans](https://img.shields.io/badge/Lisans-T%C3%BCm%20Haklar%C4%B1%20Sakl%C4%B1-8A2BE2)
![Çevrimdışı](https://img.shields.io/badge/%C3%A7evrimd%C4%B1%C5%9F%C4%B1-%C3%A7al%C4%B1%C5%9F%C4%B1r-ff5a1f.svg)

Deprem için **internet, şebeke ve Bluetooth gerektirmeyen** sesli işaret aracı. Enkazdaki telefon hoparlöründen kodlu bir düdük çalar. Dışarıdaki telefon bu sesi gürültünün içinden ayıklar; **kaç kişi olduğunu ve yaralı bulunup bulunmadığını** gösterir.

**Dene ve telefonuna kur:** https://sayhakilic61.github.io/sesimi-duyan-var-mi/ (bir kez internetle aç, sonra internetsiz çalışır)

> **EN:** An offline acoustic beacon for people trapped after an earthquake. One phone plays a coded whistle (two-tone FSK, Barker sync, CRC); another phone folds the microphone signal over a 10-second period and recovers the beacon, including number of people and injury status, from below the noise floor. No network, no Bluetooth, no dependencies. Experimental: simulated only, not field-tested, not a certified rescue device.

![İşaret verme, verici ve dinleme ekranları](docs/ekran.png)

## Neden ses?

Enkaz altında şebeke gider, bağırmak enerjiyi tüketir ve ses kısılır. Telefonun hoparlörü ise pili bitene kadar aynı düdüğü çalabilir. [AfetNet](https://github.com/sayhakilic61/afetnet) telefonları Bluetooth ile konuşturur; bu araç, karşıda hiçbir uygulama olmasa bile insan kulağının da duyabileceği bir işaret verir.

## Nasıl çalışır?

```mermaid
flowchart LR
    subgraph Enkaz
        A[Kişi sayısı + durum] --> B[9 bit bilgi + 5 bit CRC]
        B --> C[13 sembol Barker eşitleme]
        C --> D((Hoparlör<br/>2700 / 3300 Hz))
    end
    D -. ses .-> E((Mikrofon))
    subgraph Arama
        E --> F[İki tonun enerji farkı<br/>20 ms adım, Goertzel]
        F --> G[10 sn'lik turları<br/>üst üste topla]
        G --> H{Gürültünün 5,5 σ<br/>üstünde ve CRC doğru mu?}
        H -->|evet| I[Kişi, durum, ses gücü]
    end
```

Düzenli işaret her turda güçlenir, rastgele gürültü birbirini götürür. Bu yüzden bekledikçe duyma gücü artar. Birkaç noktada ölçüp ses gücünü karşılaştırarak kaynağa yaklaşılır.

## Ölçümler (benzetim)

Beyaz gürültü, 0-8 kHz bant, telefonlar arası 50 ppm saat farkı, her satır 15 deneme:

| İşaret / gürültü | 20 sn | 60 sn | 120 sn |
|---|---|---|---|
| −12 dB | 15 | 15 | 15 |
| −16 dB | 12 | 15 | 15 |
| −20 dB | 3 | 15 | 15 |
| −23 dB | 2 | 15 | 15 |
| −26 dB | 0 | 7 | 15 |

Yanlış çözüm hiç çıkmadı. 40 dakikalık yapay gürültüde yanlış işaret 0. Duman alarmı, siren, çekiç ve sürekli ton da yanıltmadı.

## Sınırlar: lütfen oku

- **Sahada ve gerçek enkazda denenmedi.** Beton, toprak ve toz yüksek frekanslı sesi güçlü biçimde keser. Gerçek menzil bilinmiyor; kısa olabilir.
- **İşaret duyulmaması, orada kimse olmadığı anlamına gelmez.** Arama kararı bu araca dayandırılamaz.
- Sertifikalı bir kurtarma cihazı değildir. 112'nin, AFAD'ın ve profesyonel ekiplerin yerini tutmaz. Hasarlı binaya ve enkaza girme.
- Ekran açık kalmalıdır; kilitlenirse tarayıcı sesi kesebilir. iPhone'da sessiz mod işareti susturabilir. Tarayıcı ses düzeyini yükseltemez, elle açmak gerekir.
- Afetten önce iki telefonla evde prova yap.

## Gizlilik ve güvenlik

- Mikrofon sesi kaydedilmez, cihazdan çıkmaz. Aile planı yalnızca telefonda saklanır, tek tuşla silinir.
- CSP yalnızca sayfanın kendi dosyalarına izin verir; dış adresle bağlantı kurulamaz.
- İşaret herkesçe duyulabilir ve çözülebilir. İçinde ad ya da kişisel bilgi yoktur; yalnızca kişi sayısı, durum ve rastgele bir takma ad (Ardıç, Lale...) bulunur.

## Çalıştırma

```bash
node --test tests/*.test.js     # Node.js 20+
python3 -m http.server 8000     # http://localhost:8000
```

Sarsıntı ve enkaz önerileri AFAD'ın kamuya açık bilgilendirmelerine dayanır.

## Lisans

**Tüm Hakları Saklıdır.** Kod yalnızca görüntüleme ve inceleme içindir; yazılı izin olmadan kopyalanamaz, değiştirilemez, dağıtılamaz veya başka projelerde kullanılamaz. Ayrıntılar ve FSEK uyarısı: [LICENSE](LICENSE). Canlı sayfayı kullanmak serbesttir.
