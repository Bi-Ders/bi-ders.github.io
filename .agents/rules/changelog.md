---
trigger: always_on
description: Bi Ders! sürüm notları (src/data/changelog.ts) otomatik güncelleme kuralı.
---

# Sürüm Notları (Changelog) Güncelleme Kuralı

Kullanıcıyı etkileyen bir özellik veya düzeltme yapıp pushlamadan önce `src/data/changelog.ts` dosyasının en üstüne Türkçe, kısa ve anlaşılır bir sürüm notu ekle. Tüm sürüm etiketlerinde büyük `V` kullan (`V1.1.1`, `V1.2.0`; ana sürüm başlıkları `V1`, `V2` şeklinde sade gösterilir). Ufak düzeltmelerde 3. haneyi (`V1.1.1`), yeni özelliklerde 2. haneyi (`V1.2.0`) artır; kullanıcı özellikle belirtmedikçe 1. haneyi (tam sayı sürüm) değiştirme.

Her yeni kayıtta sürüm numarasına uygun `major` alanını (ör. `V1.1.1` için `major: 1`) ve sürümü özetleyen kısa bir `title` alanını doldur. Yeni bir ana sürüm (`major`, ör. `V2`) başlatıyorsan `MAJOR_SERIES_TITLES` içine kısa bir konu başlığı ekle.
