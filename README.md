# LevelFind: Website Rekomendasi Game PC

[![Kunjungi Website](https://img.shields.io/badge/Live%20Website-levelfind.my.id-d4a84b?style=for-the-badge)](https://www.levelfind.my.id/)
[![Katalog Game](https://img.shields.io/badge/Katalog-28.919%20Game%20Steam-1f2937?style=for-the-badge)](https://www.levelfind.my.id/)
[![License](https://img.shields.io/badge/License-MIT-2ea44f?style=for-the-badge)](LICENSE)

**LevelFind** adalah aplikasi web untuk membantu pemain menemukan game PC yang mirip dengan game favorit mereka, berdasarkan genre, tema, mekanik permainan, dan cerita.

LevelFind mengindeks **28.919 game Steam** dan menyertakan penjelasan otomatis (*Explainable AI* atau XAI) agar pengguna dapat memahami alasan sebuah game direkomendasikan.

**Coba langsung di:** [https://www.levelfind.my.id/](https://www.levelfind.my.id/)

---

## Daftar Isi

- [Fitur Utama Website](#fitur-utama-website)
- [Cara Menggunakan LevelFind](#cara-menggunakan-levelfind)
- [Cara Kerja Sistem Rekomendasi](#cara-kerja-sistem-rekomendasi)
- [Memahami Indikator pada Kartu Game](#memahami-indikator-pada-kartu-game)
- [Ringkasan Teknologi](#ringkasan-teknologi)
- [Lisensi](#lisensi)

---

## Fitur Utama Website

### 1. Pencarian Cepat dan Toleran terhadap Salah Ketik
- **Saran judul (*autocomplete*):** Ketik sebagian nama game untuk melihat saran judul yang sesuai.
- **Koreksi salah ketik:** Jika pencarian sedikit berbeda dari judul yang tersedia, LevelFind dapat mengarahkan Anda ke judul yang paling mendekati. Jika game tidak ditemukan, sistem menampilkan beberapa saran.
- **Riwayat pencarian:** Judul game yang berhasil dicari disimpan di browser agar mudah dibuka kembali.

### 2. Jelajahi Game lewat *Live Catalog Spotlight*
- Beranda menampilkan **3 kartu pratinjau** yang dipilih secara acak dari koleksi **50 game populer**. Klik kartu untuk langsung melihat rekomendasinya.

### 3. Filter & Pengurutan Interaktif
- **Jumlah hasil:** Pilih `6`, `12`, `18`, atau `24` rekomendasi.
- **Filter genre dan harga:** Saring hasil berdasarkan genre atau rentang harga (*Gratis*, *Di bawah $10*, *Di bawah $30*, atau *Di atas $30*).
- **Pengurutan:** Urutkan rekomendasi berdasarkan kecocokan, rating, atau harga.

### 4. Penjelasan Rekomendasi (*Kenapa Game Ini Cocok?*)
- Setiap kartu rekomendasi memiliki jendela detail interaktif yang menampilkan:
  - **Skor kemiripan** lengkap dengan penjelasan cara membacanya.
  - **Genre dan tag yang sama** beserta kontribusi relatifnya.
  - **Sinopsis game** dengan kata kunci yang juga ditemukan pada game pilihan Anda.
  - **Tombol salin tautan** untuk membagikan pencarian dan tautan ke Steam Store.

### 5. Pilihan Bahasa dan Tema
- **Bahasa Indonesia dan Inggris (ID / EN):** Ganti bahasa antarmuka dan penjelasan rekomendasi tanpa memuat ulang halaman.
- **Mode gelap dan terang:** Pilih tema tampilan pada desktop maupun ponsel.

---

## Cara Menggunakan LevelFind

1. Masukkan judul game favorit di kolom pencarian, atau pilih kartu dari *Live Catalog Spotlight*.
2. Pilih jumlah rekomendasi (`6`, `12`, `18`, atau `24`). Kartu hasil menampilkan skor kemiripan, rating ulasan Steam, harga, dan genre.
3. Gunakan filter untuk memilih genre atau rentang harga, lalu urutkan hasil sesuai kebutuhan.
4. Buka detail pada kartu rekomendasi untuk membaca penjelasan, melihat kata kunci yang disorot, atau menuju halaman game di Steam Store.

---

## Cara Kerja Sistem Rekomendasi

LevelFind menggunakan **Content-Based Filtering**. Sistem membandingkan informasi dan karakteristik game, bukan riwayat belanja atau data pribadi pengguna. Proses rekomendasi terdiri dari empat tahap:

1. **Membaca Profil Setiap Game**
   Sistem menganalisis sinopsis, deskripsi, genre, dan tag komunitas dari **28.919 game Steam**. Tag teknis seperti *Steam Cloud* dan *Steam Achievements* disaring agar pencocokan berfokus pada konten game.
2. **Mengukur Kemiripan Konten (TF-IDF & Cosine Similarity)**
   Sistem mengubah setiap game menjadi profil kata berbobot dengan **TF-IDF**, lalu membandingkannya dengan game pilihan menggunakan **Cosine Similarity**. Skor menunjukkan tingkat kemiripan profil tersebut.
3. **Menjaga Kualitas & Keberagaman Hasil**
   - **Penyesuaian untuk deskripsi singkat:** Sistem memberi penyesuaian pada game dengan informasi yang terbatas.
   - **Pengurangan duplikasi:** Sistem menyaring judul edisi atau sekuel yang hampir sama, seperti *Deluxe*, *GOTY*, dan *Remastered*.
   - **Pemecah skor seri:** Jika skor kemiripan hampir sama, jumlah ulasan positif ikut menentukan urutan rekomendasi.
4. **Menyusun Penjelasan Otomatis (Explainable AI)**
   Sistem mencari genre, tag, dan kata kunci yang berkontribusi pada kemiripan, lalu menyajikannya sebagai penjelasan singkat dalam Bahasa Indonesia dan Inggris.

---

## Memahami Indikator pada Kartu Game

| Tampilan pada kartu | Arti |
| :--- | :--- |
| **Skor kemiripan ≥ 40%** *(emas terang)* | Skor kemiripan tinggi pada tema, genre, dan gaya permainan. |
| **Skor kemiripan 20%–39,9%** *(emas)* | Game memiliki beberapa elemen yang serupa dan dapat menjadi alternatif. |
| **Skor kemiripan < 20%** *(warna netral)* | Game memiliki sebagian elemen yang serupa. |
| **Label *Hanya Genre & Tag*** | Deskripsi game sangat singkat, sehingga pencocokan lebih mengandalkan genre dan tag. |
| **Label *Skor Serupa*** | Beberapa rekomendasi teratas memiliki skor kemiripan yang berdekatan. |
| **Ikon bintang (contoh: ★ 97%)** | Persentase ulasan positif di Steam. Buka detail game untuk melihat informasi ulasan dan jumlah pengulas. |

---

## Ringkasan Teknologi

LevelFind menggunakan **Python (Flask)** dan **Scikit-Learn** untuk rekomendasi TF-IDF/Cosine Similarity. Antarmukanya menggunakan **HTML, CSS, dan JavaScript**, dan aplikasi dideploy di **Vercel**.

- **Integritas artefak model:** Sebelum digunakan, berkas model (`.pkl`) diverifikasi dengan **SHA-256** berdasarkan `models/checksums.sha256` dan dimuat melalui deserialisasi terbatas.
- **API JSON:** Endpoint `GET` dan `POST` `/api/recommend` menyediakan rekomendasi beserta penjelasan XAI dalam format JSON.

---

## Lisensi

Proyek ini menggunakan lisensi **MIT**. Baca [LICENSE](LICENSE) untuk ketentuannya.

---

*Dikembangkan oleh [Farhan Ramdani](https://github.com/Farhanrhm) sebagai proyek Tugas Akhir Sistem Rekomendasi Game PC Berbasis Web.*
