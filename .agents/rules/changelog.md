---
trigger: always_on
description: Bi Ders! sürüm notları (src/data/changelog.ts) otomatik güncelleme kuralı.
---

# Sürüm Notları (Changelog) Güncelleme Kuralı

Kullanıcıyı etkileyen bir özellik veya düzeltme yapıp pushlamadan önce `src/data/changelog.ts` dosyasının en üstüne Türkçe, kısa ve anlaşılır bir sürüm notu ekle. Ufak düzeltmelerde 3. haneyi (`v1.1.1`), yeni özelliklerde 2. haneyi (`v1.2.0`) artır; kullanıcı özellikle belirtmedikçe 1. haneyi (tam sayı sürüm) değiştirme.
