# Section'a özel ölçü, yeni ritimler ve davul editörü — tasarım

26 Aralık 2026. Onay bekliyor.

## Amaç

Daha karışık ve çağdaş ritimler çalışabilmek (aksak ölçüler, metal, caz) ve davul editörünün
rahat kullanılması. Şu an ölçü bütün şarkı için tek; hazır ritim seçince beklenmedik biçimde
yeni section ekleniyor; section sırası anlaşılmayan oklarla değişiyor; vuruş seviyesi kutuya
tekrar tekrar basılarak yazılıyor.

## Kapsam dışı

- Yeni davul kanalı (ride, crash). Caz ve metal ritimleri mevcut altı kanalla yazılır.
- Üçlemeli ızgara. Caz swing'i 12/8 ölçüsünde yazılır (benim kararım).
- Section'a özel tempo.
- Metronomun davul dışındaki ekranları.

## Seçenekler (ölçü nerede dursun)

| Seçenek | Artı / eksi |
|---|---|
| **A. Section'da isteğe bağlı ölçü; yoksa şarkınınki** (seçilen) | Eski şarkılar ve paylaşım linkleri aynen çalışır |
| B. Her section'da zorunlu ölçü | Tek kaynak, ama kayıtlı bütün şarkıların dönüştürülmesi gerekir |
| C. Ayrı bir ölçü değişimi zaman çizelgesi | Section içinde de ölçü değişir; editör için gereksiz karmaşık |

Kullanıcı "her section'ın kendi ölçüsü olsun" dedi; A bunu en az riskle sağlar.

## 1. Section ölçüsü

- `DrumSection`'a isteğe bağlı `meter: { beatsPerBar, beatUnit, groups? }`.
- `groups` vurgu kümesidir (9/8 aksak `[2,2,2,3]`, 7/8 `[2,2,3]` ya da `[3,2,2]`). Gerekli,
  çünkü uygulama 9/8'i şu an yalnız 3+3+3 sayıyor.
- Editörde section başlığında ölçü düğmesi: "Şarkınınki (4/4)" ya da seçilen ölçü.
- **Tempo kuralı (benim kararım):** nota süreleri sabit kalır. 4/4'ten 7/8'e geçince sekizlik
  aynı hızda akar; ölçü bir sekizlik kısa olur.
- Motor, davul çalarken her ölçü için o section'ın ölçüsünü, süresini ve vurgusunu kullanır.
  Halkalar, döngü, vuruş seçimi ve tık da aynı ölçüyü izler.
- Ölçü değiştirince eski vuruşlar silinmez; fazlası gizli kalır, geri dönünce yine görünür.

## 2. Ritim seçince

- Seçilen ritim **bulunduğun section'ın** vuruşlarını, ölçü sayısını ve ölçüsünü değiştirir.
  Ad ve tekrar sayısı kalır. "Geri al" bildirimi çıkar.
- Yeni section yalnız **+** ve kopyala ile eklenir.
- Ölçüsü tutmadığı için soluk kalan ritim artık olmaz.

## 3. Yeni ritimler

Liste türe göre gruplanır; her satırda küçük desen önizlemesi olur.

| Grup | Eklenecekler |
|---|---|
| Aksak | 5/8, 7/8 (2+2+3 ve 3+2+2), 9/8 (2+2+2+3), 10/8 curcuna |
| Tek sayılı | 5/4, 7/4 |
| Metal | çift kick, blast beat, half-time |
| Caz (12/8, 9/8) | swing, shuffle, caz vals |
| Funk ve Latin | ikinci funk, samba, afrobeat |

Bunlar genel kalıplardır, belirli parçalardan alınmaz. Kulakla onay senden.

## 4. Sıralama: sürükle-bırak

```text
[ Giriş 4/4 ×2 ] [ Ana 7/8 ×4 ]  [ Kırılma 9/8 ×1 ]  [+]
      ⠿ basılı tut ve sürükle
```

- Oklar kalkar. Dokunmatikte basılı tutup sürükleme, fareyle doğrudan sürükleme.
- Klavye için: seçili blokta Alt + ← / →.
- Blok genişliği section'ın uzunluğunu gösterir.

## 5. Vuruş yazmak: fırça

```text
Fırça:  [● Normal] [◉ Vurgu] [○ Hayalet] [✕ Sil]
```

- Seçili fırçayla dokun ya da parmağı/fareyi sürükleyerek boya (bir sürükleme tek satırda kalır).
- Aynı fırçayla dolu kutuya dokunmak siler.
- Yatay kaydırma ızgaranın dışından yapılır; ızgara üstünde sürükleme boyar.

## Sıra

1. Section ölçüsü (veri, motor, görünüm) ve ritim uygulama davranışı.
2. Yeni ritimler.
3. Fırça, sürükle-bırak ve görsel düzen.

Her adım ayrı test edilir ve yayın öncesi sana sorulur.

## Riskler

- Uygulamanın eski bir sürümü, yeni bir paylaşım linkindeki section ölçüsünü yok sayar.
- Motorun zamanlaması ölçü geçişlerinde testle doğrulanacak; kayma olmamalı.
